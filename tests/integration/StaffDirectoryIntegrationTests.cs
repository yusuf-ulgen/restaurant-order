using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RestaurantOrder.Api.Auth;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Auth;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Faz 14 personel dizini: davet, rol, durum ve PIN kuralları (çalışma zamanı veritabanı rolüyle).</summary>
public class StaffDirectoryIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private const string Password = "InsecureDevPassword123!";

    private sealed record World(KdsTestWorld W, WebApplicationFactory<RestaurantOrder.Api.Program> Factory) : IAsyncDisposable
    {
        public TestSinkIdentityNotificationSender Mail => Factory.Services.GetRequiredService<TestSinkIdentityNotificationSender>();

        public string InvitationToken(string email) => Mail.Invitations.Where(i => i.Email == email).OrderByDescending(i => i.SentAtUtc).First().InvitationToken;

        public async Task<List<StaffMemberDto>> ListAsync(string role = "BranchManager") =>
            await KdsTestWorld.ReadAsync<List<StaffMemberDto>>(await W.SendAsync(HttpMethod.Get, $"/api/v1/staff?branchId={W.BranchId}", W.Token(role)));

        public async Task<StaffMemberDto> InviteAsync(string role, string actor = "RestaurantAdmin", string? name = null, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var email = $"davet-{Guid.NewGuid():N}@example.test";
            var response = await W.SendAsync(HttpMethod.Post, "/api/v1/staff/invite", W.Token(actor), new InviteStaffApiRequest(email, role, W.BranchId, name));
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, body);
            return expected == HttpStatusCode.OK ? (await ListAsync("RestaurantAdmin")).Single(s => s.Email == email) : null!;
        }

        public Task<HttpResponseMessage> UpdateAsync(StaffMemberDto staff, string role, string actor, string? name = null, Guid? token = null) =>
            W.SendAsync(HttpMethod.Put, $"/api/v1/staff/{staff.UserId}", W.Token(actor), new UpdateStaffApiRequest(role, name, staff.BranchId), token ?? staff.ConcurrencyToken);

        public async Task<HttpStatusCode> PostAsync(string path, object body, string? token = null) =>
            (await W.SendAsync(HttpMethod.Post, path, token, body)).StatusCode;

        public Task<HttpStatusCode> SetPinAsync(Guid userId, string token, string pin = "2580", Guid? branchId = null) =>
            PostAsync("/api/v1/auth/pin/set", new { userId, branchId = branchId ?? W.BranchId, pin }, token);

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

    [Fact]
    public async Task Invitation_CanBeAcceptedOnce_AndANewLinkReplacesTheOldOne()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var waiter = await world.InviteAsync("Waiter", name: "  Ayşe Y. ");
        Assert.Equal(("Ayşe Y.", true, false, "Waiter", "Active"), (waiter.DisplayName, waiter.IsInvitationPending, waiter.HasPin, waiter.Role, waiter.Status));

        var firstLink = world.InvitationToken(waiter.Email);
        var resend = $"/api/v1/staff/{waiter.UserId}/resend-invitation";
        Assert.Equal(HttpStatusCode.OK, await world.PostAsync(resend, new ResendInvitationApiRequest(world.W.BranchId), world.W.Token("BranchManager")));
        var secondLink = world.InvitationToken(waiter.Email);
        Assert.NotEqual(firstLink, secondLink);

        const string accept = "/api/v1/staff/accept-invitation";
        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync(accept, new AcceptInvitationApiRequest(firstLink, Password)));
        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync(accept, new AcceptInvitationApiRequest(secondLink, "kisa")));
        Assert.Equal(HttpStatusCode.OK, await world.PostAsync(accept, new AcceptInvitationApiRequest(secondLink, Password)));
        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync(accept, new AcceptInvitationApiRequest(secondLink, Password)));
        Assert.False((await world.ListAsync()).Single(s => s.UserId == waiter.UserId).IsInvitationPending);
        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync(resend, new ResendInvitationApiRequest(world.W.BranchId), world.W.Token("BranchManager")));
    }

    [Fact]
    public async Task SuspendedStaff_CannotRegainAccessWithAnOldInvitation()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var waiter = await world.InviteAsync("Waiter");
        var link = world.InvitationToken(waiter.Email);
        Assert.Equal(HttpStatusCode.OK, await world.PostAsync(
            $"/api/v1/staff/{waiter.UserId}/status", new UpdateStaffStatusApiRequest("Suspended", world.W.BranchId), world.W.Token("BranchManager")));

        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync("/api/v1/staff/accept-invitation", new AcceptInvitationApiRequest(link, Password)));
        Assert.Equal("Suspended", (await world.ListAsync()).Single(s => s.UserId == waiter.UserId).Status);
        Assert.Equal(HttpStatusCode.BadRequest, await world.PostAsync(
            $"/api/v1/staff/{waiter.UserId}/resend-invitation", new ResendInvitationApiRequest(world.W.BranchId), world.W.Token("BranchManager")));
        Assert.Equal(HttpStatusCode.BadRequest, await world.SetPinAsync(waiter.UserId, world.W.Token("BranchManager")));
    }

    [Fact]
    public async Task RoleAndNameChanges_FollowTheHierarchy_AndCloseOldSessions()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        var waiter = await world.InviteAsync("Waiter", "BranchManager");
        var manager = await world.InviteAsync("BranchManager");
        await world.InviteAsync("BranchManager", "BranchManager", expected: HttpStatusCode.Forbidden);
        await world.InviteAsync("Waiter", name: new string('x', 81), expected: HttpStatusCode.BadRequest);

        Guid sessionId;
        await using (var db = w.Db())
        {
            await using var tx = await db.BeginTenantTransactionAsync(w.TenantId);
            var membership = await db.Memberships.SingleAsync(m => m.UserId == new UserId(waiter.UserId));
            var session = AuthSession.Create(new TenantId(w.TenantId), membership.UserId, membership.Id, new BranchId(w.BranchId), AuthenticationMethod.Password, TimeSpan.FromHours(1), DateTimeOffset.UtcNow);
            db.Set<AuthSession>().Add(session);
            sessionId = session.Id;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }

        async Task<bool> IsRevokedAsync()
        {
            await using var db = w.Db();
            return (await db.Set<AuthSession>().AsNoTracking().SingleAsync(s => s.Id == sessionId)).IsRevoked;
        }

        // Yalnızca ad değişince oturum açık kalır; rol değişince kapanır.
        var renamed = await KdsTestWorld.ReadAsync<StaffMemberDto>(await world.UpdateAsync(waiter, "Waiter", "BranchManager", "Mehmet"));
        Assert.Equal("Mehmet", renamed.DisplayName);
        Assert.False(await IsRevokedAsync());
        Assert.Equal(HttpStatusCode.Conflict, (await world.UpdateAsync(waiter, "Cashier", "BranchManager")).StatusCode);
        Assert.Equal("Cashier", (await KdsTestWorld.ReadAsync<StaffMemberDto>(await world.UpdateAsync(renamed, "Cashier", "BranchManager", "Mehmet"))).Role);
        Assert.True(await IsRevokedAsync());

        var current = (await world.ListAsync()).Single(s => s.UserId == waiter.UserId);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.UpdateAsync(current, "BranchManager", "BranchManager")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.UpdateAsync(current, "RestaurantAdmin", "RestaurantAdmin")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.UpdateAsync(current, "Customer", "RestaurantAdmin")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await world.UpdateAsync(current, "99", "RestaurantAdmin")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.UpdateAsync(manager, "Waiter", "BranchManager")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await world.UpdateAsync(manager, "Waiter", "RestaurantAdmin")).StatusCode);
        Assert.Equal(HttpStatusCode.PreconditionFailed, (await w.SendAsync(HttpMethod.Put, $"/api/v1/staff/{waiter.UserId}", w.Token("BranchManager"),
            new UpdateStaffApiRequest("Waiter", null, w.BranchId))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await world.UpdateAsync(current, "Waiter", "Waiter")).StatusCode);

        var other = await KdsTestWorld.CreateAsync(fixture, w.Client);
        Assert.Equal(HttpStatusCode.NotFound, (await other.SendAsync(HttpMethod.Put, $"/api/v1/staff/{waiter.UserId}", other.Token("RestaurantAdmin"),
            new UpdateStaffApiRequest("Waiter", null, w.BranchId), current.ConcurrencyToken)).StatusCode);
    }

    [Fact]
    public async Task ManagerPin_CannotBeSetByAnotherManager_AndOnlyManagersWithPinsAreListed()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        var waiter = await world.InviteAsync("Waiter");
        var manager = await world.InviteAsync("BranchManager", name: "Zeynep Müdür");
        var unnamed = await world.InviteAsync("BranchManager");
        string TokenOf(StaffMemberDto s) => RestaurantConfigTestHelpers.GenerateToken(s.UserId, Guid.NewGuid(), w.TenantId, w.BranchId, s.Role);

        Assert.Equal(HttpStatusCode.OK, await world.SetPinAsync(waiter.UserId, TokenOf(manager)));
        Assert.Equal(HttpStatusCode.Forbidden, await world.SetPinAsync(manager.UserId, TokenOf(unnamed)));
        Assert.Equal(HttpStatusCode.Forbidden, await world.SetPinAsync(manager.UserId, TokenOf(waiter)));
        Assert.Equal(HttpStatusCode.OK, await world.SetPinAsync(manager.UserId, TokenOf(manager)));
        Assert.Equal(HttpStatusCode.BadRequest, await world.SetPinAsync(manager.UserId, TokenOf(manager), "12a4"));
        Assert.Equal(HttpStatusCode.NotFound, await world.SetPinAsync(manager.UserId, TokenOf(manager), branchId: Guid.NewGuid()));
        Assert.Equal(HttpStatusCode.NotFound, await world.SetPinAsync(Guid.NewGuid(), w.Token("RestaurantAdmin")));

        async Task<List<SupervisorDto>> SupervisorsAsync() => await KdsTestWorld.ReadAsync<List<SupervisorDto>>(
            await w.SendAsync(HttpMethod.Get, $"/api/v1/staff/branches/{w.BranchId}/supervisors", w.Token("Waiter")));
        Assert.Equal(new SupervisorDto(manager.UserId, "Zeynep Müdür"), Assert.Single(await SupervisorsAsync()));
        Assert.Equal(HttpStatusCode.OK, await world.SetPinAsync(unnamed.UserId, w.Token("RestaurantAdmin")));
        var names = await SupervisorsAsync();
        Assert.Equal(2, names.Count);
        Assert.All(names, n => Assert.DoesNotContain("@", n.DisplayName, StringComparison.Ordinal));
        Assert.Equal([waiter.UserId, manager.UserId, unnamed.UserId], (await world.ListAsync()).Where(s => s.HasPin).OrderBy(s => s.CreatedAtUtc).Select(s => s.UserId));

        Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, $"/api/v1/staff/branches/{w.BranchId}/supervisors", w.Token("Kitchen"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await w.SendAsync(HttpMethod.Get, $"/api/v1/staff/branches/{Guid.NewGuid()}/supervisors", w.Token("Waiter"))).StatusCode);
    }

    [Fact]
    public async Task WaiterName_AppearsOnTheKitchenTicketAndPrintedSlip()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;
        await using var world = await CreateWorldAsync();
        var w = world.W;
        var waiter = await world.InviteAsync("Waiter", name: "Ayşe");
        var token = RestaurantConfigTestHelpers.GenerateToken(waiter.UserId, Guid.NewGuid(), w.TenantId, w.BranchId, "Waiter");
        await using var printer = new FakePrinter();
        Assert.Equal(HttpStatusCode.Created, (await w.SendAsync(HttpMethod.Post, $"/api/v1/printing/branches/{w.BranchId}/printers", w.Token("BranchManager"),
            new RestaurantOrder.Application.Printing.SavePrinterRequest("Mutfak", "127.0.0.1", printer.Port, 48, "Pc857", [w.KitchenStationId]))).StatusCode);

        await w.PlaceOrderAsync((w.BurgerId, 1));
        Assert.Null((await w.BoardAsync("kitchen")).Tickets.Single().WaiterName);
        Assert.Equal(HttpStatusCode.OK, (await w.SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{w.BranchId}/sessions/{w.SessionId}/claim", token, new { })).StatusCode);
        await w.PlaceOrderAsync((w.BurgerId, 1));
        Assert.All((await w.BoardAsync("kitchen")).Tickets, t => Assert.Equal("Ayşe", t.WaiterName));

        await using var db = w.Db();
        var documents = await db.PrintJobs.AsNoTracking().OrderBy(j => j.CreatedAtUtc).Select(j => j.Document).ToListAsync();
        Assert.Equal([false, true], documents.Select(d => d.Lines.Any(l => l.Text == "Garson: Ayşe")));
    }
}
