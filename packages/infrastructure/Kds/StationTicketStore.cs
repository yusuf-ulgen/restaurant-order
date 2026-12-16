using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Kds;

/// <summary>
/// Sipariş akışlarının istasyon fişlerini aynı veritabanı işleminde güncel tutması için ortak adımlar.
/// </summary>
internal static class StationTicketStore
{
    /// <summary>Yeni siparişi istasyonlara böler; KDS fişlerini ve yazdırma işlerini bağlama ekler (SaveChanges çağırana aittir).</summary>
    public static async Task RouteNewOrderAsync(
        RestaurantOrderDbContext db, Order order, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var stationIds = order.Items
            .Where(i => i.PreparationStationId.HasValue)
            .Select(i => new PreparationStationId(i.PreparationStationId!.Value))
            .Distinct()
            .ToList();

        var stationTypes = stationIds.Count == 0
            ? []
            : await db.PreparationStations.AsNoTracking()
                .Where(s => s.TenantId == order.TenantId && s.BranchId == order.BranchId && stationIds.Contains(s.Id))
                .ToDictionaryAsync(s => s.Id.Value, s => s.StationType, ct);

        db.StationTickets.AddRange(StationTicket.RouteOrder(order, stationTypes, nowUtc));
        await RestaurantOrder.Infrastructure.Printing.PrintQueue.EnqueueOrderAsync(db, order, nowUtc, ct);
    }

    /// <summary>KDS dışındaki bir kalem değişikliğini (iptal, servis) siparişin fişlerine yansıtır.</summary>
    public static async Task ApplyItemChangeAsync(
        RestaurantOrderDbContext db, Order order, OrderItem changedItem, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var tickets = await db.StationTickets
            .Where(t => t.TenantId == order.TenantId && t.OrderId == order.Id)
            .ToListAsync(ct);

        foreach (var ticket in tickets)
        {
            ticket.ApplyItemChanges(order, [changedItem], nowUtc);
        }
    }

    /// <summary>
    /// Sipariş satırını kilitler. Aynı siparişteki mutfak, bar ve servis geçişleri sıraya girer;
    /// kilitten sonra okunan durum güncel olduğundan birbirlerini geçersiz kılmazlar.
    /// </summary>
    public static async Task LockOrderAsync(
        RestaurantOrderDbContext db, TenantId tenantId, OrderId orderId, CancellationToken ct)
    {
        if (!db.Database.IsNpgsql())
        {
            return;
        }

        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM tenancy.orders WHERE tenant_id = {tenantId.Value} AND id = {orderId.Value} FOR UPDATE", ct);
    }

    public static void EnqueueItemStatusChanged(
        IOperationalOutboxWriter outbox, Order order, OrderItem item, DateTimeOffset nowUtc) =>
        outbox.EnqueueEvent(
            tenantId: order.TenantId.Value,
            branchId: order.BranchId.Value,
            aggregateId: order.Id.Value.ToString(),
            eventType: RealtimeEventTypes.OrderItemStatusChanged,
            data: new OrderItemStatusChangedEventData(
                OrderId: order.Id.Value,
                DiningSessionId: order.DiningSessionId.Value,
                ItemId: item.Id.Value,
                NewStatus: item.Status.ToString(),
                ChangedAtUtc: nowUtc),
            idempotencyKey: $"item-{item.Id.Value}-{item.Status}-{order.ConcurrencyToken}",
            occurredAtUtc: nowUtc);
}
