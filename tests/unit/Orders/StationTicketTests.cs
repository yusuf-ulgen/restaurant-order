using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Catalog;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using Xunit;

namespace RestaurantOrder.UnitTests.Orders;

public class StationTicketTests
{
    private static readonly Guid KitchenStation = Guid.NewGuid();
    private static readonly Guid BarStation = Guid.NewGuid();
    private static readonly Guid BakeryStation = Guid.NewGuid();
    private static readonly Dictionary<Guid, PreparationStationType> StationTypes = new()
    {
        [KitchenStation] = PreparationStationType.Kitchen,
        [BarStation] = PreparationStationType.Bar,
        [BakeryStation] = PreparationStationType.Other
    };
    private static readonly DateTimeOffset T0 = new(2026, 12, 16, 12, 0, 0, TimeSpan.Zero);

    private static Order CreateOrder(params (string Name, Guid? Station)[] items)
    {
        var tenant = TenantId.New();
        return Order.CreateSubmitted(
            tenant, BranchId.New(), DiningSessionId.New(), RestaurantTableId.New(), 1, OrderSource.Customer, Currency.Default,
            $"key-{Guid.NewGuid():N}",
            items.Select(i => OrderItem.Create(OrderId.New(), tenant, MenuItemId.New(), null, i.Name, null, 1, 1000, 0, i.Station)).ToList());
    }

    private static (Order Order, StationTicket Kitchen, StationTicket Bar) CreateMixedOrder()
    {
        var order = CreateOrder(("Burger", KitchenStation), ("Pizza", KitchenStation), ("Kola", BarStation));
        var tickets = StationTicket.RouteOrder(order, StationTypes, T0);
        return (order, tickets.Single(t => t.Queue == KdsQueue.Kitchen), tickets.Single(t => t.Queue == KdsQueue.Bar));
    }

    private static OrderItem Item(Order order, string name) => order.Items.Single(i => i.ItemName == name);

    [Fact]
    public void RouteOrder_CreatesOneTicketPerStation_AndEveryItemBelongsToExactlyOneTicket()
    {
        var unknownStation = Guid.NewGuid();
        var order = CreateOrder(
            ("Burger", KitchenStation), ("Pizza", KitchenStation), ("Kola", BarStation),
            ("Ekmek", BakeryStation), ("Sürpriz", null), ("Eski", unknownStation));

        var tickets = StationTicket.RouteOrder(order, StationTypes, T0);

        Assert.Equal(5, tickets.Count);
        Assert.All(order.Items, item => Assert.Single(tickets, t => t.Owns(item)));
        Assert.All(tickets, t =>
        {
            Assert.Equal(StationTicketStatus.Queued, t.Status);
            Assert.Equal(T0, t.CreatedAtUtc);
            Assert.Equal(order.Id, t.OrderId);
        });
        // İstasyonsuz, bilinmeyen ve "Other" kalemler kaybolmaz; mutfak kuyruğuna düşer.
        Assert.Equal(BarStation, Assert.Single(tickets, t => t.Queue == KdsQueue.Bar).PreparationStationId?.Value);
        Assert.Equal(4, tickets.Count(t => t.Queue == KdsQueue.Kitchen));
    }

    [Fact]
    public void RouteOrder_RejectsOrdersThatAreAlreadyInPreparation()
    {
        var order = CreateOrder(("Burger", KitchenStation));
        order.StartPreparation(T0);
        Assert.Throws<DomainException>(() => StationTicket.RouteOrder(order, StationTypes, T0));
    }

    [Fact]
    public void Acknowledge_StartsOnlyOwnItems_AndLeavesOtherTicketTokenUntouched()
    {
        var (order, kitchen, bar) = CreateMixedOrder();
        var barToken = bar.ConcurrencyToken;
        var kitchenToken = kitchen.ConcurrencyToken;

        var changed = kitchen.Acknowledge(order, T0.AddMinutes(1));
        bar.ApplyItemChanges(order, changed, T0.AddMinutes(1));

        Assert.Equal(2, changed.Count);
        Assert.Equal(StationTicketStatus.Acknowledged, kitchen.Status);
        Assert.Equal(T0.AddMinutes(1), kitchen.AcknowledgedAtUtc);
        Assert.NotEqual(kitchenToken, kitchen.ConcurrencyToken);
        Assert.Equal(StationTicketStatus.Queued, bar.Status);
        Assert.Equal(barToken, bar.ConcurrencyToken);
        Assert.Equal(OrderItemStatus.Submitted, Item(order, "Kola").Status);
        Assert.Throws<DomainException>(() => kitchen.Acknowledge(order, T0));
    }

