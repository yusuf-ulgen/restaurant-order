using System.Globalization;
using System.Net;
using Microsoft.AspNetCore.Hosting;
using Npgsql;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.Reporting;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 14 satış raporu ve kontrol paneli: gerçek sipariş, ödeme ve kapanış kayıtlarından.</summary>
public class ReportingIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private static readonly TimeZoneInfo Istanbul = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");

    private static DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, Istanbul).DateTime);

    private static string D(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static async Task SqlAsync(KdsTestWorld w, string sql)
    {
        await using var conn = new NpgsqlConnection(w.ConnectionString);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private static Task<HttpResponseMessage> SalesAsync(KdsTestWorld w, DateOnly from, DateOnly to, string role = "BranchManager") =>
        w.SendAsync(HttpMethod.Get, $"/api/v1/reports/branches/{w.BranchId}/sales?from={D(from)}&to={D(to)}", w.Token(role));

    private async Task<KdsTestWorld> CreateWorldAsync()
    {
        await KdsTestWorld.CreateAsync(fixture);
        var runtime = await fixture.ProvisionTemporaryRuntimeRoleAsync();
        var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Database", runtime);
            b.UseSetting("DATABASE_URL", runtime);
        });
        return await KdsTestWorld.CreateAsync(fixture, factory.CreateClient());
    }

    /// <summary>Oturumun hesabını tek nakit ödemeyle kapatır ve toplamı döndürür.</summary>
    private static async Task<long> SettleAsync(KdsTestWorld w)
    {
        var session = $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}";
        async Task<Guid> TokenAsync() => (await KdsTestWorld.ReadAsync<RestaurantOrder.Application.Floor.DiningSessionDto>(
            await w.SendAsync(HttpMethod.Get, session, w.Token("Cashier")))).ConcurrencyToken;
        Assert.True((await w.SendAsync(HttpMethod.Post, $"{session}/request-bill", w.Token("Cashier"), new { }, await TokenAsync())).IsSuccessStatusCode);
        var bill = await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Get, $"{session}/bill", w.Token("Cashier")));
        var paid = await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Post, $"{session}/bill/payments", w.Token("Cashier"),
            new RecordPaymentRequest("Cash", bill.TotalMinorUnits), idempotencyKey: Guid.NewGuid().ToString("N")));
        await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Post, $"{session}/bill/payments/{paid.Payments[0].Id}/refunds", w.Token("BranchManager"),
            new RefundPaymentRequest(100, 0, "Deneme"), idempotencyKey: Guid.NewGuid().ToString("N")));
        await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Post, $"{session}/bill/payments", w.Token("Cashier"),
            new RecordPaymentRequest("ExternalPos", 100), idempotencyKey: Guid.NewGuid().ToString("N")));
        await SqlAsync(w, $"UPDATE tenancy.order_items SET status = 5 WHERE tenant_id = '{w.TenantId}' AND status <> 6");
        var close = await w.SendAsync(HttpMethod.Post, $"{session}/close", w.Token("Cashier"), new { }, await TokenAsync());
        Assert.True(close.IsSuccessStatusCode, await close.Content.ReadAsStringAsync());
        return bill.TotalMinorUnits;
    }

    private static async Task EnableSplitAsync(KdsTestWorld w) => await SqlAsync(w, $"""
        INSERT INTO tenancy.branch_feature_flags (tenant_id, branch_id, overrides_json, created_at, concurrency_token)
        VALUES ('{w.TenantId}', '{w.BranchId}', '{"{"}"SplitBilling":true{"}"}', NOW(), gen_random_uuid())
        """);

    [Fact]
    public async Task SalesReport_MatchesTheClosedBill_AndUsesTheBranchCalendar()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await EnableSplitAsync(w);
        await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1));
        var second = await w.PlaceOrderAsync((w.ColaId, 3), (w.BreadId, 1));
        var bread = second.Items.Single(i => i.ItemName == "Ekmek");
        Assert.True((await w.SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders/{second.Id}/items/{bread.Id}/cancel",
            w.Token("Waiter"), new CancelOrderItemRequest("Vazgeçti"), second.ConcurrencyToken)).IsSuccessStatusCode);

        var open = await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, Today, Today));
        Assert.Equal((0, 0L), (open.BillCount, open.TotalSalesMinorUnits));
        Assert.Equal(4000, await SettleAsync(w));

        // Ödemeler gece yarısını geçerse satış ve tahsilat farklı güne düşebilir; bu yüzden iki günlük aralık sorulur.
        var report = await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, Today.AddDays(-1), Today));
        Assert.Equal(("TRY", 1, 4000L, 4000L), (report.Currency, report.BillCount, report.TotalSalesMinorUnits, report.AverageBillMinorUnits));
        Assert.Equal(4000, report.Days.Sum(d => d.TotalSalesMinorUnits));
        Assert.Equal(4000, report.Hours.Sum(h => h.TotalSalesMinorUnits));
        Assert.Equal((2, 24), (report.Days.Count, report.Hours.Count));
        Assert.Equal([("Kola", 4, 2000L), ("Burger", 2, 2000L)], report.TopItems.Select(i => (i.ItemName, i.Quantity, i.ListAmountMinorUnits)));
        Assert.Equal([("Cash", 1, 4000L, 100L), ("ExternalPos", 1, 100L, 0L), ("Online", 0, 0L, 0L)],
            report.Payments.Select(p => (p.Method, p.PaymentCount, p.CollectedMinorUnits, p.RefundedMinorUnits)));

        // 10 Mart 23:30 ve 11 Mart 00:30 (İstanbul), UTC'de aynı gündür; şube takviminde ayrı günlere düşer.
        await SqlAsync(w, $"UPDATE tenancy.bills SET finalized_at_utc = '2026-03-10T20:30:00Z' WHERE tenant_id = '{w.TenantId}'");
        var march = new DateOnly(2026, 3, 10);
        var late = await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, march, march.AddDays(1)));
        Assert.Equal([4000L, 0L], late.Days.Select(d => d.TotalSalesMinorUnits));
        Assert.Equal(4000, late.Hours[23].TotalSalesMinorUnits);
        await SqlAsync(w, $"UPDATE tenancy.bills SET finalized_at_utc = '2026-03-10T21:30:00Z' WHERE tenant_id = '{w.TenantId}'");
        Assert.Equal(0, (await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, march, march))).BillCount);
        Assert.Equal(4000, (await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, march.AddDays(1), march.AddDays(1)))).Hours[0].TotalSalesMinorUnits);

        // Şubenin para birimi değişmişse eski hesaplar yeni birimle toplanmaz, ayrıca bildirilir.
        await SqlAsync(w, $"UPDATE tenancy.bills SET currency = 'EUR' WHERE tenant_id = '{w.TenantId}'");
        var mixed = await KdsTestWorld.ReadAsync<SalesReportDto>(await SalesAsync(w, march, march.AddDays(1)));
        Assert.Equal((0, 1), (mixed.BillCount, mixed.OtherCurrencyBillCount));
        Assert.Empty(mixed.TopItems);
    }

    [Fact]
    public async Task Dashboard_ShowsLiveTablesQueuesAndTodaysSales()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 1));
        await w.ActOkAsync("ready", await w.ActOkAsync("acknowledge", (await w.BoardAsync("bar")).Tickets.Single()));
        await SqlAsync(w, $"UPDATE tenancy.station_tickets SET created_at_utc = created_at_utc - INTERVAL '12 minutes' WHERE tenant_id = '{w.TenantId}'");

        var dashboard = await KdsTestWorld.ReadAsync<DashboardDto>(
            await w.SendAsync(HttpMethod.Get, $"/api/v1/reports/branches/{w.BranchId}/dashboard", w.Token("BranchManager")));
        Assert.Equal((1, 0, 2, 0), (dashboard.OpenTableCount, dashboard.BillRequestedTableCount, dashboard.TableCount, dashboard.OutOfStockItemCount));
        Assert.Equal(new QueueStatusDto("Kitchen", 1, 12, null), dashboard.Queues.Single(q => q.Queue == "Kitchen"));
        Assert.Equal(new QueueStatusDto("Bar", 0, 0, 12), dashboard.Queues.Single(q => q.Queue == "Bar"));
        Assert.Equal((Today, 0), (dashboard.Today.From, dashboard.Today.BillCount));
    }

    [Fact]
    public async Task Reports_EnforceRolesRangesAndTenantBoundaries()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        var other = await KdsTestWorld.CreateAsync(fixture, w.Client);
        Assert.Equal(HttpStatusCode.BadRequest, (await SalesAsync(w, Today, Today.AddDays(-1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SalesAsync(w, Today.AddDays(-92), Today)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await SalesAsync(w, Today.AddDays(-91), Today)).StatusCode);
        foreach (var role in new[] { "Cashier", "Waiter", "Kitchen" }) Assert.Equal(HttpStatusCode.Forbidden, (await SalesAsync(w, Today, Today, role)).StatusCode);

        var url = $"/api/v1/reports/branches/{w.BranchId}/dashboard";
        Assert.Equal(HttpStatusCode.Unauthorized, (await w.SendAsync(HttpMethod.Get, url, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, url, w.Token("BranchManager", Guid.NewGuid()))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await w.SendAsync(HttpMethod.Get, url, other.Token("RestaurantAdmin"))).StatusCode);

        var compare = $"/api/v1/reports/branches?from={D(Today)}&to={D(Today)}";
        Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, compare, w.Token("BranchManager"))).StatusCode);
        var branches = await KdsTestWorld.ReadAsync<List<BranchSalesDto>>(await w.SendAsync(HttpMethod.Get, compare, w.Token("RestaurantAdmin")));
        Assert.Equal(w.BranchId, Assert.Single(branches).BranchId);
    }
}
