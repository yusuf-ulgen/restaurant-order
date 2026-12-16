using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using RestaurantOrder.Api.Platform;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Floor;
using RestaurantOrder.Application.Platform;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Auth;
using RestaurantOrder.Infrastructure.Platform;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 15 Süper Admin: gerçek giriş, gerçek oturum denetimi ve kısıtlı çalışma zamanı veritabanı rolüyle.</summary>
public class PlatformAdministrationIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private const string Password = "InsecureDevPassword123!";
    private const string Api = "/api/v1/platform";

    private sealed record World(KdsTestWorld W, WebApplicationFactory<RestaurantOrder.Api.Program> Factory, string AdminEmail, string RuntimeConnection) : IAsyncDisposable
    {
        public string Token { get; set; } = string.Empty;

        public async Task<(int ExitCode, string Output)> ProvisionAsync(string? password, params string[] args)
        {
            var output = new StringWriter();
            var code = await SuperAdminCommand.RunAsync(Factory.Services, [SuperAdminProvisioner.CommandName, .. args], new StringReader(password ?? string.Empty), output);
            return (code, output.ToString());
        }

        public async Task<AuthResult> LoginAsync(string email, string? slug = null, string password = Password)
        {
            await using var scope = Factory.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IAuthService>().LoginAsync(new LoginCommand(email, password, slug, "203.0.113.7", "test"));
        }

        public async Task<AuthResult> RefreshAsync(string refreshToken)
        {
            await using var scope = Factory.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IAuthService>().RefreshSessionAsync(refreshToken, null, null);
        }

        public Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, object? body = null, Guid? ifMatch = null, string? token = null) =>
            W.SendAsync(method, Api + path, token ?? Token, body, ifMatch);

        public async Task<T> GetAsync<T>(string path) => await KdsTestWorld.ReadAsync<T>(await SendAsync(HttpMethod.Get, path));

        public Task<HttpResponseMessage> SetStatusAsync(PlatformTenantDto tenant, string status, string? reason = null, Guid? token = null) =>
            SendAsync(HttpMethod.Put, $"/tenants/{tenant.Id}/status", new SetTenantStatusCommand(status, reason), token ?? tenant.ConcurrencyToken);

        public ValueTask DisposeAsync() => Factory.DisposeAsync();
    }

    private async Task<World> CreateWorldAsync(string? adminEmail = null, string? allowedEmails = null, bool acceptSyntheticStaff = false)
    {
        await KdsTestWorld.CreateAsync(fixture);
        var runtime = await fixture.ProvisionTemporaryRuntimeRoleAsync();
        adminEmail ??= $"platform-{Guid.NewGuid():N}@example.test";
        var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Database", runtime);
            b.UseSetting("DATABASE_URL", runtime);
            b.UseSetting("SUPER_ADMIN_EMAILS", allowedEmails ?? $" {adminEmail.ToUpperInvariant()} , other@example.test");
            // Test yardımcısı her personel jetonunu geçerli sayar; gerçek denetim ancak sentetik personel gerekmiyorsa açılır.
            if (!acceptSyntheticStaff) b.ConfigureServices(s => s.AddScoped<ITokenRevocationValidator, DistributedTokenRevocationValidator>());
        });
        return new World(await KdsTestWorld.CreateAsync(fixture, factory.CreateClient()), factory, adminEmail, runtime);
    }

    private async Task<World> SignInAsync(bool acceptSyntheticStaff = false)
    {
        var world = await CreateWorldAsync(acceptSyntheticStaff: acceptSyntheticStaff);
        Assert.Equal(0, (await world.ProvisionAsync(Password, world.AdminEmail)).ExitCode);
        world.Token = (await world.LoginAsync(world.AdminEmail)).AccessToken;
        return world;
    }

    private static CreateTenantCommand NewTenant(string slug, string adminEmail, Guid? planId = null) =>
        new("Deneme Lokantası", slug, "Deneme", "Merkez", "merkez", "Europe/Istanbul", "TRY", adminEmail, "Ayşe Y.", planId);

    private static async Task SqlAsync(string connection, string sql)
    {
        await using var conn = new NpgsqlConnection(connection);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    [Fact]
    public async Task TenantLifecycle_FromOnboardingToSuspensionAndBack()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await SignInAsync();
        var plan = await KdsTestWorld.ReadAsync<SubscriptionPlanDto>(
            await world.SendAsync(HttpMethod.Post, "/plans", new SavePlanCommand($"Plan {Guid.NewGuid():N}", 150_000, "TRY", 250, 100, true)), HttpStatusCode.Created);
        var slug = $"lokanta-{Guid.NewGuid():N}"[..30];
        var adminEmail = $"yonetici-{Guid.NewGuid():N}@example.test";
        var tenant = await KdsTestWorld.ReadAsync<PlatformTenantDto>(
            await world.SendAsync(HttpMethod.Post, "/tenants", NewTenant(slug, adminEmail, plan.Id)), HttpStatusCode.Created);
        Assert.Equal(("Deneme Lokantası", slug, "Active", 1, 0, plan.Name), (tenant.Name, tenant.Slug, tenant.Status, tenant.ActiveBranches, tenant.OpenTables, tenant.PlanName));
        Assert.Equal(1, (await world.GetAsync<List<SubscriptionPlanDto>>("/plans")).Single(p => p.Id == plan.Id).ActiveTenants);

        // Aynı kodla ikinci işletme açılmaz ve yarım kayıt kalmaz.
        var secondEmail = $"ikinci-{Guid.NewGuid():N}@example.test";
        Assert.Equal(HttpStatusCode.Conflict, (await world.SendAsync(HttpMethod.Post, "/tenants", NewTenant(slug, secondEmail))).StatusCode);
        Assert.Equal(1, (await world.GetAsync<PlatformTenantPageDto>($"/tenants?search={slug.ToUpperInvariant()}")).TotalCount);
        Assert.Equal(0, (await world.GetAsync<PlatformTenantPageDto>($"/tenants?search={slug}&status=Suspended")).TotalCount);

        // İlk yönetici davetle hesabını açar ve giriş yapar. Yenilenen davet öncekini geçersiz kılar.
        var mail = world.Factory.Services.GetRequiredService<TestSinkIdentityNotificationSender>();
        Assert.DoesNotContain(mail.Invitations, i => i.Email == secondEmail);
        async Task<HttpStatusCode> InviteAsync(string email, Guid? id = null) =>
            (await world.SendAsync(HttpMethod.Post, $"/tenants/{id ?? tenant.Id}/admin-invitation", new InviteTenantAdminCommand(email, null))).StatusCode;
        async Task<bool> AcceptAsync(string token) => (await world.W.SendAsync(HttpMethod.Post, "/api/v1/staff/accept-invitation", null, new { invitationToken = token, password = Password })).IsSuccessStatusCode;
        var firstToken = mail.Invitations.Single(i => i.Email == adminEmail).InvitationToken;
        Assert.Equal(HttpStatusCode.NoContent, await InviteAsync(adminEmail.ToUpperInvariant()));
        Assert.False(await AcceptAsync(firstToken));
        Assert.True(await AcceptAsync(mail.Invitations.Single(i => i.Email == adminEmail && i.InvitationToken != firstToken).InvitationToken));
        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.BadRequest, HttpStatusCode.NotFound), (await InviteAsync(adminEmail), await InviteAsync("adres-degil"), await InviteAsync(secondEmail, Guid.NewGuid())));
        Assert.Equal(HttpStatusCode.NoContent, await InviteAsync(secondEmail));
        Assert.Contains(mail.Invitations, i => i.Email == secondEmail);
        var owner = await world.LoginAsync(adminEmail, slug);
        async Task<HttpStatusCode> MeAsync(string token) => (await world.W.SendAsync(HttpMethod.Get, "/api/v1/auth/me", token)).StatusCode;
        Assert.Equal(HttpStatusCode.OK, await MeAsync(owner.AccessToken));

        Assert.Equal(HttpStatusCode.BadRequest, (await world.SetStatusAsync(tenant, "Suspended")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await world.SetStatusAsync(tenant, "Closed", "Deneme")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await world.SetStatusAsync(tenant, "Suspended", "Deneme", Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.PreconditionFailed,
            (await world.SendAsync(HttpMethod.Put, $"/tenants/{tenant.Id}/status", new SetTenantStatusCommand("Suspended", "Deneme"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await world.SetStatusAsync(tenant with { Id = Guid.NewGuid() }, "Suspended", "Deneme")).StatusCode);
        var suspended = await KdsTestWorld.ReadAsync<PlatformTenantDto>(await world.SetStatusAsync(tenant, "Suspended", "Ödeme gecikti"));
        Assert.Equal("Suspended", suspended.Status);

        // Açık oturum, yenileme ve yeni giriş birlikte kapanır; Süper Admin etkilenmez.
        Assert.Equal(HttpStatusCode.Unauthorized, await MeAsync(owner.AccessToken));
        await Assert.ThrowsAsync<AuthFailureException>(() => world.RefreshAsync(owner.RefreshToken));
        await Assert.ThrowsAsync<AuthFailureException>(() => world.LoginAsync(adminEmail, slug));

        var active = await KdsTestWorld.ReadAsync<PlatformTenantDto>(await world.SetStatusAsync(suspended, "Active"));
        Assert.Equal("Active", active.Status);
        Assert.Equal(HttpStatusCode.Unauthorized, await MeAsync(owner.AccessToken));
        Assert.Equal(HttpStatusCode.OK, await MeAsync((await world.LoginAsync(adminEmail, slug)).AccessToken));

        // Her adım, yapan kişi ve adresiyle kayıtlıdır.
        var audit = await world.GetAsync<AuditPageDto>($"/audit?tenantId={tenant.Id}");
        Assert.False(audit.HasMore);
        Assert.Equal(["tenant_activated", "tenant_suspended", "tenant_admin_invited", "tenant_admin_invited", "tenant_created"], audit.Items.Where(e => e.Source == "Platform").Select(e => e.EventType));
        var entry = audit.Items.Single(e => e.EventType == "tenant_suspended");
        Assert.Equal((world.AdminEmail, "Deneme Lokantası"), (entry.ActorEmail, entry.TenantName));
        Assert.Contains("gecikti", System.Text.Json.JsonDocument.Parse(entry.DetailsJson!).RootElement.GetProperty("reason").GetString());
        Assert.Contains(audit.Items, e => e.Source == "Tenant" && e.EventType == "login_succeeded" && e.ActorEmail == adminEmail);
        Assert.Equal(["tenant_suspended"], (await world.GetAsync<AuditPageDto>($"/audit?eventType=tenant_suspended&actor={world.AdminEmail}")).Items.Select(e => e.EventType));
        var older = await world.GetAsync<AuditPageDto>($"/audit?tenantId={tenant.Id}&before={Uri.EscapeDataString(entry.CreatedAtUtc.ToString("O"))}&beforeId={entry.Id}");
        Assert.DoesNotContain(older.Items, e => e.Id == entry.Id || e.CreatedAtUtc > entry.CreatedAtUtc);
        Assert.Equal(HttpStatusCode.BadRequest, (await world.SendAsync(HttpMethod.Get, $"/audit?beforeId={entry.Id}")).StatusCode);
    }

    [Fact]
    public async Task Onboarding_RejectsInvalidInput()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await SignInAsync();
        var valid = NewTenant($"gecersiz-{Guid.NewGuid():N}"[..30], "yonetici@example.test");
        foreach (var bad in new[]
                 {
                     valid with { Name = " " }, valid with { Slug = "Büyük Harf" }, valid with { BranchName = new string('a', 201) },
                     valid with { Timezone = "Nowhere/City" }, valid with { AdminEmail = "adres-degil" }, valid with { PlanId = Guid.NewGuid() }
                 })
        {
            var response = await world.SendAsync(HttpMethod.Post, "/tenants", bad);
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"{bad}: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        }

        Assert.Equal(0, (await world.GetAsync<PlatformTenantPageDto>($"/tenants?search={valid.Slug}")).TotalCount);
        foreach (var query in new[] { "page=0", "status=Unknown" }) Assert.Equal(HttpStatusCode.BadRequest, (await world.SendAsync(HttpMethod.Get, $"/tenants?{query}")).StatusCode);
    }

    [Fact]
    public async Task Plans_AreVersioned_AndClosedPlansTakeNoNewTenants()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await SignInAsync();
        var command = new SavePlanCommand($"Standart {Guid.NewGuid():N}", 100_000, "TRY", 200, 50, true);
        var plan = await KdsTestWorld.ReadAsync<SubscriptionPlanDto>(await world.SendAsync(HttpMethod.Post, "/plans", command), HttpStatusCode.Created);
        Assert.Equal(HttpStatusCode.Conflict, (await world.SendAsync(HttpMethod.Post, "/plans", command with { Name = command.Name.ToUpperInvariant() })).StatusCode);
        foreach (var bad in new[] { command with { Name = "" }, command with { MonthlyFeeMinorUnits = -1 }, command with { CommissionBasisPoints = 10_001 }, command with { Currency = "TL" } })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await world.SendAsync(HttpMethod.Post, "/plans", bad)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.OK, (await world.SendAsync(HttpMethod.Put, $"/tenants/{world.W.TenantId}/plan", new AssignPlanCommand(plan.Id))).StatusCode);
        var closed = await KdsTestWorld.ReadAsync<SubscriptionPlanDto>(
            await world.SendAsync(HttpMethod.Put, $"/plans/{plan.Id}", command with { IsActive = false, MonthlyFeeMinorUnits = 120_000 }, plan.ConcurrencyToken));
        Assert.Equal((false, 120_000L, 1), (closed.IsActive, closed.MonthlyFeeMinorUnits, closed.ActiveTenants));
        Assert.Equal(HttpStatusCode.Conflict, (await world.SendAsync(HttpMethod.Put, $"/plans/{plan.Id}", command, plan.ConcurrencyToken)).StatusCode);
        Assert.Equal(HttpStatusCode.PreconditionFailed, (await world.SendAsync(HttpMethod.Put, $"/plans/{plan.Id}", command)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await world.SendAsync(HttpMethod.Put, $"/tenants/{world.W.TenantId}/plan", new AssignPlanCommand(plan.Id))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await world.SendAsync(HttpMethod.Put, $"/tenants/{Guid.NewGuid()}/plan", new AssignPlanCommand(plan.Id))).StatusCode);
    }

    [Fact]
    public async Task Revenue_UsesThePlatformMonth_AndHealthReportsQueues()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await SignInAsync(acceptSyntheticStaff: true);
        // 31 Ocak 23:30 ve 1 Şubat 00:30 (İstanbul) UTC'de aynı gündür. İptal edilen hesap (4) sayılmaz.
        foreach (var (at, total, status) in new[] { ("2025-01-31T20:30:00Z", 1000, 3), ("2025-01-31T21:30:00Z", 2500, 3), ("2025-02-10T10:00:00Z", 900, 4) })
        {
            await SqlAsync(world.W.ConnectionString, $"""
                WITH s AS (
                    INSERT INTO tenancy.dining_sessions (id, tenant_id, branch_id, table_id, status, guest_count, opened_at_utc, activated_at_utc, bill_requested_at_utc, closed_at_utc, created_at_utc, concurrency_token)
                    VALUES (gen_random_uuid(), '{world.W.TenantId}', '{world.W.BranchId}', '{world.W.OtherTableId}', 4, 1, '{at}', '{at}', '{at}', '{at}', '{at}', gen_random_uuid()) RETURNING id)
                INSERT INTO tenancy.bills (id, tenant_id, branch_id, dining_session_id, currency, status, discount_type, discount_value, gross_minor_units, discount_minor_units,
                    net_minor_units, tax_minor_units, service_charge_minor_units, total_minor_units, tax_breakdown, collected_minor_units, refunded_minor_units, concurrency_token,
                    created_at_utc, updated_at_utc, finalized_at_utc)
                SELECT gen_random_uuid(), '{world.W.TenantId}', '{world.W.BranchId}', s.id, 'TRY', {status}, 0, 0, {total}, 0, {total}, 0, 0, {total}, '[]', {total}, 0, gen_random_uuid(),
                    '{at}', '{at}', '{at}' FROM s
                """);
        }

        async Task<TenantVolumeDto> VolumeAsync(int month) =>
            (await world.GetAsync<PlatformRevenueDto>($"/revenue?year=2025&month={month}")).Volumes.Single(v => v.TenantId == world.W.TenantId);
        Assert.Equal((1, 1000L), ((await VolumeAsync(1)).BillCount, (await VolumeAsync(1)).VolumeMinorUnits));
        Assert.Equal((1, 2500L), ((await VolumeAsync(2)).BillCount, (await VolumeAsync(2)).VolumeMinorUnits));
        Assert.Equal(HttpStatusCode.BadRequest, (await world.SendAsync(HttpMethod.Get, "/revenue?year=2025&month=13")).StatusCode);

        await world.W.PlaceOrderAsync((world.W.ColaId, 1));
        var health = await world.GetAsync<PlatformHealthDto>("/health");
        Assert.Equal(["Events", "Push", "Identity", "Printing"], health.Queues.Select(q => q.Queue));
        Assert.True(health.Queues[0].Pending > 0 && health.Queues[0].OldestPendingAtUtc.HasValue);
        Assert.Equal((true, "blue", 60), (health.IsRedisHealthy, health.Instance.Slot, health.Instance.Minutes.Count));
        Assert.True(health.Instance.Minutes.Sum(m => m.Requests) > 0);
    }

    [Fact]
    public async Task PlatformData_RequiresAnActivePlatformSession_EvenInTheDatabase()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await SignInAsync();
        var session = (await world.LoginAsync(world.AdminEmail)).Session.Id;
        var paths = new[] { "/tenants", "/plans", "/revenue?year=2025&month=1", "/audit", "/health" };
        await using var mocked = RestaurantConfigTestHelpers.CreateTestFactory(fixture);
        var client = mocked.CreateClient();
        foreach (var path in paths)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await world.W.SendAsync(HttpMethod.Get, Api + path, null)).StatusCode);

            // Uygulama katmanı oturumu denetlemese bile veritabanı işlevi reddeder.
            foreach (var (token, expected) in new[]
                     {
                         (world.W.Token("RestaurantAdmin"), HttpStatusCode.Forbidden), (world.W.Token("BranchManager"), HttpStatusCode.Forbidden),
                         (RestaurantConfigTestHelpers.GenerateToken(Guid.NewGuid(), Guid.NewGuid(), role: "SuperAdmin"), HttpStatusCode.Forbidden)
                     })
            {
                Assert.Equal(expected, (await client.SendAsync(RestaurantConfigTestHelpers.CreateAuthenticatedRequest(HttpMethod.Get, Api + path, token))).StatusCode);
            }
        }

        async Task AssertDeniedAsync(string sql)
        {
            var error = await Assert.ThrowsAsync<PostgresException>(() => SqlAsync(world.RuntimeConnection, sql));
            Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
        }

        await AssertDeniedAsync("SELECT * FROM platform.audit_events");
        await AssertDeniedAsync("UPDATE platform.subscription_plans SET monthly_fee_minor_units = 0");
        await AssertDeniedAsync($"SELECT * FROM platform.list_tenants('{Guid.NewGuid()}', NULL, NULL, NULL, 10, 0)");
        await SqlAsync(world.RuntimeConnection, $"SELECT * FROM platform.list_tenants('{session}', NULL, NULL, NULL, 10, 0)");
        var appendOnly = await Assert.ThrowsAsync<PostgresException>(() => SqlAsync(world.W.ConnectionString, "DELETE FROM platform.audit_events"));
        Assert.Contains("append-only", appendOnly.MessageText);
    }

    [Fact]
    public async Task SuperAdminAccounts_ComeOnlyFromConfigurationAndTheServerCommand()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        Assert.Equal(2, (await world.ProvisionAsync(Password)).ExitCode);
        Assert.Equal(1, (await world.ProvisionAsync(Password, "superadmin@platform.local")).ExitCode);
        Assert.Equal(1, (await world.ProvisionAsync("kisa", world.AdminEmail)).ExitCode);
        Assert.Equal(1, (await world.ProvisionAsync(null, world.AdminEmail)).ExitCode);
        await Assert.ThrowsAsync<AuthFailureException>(() => world.LoginAsync(world.AdminEmail));

        Assert.Contains("açıldı", (await world.ProvisionAsync(Password, world.AdminEmail)).Output);
        var first = await world.LoginAsync(world.AdminEmail);
        world.Token = first.AccessToken;
        Assert.Equal(HttpStatusCode.OK, (await world.SendAsync(HttpMethod.Get, "/plans")).StatusCode);

        // Parola yenilenince eski oturum ve parola geçersizleşir.
        const string newPassword = "InsecureDevPassword456!";
        Assert.Contains("yenilendi", (await world.ProvisionAsync(newPassword, world.AdminEmail)).Output);
        Assert.Equal(HttpStatusCode.Unauthorized, (await world.SendAsync(HttpMethod.Get, "/plans")).StatusCode);
        await Assert.ThrowsAsync<AuthFailureException>(() => world.LoginAsync(world.AdminEmail));
        var second = await world.LoginAsync(world.AdminEmail, password: newPassword);

        // Listeden çıkarılan kişi oturumunu yenileyemez ve giriş yapamaz.
        await using var removed = await CreateWorldAsync(world.AdminEmail, allowedEmails: "other@example.test");
        await Assert.ThrowsAsync<AuthFailureException>(() => removed.RefreshAsync(second.RefreshToken));
        await Assert.ThrowsAsync<AuthFailureException>(() => removed.LoginAsync(world.AdminEmail, password: newPassword));
        Assert.Equal(HttpStatusCode.Unauthorized, (await removed.SendAsync(HttpMethod.Get, "/plans", token: second.AccessToken)).StatusCode);
    }

    [Fact]
    public async Task SuspendedTenant_ClosesGuestSessionsQrCodesAndPinLogin()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync(acceptSyntheticStaff: true);
        var w = world.W;
        var tenantId = TenantId.From(w.TenantId);
        await using var scope = world.Factory.Services.CreateAsyncScope();
        var qr = (await KdsTestWorld.ReadAsync<TableQrCodeDto>(await w.SendAsync(HttpMethod.Get, $"/api/v1/floor/branches/{w.BranchId}/tables/{w.TableId}/qr", w.Token("RestaurantAdmin")))).Token;
        var waiter = User.Create($"garson-{Guid.NewGuid():N}@example.test", "synthetic-hash", DateTimeOffset.UtcNow);
        await using (var db = w.Db())
        {
            db.Users.Add(waiter);
            db.Memberships.Add(UserMembership.Create(tenantId, waiter.Id, AuthRole.Waiter, new BranchId(w.BranchId), DateTimeOffset.UtcNow));
            await db.SaveChangesAsync();
        }

        var terminals = scope.ServiceProvider.GetRequiredService<ITrustedTerminalService>();
        var pins = scope.ServiceProvider.GetRequiredService<IStaffPinAuthService>();
        var code = await terminals.CreateEnrollmentCodeAsync(tenantId, new EnrollTerminalCommand(w.BranchId, "Kasa", "cihaz-1"), waiter.Id);
        var terminal = await terminals.ActivateTerminalAsync(new ActivateTerminalCommand(code.EnrollmentCode, "cihaz-1", "Kasa"));
        await pins.SetPinAsync(tenantId, new SetStaffPinCommand(waiter.Id.Value, w.BranchId, "2580"), waiter.Id);
        Task<AuthResult> PinLoginAsync() => pins.LoginWithPinAsync(new PinLoginCommand(terminal.TerminalId, terminal.DeviceSecret, waiter.Id.Value, null, "2580"));
        var guest = RestaurantConfigTestHelpers.GenerateCustomerToken(w.TenantId, w.BranchId, w.SessionId);
        async Task<HttpStatusCode> GuestAsync() => (await w.SendAsync(HttpMethod.Get, "/api/v1/auth/me", guest)).StatusCode;
        async Task<HttpStatusCode> QrAsync(string path) => (await w.SendAsync(HttpMethod.Post, $"/api/v1/qr/{path}", null, new { token = qr })).StatusCode;

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.OK), (await GuestAsync(), await QrAsync("resolve"), await QrAsync("exchange")));
        await PinLoginAsync();

        await SqlAsync(w.ConnectionString, $"UPDATE tenancy.tenants SET status = 'Suspended' WHERE id = '{w.TenantId}'");
        Assert.Equal((HttpStatusCode.Unauthorized, HttpStatusCode.BadRequest, HttpStatusCode.BadRequest), (await GuestAsync(), await QrAsync("resolve"), await QrAsync("exchange")));
        await Assert.ThrowsAsync<PinAuthFailureException>(PinLoginAsync);

        // Yalnızca şubesi askıda olan masanın kodu da çalışmaz.
        await SqlAsync(w.ConnectionString, $"UPDATE tenancy.tenants SET status = 'Active' WHERE id = '{w.TenantId}'; UPDATE tenancy.branches SET status = 'Suspended' WHERE id = '{w.BranchId}'");
        Assert.Equal(HttpStatusCode.BadRequest, await QrAsync("exchange"));
    }
}
