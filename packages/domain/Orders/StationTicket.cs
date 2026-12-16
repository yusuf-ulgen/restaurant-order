using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Orders;

/// <summary>
/// Bir siparişin tek hazırlık istasyonuna düşen alt kümesi (KDS fişi).
/// </summary>
/// <remarks>
/// Kalem durumunun tek kaynağı <see cref="OrderItem.Status"/> değeridir; fiş durumu ondan türetilir.
/// Masa ve oturum bilgisi fişte tutulmaz, siparişten okunur; böylece taşıma ve birleştirme fişi bayatlatmaz.
/// Fişin kendi eşzamanlılık belirteci yalnızca kendi kalemleri değişince yenilenir: mutfak ve bar aynı
/// siparişte çalışırken birbirini çakışmaya düşürmez.
/// </remarks>
public sealed class StationTicket
{
    public StationTicketId Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public OrderId OrderId { get; private set; }
    public PreparationStationId? PreparationStationId { get; private set; }
    public KdsQueue Queue { get; private set; }
    public StationTicketStatus Status { get; private set; }
    public int RecallCount { get; private set; }
    public Guid ConcurrencyToken { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset? AcknowledgedAtUtc { get; private set; }
    public DateTimeOffset? ReadyAtUtc { get; private set; }
    public DateTimeOffset? CompletedAtUtc { get; private set; }
    public DateTimeOffset? LastRecalledAtUtc { get; private set; }
    public DateTimeOffset? UpdatedAtUtc { get; private set; }

    private StationTicket()
    {
    }

    /// <summary>
    /// Gönderilmiş siparişi istasyon başına bir fişe böler. Her kalem tam olarak bir fişe aittir.
    /// </summary>
    public static IReadOnlyList<StationTicket> RouteOrder(
        Order order,
        IReadOnlyDictionary<Guid, PreparationStationType> stationTypes,
        DateTimeOffset nowUtc)
    {
        ArgumentNullException.ThrowIfNull(order);
        ArgumentNullException.ThrowIfNull(stationTypes);

        if (order.Status != OrderStatus.Submitted)
        {
            throw new DomainException($"Only Submitted orders can be routed to stations. Current status: '{order.Status}'.");
        }

        return order.Items
            .Select(i => i.PreparationStationId)
            .Distinct()
            .Select(stationId => new StationTicket
            {
                Id = StationTicketId.New(),
                TenantId = order.TenantId,
                BranchId = order.BranchId,
                OrderId = order.Id,
                PreparationStationId = stationId.HasValue ? new PreparationStationId(stationId.Value) : null,
                Queue = KdsQueueRouting.FromStationType(
                    stationId.HasValue && stationTypes.TryGetValue(stationId.Value, out var type) ? type : null),
                Status = StationTicketStatus.Queued,
                ConcurrencyToken = Guid.NewGuid(),
                CreatedAtUtc = nowUtc
            })
            .ToList();
    }

    public bool Owns(OrderItem item) => item.PreparationStationId == PreparationStationId?.Value;

    /// <summary>Fişi teslim alır ve bekleyen kalemleri hazırlığa geçirir.</summary>
    public IReadOnlyList<OrderItem> Acknowledge(Order order, DateTimeOffset nowUtc)
    {
        EnsureSameOrder(order);
        if (Status != StationTicketStatus.Queued)
        {
            throw new DomainException($"Cannot acknowledge a ticket in status '{Status}'. Only Queued tickets can be acknowledged.");
        }

        var changed = order.Items.Where(i => Owns(i) && i.Status == OrderItemStatus.Submitted).ToList();
        foreach (var item in changed)
        {
            order.StartItemPreparation(item.Id, nowUtc);
        }

        ApplyItemChanges(order, changed, nowUtc);
        return changed;
    }

    /// <summary>Hazırlıktaki tek kalemi veya (kalem verilmezse) kalan tüm kalemleri hazır işaretler.</summary>
    public IReadOnlyList<OrderItem> MarkReady(Order order, OrderItemId? itemId, DateTimeOffset nowUtc)
    {
        EnsureSameOrder(order);
        var changed = SelectItems(order, itemId, OrderItemStatus.InPreparation, "marked ready");
        foreach (var item in changed)
        {
            order.MarkItemReady(item.Id, nowUtc);
        }

        ApplyItemChanges(order, changed, nowUtc);
        return changed;
    }

    /// <summary>
    /// Hazır işaretlenmiş kalemleri hazırlığa geri alır. Servis edilmiş kalemler masadadır ve geri çağrılmaz.
    /// </summary>
    public IReadOnlyList<OrderItem> Recall(Order order, OrderItemId? itemId, DateTimeOffset nowUtc)
    {
        EnsureSameOrder(order);
        var changed = SelectItems(order, itemId, OrderItemStatus.Ready, "recalled");
        foreach (var item in changed)
        {
            order.RecallItemToPreparation(item.Id, nowUtc);
        }

        RecallCount++;
        LastRecalledAtUtc = nowUtc;
        ApplyItemChanges(order, changed, nowUtc);
        return changed;
    }

    /// <summary>
    /// Sipariş kalemlerindeki değişikliği fişe yansıtır. Değişen kalemlerin hiçbiri bu fişe ait değilse
    /// fiş ve eşzamanlılık belirteci olduğu gibi kalır.
    /// </summary>
    public void ApplyItemChanges(Order order, IReadOnlyCollection<OrderItem> changedItems, DateTimeOffset nowUtc)
    {
        EnsureSameOrder(order);
        if (!changedItems.Any(Owns))
        {
            return;
        }

        Status = DeriveStatus(order.Items.Where(Owns));
        if (Status is StationTicketStatus.Acknowledged or StationTicketStatus.Ready or StationTicketStatus.Completed)
        {
            AcknowledgedAtUtc ??= nowUtc;
        }

        ReadyAtUtc = Status is StationTicketStatus.Ready or StationTicketStatus.Completed ? ReadyAtUtc ?? nowUtc : null;
        CompletedAtUtc = Status == StationTicketStatus.Completed ? CompletedAtUtc ?? nowUtc : null;
        UpdatedAtUtc = nowUtc;
        ConcurrencyToken = Guid.NewGuid();
    }

    public static StationTicketStatus DeriveStatus(IEnumerable<OrderItem> ticketItems)
    {
        var active = ticketItems.Where(i => i.Status != OrderItemStatus.Cancelled).Select(i => i.Status).ToList();
        if (active.Count == 0)
        {
            return StationTicketStatus.Cancelled;
        }

        if (active.All(s => s == OrderItemStatus.Served))
        {
            return StationTicketStatus.Completed;
        }

        if (active.All(s => s is OrderItemStatus.Ready or OrderItemStatus.Served))
        {
            return StationTicketStatus.Ready;
        }

        return active.All(s => s is OrderItemStatus.Draft or OrderItemStatus.Submitted)
            ? StationTicketStatus.Queued
            : StationTicketStatus.Acknowledged;
    }

    private List<OrderItem> SelectItems(Order order, OrderItemId? itemId, OrderItemStatus required, string action)
    {
        if (itemId is { } id)
        {
            var item = order.Items.FirstOrDefault(i => i.Id == id && Owns(i))
                ?? throw new DomainException("The item does not belong to this station ticket.");
            if (item.Status != required)
            {
                throw new DomainException($"Item in status '{item.Status}' cannot be {action}.");
            }

            return [item];
        }

        var items = order.Items.Where(i => Owns(i) && i.Status == required).ToList();
        return items.Count > 0
            ? items
            : throw new DomainException($"Ticket in status '{Status}' has no items that can be {action}.");
    }

    private void EnsureSameOrder(Order order)
    {
        ArgumentNullException.ThrowIfNull(order);
        if (order.Id != OrderId)
        {
            throw new DomainException("The order does not belong to this station ticket.");
        }
    }
}
