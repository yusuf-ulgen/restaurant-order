using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Reporting;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Billing;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Reporting;

/// <summary>Kesinleşmiş hesaplardan türetilen raporlar. Ayrı bir özet tablosu yoktur; sayılar her zaman kaynakla aynıdır.</summary>
public sealed class ReportingService(RestaurantOrderDbContext db, IPermissionRegistry permissions) : IReportingService
{
    public const int MaxRangeDays = 92;
    private const int TopItemCount = 10;

    public async Task<SalesReportDto> GetSalesAsync(
        TenantId tenantId, BranchId branchId, DateOnly from, DateOnly to, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        ValidateRange(from, to);
        return await BuildSalesAsync(await EnsureBranchAsync(tenantId, branchId, actor, ct), from, to, ct);
    }

    public async Task<DashboardDto> GetDashboardAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var branch = await EnsureBranchAsync(tenantId, branchId, actor, ct);
        var now = DateTimeOffset.UtcNow;
        var zone = TimeZoneInfo.FindSystemTimeZoneById(branch.Timezone.Id);
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).DateTime);
        var dayStart = StartOfDay(today, zone);

        var sessions = await db.DiningSessions.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.BranchId == branchId && s.Status != DiningSessionStatus.Closed)
            .Select(s => s.Status).ToListAsync(ct);
        var tables = await db.RestaurantTables.CountAsync(t => t.TenantId == tenantId && t.BranchId == branchId && t.IsActive, ct);
        var outOfStock = await db.BranchItemAvailabilities.CountAsync(
            a => a.TenantId == tenantId && a.BranchId == branchId && a.ItemVariantId == null && !a.IsAvailable, ct);

        var waiting = await db.StationTickets.AsNoTracking()
            .Where(t => t.TenantId == tenantId && t.BranchId == branchId &&
                        (t.Status == StationTicketStatus.Queued || t.Status == StationTicketStatus.Acknowledged))
            .GroupBy(t => t.Queue)
            .Select(g => new { Queue = g.Key, Count = g.Count(), Oldest = g.Min(t => t.CreatedAtUtc) }).ToListAsync(ct);
        var prepared = await db.StationTickets.AsNoTracking()
            .Where(t => t.TenantId == tenantId && t.BranchId == branchId && t.ReadyAtUtc >= dayStart)
            .Select(t => new { t.Queue, t.CreatedAtUtc, t.ReadyAtUtc }).ToListAsync(ct);
        var queues = Enum.GetValues<KdsQueue>().Select(queue =>
        {
            var open = waiting.FirstOrDefault(w => w.Queue == queue);
            var done = prepared.Where(p => p.Queue == queue).Select(p => (p.ReadyAtUtc!.Value - p.CreatedAtUtc).TotalMinutes).ToList();
            return new QueueStatusDto(
                queue.ToString(), open?.Count ?? 0, open == null ? 0 : Math.Max(0, (int)(now - open.Oldest).TotalMinutes),
                done.Count == 0 ? null : (int)Math.Round(done.Average()));
        }).ToList();

        return new DashboardDto(
            now, sessions.Count, sessions.Count(s => s == DiningSessionStatus.BillRequested), tables, queues, outOfStock,
            await BuildSalesAsync(branch, today, today, ct));
    }

    public async Task<IReadOnlyList<BranchSalesDto>> CompareBranchesAsync(
        TenantId tenantId, DateOnly from, DateOnly to, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        ValidateRange(from, to);
        if (actor.Scope.BranchId.HasValue || !permissions.IsPermitted(actor, Permissions.ReportsTenantMultiBranch))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'reports.tenant.multi_branch'.");
        }

        var result = new List<BranchSalesDto>();
        foreach (var branch in await db.Branches.AsNoTracking().Where(b => b.TenantId == tenantId).OrderBy(b => b.Name).ToListAsync(ct))
        {
            // Her şubenin günü kendi saat dilimine göre başlar ve biter.
            var bills = await LoadBillsAsync(branch, Period(branch, from, to), ct);
            var total = bills.Sum(b => b.TotalMinorUnits);
            result.Add(new BranchSalesDto(branch.Id.Value, branch.Name, branch.Currency.Code, bills.Count, total, Average(total, bills.Count)));
        }

        return result;
    }

    private async Task<SalesReportDto> BuildSalesAsync(Branch branch, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(branch.Timezone.Id);
        var period = Period(branch, from, to);
        var bills = await LoadBillsAsync(branch, period, ct);
        var otherCurrency = await FinalizedBills(branch, period).CountAsync(b => b.Currency != branch.Currency, ct);

        var payments = await db.BillPayments.AsNoTracking()
            .Where(p => p.TenantId == branch.TenantId && p.BranchId == branch.Id && p.CreatedAtUtc >= period.Start && p.CreatedAtUtc < period.End)
            .ToListAsync(ct);
        var refunds = await (
            from refund in db.BillRefunds.AsNoTracking()
            join payment in db.BillPayments.AsNoTracking() on refund.PaymentId equals payment.Id
            where refund.TenantId == branch.TenantId && refund.BranchId == branch.Id && refund.CreatedAtUtc >= period.Start && refund.CreatedAtUtc < period.End
            select new { refund.AmountMinorUnits, refund.TipMinorUnits, Method = payment.IsOnline ? PaymentMethod.Online : payment.RecordedMethod }).ToListAsync(ct);

        var items = await (
            from bill in FinalizedBills(branch, period).Where(b => b.Currency == branch.Currency)
            join order in db.Orders.AsNoTracking() on bill.DiningSessionId equals order.DiningSessionId
            from item in order.Items
            where order.TenantId == branch.TenantId && item.Status != OrderItemStatus.Cancelled
            group item by item.ItemName into g
            select new { Name = g.Key, Quantity = g.Sum(i => i.Quantity), Amount = g.Sum(i => i.LineTotalMinorUnits) })
            .OrderByDescending(i => i.Quantity).ThenByDescending(i => i.Amount).ThenBy(i => i.Name)
            .Take(TopItemCount).ToListAsync(ct);

        var local = bills.Select(b => (Bill: b, Time: TimeZoneInfo.ConvertTime(b.FinalizedAtUtc!.Value, zone).DateTime)).ToList();
        var byDay = local.ToLookup(b => DateOnly.FromDateTime(b.Time), b => b.Bill.TotalMinorUnits);
        var byHour = local.ToLookup(b => b.Time.Hour, b => b.Bill.TotalMinorUnits);
        var total = bills.Sum(b => b.TotalMinorUnits);

        return new SalesReportDto(
            branch.Currency.Code, from, to, bills.Count,
            bills.Sum(b => b.GrossMinorUnits), bills.Sum(b => b.DiscountMinorUnits), bills.Sum(b => b.NetMinorUnits),
            bills.Sum(b => b.TaxMinorUnits), bills.Sum(b => b.ServiceChargeMinorUnits), total, Average(total, bills.Count),
            bills.SelectMany(b => b.TaxBreakdown).GroupBy(t => t.TaxRateBasisPoints).OrderBy(g => g.Key)
                .Select(g => new BillTaxLine(g.Key, g.Sum(t => t.NetMinorUnits), g.Sum(t => t.TaxMinorUnits))).ToList(),
            Enum.GetValues<PaymentMethod>().Select(method =>
            {
                var own = payments.Where(p => p.Method == method).ToList();
                var back = refunds.Where(r => r.Method == method).ToList();
                return new PaymentMethodTotals(
                    method.ToString(), own.Count, own.Sum(p => p.AmountMinorUnits), own.Sum(p => p.TipMinorUnits),
                    back.Sum(r => r.AmountMinorUnits), back.Sum(r => r.TipMinorUnits));
            }).ToList(),
            Enumerable.Range(0, to.DayNumber - from.DayNumber + 1).Select(from.AddDays)
                .Select(d => new DailySalesDto(d, byDay[d].Count(), byDay[d].Sum())).ToList(),
            Enumerable.Range(0, 24).Select(h => new HourlySalesDto(h, byHour[h].Count(), byHour[h].Sum())).ToList(),
            items.Select(i => new ItemSalesDto(i.Name, i.Quantity, i.Amount)).ToList(),
            otherCurrency);
    }

    /// <summary>Tahsilat gerektirmeyen (bütün ürünleri iptal) hesaplar satış sayılmaz.</summary>
    private IQueryable<Bill> FinalizedBills(Branch branch, (DateTimeOffset Start, DateTimeOffset End) period) =>
        db.Bills.AsNoTracking().Where(b =>
            b.TenantId == branch.TenantId && b.BranchId == branch.Id && b.Status != BillStatus.Voided &&
            b.FinalizedAtUtc >= period.Start && b.FinalizedAtUtc < period.End);

    private Task<List<Bill>> LoadBillsAsync(Branch branch, (DateTimeOffset Start, DateTimeOffset End) period, CancellationToken ct) =>
        FinalizedBills(branch, period).Where(b => b.Currency == branch.Currency).ToListAsync(ct);

    private async Task<Branch> EnsureBranchAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        if (!permissions.IsPermitted(actor, Permissions.ReportsBranchRevenue))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'reports.branch.revenue'.");
        }

        return await db.Branches.AsNoTracking().FirstOrDefaultAsync(b => b.TenantId == tenantId && b.Id == branchId, ct)
            ?? throw new ResourceNotFoundException("Branch not found.");
    }

    private static void ValidateRange(DateOnly from, DateOnly to)
    {
        if (to < from) throw new DomainException("The end date cannot be before the start date.");
        if (to.DayNumber - from.DayNumber >= MaxRangeDays) throw new DomainException($"A report can cover at most {MaxRangeDays} days.");
    }

    private static (DateTimeOffset Start, DateTimeOffset End) Period(Branch branch, DateOnly from, DateOnly to)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(branch.Timezone.Id);
        return (StartOfDay(from, zone), StartOfDay(to.AddDays(1), zone));
    }

    private static DateTimeOffset StartOfDay(DateOnly date, TimeZoneInfo zone)
    {
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        // Bazı ülkelerde yaz saati gece yarısı başlar ve 00:00 hiç yaşanmaz; gün ilk geçerli saatte başlar.
        while (zone.IsInvalidTime(local)) local = local.AddMinutes(30);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }

    private static long Average(long total, int count) => count == 0 ? 0 : (total + count / 2) / count;
}
