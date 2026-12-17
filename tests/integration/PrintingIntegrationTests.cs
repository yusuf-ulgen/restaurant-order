using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.Printing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.FeatureFlags;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.PrintBridge;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// Faz 12: gerçek API, PostgreSQL ve köprü koduyla sahte bir TCP yazıcısına baskı. API, çalışma zamanı veritabanı
/// rolüyle çalışır; RLS ve tablo yetkileri de sınanır.
/// </summary>
public class PrintingIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private sealed record World(KdsTestWorld W, WebApplicationFactory<RestaurantOrder.Api.Program> Factory) : IAsyncDisposable
    {
        public string Admin(string path) => $"/api/v1/printing/branches/{W.BranchId}/{path}";

        public async Task<T> SendAsync<T>(HttpMethod method, string path, string role, object? body = null, string? key = null, HttpStatusCode expected = HttpStatusCode.OK) =>
            await KdsTestWorld.ReadAsync<T>(await W.SendAsync(method, Admin(path), W.Token(role), body, idempotencyKey: key), expected);

        public Task<PrinterDto> AddPrinterAsync(SavePrinterRequest request) =>
            SendAsync<PrinterDto>(HttpMethod.Post, "printers", "BranchManager", request, expected: HttpStatusCode.Created);

        public async Task<(BridgeWorker Bridge, RegisteredPrintBridgeDto Registration)> AddBridgeAsync(string name = "Kasa PC")
        {
            var registration = await SendAsync<RegisteredPrintBridgeDto>(HttpMethod.Post, "bridges", "BranchManager", new RegisterPrintBridgeRequest(name));
            return (Connect(registration.Token), registration);
        }

        public BridgeWorker Connect(string token) => new(
            BridgeWorker.CreateHttpClient(new BridgeOptions(new Uri("http://localhost"), token), Factory.Server.CreateHandler()),
            new PrinterClient(TimeSpan.FromSeconds(30)), NullLogger<BridgeWorker>.Instance);

        public Task<List<PrintJobDto>> JobsAsync(bool problemsOnly = false) =>
            SendAsync<List<PrintJobDto>>(HttpMethod.Get, $"jobs?problemsOnly={problemsOnly}", "Waiter");

        public Task<PrintingStatusDto> StatusAsync() => SendAsync<PrintingStatusDto>(HttpMethod.Get, "status", "Waiter");

        public async Task SqlAsync(string sql)
        {
            await using var conn = new NpgsqlConnection(W.ConnectionString);
            await conn.OpenAsync();
            await using var cmd = new NpgsqlCommand(sql, conn);
            await cmd.ExecuteNonQueryAsync();
        }

        /// <summary>Yeniden deneme beklemesini atlar.</summary>
        public Task SkipBackoffAsync() => SqlAsync($"UPDATE tenancy.print_jobs SET next_attempt_at_utc = NOW() WHERE tenant_id = '{W.TenantId}'");

        public ValueTask DisposeAsync() => Factory.DisposeAsync();
    }

    private async Task<World> CreateWorldAsync()
    {
        await KdsTestWorld.CreateAsync(fixture);
        var runtime = await fixture.ProvisionTemporaryRuntimeRoleAsync();
        var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Database", runtime);
            b.UseSetting("DATABASE_URL", runtime);
        });
        return new World(await KdsTestWorld.CreateAsync(fixture, factory.CreateClient()), factory);
    }

    private static SavePrinterRequest Printer(int port, params Guid[] stations) => new("Yazıcı " + port, "127.0.0.1", port, 48, "Pc857", stations);

    [Fact]
    public async Task Order_PrintsOncePerStation_ThenReprintsAndCancellationsAreMarked()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        await using var kitchen = new FakePrinter();
        await using var bar = new FakePrinter();
        var w = world.W;
        await world.AddPrinterAsync(Printer(kitchen.Port, w.KitchenStationId) with { PrintsUnassigned = true });
        await world.AddPrinterAsync(Printer(bar.Port, w.BarStationId));
        Assert.Equal((true, false), ((await world.StatusAsync()).IsConfigured, (await world.StatusAsync()).IsBridgeOnline));
        var (bridge, registration) = await world.AddBridgeAsync();

        var order = await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1), (w.BreadId, 1));
        Assert.Equal(3, await bridge.RunOnceAsync(default));
        Assert.Equal(0, await bridge.RunOnceAsync(default));
        Assert.True((await world.StatusAsync()).IsBridgeOnline);

        Assert.Equal(2, kitchen.Tickets.Count);
        var burger = Assert.Single(kitchen.Tickets, t => t.Contains("2 x Burger", StringComparison.Ordinal));
        Assert.Contains("Ana Mutfak", burger);
        Assert.Contains("MASA K-1", burger);
        Assert.Contains("NOT: Alerji: fıstık", burger);
        Assert.DoesNotContain("Kola", burger);
        Assert.Contains("1 x Kola", Assert.Single(bar.Tickets));
        Assert.All(await world.JobsAsync(), j => Assert.Equal(("Succeeded", false), (j.Status, j.IsReprint)));

        // Aynı anahtarla yinelenen istek ikinci kez basmaz.
        for (var i = 0; i < 2; i++)
        {
            Assert.Equal(3, (await world.SendAsync<List<PrintJobDto>>(HttpMethod.Post, $"orders/{order.Id}/reprint", "Waiter", key: "tekrar")).Count);
        }

        Assert.Equal(3, await bridge.RunOnceAsync(default));
        Assert.Contains("YENİDEN BASKI", bar.Tickets[^1]);

        var cola = order.Items.Single(i => i.ItemName == "Kola");
        var cancelled = await w.SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders/{order.Id}/items/{cola.Id}/cancel",
            w.Token("Waiter"), new CancelOrderItemRequest("Vazgeçti"), order.ConcurrencyToken);
        Assert.True(cancelled.IsSuccessStatusCode, await cancelled.Content.ReadAsStringAsync());
        Assert.Equal(1, await bridge.RunOnceAsync(default));
        Assert.Contains("İPTAL", bar.Tickets[^1]);

        Assert.Equal(HttpStatusCode.NoContent, (await w.SendAsync(HttpMethod.Post, world.Admin($"bridges/{registration.Bridge.Id}/revoke"), w.Token("BranchManager"), new { })).StatusCode);
        var rejected = await Assert.ThrowsAsync<HttpRequestException>(() => bridge.RunOnceAsync(default));
        Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);
        Assert.Empty(await world.SendAsync<List<PrintBridgeDto>>(HttpMethod.Get, "bridges", "BranchManager"));
    }

    [Fact]
    public async Task PaperOut_RetriesThenUsesTheBackupPrinter_AndAlertsWhenNothingWorks()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        await using var broken = new FakePrinter { IsPaperOut = true };
        await using var backup = new FakePrinter();
        var w = world.W;
        var backupPrinter = await world.AddPrinterAsync(Printer(backup.Port));
        await world.AddPrinterAsync(Printer(broken.Port, w.KitchenStationId) with { BackupPrinterId = backupPrinter.Id });
        var (bridge, _) = await world.AddBridgeAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1));

        for (var i = 0; i < 3; i++)
        {
            Assert.Equal(1, await bridge.RunOnceAsync(default));
            Assert.Equal("PAPER_OUT", (await world.JobsAsync()).Single().LastError);
            await world.SkipBackoffAsync();
        }

        Assert.Empty(broken.Tickets);
        Assert.Equal(1, await bridge.RunOnceAsync(default));
        Assert.Single(backup.Tickets);
        var moved = (await world.JobsAsync()).Single();
        Assert.Equal(("Succeeded", $"Yazıcı {backup.Port}", $"Yazıcı {broken.Port}"), (moved.Status, moved.PrinterName, moved.FailedOverFromPrinterName));

        // Yedek de çalışmazsa personele bildirilir; sorun düzelince tek dokunuşla yeniden basılır.
        backup.IsPaperOut = true;
        await w.PlaceOrderAsync((w.BurgerId, 1));
        for (var i = 0; i < 6; i++)
        {
            await bridge.RunOnceAsync(default);
            await world.SkipBackoffAsync();
        }

        var problem = Assert.Single(await world.JobsAsync(problemsOnly: true));
        Assert.Equal(("Failed", true, 1), (problem.Status, problem.NeedsAttention, (await world.StatusAsync()).ProblemJobCount));
        await using (var db = w.Db())
        {
            Assert.Equal(1, await db.OperationalOutbox.CountAsync(m => m.EventType == "print.job_failed" && m.TenantId == w.TenantId));
        }

        backup.IsPaperOut = false;
        Assert.True((await world.SendAsync<PrintJobDto>(HttpMethod.Post, $"jobs/{problem.Id}/reprint", "Cashier", key: "duzeldi")).IsReprint);
        Assert.Equal(1, await bridge.RunOnceAsync(default));
        Assert.Contains("YENİDEN BASKI", backup.Tickets[^1]);
        Assert.Empty(await world.JobsAsync(problemsOnly: true));
    }

    [Fact]
    public async Task UnknownOutcomes_AreShownToStaffInsteadOfBeingPrintedAgain()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        await using var printer = new FakePrinter { DropsConnection = true };
        var w = world.W;
        await world.AddPrinterAsync(Printer(printer.Port, w.KitchenStationId));
        var (bridge, registration) = await world.AddBridgeAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1));
        Assert.Equal(1, await bridge.RunOnceAsync(default));
        await world.SkipBackoffAsync();
        Assert.Equal(0, await bridge.RunOnceAsync(default));
        var lost = Assert.Single(await world.JobsAsync(problemsOnly: true));
        Assert.Equal(("Uncertain", "CONNECTION_LOST"), (lost.Status, lost.LastError));
        Assert.False((await world.SendAsync<PrintJobDto>(HttpMethod.Post, $"jobs/{lost.Id}/resolve", "Waiter", new { })).NeedsAttention);

        // Köprü işi aldıktan sonra çökerse kira dolar ve iş belirsiz olur.
        printer.DropsConnection = false;
        await w.PlaceOrderAsync((w.BurgerId, 1));
        using var http = BridgeWorker.CreateHttpClient(new BridgeOptions(new Uri("http://localhost"), registration.Token), world.Factory.Server.CreateHandler());
        var claimed = Assert.Single(await KdsTestWorld.ReadAsync<List<ClaimedPrintJobDto>>(await http.PostAsync("/api/v1/print-bridge/claim", null)));
        await world.SqlAsync($"UPDATE tenancy.print_jobs SET lease_expires_at_utc = NOW() - INTERVAL '1 second' WHERE id = '{claimed.JobId}'");
        Assert.Equal(0, await bridge.RunOnceAsync(default));
        Assert.Equal("BRIDGE_TIMEOUT", Assert.Single(await world.JobsAsync(problemsOnly: true)).LastError);
        Assert.Empty(printer.Tickets);

        async Task<HttpStatusCode> ReportAsync(Guid lease, string outcome) =>
            (await http.PostAsync($"/api/v1/print-bridge/jobs/{claimed.JobId}/result", System.Net.Http.Json.JsonContent.Create(new PrintResultRequest(lease, outcome)))).StatusCode;
        Assert.Equal(HttpStatusCode.Conflict, await ReportAsync(Guid.NewGuid(), "Succeeded"));
        Assert.Equal(HttpStatusCode.BadRequest, await ReportAsync(claimed.LeaseId, "1"));
        Assert.Equal(HttpStatusCode.NoContent, await ReportAsync(claimed.LeaseId, "Succeeded"));
        Assert.Empty(await world.JobsAsync(problemsOnly: true));
    }

    [Fact]
    public async Task ConcurrentBridges_NeverReceiveTheSameJob()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        await using var printer = new FakePrinter();
        var w = world.W;
        await world.AddPrinterAsync(Printer(printer.Port, w.KitchenStationId));
        var bridges = new List<BridgeWorker>();
        for (var i = 0; i < 3; i++) bridges.Add((await world.AddBridgeAsync($"Köprü {i}")).Bridge);
        for (var i = 0; i < 8; i++) await w.PlaceOrderAsync((w.BurgerId, 1));

        var total = 0;
        for (var round = 0; round < 5 && total < 8; round++) total += (await Task.WhenAll(bridges.Select(b => b.RunOnceAsync(default)))).Sum();
        Assert.Equal(8, total);
        Assert.Equal(8, printer.Tickets.Count);
        Assert.Equal(8, Enumerable.Range(1, 8).Count(round => printer.Tickets.Count(t => t.Contains($"Tur {round} ", StringComparison.Ordinal)) == 1));
    }

    [Fact]
    public async Task UnreachablePrinterOrMissingBridge_NeverBlocksOrders_AndOldTicketsExpire()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        int closedPort;
        await using (var closed = new FakePrinter()) closedPort = closed.Port;
        await world.AddPrinterAsync(Printer(closedPort, w.KitchenStationId));
        await w.PlaceOrderAsync((w.BurgerId, 1));
        Assert.Single((await w.BoardAsync("kitchen")).Tickets);

        await world.SqlAsync($"UPDATE tenancy.print_jobs SET created_at_utc = NOW() - INTERVAL '5 minutes' WHERE tenant_id = '{w.TenantId}'");
        Assert.Equal((false, 1), ((await world.StatusAsync()).IsBridgeOnline, (await world.StatusAsync()).WaitingJobCount));
        var (bridge, _) = await world.AddBridgeAsync();
        Assert.Equal(1, await bridge.RunOnceAsync(default));
        Assert.Equal(("Retrying", "PRINTER_UNREACHABLE"), ((await world.JobsAsync()).Single().Status, (await world.JobsAsync()).Single().LastError));

        await world.SqlAsync($"UPDATE tenancy.print_jobs SET created_at_utc = NOW() - INTERVAL '31 minutes', next_attempt_at_utc = NOW() WHERE tenant_id = '{w.TenantId}'");
        Assert.Equal(0, await bridge.RunOnceAsync(default));
        Assert.Equal("EXPIRED", Assert.Single(await world.JobsAsync(problemsOnly: true)).LastError);
    }

    [Fact]
    public async Task Bill_IsPrintedWithTotals_OnlyOnBillPrinters()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        await using var printer = new FakePrinter();
        var w = world.W;
        await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1));
        Assert.Equal(HttpStatusCode.BadRequest, (await w.SendAsync(HttpMethod.Post, world.Admin($"sessions/{w.SessionId}/bill"), w.Token("Cashier"), idempotencyKey: "h0")).StatusCode);

        await world.AddPrinterAsync(Printer(printer.Port) with { PrintsBills = true });
        await world.SendAsync<List<PrintJobDto>>(HttpMethod.Post, $"sessions/{w.SessionId}/bill", "Cashier", key: "h1");
        Assert.Equal(1, await (await world.AddBridgeAsync()).Bridge.RunOnceAsync(default));
        var text = Assert.Single(printer.Tickets);
        foreach (var part in new[] { "HESAP DÖKÜMÜ", "2 x Burger", "20,00 TL", "TOPLAM", "25,00 TL", "mali değeri yoktur" }) Assert.Contains(part, text);
        Assert.Equal(25_00, (await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(
            HttpMethod.Get, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/bill", w.Token("Cashier")))).TotalMinorUnits);
    }

    [Fact]
    public async Task PrinterManagement_ValidatesInput_Roles_AndTenantBoundaries()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        var other = await KdsTestWorld.CreateAsync(fixture, w.Client);
        async Task<HttpStatusCode> PostAsync(object body, string? token = null) =>
            (await w.SendAsync(HttpMethod.Post, world.Admin("printers"), token ?? w.Token("BranchManager"), body)).StatusCode;

        Assert.Equal(HttpStatusCode.BadRequest, await PostAsync(Printer(9100) with { Host = "8.8.8.8" }));
        Assert.Equal(HttpStatusCode.BadRequest, await PostAsync(Printer(9100) with { CodePage = "x" }));
        Assert.Equal(HttpStatusCode.BadRequest, await PostAsync(Printer(9100, other.KitchenStationId)));
        Assert.Equal(HttpStatusCode.BadRequest, await PostAsync(Printer(9100) with { BackupPrinterId = Guid.NewGuid() }));
        foreach (var role in new[] { "Waiter", "Cashier", "Kitchen" }) Assert.Equal(HttpStatusCode.Forbidden, await PostAsync(Printer(9100), w.Token(role)));
        Assert.Equal(HttpStatusCode.Forbidden, await PostAsync(Printer(9100), other.Token("BranchManager")));
        Assert.Equal(HttpStatusCode.Unauthorized, (await w.SendAsync(HttpMethod.Get, world.Admin("printers"), null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, world.Admin("jobs"), w.Token("Kitchen"))).StatusCode);

        var printer = await world.AddPrinterAsync(Printer(9100, w.KitchenStationId));
        var url = world.Admin($"printers/{printer.Id}");
        Assert.Equal(HttpStatusCode.PreconditionFailed, (await w.SendAsync(HttpMethod.Put, url, w.Token("BranchManager"), Printer(9101))).StatusCode);
        var updated = await KdsTestWorld.ReadAsync<PrinterDto>(await w.SendAsync(HttpMethod.Put, url, w.Token("RestaurantAdmin"), Printer(9101) with { IsActive = false }, printer.ConcurrencyToken));
        Assert.Equal((9101, false), (updated.Port, updated.IsActive));
        Assert.Equal(HttpStatusCode.Conflict, (await w.SendAsync(HttpMethod.Put, url, w.Token("BranchManager"), Printer(9102), printer.ConcurrencyToken)).StatusCode);
        Assert.Single(await world.SendAsync<List<PrinterDto>>(HttpMethod.Get, "printers", "BranchManager"));
        Assert.Equal("Test", (await world.SendAsync<PrintJobDto>(HttpMethod.Post, $"printers/{printer.Id}/test", "BranchManager", key: "t1")).Kind);
        Assert.Equal(HttpStatusCode.BadRequest, (await w.SendAsync(HttpMethod.Post, $"{url}/test", w.Token("BranchManager"))).StatusCode);

        // Başka işletmenin köprüsü bu şubenin işini göremez ve sonuçlandıramaz.
        var foreign = new World(other, world.Factory);
        var (foreignBridge, foreignRegistration) = await foreign.AddBridgeAsync();
        Assert.Equal(0, await foreignBridge.RunOnceAsync(default));
        var jobId = (await world.JobsAsync()).Single().Id;
        using var http = BridgeWorker.CreateHttpClient(new BridgeOptions(new Uri("http://localhost"), foreignRegistration.Token), world.Factory.Server.CreateHandler());
        Assert.Equal(HttpStatusCode.NotFound, (await http.PostAsync($"/api/v1/print-bridge/jobs/{jobId}/result",
            System.Net.Http.Json.JsonContent.Create(new PrintResultRequest(Guid.NewGuid(), "Succeeded")))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await w.SendAsync(HttpMethod.Post, foreign.Admin($"jobs/{jobId}/resolve"), other.Token("BranchManager"), new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await w.Client.PostAsync("/api/v1/print-bridge/claim", null)).StatusCode);

        await using var conn = new NpgsqlConnection(await fixture.ProvisionTemporaryRuntimeRoleAsync());
        await conn.OpenAsync();
        await using var count = new NpgsqlCommand("SELECT (SELECT count(*) FROM tenancy.printers) + (SELECT count(*) FROM tenancy.print_bridges) + (SELECT count(*) FROM tenancy.print_jobs)", conn);
        Assert.Equal(0L, await count.ExecuteScalarAsync());
        await using var delete = new NpgsqlCommand("DELETE FROM tenancy.print_jobs", conn);
        Assert.Equal("42501", (await Assert.ThrowsAsync<PostgresException>(() => delete.ExecuteNonQueryAsync())).SqlState);
    }

    [Fact]
    public async Task QueueWithoutADisplay_LetsTheWaiterServeDirectly()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        var order = await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 1));
        var (burger, cola) = (order.Items.Single(i => i.ItemName == "Burger"), order.Items.Single(i => i.ItemName == "Kola"));
        async Task<List<Guid>> ServableAsync(string role = "Waiter") => await KdsTestWorld.ReadAsync<List<Guid>>(
            await w.SendAsync(HttpMethod.Get, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/orders/servable-items", w.Token(role)));

        Assert.Empty(await ServableAsync());
        Assert.Equal(HttpStatusCode.Conflict, (await w.ServeAsync(order.Id, burger.Id)).StatusCode);

        await using (var db = w.Db())
        {
            await using var tx = await db.BeginTenantTransactionAsync(w.TenantId);
            db.BranchFeatureFlags.Add(BranchFeatureFlags.Create(new TenantId(w.TenantId), new BranchId(w.BranchId),
                new Dictionary<string, bool> { [FeatureFlagKey.KitchenDisplay] = false }));
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }

        Assert.Equal([burger.Id], await ServableAsync());
        Assert.Empty(await ServableAsync("Cashier"));
        Assert.Equal(HttpStatusCode.OK, (await w.ServeAsync(order.Id, burger.Id)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await w.ServeAsync(order.Id, cola.Id)).StatusCode);
        Assert.Empty((await w.BoardAsync("kitchen")).Tickets);
    }

    [Fact]
    public void BridgeOptions_RequireATokenAndHttps()
    {
        static BridgeOptions Read(string? url, string? token) => BridgeOptions.Read(new Microsoft.Extensions.Configuration.ConfigurationBuilder()
            .Add(new Microsoft.Extensions.Configuration.Memory.MemoryConfigurationSource
            {
                InitialData = new Dictionary<string, string?> { ["PRINT_BRIDGE_API_URL"] = url, ["PRINT_BRIDGE_TOKEN"] = token }
            }).Build());
        Assert.Throws<InvalidOperationException>(() => Read("https://api.example.test", " "));
        Assert.Throws<InvalidOperationException>(() => Read("http://api.example.test", "t"));
        Assert.Throws<InvalidOperationException>(() => Read(null, "t"));
        Assert.Equal("https", Read("https://api.example.test", "t").ApiUrl.Scheme);
        Assert.True(Read("http://127.0.0.1:5000", "t").ApiUrl.IsLoopback);
    }

    [Fact]
    public async Task PrinterClient_DoesNotPrint_WhenThePaperQuestionStaysUnanswered()
    {
        await using var silent = new FakePrinter { IgnoresPaperQuery = true };
        var result = await new PrinterClient(TimeSpan.FromSeconds(2)).PrintAsync("127.0.0.1", silent.Port, [1, 2, 3, 4]);
        Assert.Equal(("NotSent", "PRINTER_UNREACHABLE"), (result.Outcome.ToString(), result.Error));
        Assert.Empty(silent.Tickets);
    }

    [Fact]
    public async Task PrinterClient_RefusesPublicAddresses()
    {
        var result = await new PrinterClient().PrintAsync("8.8.8.8", 9100, [1]);
        Assert.Equal((RestaurantOrder.PrintBridge.PrintOutcome.NotSent, "ADDRESS_NOT_LOCAL"), (result.Outcome, result.Error));
    }
}
