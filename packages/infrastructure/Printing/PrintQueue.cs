using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Auth;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>
/// Sipariş akışlarının yazdırma işlerini kendi veritabanı işlemine eklemesi için ortak adımlar. Yazıcıya hiç
/// bağlanılmaz; bu yüzden yazıcı veya köprü arızası siparişi etkilemez. SaveChanges çağırana aittir.
/// </summary>
internal static class PrintQueue
{
    public const string UnassignedStationName = "MUTFAK";

    public static async Task EnqueueOrderAsync(RestaurantOrderDbContext db, Order order, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var printers = await ActivePrintersAsync(db, order.TenantId, order.BranchId, ct);
        if (printers.Count == 0) return;
        db.PrintJobs.AddRange(await BuildOrderJobsAsync(db, order, printers, $"order-{order.Id.Value:N}", null, nowUtc, ct));
    }

    /// <summary>Mutfak ekranı olmayan şubede hazırlığın durması için iptal fişi basar.</summary>
    public static async Task EnqueueCancellationAsync(RestaurantOrderDbContext db, Order order, OrderItem item, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var printers = (await ActivePrintersAsync(db, order.TenantId, order.BranchId, ct)).Where(p => p.HandlesStation(item.PreparationStationId)).ToList();
        if (printers.Count == 0) return;

        var context = await LoadContextAsync(db, order, nowUtc, ct);
        var station = context.StationName(item.PreparationStationId);
        var document = PrintDocument.ForCancellation(context.BranchName, station, context.TableNumber, order.RoundNumber, context.LocalTime, item, context.WaiterName);
        db.PrintJobs.AddRange(printers.Select(p => PrintJob.Create(
            p, PrintJobKind.Cancellation, item.Id.Value, $"İptal · Masa {context.TableNumber} · {station}", document,
            $"cancel-{item.Id.Value:N}-{p.Id:N}", nowUtc)));
    }

    /// <summary>Siparişi istasyonlara göre yazıcılara böler. Her istasyon fişi, onu basan her yazıcıda ayrı iştir.</summary>
    public static async Task<List<PrintJob>> BuildOrderJobsAsync(
        RestaurantOrderDbContext db, Order order, IReadOnlyCollection<Printer> printers, string keyPrefix, Guid? requestedBy, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var context = await LoadContextAsync(db, order, requestedBy.HasValue ? order.CreatedAtUtc : nowUtc, ct);
        var jobs = new List<PrintJob>();
        foreach (var group in order.Items.Where(i => i.Status != OrderItemStatus.Cancelled).GroupBy(i => i.PreparationStationId))
        {
            var station = context.StationName(group.Key);
            var document = PrintDocument.ForStation(context.BranchName, station, context.TableNumber, order.RoundNumber, context.LocalTime, group, context.WaiterName);
            if (requestedBy.HasValue) document = document.AsReprint();
            jobs.AddRange(printers.Where(p => p.HandlesStation(group.Key)).Select(p => PrintJob.Create(
                p, PrintJobKind.StationTicket, order.Id.Value, $"Masa {context.TableNumber} · {station} · Tur {order.RoundNumber}", document,
                $"{keyPrefix}-{group.Key ?? Guid.Empty:N}-{p.Id:N}", nowUtc, requestedBy)));
        }

        return jobs;
    }

    public static Task<List<Printer>> ActivePrintersAsync(RestaurantOrderDbContext db, TenantId tenantId, BranchId branchId, CancellationToken ct) =>
        db.Printers.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.BranchId == branchId && p.IsActive)
            .OrderBy(p => p.Name)
            .ToListAsync(ct);

    public static DateTime ToLocalTime(Branch branch, DateTimeOffset utc) =>
        TimeZoneInfo.ConvertTime(utc, TimeZoneInfo.FindSystemTimeZoneById(branch.Timezone.Id)).DateTime;

    /// <summary>Personelin ilgisini gerektiren işi salon ekranlarına bildirir.</summary>
    public static void EnqueueProblemEvent(IOperationalOutboxWriter outbox, PrintJob job, DateTimeOffset nowUtc) =>
        outbox.EnqueueEvent(
            tenantId: job.TenantId.Value,
            branchId: job.BranchId.Value,
            aggregateId: job.Id.ToString(),
            eventType: RealtimeEventTypes.PrintJobFailed,
            data: new PrintJobFailedEventData(job.Id, job.Title, job.Status.ToString(), nowUtc),
            idempotencyKey: $"print-{job.Id}-{job.Status}-{job.LeaseId}",
            occurredAtUtc: nowUtc);

    private static async Task<OrderPrintContext> LoadContextAsync(RestaurantOrderDbContext db, Order order, DateTimeOffset printedAtUtc, CancellationToken ct)
    {
        var branch = await db.Branches.AsNoTracking().FirstAsync(b => b.TenantId == order.TenantId && b.Id == order.BranchId, ct);
        var table = await db.RestaurantTables.AsNoTracking()
            .Where(t => t.TenantId == order.TenantId && t.BranchId == order.BranchId && t.Id == order.TableId)
            .Select(t => t.TableNumber)
            .FirstAsync(ct);
        var stations = await db.PreparationStations.AsNoTracking()
            .Where(s => s.TenantId == order.TenantId && s.BranchId == order.BranchId)
            .ToListAsync(ct);
        var waiterId = await db.DiningSessions.AsNoTracking()
            .Where(s => s.TenantId == order.TenantId && s.Id == order.DiningSessionId).Select(s => s.AssignedWaiterId).FirstOrDefaultAsync(ct);
        var waiterNames = await StaffNames.LoadAsync(db, order.TenantId, order.BranchId, [waiterId], ct);
        return new OrderPrintContext(branch.Name, table, ToLocalTime(branch, printedAtUtc), stations.ToDictionary(s => s.Id.Value, s => s.DisplayName),
            waiterId is { } id ? waiterNames.GetValueOrDefault(id) : null);
    }

    private sealed record OrderPrintContext(string BranchName, string TableNumber, DateTime LocalTime, Dictionary<Guid, string> Stations, string? WaiterName)
    {
        public string StationName(Guid? stationId) =>
            stationId.HasValue && Stations.TryGetValue(stationId.Value, out var name) ? name : UnassignedStationName;
    }
}
