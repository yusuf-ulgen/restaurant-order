using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Moq;
using Npgsql;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Floor;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.FeatureFlags;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Auth;
using RestaurantOrder.Infrastructure.Persistence;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 13 hesap, tahsilat, iade ve gün sonu uçlarının gerçek PostgreSQL üzerindeki davranışı.</summary>
public class BillingIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private readonly Guid _waiterId = Guid.NewGuid();

    private async Task<KdsTestWorld> CreateWorldAsync(bool flags = true, HttpClient? client = null)
    {
        var w = await KdsTestWorld.CreateAsync(fixture, client);
        if (flags)
        {
            await using var db = w.Db();
            await using var tx = await db.BeginTenantTransactionAsync(w.TenantId);
            db.BranchFeatureFlags.Add(BranchFeatureFlags.Create(new TenantId(w.TenantId), new BranchId(w.BranchId),
                new Dictionary<string, bool> { [FeatureFlagKey.Tips] = true, [FeatureFlagKey.SplitBilling] = true }));
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }

        return w;
    }

    private string Waiter(KdsTestWorld w, Guid? id = null) =>
        RestaurantConfigTestHelpers.GenerateToken(id ?? _waiterId, Guid.NewGuid(), w.TenantId, w.BranchId, "Waiter");

    private static string Session(KdsTestWorld w, string path) => $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/{path}";

    private static string Days(KdsTestWorld w, string path = "") => $"/api/v1/billing/branches/{w.BranchId}/day-closings{path}";

    private static async Task<BillDto> BillAsync(KdsTestWorld w) =>
        await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Get, Session(w, "bill"), w.Token("Cashier")));

    private static async Task<Guid> SessionTokenAsync(KdsTestWorld w)
    {
        await using var db = w.Db();
        return (await db.DiningSessions.AsNoTracking().SingleAsync(s => s.Id == new DiningSessionId(w.SessionId))).ConcurrencyToken;
    }

    private static async Task RequestBillAsync(KdsTestWorld w)
    {
        var response = await w.SendAsync(HttpMethod.Post, Session(w, "request-bill"), w.Token("Waiter"), new { }, await SessionTokenAsync(w));
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
    }

    private static async Task<HttpResponseMessage> CloseAsync(KdsTestWorld w) =>
        await w.SendAsync(HttpMethod.Post, Session(w, "close"), w.Token("Cashier"), new { }, await SessionTokenAsync(w));

    private static async Task ExecuteSqlAsync(KdsTestWorld w, string sql)
    {
        await using var conn = new NpgsqlConnection(fixtureConnection(w));
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();

        static string fixtureConnection(KdsTestWorld world) => world.ConnectionString;
    }

    private static Task ServeAllAsync(KdsTestWorld w) =>
        ExecuteSqlAsync(w, $"UPDATE tenancy.order_items SET status = 5 WHERE tenant_id = '{w.TenantId}' AND status <> 6");

    private static Task<HttpResponseMessage> PayAsync(KdsTestWorld w, RecordPaymentRequest request, string? token = null, string? key = null) =>
        w.SendAsync(HttpMethod.Post, Session(w, "bill/payments"), token ?? w.Token("Cashier"), request, idempotencyKey: key ?? Guid.NewGuid().ToString("N"));

    private static async Task<BillDto> PayOkAsync(KdsTestWorld w, RecordPaymentRequest request, string? token = null, string? key = null) =>
        await KdsTestWorld.ReadAsync<BillDto>(await PayAsync(w, request, token, key));

    private static Task<HttpResponseMessage> RefundAsync(KdsTestWorld w, Guid paymentId, RefundPaymentRequest request, string? token = null, string? key = null) =>
        w.SendAsync(HttpMethod.Post, Session(w, $"bill/payments/{paymentId}/refunds"), token ?? w.Token("BranchManager"), request,
            idempotencyKey: key ?? Guid.NewGuid().ToString("N"));

    private static async Task AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string? code = null)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == status, $"Beklenen {status}, gelen {(int)response.StatusCode}: {body}");
        if (code != null) Assert.Equal(code, JsonDocument.Parse(body).RootElement.GetProperty("errorCode").GetString());
    }

    private async Task<Guid> SeedStaffAsync(KdsTestWorld w, AuthRole role, string? pin = null)
    {
        await using var db = w.Db();
        await using var tx = await db.BeginTenantTransactionAsync(w.TenantId);
        var now = DateTimeOffset.UtcNow;
        var userId = UserId.New();
        db.Users.Add(User.Create($"staff-{userId.Value:N}@example.test", "InsecureDevPassword123!", now, id: userId));
        db.Memberships.Add(UserMembership.Create(
            new TenantId(w.TenantId), userId, role, new BranchId(w.BranchId), now, initialStatus: UserMembershipStatus.Active));
        if (pin != null)
        {
            var hashed = new PepperedPinHasher(Options.Create(new PinHasherOptions
            {
                PepperKeyId = RestaurantConfigTestHelpers.SharedTestPinPepperKeyId,
                PepperValue = RestaurantConfigTestHelpers.SharedPinPepper
            })).HashPin(pin);
            db.PinCredentials.Add(PinCredential.Create(
                new TenantId(w.TenantId), userId, new BranchId(w.BranchId), hashed.Hash, hashed.AlgorithmVersion, hashed.PepperKeyId, now));
        }

        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return userId.Value;
    }

    /// <summary>Uygulamayı gerçek çalışma zamanı rolüyle çalıştırır; RLS ve dar tablo yetkileri de sınanır.</summary>
    [Fact]
    public async Task FullSettlement_UnderTheRuntimeRole_EndsInABalancedDayReport()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await KdsTestWorld.CreateAsync(fixture);
        var runtime = await fixture.ProvisionTemporaryRuntimeRoleAsync();
        await using var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Database", runtime);
            b.UseSetting("DATABASE_URL", runtime);
            // Gerçek token denetimi, kiracı belirlenmeden önce DbContext'i çözer; istek yine de doğru kiracıyla sürmelidir.
            b.ConfigureServices(services => services.AddScoped(sp =>
            {
                sp.GetRequiredService<RestaurantOrderDbContext>();
                var validator = new Mock<ITokenRevocationValidator>();
                validator.Setup(v => v.ValidateTokenActiveAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
                    .ReturnsAsync(true);
                return validator.Object;
            }));
        });
        var w = await CreateWorldAsync(client: factory.CreateClient());

        var claimed = await KdsTestWorld.ReadAsync<DiningSessionDto>(await w.SendAsync(HttpMethod.Post, Session(w, "claim"), Waiter(w), new { }));
        Assert.Equal(_waiterId, claimed.AssignedWaiterId);
        await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1));
        var helper = await SeedStaffAsync(w, AuthRole.Kitchen);
        await SeedStaffAsync(w, AuthRole.Waiter);
        // Gün sonu ekranı havuz paylarını bu listeyle personele eşler.
        var staff = await KdsTestWorld.ReadAsync<List<StaffMemberDto>>(
            await w.SendAsync(HttpMethod.Get, $"/api/v1/staff?branchId={w.BranchId}", w.Token("BranchManager")));
        Assert.Contains(staff, s => s.UserId == helper && s.Email.EndsWith("@example.test", StringComparison.Ordinal));

        Assert.Equal((2500L, 2500L, "Open"), ((await BillAsync(w)).TotalMinorUnits, (await BillAsync(w)).BalanceMinorUnits, (await BillAsync(w)).Status));
        await AssertErrorAsync(await PayAsync(w, new("Cash", 2500)), HttpStatusCode.Conflict, BillingConflictException.CodeBillNotRequested);
        await RequestBillAsync(w);

        var discounted = await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(HttpMethod.Post, Session(w, "bill/discount"),
            w.Token("BranchManager"), new ApplyDiscountRequest("Percent", 1000, "Gecikme")));
        Assert.Equal((250L, 2250L), (discounted.DiscountMinorUnits, discounted.BalanceMinorUnits));

        // Bir burger: indirimli 1800 tutarın yarısı.
        var burger = discounted.Lines.Single(l => l.ItemName == "Burger");
        Assert.Equal([900L, 900L], burger.RemainingUnitAmounts);
        var afterCard = await PayOkAsync(
            w, new("ExternalPos", 900, 100, "Waiter", Reference: "Slip 42", Items: [new(burger.OrderItemId, 1)]), Waiter(w));
        Assert.Equal(("PartiallyPaid", 1350L, 1), (afterCard.Status, afterCard.BalanceMinorUnits, afterCard.Lines.Single(l => l.ItemName == "Burger").PaidQuantity));

        var paid = await PayOkAsync(w, new("Cash", 1350, 150, "Pool", 2000));
        Assert.Equal(("Paid", 0L, 500L), (paid.Status, paid.BalanceMinorUnits, paid.Payments[^1].ChangeMinorUnits));

        await AssertErrorAsync(await CloseAsync(w), HttpStatusCode.Conflict, BillingConflictException.CodeUnservedItems);
        await ServeAllAsync(w);
        Assert.Equal(HttpStatusCode.OK, (await CloseAsync(w)).StatusCode);

        var refunded = await KdsTestWorld.ReadAsync<BillDto>(await RefundAsync(w, paid.Payments[^1].Id, new(50, 0, "Fazla alındı")));
        Assert.Equal((0L, 50L), (refunded.BalanceMinorUnits, refunded.Payments[^1].RefundedAmountMinorUnits));

        var preview = await KdsTestWorld.ReadAsync<DayClosingPreviewDto>(await w.SendAsync(HttpMethod.Get, Days(w, "/preview"), w.Token("BranchManager")));
        Assert.Equal((0, 2250L, 150L), (preview.OpenSessionCount, preview.Report.TotalSalesMinorUnits, preview.Report.TipPoolMinorUnits));

        var request = new CloseDayRequest(1000, 2450, [new(helper, 480)]);
        var closing = await KdsTestWorld.ReadAsync<DayClosingDto>(
            await w.SendAsync(HttpMethod.Post, Days(w), w.Token("BranchManager"), request, idempotencyKey: "gun-1"));
        Assert.Equal((1, 2450L, 0L), (closing.SequenceNumber, closing.Report.Cash!.ExpectedMinorUnits, closing.Report.Cash.DifferenceMinorUnits));
        Assert.Equal(new StaffTipTotal(_waiterId, 100), Assert.Single(closing.Report.WaiterTips));
        Assert.Equal(new TipPoolShare(helper, 480, 150), Assert.Single(closing.Report.TipPoolShares));

        var replay = await KdsTestWorld.ReadAsync<DayClosingDto>(
            await w.SendAsync(HttpMethod.Post, Days(w), w.Token("BranchManager"), request, idempotencyKey: "gun-1"));
        Assert.Equal(closing.Id, replay.Id);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, Days(w), w.Token("BranchManager"), request with { CountedCashMinorUnits = 1 }, idempotencyKey: "gun-1"), HttpStatusCode.Conflict);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, Days(w), w.Token("BranchManager"), new CloseDayRequest(0, 0), idempotencyKey: "gun-2"),
            HttpStatusCode.Conflict, BillingConflictException.CodeNothingToClose);

        // Raporlanmış ödemenin sonradan iadesi bir sonraki rapora girer.
        await KdsTestWorld.ReadAsync<BillDto>(await RefundAsync(w, paid.Payments[0].Id, new(100, 100, "Şikâyet")));
        var second = await KdsTestWorld.ReadAsync<DayClosingDto>(
            await w.SendAsync(HttpMethod.Post, Days(w), w.Token("RestaurantAdmin"), new CloseDayRequest(0, 0), idempotencyKey: "gun-3"));
        var card = second.Report.Payments.Single(p => p.Method == "ExternalPos");
        Assert.Equal((2, 0L, -200L), (second.SequenceNumber, second.Report.TotalSalesMinorUnits, card.NetMinorUnits));
        Assert.Equal(closing.ClosedAtUtc, second.PeriodStartUtc!.Value, TimeSpan.FromMilliseconds(1));
        var list = await KdsTestWorld.ReadAsync<List<DayClosingDto>>(await w.SendAsync(HttpMethod.Get, Days(w), w.Token("BranchManager")));
        Assert.Equal([2, 1], list.Select(c => c.SequenceNumber));
    }

    [Fact]
    public async Task ConcurrentPayments_NeverExceedTheBalance_AndReplaysAreRecordedOnce()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1));
        await RequestBillAsync(w);

        var same = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => PayAsync(w, new("Cash", 400), key: "ayni")));
        Assert.All(same, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        var bill = await BillAsync(w);
        Assert.Equal(600, bill.BalanceMinorUnits);
        Assert.Single(bill.Payments);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 300), key: "ayni"), HttpStatusCode.Conflict);

        var racing = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => PayAsync(w, new("Cash", 400))));
        Assert.Equal(1, racing.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.Equal(4, racing.Count(r => r.StatusCode == HttpStatusCode.Conflict));
        Assert.Equal(200, (await BillAsync(w)).BalanceMinorUnits);

        var paymentId = bill.Payments[0].Id;
        var refunds = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => RefundAsync(w, paymentId, new(300, 0, "Yarış"))));
        Assert.Equal(1, refunds.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.Equal(500, (await BillAsync(w)).BalanceMinorUnits);

        await using var db = w.Db();
        Assert.Equal(3, await db.OperationalOutbox.CountAsync(m => m.EventType == "bill.updated" && m.TenantId == w.TenantId));
    }

    [Fact]
    public async Task Permissions_LimitCashCardDiscountRefundAndReports()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1));
        await RequestBillAsync(w);
        var card = new RecordPaymentRequest("ExternalPos", 100);

        // Garson: sahipsiz masada POS yok, masayı üstlenince var; nakit hiç yok.
        await AssertErrorAsync(await PayAsync(w, card, Waiter(w)), HttpStatusCode.Forbidden);
        Assert.Equal(HttpStatusCode.OK, (await w.SendAsync(HttpMethod.Post, Session(w, "claim"), Waiter(w), new { })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await w.SendAsync(HttpMethod.Post, Session(w, "claim"), Waiter(w), new { })).StatusCode);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, Session(w, "claim"), Waiter(w, Guid.NewGuid()), new { }), HttpStatusCode.Conflict);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, Session(w, "claim"), w.Token("Cashier"), new { }), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 100), Waiter(w)), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await PayAsync(w, card, Waiter(w, Guid.NewGuid())), HttpStatusCode.Forbidden);
        var bill = await PayOkAsync(w, card, Waiter(w));
        var paymentId = bill.Payments.Single().Id;

        // İndirim ve iade: kasiyer tek başına yapamaz, müdür PIN'iyle yapar.
        var managerId = await SeedStaffAsync(w, AuthRole.BranchManager, "4567");
        var discountUrl = Session(w, "bill/discount");
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, discountUrl, w.Token("Cashier"), new ApplyDiscountRequest("Amount", 50, "x")), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Post, discountUrl, w.Token("Cashier"), new ApplyDiscountRequest("Amount", 50, "x", managerId, "0000")), HttpStatusCode.Forbidden);
        var discounted = await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(
            HttpMethod.Post, discountUrl, w.Token("Cashier"), new ApplyDiscountRequest("Amount", 50, "İkram", managerId, "4567")));
        Assert.Equal(950, discounted.TotalMinorUnits);
        Assert.Null((await KdsTestWorld.ReadAsync<BillDto>(await w.SendAsync(
            HttpMethod.Post, discountUrl, w.Token("BranchManager"), new ApplyDiscountRequest("None")))).Discount);

        await AssertErrorAsync(await RefundAsync(w, paymentId, new(100, 0, "x"), w.Token("Cashier")), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await RefundAsync(w, paymentId, new(100, 0, "x", managerId, "4567"), w.Token("Kitchen")), HttpStatusCode.Forbidden);
        await KdsTestWorld.ReadAsync<BillDto>(await RefundAsync(w, paymentId, new(100, 0, "Yanlış masa", managerId, "4567"), w.Token("Cashier"), "iade-1"));
        Assert.Equal(1000, (await KdsTestWorld.ReadAsync<BillDto>(
            await RefundAsync(w, paymentId, new(100, 0, "Yanlış masa", managerId, "4567"), w.Token("Cashier"), "iade-1"))).BalanceMinorUnits);
        await AssertErrorAsync(await RefundAsync(w, Guid.NewGuid(), new(1, 0, "x")), HttpStatusCode.NotFound);

        await using (var db = w.Db())
        {
            var refund = await db.BillRefunds.AsNoTracking().SingleAsync();
            Assert.Equal((managerId, "BranchManager"), (refund.AuthorizedByUserId, refund.AuthorizedByRole));
            Assert.Equal(2, await db.SecurityAuditEvents.CountAsync(e => e.EventType == SecurityAuditEventType.BillDiscountChanged));
        }

        foreach (var role in new[] { "Cashier", "Waiter", "Kitchen" })
        {
            await AssertErrorAsync(await w.SendAsync(HttpMethod.Get, Days(w, "/preview"), w.Token(role)), HttpStatusCode.Forbidden);
        }

        await AssertErrorAsync(await w.SendAsync(HttpMethod.Get, Session(w, "bill"), w.Token("Kitchen")), HttpStatusCode.Forbidden);
        Assert.Equal(HttpStatusCode.Unauthorized, (await w.SendAsync(HttpMethod.Get, Session(w, "bill"), null)).StatusCode);
    }

    [Fact]
    public async Task TenantAndBranchIsolation_HidesBillsAndReports()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        var other = await CreateWorldAsync(client: w.Client);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        await RequestBillAsync(w);
        await PayOkAsync(w, new("Cash", 100));

        Assert.Contains((await w.SendAsync(HttpMethod.Get, Session(w, "bill"), other.Token("RestaurantAdmin"))).StatusCode, new[] { HttpStatusCode.NotFound, HttpStatusCode.Forbidden });
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Get, Session(w, "bill"), w.Token("Cashier", Guid.NewGuid())), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 100), other.Token("Cashier")), HttpStatusCode.Forbidden);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Get, Days(w, "/preview"), other.Token("BranchManager")), HttpStatusCode.Forbidden);

        await using var conn = new NpgsqlConnection(await fixture.ProvisionTemporaryRuntimeRoleAsync());
        await conn.OpenAsync();
        Assert.Equal(1, await CountAsync(w.TenantId));
        Assert.Equal(0, await CountAsync(other.TenantId));

        // Para kayıtları uygulama rolüyle silinemez veya değiştirilemez.
        foreach (var sql in new[]
                 {
                     "DELETE FROM tenancy.bill_payments", "UPDATE tenancy.bill_payments SET amount_minor_units = 1", "DELETE FROM tenancy.bills",
                     "UPDATE tenancy.bill_refunds SET amount_minor_units = 1", "DELETE FROM tenancy.bill_refunds",
                     "UPDATE tenancy.day_closings SET sequence_number = 9", "DELETE FROM tenancy.day_closings"
                 })
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            Assert.Equal("42501", (await Assert.ThrowsAsync<PostgresException>(() => cmd.ExecuteNonQueryAsync())).SqlState);
        }

        async Task<long> CountAsync(Guid tenant)
        {
            await using var tx = await conn.BeginTransactionAsync();
            await using (var set = new NpgsqlCommand($"SELECT set_config('app.current_tenant_id', '{tenant}', true)", conn, tx)) await set.ExecuteScalarAsync();
            await using var count = new NpgsqlCommand("SELECT count(*) FROM tenancy.bill_payments", conn, tx);
            return (long)(await count.ExecuteScalarAsync())!;
        }
    }

    [Fact]
    public async Task ItemPayments_RequireTheExactAmount_AndAreReleasedByAFullRefund()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await w.PlaceOrderAsync((w.BurgerId, 2), (w.ColaId, 1));
        await RequestBillAsync(w);
        var burger = (await BillAsync(w)).Lines.Single(l => l.ItemName == "Burger").OrderItemId;

        await AssertErrorAsync(await PayAsync(w, new("Cash", 999, Items: [new(burger, 1)])), HttpStatusCode.Conflict, BillingConflictException.CodeAmountMismatch);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 3000, Items: [new(burger, 3)])), HttpStatusCode.Conflict, BillingConflictException.CodeItemsAlreadyPaid);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 1000, Items: [new(Guid.NewGuid(), 1)])), HttpStatusCode.BadRequest);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 2000, Items: [new(burger, 1), new(burger, 1)])), HttpStatusCode.BadRequest);

        var bill = await PayOkAsync(w, new("Cash", 2000, Items: [new(burger, 2)]));
        await AssertErrorAsync(await PayAsync(w, new("Cash", 100, Items: [new(burger, 1)])), HttpStatusCode.Conflict, BillingConflictException.CodeItemsAlreadyPaid);
        var released = await KdsTestWorld.ReadAsync<BillDto>(await RefundAsync(w, bill.Payments[0].Id, new(2000, 0, "Kart ile ödenecek")));
        Assert.Equal(0, released.Lines.Single(l => l.OrderItemId == burger).PaidQuantity);
        Assert.Equal(500, (await PayOkAsync(w, new("ExternalPos", 2000, Items: [new(burger, 2)]))).BalanceMinorUnits);
    }

    [Fact]
    public async Task InvalidRequests_AndDisabledFeatures_AreRejectedWithoutRecordingMoney()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync(flags: false);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        await RequestBillAsync(w);

        await AssertErrorAsync(await PayAsync(w, new("Cash", 400)), HttpStatusCode.Conflict, BillingConflictException.CodeFeatureDisabled);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 1000, 100, "Pool")), HttpStatusCode.Conflict, BillingConflictException.CodeFeatureDisabled);
        await AssertErrorAsync(await PayAsync(w, new("1", 1000)), HttpStatusCode.BadRequest);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 1000), key: " "), HttpStatusCode.BadRequest);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 1000), key: new string('k', 101)), HttpStatusCode.BadRequest);
        await AssertErrorAsync(await PayAsync(w, new("ExternalPos", 1000, Reference: "4111111111111111")), HttpStatusCode.BadRequest);
        var bill = await BillAsync(w);
        Assert.Equal((1000L, false, false), (bill.BalanceMinorUnits, bill.TipsEnabled, bill.SplitEnabled));
        Assert.Empty(bill.Payments);

        await ServeAllAsync(w);
        await AssertErrorAsync(await CloseAsync(w), HttpStatusCode.Conflict, BillingConflictException.CodeUnpaidBalance);
        Assert.Equal("Paid", (await PayOkAsync(w, new("Cash", 1000))).Status);
        Assert.Equal(HttpStatusCode.OK, (await CloseAsync(w)).StatusCode);
    }

    [Fact]
    public async Task CancelledItems_AreNotCharged_AndCannotDropTheBillBelowThePaidAmount()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        var first = await w.PlaceOrderAsync((w.BurgerId, 1));
        var second = await w.PlaceOrderAsync((w.ColaId, 1));
        Task<HttpResponseMessage> CancelAsync(StaffOrderResponseDto o) => w.SendAsync(
            HttpMethod.Post, Session(w, $"orders/{o.Id}/items/{o.Items[0].Id}/cancel"), w.Token("BranchManager"),
            new CancelOrderItemRequest("Müşteri vazgeçti"), o.ConcurrencyToken);

        await RequestBillAsync(w);
        await PayOkAsync(w, new("Cash", 1000));
        var cancelled = await CancelAsync(second);
        Assert.True(cancelled.IsSuccessStatusCode, await cancelled.Content.ReadAsStringAsync());
        Assert.Equal(("Paid", 1000L), ((await BillAsync(w)).Status, (await BillAsync(w)).TotalMinorUnits));
        await AssertErrorAsync(await CancelAsync(first), HttpStatusCode.Conflict, BillingConflictException.CodeOverpaid);
        Assert.Equal(1000, (await BillAsync(w)).TotalMinorUnits);
    }

    [Fact]
    public async Task ClosingASession_CompletesOpenServiceCalls_AndNeedsNoBillWithoutOrders()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await using (var db = w.Db())
        {
            await using var tx = await db.BeginTenantTransactionAsync(w.TenantId);
            db.ServiceRequests.Add(ServiceRequest.Create(
                new TenantId(w.TenantId), new BranchId(w.BranchId), new DiningSessionId(w.SessionId), new RestaurantTableId(w.TableId),
                ServiceRequestType.Waiter, null, "cagri-1"));
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }

        await RequestBillAsync(w);
        await AssertErrorAsync(await PayAsync(w, new("Cash", 1)), HttpStatusCode.BadRequest);
        Assert.Equal(HttpStatusCode.OK, (await CloseAsync(w)).StatusCode);
        await using var check = w.Db();
        Assert.Equal(ServiceRequestStatus.Completed, (await check.ServiceRequests.AsNoTracking().SingleAsync()).Status);
        Assert.Empty(await check.Bills.AsNoTracking().ToListAsync());
    }

    [Fact]
    public async Task Customer_SeesOnlyTheirOwnBill_WithoutStaffDetails()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await CreateWorldAsync();
        await w.PlaceOrderAsync((w.BurgerId, 1), (w.ColaId, 2));
        await RequestBillAsync(w);
        await PayOkAsync(w, new("Cash", 500));

        var customer = RestaurantConfigTestHelpers.GenerateCustomerToken(w.TenantId, w.BranchId, w.SessionId);
        var response = await w.SendAsync(HttpMethod.Get, "/api/v1/customer/bill", customer);
        var raw = await response.Content.ReadAsStringAsync();
        var bill = await KdsTestWorld.ReadAsync<CustomerBillDto>(response);
        Assert.Equal((2000L, 500L, 1500L, 2), (bill.TotalMinorUnits, bill.PaidMinorUnits, bill.BalanceMinorUnits, bill.Lines.Count));
        Assert.DoesNotContain("waiter", raw, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("payments", raw, StringComparison.OrdinalIgnoreCase);

        var stranger = RestaurantConfigTestHelpers.GenerateCustomerToken(w.TenantId, w.BranchId, Guid.NewGuid());
        Assert.NotEqual(HttpStatusCode.OK, (await w.SendAsync(HttpMethod.Get, "/api/v1/customer/bill", stranger)).StatusCode);
        await AssertErrorAsync(await w.SendAsync(HttpMethod.Get, Session(w, "bill"), customer), HttpStatusCode.Forbidden);
    }
}