    [Fact]
    public void MarkReady_ItemByItem_CompletesTicketOnlyWhenLastItemIsReady()
    {
        var (order, kitchen, _) = CreateMixedOrder();
        Assert.Throws<DomainException>(() => kitchen.MarkReady(order, null, T0));
        kitchen.Acknowledge(order, T0);

        kitchen.MarkReady(order, Item(order, "Burger").Id, T0.AddMinutes(5));
        Assert.Equal(StationTicketStatus.Acknowledged, kitchen.Status);
        Assert.Null(kitchen.ReadyAtUtc);
        Assert.Throws<DomainException>(() => kitchen.MarkReady(order, Item(order, "Burger").Id, T0));
        Assert.Throws<DomainException>(() => kitchen.MarkReady(order, Item(order, "Kola").Id, T0));

        kitchen.MarkReady(order, null, T0.AddMinutes(8));
        Assert.Equal(StationTicketStatus.Ready, kitchen.Status);
        Assert.Equal(T0.AddMinutes(8), kitchen.ReadyAtUtc);
    }

    [Fact]
    public void Recall_ReturnsOnlyUnservedItems_AndRecordsHistory()
    {
        var (order, kitchen, _) = CreateMixedOrder();
        kitchen.Acknowledge(order, T0);
        kitchen.MarkReady(order, null, T0);
        var burger = Item(order, "Burger");
        order.MarkItemServed(burger.Id, T0);
        kitchen.ApplyItemChanges(order, [burger], T0);
        Assert.Equal(StationTicketStatus.Ready, kitchen.Status);

        var changed = kitchen.Recall(order, null, T0.AddMinutes(2));

        Assert.Equal("Pizza", Assert.Single(changed).ItemName);
        Assert.Equal(OrderItemStatus.Served, burger.Status);
        Assert.Equal(StationTicketStatus.Acknowledged, kitchen.Status);
        Assert.Equal(1, kitchen.RecallCount);
        Assert.Equal(T0.AddMinutes(2), kitchen.LastRecalledAtUtc);
        Assert.Null(kitchen.ReadyAtUtc);
        Assert.Equal(T0, kitchen.AcknowledgedAtUtc);
        Assert.Throws<DomainException>(() => kitchen.Recall(order, null, T0));
    }

    [Fact]
    public void Serving_AllItemsCompletesTicket_AndCompletedTicketCannotBeRecalled()
    {
        var order = CreateOrder(("Kola", BarStation));
        var ticket = Assert.Single(StationTicket.RouteOrder(order, StationTypes, T0));
        ticket.Acknowledge(order, T0);
        ticket.MarkReady(order, null, T0.AddMinutes(1));
        var cola = Item(order, "Kola");
        order.MarkItemServed(cola.Id, T0.AddMinutes(2));
        ticket.ApplyItemChanges(order, [cola], T0.AddMinutes(2));

        Assert.Equal(StationTicketStatus.Completed, ticket.Status);
        Assert.Equal(T0.AddMinutes(1), ticket.ReadyAtUtc);
        Assert.Equal(T0.AddMinutes(2), ticket.CompletedAtUtc);
        Assert.Throws<DomainException>(() => ticket.Recall(order, null, T0));
    }

    [Fact]
    public void Cancellation_UpdatesOwningTicket_AndCancelsItWhenNoItemRemains()
    {
        var (order, kitchen, bar) = CreateMixedOrder();
        kitchen.Acknowledge(order, T0);
        kitchen.MarkReady(order, Item(order, "Burger").Id, T0);
        var pizza = Item(order, "Pizza");
        var cola = Item(order, "Kola");
        var manager = Guid.NewGuid();

        order.VoidItemBySupervisor(pizza.Id, manager, "BranchManager", "Zayiat", T0);
        kitchen.ApplyItemChanges(order, [pizza], T0);
        // Kalan tek kalem hazır olduğundan iptal, fişi hazır duruma getirir.
        Assert.Equal(StationTicketStatus.Ready, kitchen.Status);

        order.CancelItemPrePrep(cola.Id, manager, "Waiter", "Vazgeçildi", T0);
        bar.ApplyItemChanges(order, [cola], T0);
        Assert.Equal(StationTicketStatus.Cancelled, bar.Status);
        Assert.Throws<DomainException>(() => bar.Acknowledge(order, T0));
    }

    [Fact]
    public void Transitions_RejectForeignOrder()
    {
        var (_, kitchen, _) = CreateMixedOrder();
        var foreign = CreateOrder(("Burger", KitchenStation));
        Assert.Throws<DomainException>(() => kitchen.Acknowledge(foreign, T0));
        Assert.Throws<DomainException>(() => kitchen.ApplyItemChanges(foreign, foreign.Items.ToList(), T0));
    }

    [Fact]
    public void StationTicketId_RejectsEmpty_AndComparesByValue()
    {
        Assert.Throws<DomainException>(() => new StationTicketId(Guid.Empty));
        var raw = Guid.NewGuid();
        Assert.Equal(StationTicketId.From(raw), new StationTicketId(raw));
        Assert.Equal(0, StationTicketId.From(raw).CompareTo(new StationTicketId(raw)));
        Assert.Equal(raw.ToString(), StationTicketId.From(raw).ToString());
    }
}
