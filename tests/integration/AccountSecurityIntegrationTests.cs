using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Infrastructure.Auth;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Canlı öncesi denetimde bulunan hesap ve rol açıkları; gerçek HTTP, kısıtlı veritabanı rolü ve gerçek oturum denetimiyle.</summary>
public class AccountSecurityIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private const string Password = "DogruParola1!";

    private sealed record World(KdsTestWorld W, WebApplicationFactory<RestaurantOrder.Api.Program> Factory, HttpClient Client, Guid OtherBranch, string Slug) : IAsyncDisposable
    {
        public async Task<object?> SqlAsync(string sql)
        {
            await using var connection = new NpgsqlConnection(W.ConnectionString);
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = sql;
            return await command.ExecuteScalarAsync();
        }

        /// <summary>Roller veritabanında sayıdır: 2 yönetici, 3 müdür, 4 kasa, 7 garson.</summary>
        public async Task<(Guid Id, string Email)> AddPersonAsync(params (int Role, Guid? Branch)[] memberships)
        {
            var id = Guid.NewGuid();
            var email = $"kisi-{id:N}@example.test";
            var hash = new AspNetCorePasswordHasher().HashPassword(Password).Hash;
            await SqlAsync($"INSERT INTO iam.users (id,email,normalized_email,password_hash,status,security_version,failed_login_attempts,created_at_utc,updated_at_utc,concurrency_token) VALUES ('{id}','{email}','{email}','{hash}',2,1,0,NOW(),NOW(),gen_random_uuid())");
            foreach (var (role, branch) in memberships)
            {
                await SqlAsync($"INSERT INTO iam.memberships (id,tenant_id,user_id,role,branch_id,status,is_active,created_at_utc,updated_at_utc,concurrency_token) VALUES (gen_random_uuid(),'{W.TenantId}','{id}',{role},{(branch is null ? "NULL" : $"'{branch}'")},1,true,clock_timestamp(),NOW(),gen_random_uuid())");
            }
            return (id, email);
        }

        public async Task<AuthResult> LoginAsync(string email)
        {
            await using var scope = Factory.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IAuthService>().LoginAsync(new LoginCommand(email, Password, Slug));
        }

        public async Task<AuthResult> RefreshAsync(string token)
        {
            await using var scope = Factory.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IAuthService>().RefreshSessionAsync(token, null, null);
        }

        public async Task<HttpResponseMessage> SendAsync(HttpMethod method, string url, object? body, string? token = null)
        {
            var request = token == null ? new HttpRequestMessage(method, url) : RestaurantConfigTestHelpers.CreateAuthenticatedRequest(method, url, token);
            if (body != null) request.Content = JsonContent.Create(body);
            return await Client.SendAsync(request);
        }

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
            b.ConfigureServices(s => s.AddScoped<ITokenRevocationValidator, DistributedTokenRevocationValidator>());
        });
        var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var w = await KdsTestWorld.CreateAsync(fixture, client);
        var world = new World(w, factory, client, Guid.NewGuid(), $"t-{w.TenantId}");
        await world.SqlAsync($"INSERT INTO tenancy.branches (id, tenant_id, brand_id, name, slug, timezone, currency, status, created_at, concurrency_token) SELECT '{world.OtherBranch}', tenant_id, brand_id, 'Öteki', 'oteki-' || id, timezone, currency, status, NOW(), gen_random_uuid() FROM tenancy.branches WHERE id = '{w.BranchId}'");
        return world;
    }

    private static Task<string> TextAsync(HttpResponseMessage response) => response.Content.ReadAsStringAsync();

    private static async Task<(string Terminal, string Cookie)> EnrollTerminalAsync(World world, string managerToken)
    {
        var enroll = await world.SendAsync(HttpMethod.Post, "/api/v1/terminals/enroll", new { branchId = world.W.BranchId, terminalName = "Kasa" }, managerToken);
        Assert.True(enroll.IsSuccessStatusCode, await TextAsync(enroll));
        var code = JsonDocument.Parse(await TextAsync(enroll)).RootElement.GetProperty("enrollmentCode").GetString();
        var activate = await world.SendAsync(HttpMethod.Post, "/api/v1/terminals/activate", new { enrollmentCode = code, terminalName = "Kasa", deviceIdentifier = "test" });
        Assert.True(activate.IsSuccessStatusCode, await TextAsync(activate));
        var cookies = activate.Headers.GetValues("Set-Cookie").Select(c => c.Split(';')[0]).ToList();
        return (cookies.Single(c => c.StartsWith("restaurant_csrf_token", StringComparison.Ordinal)).Split('=', 2)[1], string.Join("; ", cookies));
    }

    private static async Task<HttpResponseMessage> PinLoginAsync(World world, (string Csrf, string Cookie) terminal, Guid userId, string pin)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/pin/login") { Content = JsonContent.Create(new { userId, pin }) };
        request.Headers.Add("Cookie", terminal.Cookie);
        request.Headers.Add("X-CSRF-Token", Uri.UnescapeDataString(terminal.Csrf));
        return await world.Client.SendAsync(request);
    }

    [Fact]
    public async Task RefreshedSession_KeepsTheRoleAndBranchItWasOpenedWith()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var (id, _) = await world.AddPersonAsync((3, world.OtherBranch), (7, world.W.BranchId));
        var manager = await world.AddPersonAsync((3, world.W.BranchId));
        var terminal = await EnrollTerminalAsync(world, (await world.LoginAsync(manager.Email)).AccessToken);

        // PIN'i yalnızca bu kişinin kendisi veya üstü belirleyebilir; burada kendi garson oturumu varsayılır.
        await using (var scope = world.Factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<IStaffPinAuthService>()
                .SetPinAsync(new(world.W.TenantId), new SetStaffPinCommand(id, world.W.BranchId, "4826"), new(id));
        }

        var login = await PinLoginAsync(world, terminal, id, "4826");
        Assert.True(login.IsSuccessStatusCode, await TextAsync(login));
        var refreshCookie = login.Headers.GetValues("Set-Cookie").First(c => c.StartsWith("restaurant_refresh_token", StringComparison.Ordinal)).Split(';')[0].Split('=', 2)[1];
        var refreshed = await world.RefreshAsync(Uri.UnescapeDataString(refreshCookie));
        Assert.Equal(("Waiter", (Guid?)world.W.BranchId), (refreshed.User.Role, refreshed.User.BranchId));

        // Üyelik kapatılınca oturum, kişinin başka şubedeki üyeliğine tutunamaz.
        await world.SqlAsync($"UPDATE iam.memberships SET is_active = false, status = 3 WHERE user_id = '{id}' AND role = 7");
        await Assert.ThrowsAsync<AuthFailureException>(() => world.RefreshAsync(refreshed.RefreshToken));
    }

    [Fact]
    public async Task BranchManager_CannotInviteOrSetThePinOfSomeoneAtOrAboveTheirLevelElsewhere()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var attacker = await world.AddPersonAsync((3, world.W.BranchId));
        var token = (await world.LoginAsync(attacker.Email)).AccessToken;
        foreach (var victimRole in new (int, Guid?)[] { (3, world.OtherBranch), (2, null) })
        {
            var victim = await world.AddPersonAsync(victimRole);
            var invite = await world.SendAsync(HttpMethod.Post, "/api/v1/staff/invite", new { email = victim.Email, role = "Waiter", branchId = world.W.BranchId }, token);
            Assert.True(invite.StatusCode == HttpStatusCode.Forbidden, await TextAsync(invite));

            // Üyelik başka bir yoldan oluşmuş olsa bile PIN'i müdür belirleyemez.
            await world.SqlAsync($"INSERT INTO iam.memberships (id,tenant_id,user_id,role,branch_id,status,is_active,created_at_utc,updated_at_utc,concurrency_token) VALUES (gen_random_uuid(),'{world.W.TenantId}','{victim.Id}',7,'{world.W.BranchId}',1,true,NOW(),NOW(),gen_random_uuid())");
            var pin = await world.SendAsync(HttpMethod.Post, "/api/v1/auth/pin/set", new { userId = victim.Id, branchId = world.W.BranchId, pin = "1357" }, token);
            Assert.True(pin.StatusCode == HttpStatusCode.Forbidden, await TextAsync(pin));
        }

        // Başka şubenin garsonu davet edilebilir.
        var waiter = await world.AddPersonAsync((7, world.OtherBranch));
        var allowed = await world.SendAsync(HttpMethod.Post, "/api/v1/staff/invite", new { email = waiter.Email, role = "Waiter", branchId = world.W.BranchId }, token);
        Assert.True(allowed.IsSuccessStatusCode, await TextAsync(allowed));
    }

    [Fact]
    public async Task WrongPasswords_LockOnlyThePasswordLogin_AndResetOpensItAgain()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var person = await world.AddPersonAsync((3, world.W.BranchId));
        var session = await world.LoginAsync(person.Email);
        await world.SqlAsync($"UPDATE iam.users SET failed_login_attempts = 4 WHERE id = '{person.Id}'");
        Assert.Equal(HttpStatusCode.Unauthorized, (await world.SendAsync(HttpMethod.Post, "/api/v1/auth/login", new { email = person.Email, password = "yanlis", tenantSlug = world.Slug })).StatusCode);

        await Assert.ThrowsAsync<AuthFailureException>(() => world.LoginAsync(person.Email));
        Assert.Equal("valid", await world.SqlAsync($"SELECT failure_reason FROM iam.validate_token_session('{session.Session.Id}', '{person.Id}', 1)"));
        Assert.Equal(HttpStatusCode.OK, (await world.SendAsync(HttpMethod.Get, "/api/v1/staff", null, session.AccessToken)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await world.SendAsync(HttpMethod.Post, "/api/v1/staff/forgot-password", new { email = person.Email })).StatusCode);
        Assert.Equal(1L, await world.SqlAsync($"SELECT count(*) FROM iam.password_reset_tokens WHERE user_id = '{person.Id}'"));

        // Süre dolunca tek bir yanlış deneme hesabı yeniden kilitlemez.
        await world.SqlAsync($"UPDATE iam.users SET lockout_end_utc = NOW() - interval '1 minute' WHERE id = '{person.Id}'");
        await world.SqlAsync($"SELECT * FROM iam.record_failed_login_attempt('{person.Id}', 5, 15, NOW())");
        Assert.Equal("1 ", await world.SqlAsync($"SELECT failed_login_attempts || ' ' || COALESCE(lockout_end_utc::text, '') FROM iam.users WHERE id = '{person.Id}'"));
        Assert.Equal("BranchManager", (await world.LoginAsync(person.Email)).User.Role);
    }

    [Fact]
    public async Task Login_IgnoresTheTokenOfAnotherSession()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var person = await world.AddPersonAsync((7, world.W.BranchId));
        var guest = RestaurantConfigTestHelpers.GenerateCustomerToken(world.W.TenantId, world.W.BranchId, world.W.SessionId);

        Assert.Equal(HttpStatusCode.Unauthorized, (await world.SendAsync(HttpMethod.Post, "/api/v1/auth/login", new { email = person.Email, password = "yanlis", tenantSlug = world.Slug }, guest)).StatusCode);
        Assert.Equal(1, await world.SqlAsync($"SELECT failed_login_attempts FROM iam.users WHERE id = '{person.Id}'"));
        var login = await world.SendAsync(HttpMethod.Post, "/api/v1/auth/login", new { email = person.Email, password = Password, tenantSlug = world.Slug }, guest);
        Assert.True(login.IsSuccessStatusCode, await TextAsync(login));
    }

    [Fact]
    public async Task DisablingAReinvitedPerson_ClosesTheActiveMembership()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var admin = await world.AddPersonAsync((2, null));
        var person = await world.AddPersonAsync((7, world.W.BranchId));
        var token = (await world.LoginAsync(admin.Email)).AccessToken;
        var disable = new { status = "Disabled", branchId = world.W.BranchId };

        var first = await world.SendAsync(HttpMethod.Post, $"/api/v1/staff/{person.Id}/status", disable, token);
        Assert.True(first.IsSuccessStatusCode, await TextAsync(first));
        var again = await world.SendAsync(HttpMethod.Post, "/api/v1/staff/invite", new { email = person.Email, role = "Waiter", branchId = world.W.BranchId }, token);
        Assert.True(again.IsSuccessStatusCode, await TextAsync(again));
        var second = await world.SendAsync(HttpMethod.Post, $"/api/v1/staff/{person.Id}/status", disable, token);
        Assert.True(second.IsSuccessStatusCode, await TextAsync(second));

        Assert.Equal(0L, await world.SqlAsync($"SELECT count(*) FROM iam.memberships WHERE user_id = '{person.Id}' AND is_active"));
        await Assert.ThrowsAsync<AuthFailureException>(() => world.LoginAsync(person.Email));

        // Aynı kapsamda ikinci etkin üyeliği veritabanı da kabul etmez.
        var active = await world.AddPersonAsync((7, world.W.BranchId));
        await Assert.ThrowsAsync<PostgresException>(() => world.SqlAsync($"INSERT INTO iam.memberships SELECT gen_random_uuid(), tenant_id, user_id, role, branch_id, created_at_utc, updated_at_utc, gen_random_uuid(), is_active, status, display_name FROM iam.memberships WHERE user_id = '{active.Id}'"));
    }

    [Fact]
    public async Task BranchManager_RevokesOnlyTerminalsOfTheirOwnBranch()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var own = (await world.LoginAsync((await world.AddPersonAsync((3, world.W.BranchId))).Email)).AccessToken;
        var foreign = (await world.LoginAsync((await world.AddPersonAsync((3, world.OtherBranch))).Email)).AccessToken;
        await EnrollTerminalAsync(world, own);
        var terminal = await world.SqlAsync($"SELECT id FROM iam.trusted_terminals WHERE tenant_id = '{world.W.TenantId}'");

        Assert.Equal(HttpStatusCode.NotFound, (await world.SendAsync(HttpMethod.Post, $"/api/v1/terminals/{terminal}/revoke", null, foreign)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await world.SendAsync(HttpMethod.Post, $"/api/v1/terminals/{terminal}/revoke", null, own)).StatusCode);
    }

    [Fact]
    public async Task TableQrCode_IsReadOnlyByThoseWhoManageTables()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        var w = await KdsTestWorld.CreateAsync(fixture);
        var customer = RestaurantConfigTestHelpers.GenerateCustomerToken(w.TenantId, w.BranchId, w.SessionId);
        foreach (var suffix in new[] { "/qr", "/qr/metadata" })
        {
            var url = $"/api/v1/floor/branches/{w.BranchId}/tables/{w.TableId}{suffix}";
            foreach (var token in new[] { customer, w.Token("Kitchen"), w.Token("Bar"), w.Token("Waiter"), w.Token("Cashier") })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, url, token)).StatusCode);
            }

            Assert.Equal(HttpStatusCode.OK, (await w.SendAsync(HttpMethod.Get, url, w.Token("BranchManager"))).StatusCode);
        }
    }

    [Fact]
    public async Task PlatformEndpoints_ExistOnlyOnThePlatformAddress()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await KdsTestWorld.CreateAsync(fixture);
        await using var factory = RestaurantConfigTestHelpers.CreateTestFactory(fixture).WithWebHostBuilder(b => b.UseSetting("PLATFORM_HOST", "platform.example.test"));
        using var client = factory.CreateClient();
        async Task<HttpStatusCode> SendAsync(string host, HttpMethod method, string path, object? body = null)
        {
            var request = new HttpRequestMessage(method, path) { Content = body == null ? null : JsonContent.Create(body) };
            request.Headers.Host = host;
            return (await client.SendAsync(request)).StatusCode;
        }

        foreach (var path in new[] { "/api/v1/platform/tenants", "/API/V1/Platform/tenants" })
        {
            Assert.Equal(HttpStatusCode.NotFound, await SendAsync("order.example.test", HttpMethod.Get, path));
            Assert.Equal(HttpStatusCode.Unauthorized, await SendAsync("platform.example.test", HttpMethod.Get, path));
        }

        // İşletme kodu olmadan giriş (Süper Admin) başka adreste parola doğru olsa da hiç denenmez.
        Assert.Equal(HttpStatusCode.Unauthorized, await SendAsync("order.example.test", HttpMethod.Post, "/api/v1/auth/login", new { email = "a@example.test", password = "x" }));
    }
}
