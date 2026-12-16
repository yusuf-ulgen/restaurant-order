using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing;

/// <summary>
/// Gün sonu (Z) kapanışı. Dönem takvim gününe değil kayıtlara dayanır: her hesap, ödeme ve iade ait olduğu kapanışla
/// damgalanır; böylece hiçbir kayıt iki rapora girmez veya kapanışla yarışırken kaybolmaz.
/// </summary>
public sealed class DayClosingService(RestaurantOrderDbContext db, IPermissionRegistry permissions) : IDayClosingService
{
    public async Task<DayClosingPreviewDto> PreviewAsync(
        TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var branch = await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var activity = await LoadUnreportedAsync(tenantId, branchId, ct);
        var openSessions = await db.DiningSessions.CountAsync(
            s => s.TenantId == tenantId && s.BranchId == branchId && s.Status != DiningSessionStatus.Closed, ct);
        var previous = await LastClosingAsync(tenantId, branchId, ct);
        return new DayClosingPreviewDto(previous?.ClosedAtUtc, openSessions, activity.BuildReport(branch.Currency.Code));
    }

    public async Task<DayClosingDto> CloseAsync(
        TenantId tenantId, BranchId branchId, CloseDayRequest request, string? idempotencyKey,
        AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var key = BillingAccess.RequireKey(idempotencyKey);
        var fingerprint = BillingAccess.Fingerprint(new { branchId = branchId.Value, request });
        var localTx = db.Database.CurrentTransaction == null
            ? await db.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct)
            : null;
        try
        {
            var branch = await EnsureAccessAsync(tenantId, branchId, actor, ct);
            var lockKey = $"day_closing_{branchId.Value:D}";
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({lockKey}))", ct);

            var replay = await db.DayClosings.AsNoTracking().FirstOrDefaultAsync(c => c.TenantId == tenantId && c.IdempotencyKey == key, ct);
            if (replay != null)
            {
                BillingAccess.EnsureSameRequest(replay.RequestFingerprint, fingerprint);
                return Map(replay);
            }

            var poolWork = (request.TipPoolWork ?? []).Select(w => new TipPoolWork(w.StaffUserId, w.MinutesWorked)).ToList();
            await EnsureBranchStaffAsync(tenantId, branchId, poolWork, ct);

            var activity = await LoadUnreportedAsync(tenantId, branchId, ct);
            var previous = await LastClosingAsync(tenantId, branchId, ct);
            var closing = DayClosing.Close(
                tenantId, branchId, (previous?.SequenceNumber ?? 0) + 1, previous?.ClosedAtUtc,
                activity.BuildReport(branch.Currency.Code), activity.Bills, activity.Payments, activity.Refunds,
                request.OpeningFloatMinorUnits, request.CountedCashMinorUnits, poolWork,
                new PaymentActor(actor.SubjectId, actor.Role.ToString()), key, fingerprint, DateTimeOffset.UtcNow);

            db.DayClosings.Add(closing);
            await db.SaveChangesAsync(ct);
            if (localTx != null) await localTx.CommitAsync(ct);
            return Map(closing);
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }

    public async Task<IReadOnlyList<DayClosingDto>> ListAsync(
        TenantId tenantId, BranchId branchId, int limit, int offset, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var closings = await db.DayClosings.AsNoTracking()
            .Where(c => c.TenantId == tenantId && c.BranchId == branchId)
            .OrderByDescending(c => c.SequenceNumber)
            .Skip(Math.Max(0, offset)).Take(Math.Clamp(limit, 1, 100))
            .ToListAsync(ct);
        return closings.Select(Map).ToList();
    }

    private async Task<Branch> EnsureAccessAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        if (!permissions.IsPermitted(actor, Permissions.ReportsBranchRevenue))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'reports.branch.revenue'.");
        }

        return await db.Branches.AsNoTracking().FirstOrDefaultAsync(b => b.TenantId == tenantId && b.Id == branchId, ct)
            ?? throw new ResourceNotFoundException("Branch not found.");
    }

    private Task<DayClosing?> LastClosingAsync(TenantId tenantId, BranchId branchId, CancellationToken ct) =>
        db.DayClosings.AsNoTracking()
            .Where(c => c.TenantId == tenantId && c.BranchId == branchId)
            .OrderByDescending(c => c.SequenceNumber)
            .FirstOrDefaultAsync(ct);

    private async Task EnsureBranchStaffAsync(TenantId tenantId, BranchId branchId, List<TipPoolWork> work, CancellationToken ct)
    {
        if (work.Count == 0) return;
        var userIds = work.Where(w => w.StaffUserId != Guid.Empty).Select(w => new UserId(w.StaffUserId)).Distinct().ToList();
        var known = await db.Memberships.AsNoTracking()
            .Where(m => m.TenantId == tenantId && m.BranchId == branchId && userIds.Contains(m.UserId))
            .Select(m => m.UserId).Distinct().CountAsync(ct);
        if (known != userIds.Count) throw new DomainException("Every staff member in the tip pool must belong to this branch.");
    }

    private async Task<Activity> LoadUnreportedAsync(TenantId tenantId, BranchId branchId, CancellationToken ct)
    {
        var bills = await db.Bills
            .Where(b => b.TenantId == tenantId && b.BranchId == branchId && b.DayClosingId == null && b.FinalizedAtUtc != null)
            .ToListAsync(ct);
        var payments = await db.BillPayments
            .Where(p => p.TenantId == tenantId && p.BranchId == branchId && p.DayClosingId == null)
            .ToListAsync(ct);
        var refunds = await db.BillRefunds
            .Where(r => r.TenantId == tenantId && r.BranchId == branchId && r.DayClosingId == null)
            .ToListAsync(ct);

        // İade, önceki dönemlerde raporlanmış bir ödemeye ait olabilir.
        var known = payments.ToDictionary(p => p.Id);
        var missing = refunds.Select(r => r.PaymentId).Where(id => !known.ContainsKey(id)).Distinct().ToList();
        var refundedPayments = await db.BillPayments.AsNoTracking()
            .Where(p => p.TenantId == tenantId && missing.Contains(p.Id))
            .ToListAsync(ct);
        foreach (var payment in refundedPayments) known[payment.Id] = payment;
        return new Activity(bills, payments, refunds, known);
    }

    private static DayClosingDto Map(DayClosing c) =>
        new(c.Id, c.SequenceNumber, c.PeriodStartUtc, c.ClosedAtUtc, c.ClosedByUserId, c.Report);

    private sealed record Activity(
        List<Bill> Bills, List<BillPayment> Payments, List<BillRefund> Refunds, Dictionary<Guid, BillPayment> PaymentsById)
    {
        public DayReport BuildReport(string currency) =>
            DayClosing.BuildReport(currency, Bills, Payments, Refunds.Select(r => (r, PaymentsById[r.PaymentId])).ToList());
    }
}
