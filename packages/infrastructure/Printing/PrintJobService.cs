using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Printing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Billing;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>Salon personelinin yazdırma işlemleri: durum, sorunlu işler, yeniden baskı ve hesap dökümü.</summary>
public sealed class PrintJobService(RestaurantOrderDbContext db, IPermissionRegistry permissions, IBillingService billing) : IPrintJobService
{
    private const int ListLimit = 50;
    private static readonly TimeSpan ProblemWindow = TimeSpan.FromHours(24);

    public async Task<PrintingStatusDto> GetStatusAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        var now = DateTimeOffset.UtcNow;
        var waitingSince = now - TimeSpan.FromMinutes(1);
        var isConfigured = await db.Printers.AnyAsync(p => p.TenantId == tenantId && p.BranchId == branchId && p.IsActive, ct);
        var bridges = await db.PrintBridges.AsNoTracking().Where(b => b.TenantId == tenantId && b.BranchId == branchId && b.RevokedAtUtc == null).ToListAsync(ct);
        var problems = await Problems(tenantId, branchId, now).CountAsync(ct);
        var waiting = await db.PrintJobs.CountAsync(j => j.TenantId == tenantId && j.BranchId == branchId && j.CreatedAtUtc < waitingSince &&
            (j.Status == PrintJobStatus.Pending || j.Status == PrintJobStatus.Retrying || j.Status == PrintJobStatus.Sending), ct);
        return new PrintingStatusDto(isConfigured, bridges.Any(b => b.IsOnline(now)), problems, waiting);
    }

    public async Task<IReadOnlyList<PrintJobDto>> ListJobsAsync(
        TenantId tenantId, BranchId branchId, bool problemsOnly, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        var query = problemsOnly
            ? Problems(tenantId, branchId, DateTimeOffset.UtcNow)
            : db.PrintJobs.Where(j => j.TenantId == tenantId && j.BranchId == branchId);
        var jobs = await query.AsNoTracking().OrderByDescending(j => j.CreatedAtUtc).ThenBy(j => j.Id).Take(ListLimit).ToListAsync(ct);
        return await MapAsync(tenantId, branchId, jobs, ct);
    }

    public Task<PrintJobDto> ReprintJobAsync(
        TenantId tenantId, BranchId branchId, Guid jobId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        var key = BillingAccess.RequireKey(idempotencyKey);
        return InTransactionAsync(tenantId, async () =>
        {
            var job = await FindJobAsync(tenantId, branchId, jobId, ct);
            var created = await AddOnceAsync(tenantId, key, job.SourceId, async () =>
            {
                // Yazıcı bu arada kapatıldıysa yedeği kullanılır; kapalı yazıcıya iş gönderilmez.
                var printers = await PrintQueue.ActivePrintersAsync(db, tenantId, branchId, ct);
                var backupId = await db.Printers.Where(p => p.TenantId == tenantId && p.Id == job.PrinterId).Select(p => p.BackupPrinterId).FirstOrDefaultAsync(ct);
                var printer = printers.FirstOrDefault(p => p.Id == job.PrinterId) ?? printers.FirstOrDefault(p => p.Id == backupId)
                    ?? throw new DomainException("The printer of this job is no longer active. Choose an active printer in the printer settings.");
                var document = job.ReprintOfJobId.HasValue ? job.Document : job.Document.AsReprint();
                return [PrintJob.Create(printer, job.Kind, job.SourceId, job.Title, document, $"u-{key}", DateTimeOffset.UtcNow, actor.SubjectId, job.Id)];
            }, ct);
            if (job.NeedsAttention) job.Resolve(DateTimeOffset.UtcNow);
            await SaveAsync(ct);
            return (await MapAsync(tenantId, branchId, created, ct))[0];
        }, ct);
    }

    public Task<PrintJobDto> ResolveJobAsync(TenantId tenantId, BranchId branchId, Guid jobId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        return InTransactionAsync(tenantId, async () =>
        {
            var job = await FindJobAsync(tenantId, branchId, jobId, ct);
            job.Resolve(DateTimeOffset.UtcNow);
            await SaveAsync(ct);
            return (await MapAsync(tenantId, branchId, [job], ct))[0];
        }, ct);
    }

    public Task<IReadOnlyList<PrintJobDto>> ReprintOrderAsync(
        TenantId tenantId, BranchId branchId, OrderId orderId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        var key = BillingAccess.RequireKey(idempotencyKey);
        return InTransactionAsync(tenantId, async () =>
        {
            var order = await db.Orders.AsNoTracking().Include(o => o.Items).ThenInclude(i => i.Modifiers)
                .FirstOrDefaultAsync(o => o.TenantId == tenantId && o.BranchId == branchId && o.Id == orderId, ct)
                ?? throw new ResourceNotFoundException("Order not found.");
            var jobs = await AddOnceAsync(tenantId, key, order.Id.Value, async () =>
            {
                var printers = await PrintQueue.ActivePrintersAsync(db, tenantId, branchId, ct);
                var built = await PrintQueue.BuildOrderJobsAsync(db, order, printers, $"u-{key}", actor.SubjectId, DateTimeOffset.UtcNow, ct);
                return built.Count > 0 ? built : throw new DomainException("No active printer is assigned to the stations of this order.");
            }, ct);
            await SaveAsync(ct);
            return await MapAsync(tenantId, branchId, jobs, ct);
        }, ct);
    }

    public Task<IReadOnlyList<PrintJobDto>> PrintBillAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        EnsureAccess(actor, branchId);
        var key = BillingAccess.RequireKey(idempotencyKey);
        return InTransactionAsync(tenantId, async () =>
        {
            var bill = await billing.GetBillAsync(tenantId, branchId, sessionId, actor, ct);
            if (bill.Lines.Count == 0) throw new DomainException("The session has no items to print.");
            var jobs = await AddOnceAsync(tenantId, key, sessionId.Value, async () =>
            {
                var printers = (await PrintQueue.ActivePrintersAsync(db, tenantId, branchId, ct)).Where(p => p.PrintsBills).ToList();
                if (printers.Count == 0) throw new DomainException("No active printer is configured for bills.");
                var now = DateTimeOffset.UtcNow;
                var branch = await db.Branches.AsNoTracking().FirstAsync(b => b.TenantId == tenantId && b.Id == branchId, ct);
                var document = BillPrintDocument.Build(branch.Name, PrintQueue.ToLocalTime(branch, now), bill);
                return printers.Select(p => PrintJob.Create(
                    p, PrintJobKind.Bill, sessionId.Value, $"Hesap · Masa {bill.TableNumber}", document, $"u-{key}-{p.Id:N}", now, actor.SubjectId)).ToList();
            }, ct);
            await SaveAsync(ct);
            return await MapAsync(tenantId, branchId, jobs, ct);
        }, ct);
    }

    internal static PrintJobDto Map(PrintJob job, IReadOnlyDictionary<Guid, string> printerNames) => new(
        job.Id, job.Kind.ToString(), job.Title, job.Status.ToString(), printerNames.GetValueOrDefault(job.PrinterId, "?"),
        job.FailedOverFromPrinterId is { } from ? printerNames.GetValueOrDefault(from, "?") : null,
        job.AttemptCount, job.LastError, job.NeedsAttention, job.RequestedByUserId.HasValue && job.Kind == PrintJobKind.StationTicket || job.ReprintOfJobId.HasValue,
        job.CreatedAtUtc, job.CompletedAtUtc);

    private IQueryable<PrintJob> Problems(TenantId tenantId, BranchId branchId, DateTimeOffset nowUtc)
    {
        var since = nowUtc - ProblemWindow;
        return db.PrintJobs.Where(j => j.TenantId == tenantId && j.BranchId == branchId && j.ResolvedAtUtc == null && j.CreatedAtUtc > since &&
            (j.Status == PrintJobStatus.Failed || j.Status == PrintJobStatus.Uncertain));
    }

    private async Task<PrintJob> FindJobAsync(TenantId tenantId, BranchId branchId, Guid jobId, CancellationToken ct) =>
        await db.PrintJobs.FirstOrDefaultAsync(j => j.TenantId == tenantId && j.BranchId == branchId && j.Id == jobId, ct)
        ?? throw new ResourceNotFoundException("Print job not found.");

    /// <summary>Aynı anahtarla gelen isteği bir kez işler; tekrarında önceki işleri döndürür.</summary>
    private async Task<List<PrintJob>> AddOnceAsync(TenantId tenantId, string key, Guid sourceId, Func<Task<List<PrintJob>>> create, CancellationToken ct)
    {
        var prefix = $"u-{key}";
        var existing = await db.PrintJobs.AsNoTracking()
            .Where(j => j.TenantId == tenantId && j.SourceId == sourceId && (j.IdempotencyKey == prefix || j.IdempotencyKey.StartsWith(prefix + "-")))
            .ToListAsync(ct);
        if (existing.Count > 0) return existing;

        var jobs = await create();
        db.PrintJobs.AddRange(jobs);
        return jobs;
    }

    private async Task SaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConcurrencyConflictException("The print job was changed by another process.");
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "ix_print_jobs_tenant_idempotency_key" })
        {
            throw new IdempotencyConflictException("The Idempotency-Key is already used by another print request.");
        }
    }

    private async Task<IReadOnlyList<PrintJobDto>> MapAsync(TenantId tenantId, BranchId branchId, IReadOnlyCollection<PrintJob> jobs, CancellationToken ct)
    {
        var names = await db.Printers.AsNoTracking().Where(p => p.TenantId == tenantId && p.BranchId == branchId).ToDictionaryAsync(p => p.Id, p => p.Name, ct);
        return jobs.Select(j => Map(j, names)).ToList();
    }

    private void EnsureAccess(AuthenticatedPrincipal actor, BranchId branchId)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        if (!permissions.IsPermitted(actor, Permissions.FloorSessionsManage))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'floor.sessions.manage'.");
        }
    }

    private async Task<T> InTransactionAsync<T>(TenantId tenantId, Func<Task<T>> action, CancellationToken ct)
    {
        var localTx = db.Database.CurrentTransaction == null ? await db.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct) : null;
        try
        {
            var result = await action();
            if (localTx != null) await localTx.CommitAsync(ct);
            return result;
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }
}
