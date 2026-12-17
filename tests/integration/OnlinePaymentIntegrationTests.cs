using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Floor;
using RestaurantOrder.Infrastructure.Billing.Online;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 16 çevrim içi ödeme: gerçek veritabanı, kısıtlı rol ve belgelere göre davranan sahte iyzico.</summary>
public class OnlinePaymentIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private const string Online = "/api/v1/customer/bill/online-payments";
    private static readonly PayerDto Payer = new("Ayşe", "Yılmaz", "ayse@example.test", "0532 000 00 00");

    private sealed record World(KdsTestWorld W, WebApplicationFactory<RestaurantOrder.Api.Program> Factory, FakeIyzico Iyzico) : IAsyncDisposable
    {
        public string Session => $"/api/v1/floor/branches/{W.BranchId}/sessions/{W.SessionId}";

        public string Guest => RestaurantConfigTestHelpers.GenerateCustomerToken(W.TenantId, W.BranchId, W.SessionId);

        public async Task SqlAsync(string sql)
        {
            await using var conn = new NpgsqlConnection(W.ConnectionString);
            await conn.OpenAsync();
            await using var cmd = new NpgsqlCommand(sql, conn);
            await cmd.ExecuteNonQueryAsync();
        }

        public Task FlagsAsync(string json) => SqlAsync($"""
            INSERT INTO tenancy.branch_feature_flags (tenant_id, branch_id, overrides_json, created_at, concurrency_token)
            VALUES ('{W.TenantId}', '{W.BranchId}', '{json}', NOW(), gen_random_uuid())
            ON CONFLICT (tenant_id, branch_id) DO UPDATE SET overrides_json = EXCLUDED.overrides_json
            """);

        public Task<HttpResponseMessage> SaveAccountAsync(string? apiKey, string? secret, Guid? token = null, string role = "RestaurantAdmin") =>
            W.SendAsync(HttpMethod.Put, "/api/v1/payments/account", W.Token(role), new SavePaymentAccountRequest(apiKey, secret, "Deneme Cad. No:1", "İstanbul"), token);

        public Task<HttpResponseMessage> StartAsync(long amount, long tip = 0, string? key = null, PayerDto? payer = null) =>
            W.SendAsync(HttpMethod.Post, Online, Guest, new StartOnlinePaymentRequest(amount, tip, payer ?? Payer), idempotencyKey: key ?? Guid.NewGuid().ToString("N"));

        public async Task<OnlinePaymentDto> StartOkAsync(long amount, long tip = 0) => await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await StartAsync(amount, tip));

        public async Task<OnlinePaymentDto> GetAsync(Guid id) => await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await W.SendAsync(HttpMethod.Get, $"{Online}/{id}", Guest));

        public async Task<OnlinePaymentOptionsDto> OptionsAsync() => await KdsTestWorld.ReadAsync<OnlinePaymentOptionsDto>(await W.SendAsync(HttpMethod.Get, Online, Guest));

        public async Task<HttpResponseMessage> ReturnAsync(Guid id, string token, Guid? tenantId = null)
        {
            using var client = Factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false, HandleCookies = false });
            return await client.PostAsync($"/api/v1/payments/iyzico/return/{tenantId ?? W.TenantId}/{id}", new FormUrlEncodedContent([new("token", token)]));
        }

        /// <summary>Müşteri ödeme sayfasını tamamlar ve tarayıcısı geri döner.</summary>
        public async Task<OnlinePaymentDto> PayAsync(OnlinePaymentDto payment, string status = "SUCCESS")
        {
            var provider = Iyzico.Payments.Values.Single(p => p.Text("conversationId") == payment.Id.ToString("D"));
            provider.Status = status;
            Assert.Equal(HttpStatusCode.SeeOther, (await ReturnAsync(payment.Id, provider.Token)).StatusCode);
            return await GetAsync(payment.Id);
        }

        /// <summary>Bekleyen kayıtların denetim zamanını getirir ve denetimi çalıştırır.</summary>
        public async Task ReconcileAsync(TimeSpan? age = null)
        {
            var shift = age is { } a ? $", created_at_utc = created_at_utc - INTERVAL '{(int)a.TotalMinutes} minutes'" : string.Empty;
            foreach (var table in new[] { "online_payments", "online_refunds" })
            {
                await SqlAsync($"UPDATE tenancy.{table} SET next_check_at_utc = NOW() - INTERVAL '1 second'{shift} WHERE tenant_id = '{W.TenantId}' AND next_check_at_utc IS NOT NULL");
            }

            await using var scope = Factory.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<IOnlinePaymentService>().ReconcileDueAsync();
        }

        public async Task<BillDto> BillAsync() => await KdsTestWorld.ReadAsync<BillDto>(await W.SendAsync(HttpMethod.Get, $"{Session}/bill", W.Token("Cashier")));

        public Task<HttpResponseMessage> CashAsync(long amount, string method = "Cash") =>
            W.SendAsync(HttpMethod.Post, $"{Session}/bill/payments", W.Token("Cashier"), new RecordPaymentRequest(method, amount), idempotencyKey: Guid.NewGuid().ToString("N"));

        public Task<HttpResponseMessage> RefundAsync(Guid paymentId, long amount, long tip, string key) =>
            W.SendAsync(HttpMethod.Post, $"{Session}/bill/payments/{paymentId}/refunds", W.Token("BranchManager"), new RefundPaymentRequest(amount, tip, "Yanlış ürün"), idempotencyKey: key);

        public async Task<OnlinePaymentListItemDto> RowAsync(Guid id) => (await KdsTestWorld.ReadAsync<List<OnlinePaymentListItemDto>>(
            await W.SendAsync(HttpMethod.Get, $"/api/v1/payments/branches/{W.BranchId}/online", W.Token("BranchManager")))).Single(p => p.Id == id);

        public ValueTask DisposeAsync() => Factory.DisposeAsync();
    }

    private async Task<World> CreateWorldAsync()
    {
        await KdsTestWorld.CreateAsync(fixture);
        var runtime = await fixture.ProvisionTemporaryRuntimeRoleAsync();
        var iyzico = new FakeIyzico();
        var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Database", runtime);
            b.UseSetting("DATABASE_URL", runtime);
            b.UseSetting("CUSTOMER_WEB_URL", "https://siparis.example.test");
            b.UseSetting("ONLINE_PAYMENT_CHECK_SECONDS", "0");
            b.ConfigureServices(s => s.AddHttpClient(IyzicoGateway.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => iyzico).SetHandlerLifetime(Timeout.InfiniteTimeSpan));
        });
        return new World(await KdsTestWorld.CreateAsync(fixture, factory.CreateClient()), factory, iyzico);
    }

    /// <summary>İki kola ve bir burger (2.000) siparişi verilmiş, hesabı istenmiş masa.</summary>
    private async Task<World> OpenBillAsync(string flags = """{"OnlinePayments":true,"Tips":true,"SplitBilling":true}""")
    {
        var world = await CreateWorldAsync();
        await world.FlagsAsync(flags);
        await KdsTestWorld.ReadAsync<PaymentAccountDto>(await world.SaveAccountAsync(FakeIyzico.ApiKey, FakeIyzico.SecretKey));
        await world.W.PlaceOrderAsync((world.W.ColaId, 2), (world.W.BurgerId, 1));
        var session = await KdsTestWorld.ReadAsync<DiningSessionDto>(await world.W.SendAsync(HttpMethod.Get, world.Session, world.W.Token("Cashier")));
        Assert.True((await world.W.SendAsync(HttpMethod.Post, $"{world.Session}/request-bill", world.W.Token("Cashier"), new { }, session.ConcurrencyToken)).IsSuccessStatusCode);
        return world;
    }

    private static async Task AssertConflictAsync(string code, HttpResponseMessage response)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.Conflict && body.Contains(code), $"{response.StatusCode}: {body}");
    }

    [Fact]
    public async Task Payment_IsRecordedOnce_WithTipAndPlanCommission()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        await world.SqlAsync($"""
            WITH p AS (INSERT INTO platform.subscription_plans VALUES (gen_random_uuid(), 'Plan {Guid.NewGuid():N}', 0, 'TRY', 250, 10, true, NOW(), NOW(), gen_random_uuid()) RETURNING id)
            INSERT INTO platform.tenant_subscriptions SELECT '{world.W.TenantId}', id, NOW() FROM p
            """);
        var options = await world.OptionsAsync();
        Assert.Equal((true, true, true, true, 2000L), (options.IsEnabled, options.CanPayNow, options.TipsEnabled, options.SplitEnabled, options.AvailableMinorUnits));

        var key = Guid.NewGuid().ToString("N");
        var payment = await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await world.StartAsync(1500, 150, key));
        Assert.StartsWith("https://sandbox-cpp.iyzipay.com", payment.PageUrl);
        Assert.Equal(payment.Id, (await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await world.StartAsync(1500, 150, key))).Id);
        Assert.Equal(HttpStatusCode.Conflict, (await world.StartAsync(1400, 0, key)).StatusCode);
        Assert.Equal(500, (await world.OptionsAsync()).AvailableMinorUnits);

        var sent = Assert.Single(world.Iyzico.Payments.Values);
        Assert.Equal(("16.5", "16.5", "TRY", $"https://siparis.example.test/api/v1/payments/iyzico/return/{world.W.TenantId}/{payment.Id}"),
            (sent.Text("price"), sent.Text("paidPrice"), sent.Text("currency"), sent.Text("callbackUrl")));
        Assert.Equal(("+905320000000", "Ayşe"), (sent.Request["buyer"]!["gsmNumber"]!.GetValue<string>(), sent.Request["buyer"]!["name"]!.GetValue<string>()));

        // Yanlış anahtarla dönüş sonuç doğurmaz; doğru dönüşün tekrarı ikinci ödeme yazmaz.
        sent.Status = "SUCCESS";
        var back = await world.ReturnAsync(payment.Id, "yanlis");
        Assert.Equal((HttpStatusCode.SeeOther, $"https://siparis.example.test/?payment={payment.Id}"), (back.StatusCode, back.Headers.Location!.ToString()));
        Assert.Equal("Pending", (await world.GetAsync(payment.Id)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await world.ReturnAsync(payment.Id, sent.Token, Guid.NewGuid())).StatusCode);
        Assert.All(await Task.WhenAll(world.ReturnAsync(payment.Id, sent.Token), world.ReturnAsync(payment.Id, sent.Token)), r => Assert.Equal(HttpStatusCode.SeeOther, r.StatusCode));
        Assert.Equal("Succeeded", (await world.GetAsync(payment.Id)).Status);
        await world.ReconcileAsync();

        var bill = await world.BillAsync();
        Assert.Equal(("PartiallyPaid", 500L), (bill.Status, bill.BalanceMinorUnits));
        var recorded = Assert.Single(bill.Payments);
        Assert.Equal(("Online", 1500L, 150L, "Pool"), (recorded.Method, recorded.AmountMinorUnits, recorded.TipMinorUnits, recorded.TipDestination));
        // %2,5 × 15,00 = 0,375 → 0,38; bahşişten komisyon alınmaz; sabit 0,10 eklenir.
        Assert.Equal((48L, false), ((await world.RowAsync(payment.Id)).CommissionMinorUnits, (await world.RowAsync(payment.Id)).NeedsAttention));
        Assert.Empty(sent.Cancels);

        await KdsTestWorld.ReadAsync<BillDto>(await world.CashAsync(500));
        await using var db = world.W.Db();
        await using var tx = await db.BeginTenantTransactionAsync(world.W.TenantId);
        var account = await db.PaymentAccounts.SingleAsync();
        Assert.DoesNotContain(FakeIyzico.SecretKey, account.ProtectedSecretKey);
        Assert.Equal(("-key", false), (account.ApiKeyHint, account.ProtectedApiKey.Contains(FakeIyzico.ApiKey)));
    }

    [Fact]
    public async Task LatePayment_IsReturnedToTheCard_ExactlyOnce()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        var first = await world.StartOkAsync(2000);
        await KdsTestWorld.ReadAsync<BillDto>(await world.CashAsync(2000));
        Assert.Equal("Reversed", (await world.PayAsync(first)).Status);
        Assert.Equal((1, 0), (world.Iyzico.Last.Cancels.Count, world.Iyzico.Last.Refunds.Count));
        Assert.Equal((2000L, 1), ((await world.BillAsync()).PaidMinorUnits, (await world.BillAsync()).Payments.Count));
    }

    [Theory]
    [InlineData("reject", 0, 1)]
    [InlineData("lose-response", 1, 0)]
    [InlineData("lose-request", 1, 0)]
    public async Task FailedReversal_IsRetriedWithoutReturningTheMoneyTwice(string cancelFault, int cancels, int refunds)
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        var payment = await world.StartOkAsync(2000);
        await KdsTestWorld.ReadAsync<BillDto>(await world.CashAsync(1));
        world.Iyzico.Faults["/payment/cancel"] = cancelFault;
        var status = (await world.PayAsync(payment)).Status;
        if (cancelFault == "reject")
        {
            // Banka aynı gün iptali reddederse tutar iade edilir.
            Assert.Equal("Reversed", status);
        }
        else
        {
            Assert.Equal(("Reversing", true), (status, (await world.RowAsync(payment.Id)).NeedsAttention));
            world.Iyzico.Faults.Clear();
            await world.ReconcileAsync();
            Assert.Equal("Reversed", (await world.GetAsync(payment.Id)).Status);
        }

        await world.ReconcileAsync();
        Assert.Equal((cancels, refunds), (world.Iyzico.Last.Cancels.Count, world.Iyzico.Last.Refunds.Count));
    }

    [Fact]
    public async Task DeclinedAbandonedAndForgottenPayments_AreFollowedUntilTheOutcomeIsKnown()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        // Reddedilen kart sayfada yeniden denenip geçebilir; müşteri geri dönmese de ödeme bulunur.
        var retried = await world.StartOkAsync(500);
        Assert.Equal("Failed", (await world.PayAsync(retried, "FAILURE")).Status);
        world.Iyzico.Last.Status = "SUCCESS";
        await world.ReconcileAsync();
        Assert.Equal("Succeeded", (await world.GetAsync(retried.Id)).Status);

        // Vazgeçilen tutar serbest kalır; yine de ödenirse hesaba sayılır.
        var abandoned = await world.StartOkAsync(1500);
        var abandonedAtProvider = world.Iyzico.Last;
        await AssertConflictAsync("ONLINE_PAYMENT_IN_PROGRESS", await world.StartAsync(1500));
        var released = await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await world.W.SendAsync(HttpMethod.Post, $"{Online}/{abandoned.Id}/abandon", world.Guest, new { }));
        Assert.Equal(("Abandoned", null), (released.Status, released.PageUrl));
        Assert.Equal(1500, (await world.OptionsAsync()).AvailableMinorUnits);
        abandonedAtProvider.Status = "SUCCESS";
        await world.ReconcileAsync();
        Assert.Equal(("Succeeded", 0L), ((await world.GetAsync(abandoned.Id)).Status, (await world.BillAsync()).BalanceMinorUnits));

        // Ödendikten sonra vazgeçilemez.
        var late = await KdsTestWorld.ReadAsync<OnlinePaymentDto>(await world.W.SendAsync(HttpMethod.Post, $"{Online}/{abandoned.Id}/abandon", world.Guest, new { }));
        Assert.Equal("Succeeded", late.Status);
    }

    [Fact]
    public async Task UnpaidPayment_Expires_AndAnUnverifiableResultNeverDoes()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        var forgotten = await world.StartOkAsync(500);
        var broken = await world.StartOkAsync(500);
        world.Iyzico.Last.BreakSignature = true;
        var review = await world.StartOkAsync(500);
        world.Iyzico.Last.FraudStatus = 0;
        var tampered = await world.StartOkAsync(500);
        world.Iyzico.Last.PaidPrice = 1m;
        foreach (var p in new[] { broken, review, tampered }) Assert.Equal("Pending", (await world.PayAsync(p)).Status);

        world.Iyzico.Faults["/payment/iyzipos/checkoutform/auth/ecom/detail"] = "lose-request";
        await world.ReconcileAsync(TimeSpan.FromMinutes(95));
        Assert.Equal("Pending", (await world.GetAsync(forgotten.Id)).Status);
        world.Iyzico.Faults.Clear();
        await world.ReconcileAsync();
        Assert.Equal("Expired", (await world.GetAsync(forgotten.Id)).Status);
        Assert.Equal(("Pending", "SIGNATURE_INVALID", true), ((await world.RowAsync(broken.Id)).Status, (await world.RowAsync(broken.Id)).FailureCode, (await world.RowAsync(broken.Id)).NeedsAttention));
        Assert.Equal(("RESULT_MISMATCH", true), ((await world.RowAsync(tampered.Id)).FailureCode, (await world.RowAsync(tampered.Id)).NeedsAttention));
        Assert.Equal(0, (await world.BillAsync()).PaidMinorUnits);

        // İncelenen ödeme 90 dakikadan sonra da izlenir; onaylanınca hesaba yazılır.
        Assert.Equal(("Pending", "FRAUD_REVIEW", true), ((await world.RowAsync(review.Id)).Status, (await world.RowAsync(review.Id)).FailureCode, (await world.RowAsync(review.Id)).NeedsAttention));
        world.Iyzico.Payments.Values.Single(p => p.Text("conversationId") == review.Id.ToString("D")).FraudStatus = 1;
        await world.ReconcileAsync(TimeSpan.FromHours(2));
        Assert.Equal("Succeeded", (await world.RowAsync(review.Id)).Status);
        Assert.Equal(500, (await world.BillAsync()).PaidMinorUnits);
    }

    [Fact]
    public async Task RevokedKeys_NeverCloseAPaidPayment_AndCanBeReplaced()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        var payment = await world.StartOkAsync(500);
        world.Iyzico.Last.Status = "SUCCESS";
        var account = await KdsTestWorld.ReadAsync<PaymentAccountDto>(await world.W.SendAsync(HttpMethod.Get, "/api/v1/payments/account", world.W.Token("RestaurantAdmin")));
        const string NewKey = "sandbox-synthetic-new-key";

        // Çalışan anahtar, sonucu beklenen ödeme varken değiştirilemez.
        await AssertConflictAsync("ONLINE_PAYMENT_IN_PROGRESS", await world.SaveAccountAsync(NewKey, FakeIyzico.SecretKey, account.ConcurrencyToken));

        world.Iyzico.ActiveKey = NewKey;
        await world.ReconcileAsync(TimeSpan.FromMinutes(95));
        Assert.Equal("Pending", (await world.RowAsync(payment.Id)).Status);
        await KdsTestWorld.ReadAsync<PaymentAccountDto>(await world.SaveAccountAsync(NewKey, FakeIyzico.SecretKey, account.ConcurrencyToken));
        await world.ReconcileAsync(TimeSpan.FromHours(1));
        Assert.Equal("Succeeded", (await world.RowAsync(payment.Id)).Status);
    }

    [Fact]
    public async Task Refund_GoesThroughTheProvider_AndIsNeverRepeatedWhileUncertain()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync();
        await world.PayAsync(await world.StartOkAsync(2000, 100));
        var recorded = (await world.BillAsync()).Payments.Single();
        var provider = world.Iyzico.Last;

        Assert.Equal(1500, (await KdsTestWorld.ReadAsync<BillDto>(await world.RefundAsync(recorded.Id, 500, 100, "iade-1"))).PaidMinorUnits);
        Assert.Equal(1500, (await KdsTestWorld.ReadAsync<BillDto>(await world.RefundAsync(recorded.Id, 500, 100, "iade-1"))).PaidMinorUnits);
        Assert.Equal(6m, Assert.Single(provider.Refunds).Price);

        // Kesin ret kayıt bırakmaz ve aynı istek yeniden denenebilir.
        world.Iyzico.Faults["/payment/refund"] = "reject";
        await AssertConflictAsync("PAYMENT_PROVIDER_REJECTED", await world.RefundAsync(recorded.Id, 300, 0, "iade-2"));
        world.Iyzico.Faults["/payment/refund"] = "lose-response";
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.RefundAsync(recorded.Id, 300, 0, "iade-2"));
        world.Iyzico.Faults.Clear();
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.RefundAsync(recorded.Id, 300, 0, "iade-2"));
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.RefundAsync(recorded.Id, 200, 0, "iade-3"));
        Assert.Equal((1500L, 2), ((await world.BillAsync()).PaidMinorUnits, provider.Refunds.Count));
        await world.ReconcileAsync();
        Assert.Equal((1200L, 2), ((await world.BillAsync()).PaidMinorUnits, provider.Refunds.Count));

        // Sağlayıcıya hiç ulaşmayan iade, süre sonunda yapılmamış sayılır.
        world.Iyzico.Faults["/payment/refund"] = "lose-request";
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.RefundAsync(recorded.Id, 1200, 0, "iade-4"));
        world.Iyzico.Faults.Clear();
        await world.ReconcileAsync();
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.RefundAsync(recorded.Id, 1200, 0, "iade-4"));
        await world.ReconcileAsync(TimeSpan.FromMinutes(31));
        Assert.Equal(0, (await KdsTestWorld.ReadAsync<BillDto>(await world.RefundAsync(recorded.Id, 1200, 0, "iade-4"))).PaidMinorUnits);
        Assert.Equal(21m, provider.Refunds.Sum(r => r.Price));
        Assert.Equal(HttpStatusCode.Conflict, (await world.RefundAsync(recorded.Id, 1, 0, "iade-5")).StatusCode);
    }

    [Fact]
    public async Task Rules_LimitAmountsAttemptsAndAccess()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await OpenBillAsync("""{"OnlinePayments":true,"Tips":false,"SplitBilling":false}""");
        await AssertConflictAsync("BILL_BALANCE_EXCEEDED", await world.StartAsync(2001));
        await AssertConflictAsync("BILLING_FEATURE_DISABLED", await world.StartAsync(1000));
        await AssertConflictAsync("BILLING_FEATURE_DISABLED", await world.StartAsync(2000, 100));
        foreach (var bad in new[] { Payer with { Name = "A" }, Payer with { Email = "adres" }, Payer with { Phone = "123" } })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await world.StartAsync(2000, payer: bad)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.BadRequest, (await world.StartAsync(0)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await world.CashAsync(2000, "Online")).StatusCode);
        world.Iyzico.Faults["/payment/iyzipos/checkoutform/initialize/auth/ecom"] = "reject";
        for (var i = 0; i < 10; i++) await AssertConflictAsync("ONLINE_PAYMENT_UNAVAILABLE", await world.StartAsync(2000));
        await AssertConflictAsync("ONLINE_PAYMENT_TOO_MANY_ATTEMPTS", await world.StartAsync(2000));

        var list = $"/api/v1/payments/branches/{world.W.BranchId}/online";
        Assert.Equal(HttpStatusCode.Forbidden, (await world.W.SendAsync(HttpMethod.Get, list, world.W.Token("Cashier"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.W.SendAsync(HttpMethod.Get, list, world.W.Token("BranchManager", Guid.NewGuid()))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.W.SendAsync(HttpMethod.Get, Online, world.W.Token("Waiter"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await world.W.SendAsync(HttpMethod.Get, $"{Online}/{Guid.NewGuid()}", world.Guest)).StatusCode);
    }

    [Fact]
    public async Task Account_IsVerifiedVersionedAndProtected()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await world.SaveAccountAsync(FakeIyzico.ApiKey, FakeIyzico.SecretKey, role: "BranchManager")).StatusCode);
        await AssertConflictAsync("PAYMENT_PROVIDER_REJECTED", await world.SaveAccountAsync("wrong-synthetic-key", FakeIyzico.SecretKey));
        world.Iyzico.Faults["/payment/bin/check"] = "lose-request";
        await AssertConflictAsync("PAYMENT_PROVIDER_UNCERTAIN", await world.SaveAccountAsync(FakeIyzico.ApiKey, FakeIyzico.SecretKey));
        world.Iyzico.Faults.Clear();
        foreach (var (key, secret) in new[] { (FakeIyzico.ApiKey, null), ((string?)null, (string?)null), ("kisa", "kisa") })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await world.SaveAccountAsync(key, secret)).StatusCode);
        }

        Assert.False((await world.OptionsAsync()).IsEnabled);
        var saved = await KdsTestWorld.ReadAsync<PaymentAccountDto>(await world.SaveAccountAsync(FakeIyzico.ApiKey, FakeIyzico.SecretKey));
        Assert.Equal((true, false, true, "-key", "İstanbul"), (saved.IsAvailable, saved.IsLive, saved.IsConfigured, saved.ApiKeyHint, saved.BillingCity));
        Assert.Equal(HttpStatusCode.PreconditionFailed, (await world.SaveAccountAsync(null, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await world.SaveAccountAsync(null, null, Guid.NewGuid())).StatusCode);
        var updated = await KdsTestWorld.ReadAsync<PaymentAccountDto>(await world.SaveAccountAsync(null, null, saved.ConcurrencyToken));
        Assert.Equal("-key", updated.ApiKeyHint);
        Assert.Equal(1, world.Iyzico.Calls.Count(c => c == "/payment/bin/check") - 2);

        // Bayrak kapalıyken hesap tanımlı olsa da müşteri ödeyemez.
        await world.FlagsAsync("""{"OnlinePayments":false}""");
        Assert.False((await world.OptionsAsync()).IsEnabled);

        await world.FlagsAsync("""{"OnlinePayments":true}""");
        Assert.Equal((true, false), ((await world.OptionsAsync()).IsEnabled, (await world.OptionsAsync()).CanPayNow));
        await world.W.PlaceOrderAsync((world.W.ColaId, 1));
        await AssertConflictAsync("BILL_NOT_REQUESTED", await world.StartAsync(500));
    }
}
