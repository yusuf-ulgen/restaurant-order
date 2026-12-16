using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Floor;
using RestaurantOrder.Application.Kds;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Domain.Orders;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 11 KDS uçlarının gerçek PostgreSQL üzerindeki davranışı.</summary>
public class KdsIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    [Fact]
    public async Task Order_IsSplitIntoStationTickets_WithoutLosingUnassignedItemsOrLeakingPrices()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var order = await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1), (w.BreadId, 1));

        var kitchen = await w.BoardAsync("kitchen");
        var bar = await w.BoardAsync("bar");

        Assert.Equal(2, kitchen.TotalCount);
        var burgerTicket = Assert.Single(kitchen.Tickets, t => t.StationName == "Ana Mutfak");
        var unassigned = Assert.Single(kitchen.Tickets, t => t.StationId == null);
        Assert.Equal("Ekmek", Assert.Single(unassigned.Items).ItemName);
        var burger = Assert.Single(burgerTicket.Items);
        Assert.Equal(("Burger", 2, "Alerji: fıstık", "Submitted"), (burger.ItemName, burger.Quantity, burger.CustomerNote, burger.Status));
        Assert.Equal(("K-1", 1, "Staff", "Queued"), (burgerTicket.TableNumber, burgerTicket.RoundNumber, burgerTicket.OrderSource, burgerTicket.Status));
        Assert.Equal("Kola", Assert.Single(Assert.Single(bar.Tickets).Items).ItemName);
        Assert.All(kitchen.Tickets, t => Assert.Equal(order.Id, t.OrderId));

        var raw = await (await w.SendAsync(HttpMethod.Get, w.Kds("tickets?queue=kitchen"), w.Token("Kitchen"))).Content.ReadAsStringAsync();
        Assert.DoesNotContain("price", raw, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("minorUnits", raw, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task IdempotentOrderReplay_DoesNotDuplicateTickets()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var request = new CreateStaffOrderRequest([new(w.BurgerId, null, 1, null, null, 1000)],
            RestaurantConfigTestHelpers.DefaultTaxZeroPolicyFingerprint, 1000);
        var url = $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders";
        var responses = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ =>
            w.SendAsync(HttpMethod.Post, url, w.Token("Waiter"), request, idempotencyKey: "same-key")));

        Assert.All(responses, r => Assert.True(r.IsSuccessStatusCode));
        Assert.Single((await w.BoardAsync("kitchen")).Tickets);
    }

    [Fact]
    public async Task FullLifecycle_AcknowledgeReadyRecallServe_UpdatesOrderReadyListAndOutbox()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var order = await w.PlaceOrderAsync((w.ColaId, 1));
        var queued = Assert.Single((await w.BoardAsync("bar")).Tickets);

        // Kabul edilmemiş fiş hazır işaretlenemez.
        Assert.Equal(HttpStatusCode.BadRequest, (await w.ActAsync("ready", queued)).StatusCode);

        var acknowledged = await w.ActOkAsync("acknowledge", queued);
        Assert.Equal("Acknowledged", acknowledged.Status);
        Assert.NotNull(acknowledged.AcknowledgedAtUtc);

        var ready = await w.ActOkAsync("ready", acknowledged);
        Assert.Equal("Ready", ready.Status);
        Assert.Empty((await w.BoardAsync("bar")).Tickets);
        Assert.Equal(ready.Id, Assert.Single((await w.BoardAsync("bar", "completed")).Tickets).Id);

        var recalled = await w.ActOkAsync("recall", ready);
        Assert.Equal(("Acknowledged", 1), (recalled.Status, recalled.RecallCount));
        var itemId = recalled.Items[0].Id;
        Assert.Equal(HttpStatusCode.Conflict, (await w.ServeAsync(order.Id, itemId)).StatusCode);

        var readyAgain = await w.ActOkAsync("ready", recalled, itemId);
        var readyList = await KdsTestWorld.ReadAsync<List<ReadyOrderItemDto>>(
            await w.SendAsync(HttpMethod.Get, $"/api/v1/floor/branches/{w.BranchId}/orders/ready-items", w.Token("Waiter")));
        Assert.Equal(itemId, Assert.Single(readyList).ItemId);

        var served = await KdsTestWorld.ReadAsync<StaffOrderResponseDto>(await w.ServeAsync(order.Id, itemId));
        Assert.Equal(("Served", "Served"), (served.Status, served.Items[0].Status));
        Assert.Equal(HttpStatusCode.Conflict, (await w.ServeAsync(order.Id, itemId)).StatusCode);

        var completed = Assert.Single((await w.BoardAsync("bar", "completed")).Tickets);
        Assert.Equal("Completed", completed.Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await w.ActAsync("recall", completed)).StatusCode);
        Assert.NotEqual(readyAgain.ConcurrencyToken, completed.ConcurrencyToken);

        await using var db = w.Db();
        var events = await db.OperationalOutbox.Where(e => e.BranchId == new RestaurantOrder.Domain.Branches.BranchId(w.BranchId)).OrderBy(e => e.SequenceNumber).ToListAsync();
        Assert.Equal(2, events.Count(e => e.EventType == "kds.ticket_bumped"));
        var statuses = events.Where(e => e.EventType == "order.item_status_changed")
            .Select(e => JsonDocument.Parse(e.Payload).RootElement.GetProperty("new_status").GetString()).ToList();
        Assert.Equal(["InPreparation", "Ready", "InPreparation", "Ready", "Served"], statuses);
        var bumped = JsonDocument.Parse(events.First(e => e.EventType == "kds.ticket_bumped").Payload).RootElement;
        Assert.Equal("Bar", bumped.GetProperty("station").GetString());
        Assert.Equal(w.TableId, bumped.GetProperty("table_id").GetGuid());

        var audits = await db.OrderAuditEntries.Where(a => a.OrderId == new OrderId(order.Id)).ToListAsync();
        Assert.Contains(audits, a => a.Action == "KdsItemsRecalled");
        Assert.Contains(audits, a => a.Action == "ItemServed");
        Assert.All(audits, a => Assert.DoesNotContain("fıstık", a.DetailsJson ?? string.Empty));
    }

    [Fact]
    public async Task KitchenAndBar_WorkOnSameOrderConcurrently_WithoutConflicts()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        for (var round = 0; round < 5; round++)
        {
            var order = await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 1));
            var kitchen = (await w.BoardAsync("kitchen")).Tickets.Single(t => t.OrderId == order.Id);
            var bar = (await w.BoardAsync("bar")).Tickets.Single(t => t.OrderId == order.Id);

            foreach (var action in new[] { "acknowledge", "ready" })
            {
                var results = await Task.WhenAll(w.ActAsync(action, kitchen), w.ActAsync(action, bar));
                kitchen = await KdsTestWorld.ReadAsync<KdsTicketDto>(results[0]);
                bar = await KdsTestWorld.ReadAsync<KdsTicketDto>(results[1]);
            }

            await using var db = w.Db();
            var stored = await db.Orders.Include(o => o.Items).SingleAsync(o => o.Id == new OrderId(order.Id));
            Assert.Equal(OrderStatus.Ready, stored.Status);

            var served = await Task.WhenAll(stored.Items.Select(i => w.ServeAsync(order.Id, i.Id.Value)));
            Assert.All(served, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        }
    }

    [Fact]
    public async Task TwoScreensWithSameTicket_OnlyOneTransitionWins_AndStaleOrMissingTokensAreRejected()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        var ticket = Assert.Single((await w.BoardAsync("kitchen")).Tickets);

        var race = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => w.ActAsync("acknowledge", ticket)));
        Assert.Single(race, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Equal(4, race.Count(r => r.StatusCode == HttpStatusCode.Conflict));

        var missing = await w.SendAsync(HttpMethod.Post, w.Kds($"tickets/{ticket.Id}/ready"), w.Token("Kitchen"), new KdsTicketActionRequest());
        Assert.Equal(HttpStatusCode.PreconditionFailed, missing.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await w.ActAsync("ready", ticket)).StatusCode);
    }

    [Fact]
    public async Task Cancellation_InvalidatesOnlyTheOwningTicket_AndRemovesEmptyTickets()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var order = await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 1));
        var kitchen = Assert.Single((await w.BoardAsync("kitchen")).Tickets);
        var bar = Assert.Single((await w.BoardAsync("bar")).Tickets);

        var cancel = await w.SendAsync(HttpMethod.Post,
            $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders/{order.Id}/items/{kitchen.Items[0].Id}/cancel",
            w.Token("Waiter"), new CancelOrderItemRequest("Vazgeçti"), order.ConcurrencyToken);
        Assert.Equal(HttpStatusCode.OK, cancel.StatusCode);

        Assert.Empty((await w.BoardAsync("kitchen")).Tickets);
        Assert.Equal(HttpStatusCode.Conflict, (await w.ActAsync("acknowledge", kitchen)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await w.ActAsync("acknowledge", bar)).StatusCode);
    }

    [Fact]
    public async Task CancelVersusAcknowledgeRace_NeverPreparesACancelledItem()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        for (var i = 0; i < 5; i++)
        {
            var order = await w.PlaceOrderAsync((w.BurgerId, 1));
            var ticket = (await w.BoardAsync("kitchen")).Tickets.Single(t => t.OrderId == order.Id);
            var results = await Task.WhenAll(
                w.ActAsync("acknowledge", ticket),
                w.SendAsync(HttpMethod.Post,
                    $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders/{order.Id}/items/{ticket.Items[0].Id}/cancel",
                    w.Token("Waiter"), new CancelOrderItemRequest("Vazgeçti"), order.ConcurrencyToken));

            Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
            Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
            await using var db = w.Db();
            var stored = await db.Orders.Include(o => o.Items).SingleAsync(o => o.Id == new OrderId(order.Id));
            var storedTicket = await db.StationTickets.SingleAsync(t => t.OrderId == new OrderId(order.Id));
            Assert.Equal(results[0].IsSuccessStatusCode ? OrderStatus.InPreparation : OrderStatus.Cancelled, stored.Status);
            Assert.Equal(StationTicket.DeriveStatus(stored.Items), storedTicket.Status);
        }
    }

    [Fact]
    public async Task TableTransfer_IsReflectedOnTheTicket()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        var transfer = await w.SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/transfer",
            w.Token("Waiter"), new TransferSessionRequest(w.OtherTableId, ConcurrencyToken: w.SessionToken, IdempotencyKey: $"t-{Guid.NewGuid():N}"), w.SessionToken);
        Assert.Equal(HttpStatusCode.OK, transfer.StatusCode);

        var ticket = Assert.Single((await w.BoardAsync("kitchen")).Tickets);
        Assert.Equal(("K-2", w.OtherTableId), (ticket.TableNumber, ticket.TableId));
        Assert.Equal(HttpStatusCode.OK, (await w.ActAsync("acknowledge", ticket)).StatusCode);
    }

    [Fact]
    public async Task Authorization_IsolatesQueuesBranchesAndTenants()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var foreign = await KdsTestWorld.CreateAsync(fixture, w.Client);
        var order = await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 1));
        var kitchen = Assert.Single((await w.BoardAsync("kitchen")).Tickets);
        var bar = Assert.Single((await w.BoardAsync("bar")).Tickets);
        async Task<HttpStatusCode> Get(string path, string? token) => (await w.SendAsync(HttpMethod.Get, w.Kds(path), token)).StatusCode;

        Assert.Equal(HttpStatusCode.Unauthorized, await Get("tickets?queue=kitchen", null));
        foreach (var role in new[] { "Waiter", "Cashier" })
            Assert.Equal(HttpStatusCode.Forbidden, await Get("tickets?queue=kitchen", w.Token(role)));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("tickets?queue=bar", w.Token("Kitchen")));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("tickets?queue=kitchen", w.Token("Bar")));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("stock-items?queue=bar", w.Token("Kitchen")));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("tickets?queue=kitchen", w.Token("Kitchen", Guid.NewGuid())));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("tickets?queue=kitchen", foreign.Token("Kitchen")));
        Assert.Equal(HttpStatusCode.NotFound, await Get("tickets?queue=kitchen", foreign.Token("RestaurantAdmin")));
        foreach (var bad in new[] { "tickets", "tickets?queue=1", "tickets?queue=oven", "tickets?queue=bar&view=2" })
            Assert.Equal(HttpStatusCode.BadRequest, await Get(bad, w.Token("BranchManager")));

        // Mutfak bar fişini, garson hiçbir fişi ilerletemez; işletme yöneticisi yalnızca görüntüler.
        Assert.Equal(HttpStatusCode.Forbidden, (await w.ActAsync("acknowledge", bar, "Kitchen")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await w.ActAsync("acknowledge", kitchen, "Waiter")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await w.ActAsync("acknowledge", kitchen, "RestaurantAdmin")).StatusCode);
        Assert.Single((await w.BoardAsync("kitchen", role: "RestaurantAdmin")).Tickets);

        // Başka işletmenin kendi şubesi üzerinden bu fişe erişimi yoktur.
        var crossTenant = await foreign.SendAsync(HttpMethod.Post, foreign.Kds($"tickets/{kitchen.Id}/acknowledge"),
            foreign.Token("Kitchen"), new KdsTicketActionRequest(), kitchen.ConcurrencyToken);
        Assert.Equal(HttpStatusCode.NotFound, crossTenant.StatusCode);

        // Müdür iki kuyruğu da yönetir; mutfak ve kasa servis teslimi yapamaz.
        var acknowledged = await KdsTestWorld.ReadAsync<KdsTicketDto>(await w.ActAsync("acknowledge", kitchen, "BranchManager"));
        await w.ActOkAsync("ready", acknowledged);
        foreach (var role in new[] { "Kitchen", "Cashier", "RestaurantAdmin" })
            Assert.Equal(HttpStatusCode.Forbidden, (await w.ServeAsync(order.Id, kitchen.Items[0].Id, role)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await w.ServeAsync(Guid.NewGuid(), kitchen.Items[0].Id)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await w.ServeAsync(order.Id, Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await w.ServeAsync(order.Id, kitchen.Items[0].Id, "BranchManager")).StatusCode);
    }

    [Fact]
    public async Task StockItems_AreScopedToQueue_AndProvideTokensAcceptedByQuick86AndRestock()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var kitchenToken = w.Token("Kitchen");
        async Task<KdsStockItemDto> BurgerAsync() => Assert.Single(await KdsTestWorld.ReadAsync<List<KdsStockItemDto>>(
            await w.SendAsync(HttpMethod.Get, w.Kds("stock-items?queue=kitchen"), kitchenToken)));

        var burger = await BurgerAsync();
        Assert.Equal((w.BurgerId, "Genel", true), (burger.MenuItemId, burger.CategoryName, burger.IsAvailable));
        var itemUrl = $"/api/v1/catalog/branches/{w.BranchId}/menus/{burger.MenuId}/items/{burger.MenuItemId}";

        var quick86 = await w.SendAsync(HttpMethod.Post, $"{itemUrl}/quick-86", kitchenToken, new { reasonCode = "SoldOut" }, burger.ConcurrencyToken);
        Assert.True(quick86.IsSuccessStatusCode, await quick86.Content.ReadAsStringAsync());
        burger = await BurgerAsync();
        Assert.False(burger.IsAvailable);

        var restock = await w.SendAsync(HttpMethod.Post, $"{itemUrl}/restock", kitchenToken, new { }, burger.ConcurrencyToken);
        Assert.True(restock.IsSuccessStatusCode, await restock.Content.ReadAsStringAsync());
        Assert.True((await BurgerAsync()).IsAvailable);

        var bar = await KdsTestWorld.ReadAsync<List<KdsStockItemDto>>(
            await w.SendAsync(HttpMethod.Get, w.Kds("stock-items?queue=bar"), w.Token("Bar")));
        Assert.Equal(w.ColaId, Assert.Single(bar).MenuItemId);
    }

    [Fact]
    public async Task StationTickets_AreProtectedByRowLevelSecurityForTheRuntimeRole()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        await using var conn = new Npgsql.NpgsqlConnection(await fixture.ProvisionTemporaryRuntimeRoleAsync());
        await conn.OpenAsync();

        async Task<long> CountAsync(Guid? tenant)
        {
            await using var tx = await conn.BeginTransactionAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = (tenant.HasValue ? $"SELECT set_config('app.current_tenant_id', '{tenant}', true);" : "")
                + $"SELECT count(*) FROM tenancy.station_tickets WHERE branch_id = '{w.BranchId}'";
            await using var reader = await cmd.ExecuteReaderAsync();
            if (tenant.HasValue) await reader.NextResultAsync();
            await reader.ReadAsync();
            return reader.GetInt64(0);
        }

        Assert.Equal(1, await CountAsync(w.TenantId));
        Assert.Equal(0, await CountAsync(Guid.NewGuid()));
        Assert.Equal(0, await CountAsync(null));
    }
}
