using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Application.Printing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Billing;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>
/// Köprünün iş alma ve sonuç bildirme işlemleri. İşletme, anahtarın içinden okunur; anahtar ancak o işletmenin
/// satır düzeyi güvenliği altında bulunan kayıtla doğrulanınca geçerli sayılır.
/// </summary>
public sealed class PrintBridgeGateway(RestaurantOrderDbContext db, IOperationalOutboxWriter outbox) : IPrintBridgeGateway
{
    private const int MaxJobsPerClaim = 5;

    public Task<IReadOnlyList<ClaimedPrintJobDto>?> ClaimAsync(string? token, CancellationToken ct = default) =>
        WithBridgeAsync<IReadOnlyList<ClaimedPrintJobDto>?>(token, null, async bridge =>
        {
            var now = DateTimeOffset.UtcNow;
            bridge.RecordSeen(now);

            // SKIP LOCKED: aynı şubede iki köprü çalışsa bile bir iş yalnızca birine verilir.
            var candidates = await db.PrintJobs.FromSqlInterpolated($"""
                SELECT * FROM tenancy.print_jobs
                WHERE tenant_id = {bridge.TenantId.Value} AND branch_id = {bridge.BranchId.Value}
                  AND ((status IN (1, 3) AND next_attempt_at_utc <= {now}) OR (status = 2 AND lease_expires_at_utc <= {now}))
                ORDER BY created_at_utc, id
                LIMIT 50
                FOR UPDATE SKIP LOCKED
                """).ToListAsync(ct);

            foreach (var job in candidates.Where(j => j.ExpireIfOverdue(now))) PrintQueue.EnqueueProblemEvent(outbox, job, now);

            var printers = await db.Printers.AsNoTracking()
                .Where(p => p.TenantId == bridge.TenantId && p.BranchId == bridge.BranchId).ToDictionaryAsync(p => p.Id, ct);
            var claimed = new List<ClaimedPrintJobDto>();
            foreach (var job in candidates.Where(j => j.Status is PrintJobStatus.Pending or PrintJobStatus.Retrying)
                         .OrderBy(j => j.CreatedAtUtc).ThenBy(j => j.Id).Take(MaxJobsPerClaim))
            {
                var printer = printers[job.PrinterId];
                job.Claim(now);
                claimed.Add(new ClaimedPrintJobDto(
                    job.Id, job.LeaseId!.Value, printer.Id, printer.Host, printer.Port,
                    EscPosRenderer.Render(job.Document, printer.Columns, printer.CodePage), (int)PrintJob.LeaseDuration.TotalSeconds));
            }

            return claimed;
        }, ct);

    public Task<bool> ReportAsync(string? token, Guid jobId, PrintResultRequest request, CancellationToken ct = default)
    {
        var outcome = BillingAccess.ParseName<PrintOutcome>(request.Outcome, nameof(request.Outcome));
        return WithBridgeAsync(token, false, async bridge =>
        {
            var now = DateTimeOffset.UtcNow;
            var job = await db.PrintJobs.FromSqlInterpolated($"""
                SELECT * FROM tenancy.print_jobs
                WHERE tenant_id = {bridge.TenantId.Value} AND branch_id = {bridge.BranchId.Value} AND id = {jobId}
                FOR UPDATE
                """).FirstOrDefaultAsync(ct) ?? throw new ResourceNotFoundException("Print job not found.");
            if (job.LeaseId != request.LeaseId) throw new ConcurrencyConflictException("The print job lease is no longer held by this bridge.");

            var backupId = await db.Printers.Where(p => p.TenantId == bridge.TenantId && p.Id == job.PrinterId).Select(p => p.BackupPrinterId).FirstOrDefaultAsync(ct);
            var isBackupActive = backupId.HasValue &&
                await db.Printers.AnyAsync(p => p.TenantId == bridge.TenantId && p.BranchId == bridge.BranchId && p.Id == backupId && p.IsActive, ct);
            var error = request.Error is null ? null : new string(request.Error.Where(c => !char.IsControl(c)).ToArray());
            if (job.Report(request.LeaseId, outcome, error, isBackupActive ? backupId : null, now)) PrintQueue.EnqueueProblemEvent(outbox, job, now);
            return true;
        }, ct);
    }

    private async Task<T> WithBridgeAsync<T>(string? token, T unauthorized, Func<PrintBridge, Task<T>> action, CancellationToken ct)
    {
        if (!PrintBridge.TryParseToken(token, out var tenantId, out var bridgeId, out var secret)) return unauthorized;

        await using var tx = await db.BeginTenantTransactionAsync(tenantId, cancellationToken: ct);
        var tenant = new TenantId(tenantId);
        var bridge = await db.PrintBridges.FirstOrDefaultAsync(b => b.TenantId == tenant && b.Id == bridgeId, ct);
        if (bridge == null || !bridge.Authenticate(secret)) return unauthorized;

        var result = await action(bridge);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return result;
    }
}
