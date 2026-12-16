using System.Net.Mail;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Platform;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Brands;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Auth;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Platform;

/// <summary>
/// Süper Admin işlemleri (SPAD-01..05). İşletmeler arası okuma <c>platform.*</c> işlevleriyle yapılır; bu işlevler
/// etkin platform oturumunu veritabanında ayrıca denetler. Tek işletmeyi değiştiren işlemler o işletmenin RLS
/// bağlamında çalışır.
/// </summary>
public sealed partial class PlatformService(RestaurantOrderDbContext db, IStaffIdentityService staff, IIamUserLookupGateway users, IAuthSessionManager sessions) : IPlatformService
{
    private const int PageSize = 25;
    private const int AuditPageSize = 50;
    private const int MaxReasonLength = 500;

    private sealed record TenantRow(
        Guid Id, string Name, string Slug, string Status, DateTimeOffset CreatedAtUtc, Guid ConcurrencyToken,
        int ActiveBranches, int OpenTables, Guid? PlanId, string? PlanName, int TotalCount)
    {
        public PlatformTenantDto ToDto() => new(Id, Name, Slug, Status, CreatedAtUtc, ConcurrencyToken, ActiveBranches, OpenTables, PlanId, PlanName);
    }

    public async Task<PlatformTenantPageDto> ListTenantsAsync(PlatformActor actor, string? search, string? status, int page, CancellationToken ct = default)
    {
        if (page is < 1 or > 10_000) throw new DomainException("Page is out of range.");
        if (!string.IsNullOrWhiteSpace(status) && !Enum.GetNames<TenantStatus>().Contains(status)) throw new DomainException("Unknown tenant status.");
        var rows = await QueryTenantsAsync(actor, Clean(search), Clean(status), null, page, ct);
        return new PlatformTenantPageDto(rows.Select(r => r.ToDto()).ToList(), rows.Count == 0 ? 0 : rows[0].TotalCount, page, PageSize);
    }

    public Task<PlatformTenantDto> CreateTenantAsync(PlatformActor actor, CreateTenantCommand command, CancellationToken ct = default) => GuardAsync(async () =>
    {
        var adminEmail = ParseEmail(command.AdminEmail);
        var tenant = Tenant.Create(Limit(command.Name, "Tenant name"), command.Slug);
        var brand = Brand.Create(tenant.Id, Limit(command.BrandName, "Brand name"), command.Slug);
        var branch = Branch.Create(tenant.Id, brand, Limit(command.BranchName, "Branch name"), command.BranchSlug, command.Timezone, command.Currency);

        await using (var tx = await db.BeginTenantTransactionAsync(tenant.Id.Value, cancellationToken: ct))
        {
            db.Tenants.Add(tenant);
            db.Brands.Add(brand);
            db.Branches.Add(branch);
            await db.SaveChangesAsync(ct);
            if (command.PlanId.HasValue) await ApplyPlanAsync(actor, tenant.Id.Value, command.PlanId.Value, ct);
            await staff.InviteStaffAsync(tenant.Id, new InviteStaffCommand(adminEmail, AuthRole.RestaurantAdmin, null, DisplayName: command.AdminName), actor.Principal, ct);
            await AuditAsync(actor, SecurityAuditEventType.TenantCreated, tenant.Id.Value, new { name = tenant.Name, slug = tenant.Slug.Value, planId = command.PlanId }, ct);
            await tx.CommitAsync(ct);
        }

        return await GetTenantAsync(actor, tenant.Id.Value, ct);
    }, "The tenant code is already in use.");

    public async Task<PlatformTenantDto> SetTenantStatusAsync(
        PlatformActor actor, Guid tenantId, SetTenantStatusCommand command, Guid concurrencyToken, CancellationToken ct = default)
    {
        var suspend = command.Status switch
        {
            nameof(TenantStatus.Suspended) => true,
            nameof(TenantStatus.Active) => false,
            _ => throw new DomainException("Status must be Active or Suspended.")
        };
        var reason = Clean(command.Reason);
        if (suspend && reason == null) throw new DomainException("A reason is required to suspend a tenant.");
        if (reason?.Length > MaxReasonLength) throw new DomainException($"The reason may have at most {MaxReasonLength} characters.");

        await GetTenantAsync(actor, tenantId, ct);
        var id = TenantId.From(tenantId);
        var revoked = new List<Guid>();
        await using (var tx = await db.BeginTenantTransactionAsync(tenantId, cancellationToken: ct))
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct) ?? throw new ResourceNotFoundException("Tenant not found.");
            if (tenant.ConcurrencyToken != concurrencyToken) throw new ConcurrencyConflictException("The tenant was changed by someone else.");
            if (suspend) tenant.Suspend(reason);
            else tenant.Activate();
            await db.SaveChangesAsync(ct);

            if (suspend)
            {
                var now = DateTimeOffset.UtcNow;
                var open = db.Sessions.Where(s => s.TenantId == id && !s.IsRevoked);
                revoked = await open.Select(s => s.Id).ToListAsync(ct);
                await open.ExecuteUpdateAsync(u => u
                    .SetProperty(s => s.IsRevoked, true)
                    .SetProperty(s => s.RevokedAtUtc, now)
                    .SetProperty(s => s.RevocationReason, "tenant_suspended"), ct);
            }

            await AuditAsync(actor, suspend ? SecurityAuditEventType.TenantSuspended : SecurityAuditEventType.TenantActivated, tenantId, new { reason }, ct);
            await tx.CommitAsync(ct);
        }

        // Önbellek yalnızca kesinleşen iptalden sonra temizlenir; açık ekranlar hemen kapanır.
        foreach (var session in revoked) await sessions.InvalidateSessionCacheAsync(session, ct);
        return await GetTenantAsync(actor, tenantId, ct);
    }

    public async Task<PlatformTenantDto> AssignPlanAsync(PlatformActor actor, Guid tenantId, AssignPlanCommand command, CancellationToken ct = default)
    {
        await GetTenantAsync(actor, tenantId, ct);
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await ApplyPlanAsync(actor, tenantId, command.PlanId, ct);
            await AuditAsync(actor, SecurityAuditEventType.TenantPlanChanged, tenantId, new { planId = command.PlanId }, ct);
            await tx.CommitAsync(ct);
        }

        return await GetTenantAsync(actor, tenantId, ct);
    }

    public async Task InviteTenantAdminAsync(PlatformActor actor, Guid tenantId, InviteTenantAdminCommand command, CancellationToken ct = default)
    {
        var email = ParseEmail(command.Email);
        await GetTenantAsync(actor, tenantId, ct);
        var id = TenantId.From(tenantId);
        await using var tx = await db.BeginTenantTransactionAsync(tenantId, cancellationToken: ct);
        var user = await users.LookupUserForLoginAsync(User.NormalizeEmail(email), ct);
        var userId = user == null ? (UserId?)null : UserId.From(user.UserId);
        var isAdmin = userId != null && await db.Memberships.AnyAsync(m => m.TenantId == id && m.UserId == userId && m.BranchId == null && m.IsActive, ct);
        if (isAdmin) await staff.ResendInvitationAsync(id, user!.UserId, null, actor.Principal, ct);
        else await staff.InviteStaffAsync(id, new InviteStaffCommand(email, AuthRole.RestaurantAdmin, null, command.Name), actor.Principal, ct);
        await AuditAsync(actor, SecurityAuditEventType.TenantAdminInvited, tenantId, new { email, renewed = isAdmin }, ct);
        await tx.CommitAsync(ct);
    }

    private async Task ApplyPlanAsync(PlatformActor actor, Guid tenantId, Guid planId, CancellationToken ct)
    {
        var applied = await db.Database
            .SqlQuery<bool>($"SELECT platform.assign_plan({Session(actor)}, {tenantId}, {planId}) AS \"Value\"").ToListAsync(ct);
        if (!applied.Single()) throw new DomainException("The plan does not exist or is closed to new tenants.");
    }

    private async Task<PlatformTenantDto> GetTenantAsync(PlatformActor actor, Guid tenantId, CancellationToken ct) =>
        (await QueryTenantsAsync(actor, null, null, tenantId, 1, ct)).SingleOrDefault()?.ToDto() ?? throw new ResourceNotFoundException("Tenant not found.");

    private Task<List<TenantRow>> QueryTenantsAsync(PlatformActor actor, string? search, string? status, Guid? tenantId, int page, CancellationToken ct) =>
        GuardAsync(() => db.Database.SqlQuery<TenantRow>($"""
            SELECT tenant_id AS "Id", name AS "Name", slug AS "Slug", status AS "Status", created_at AS "CreatedAtUtc", concurrency_token AS "ConcurrencyToken",
                active_branches AS "ActiveBranches", open_tables AS "OpenTables", plan_id AS "PlanId", plan_name AS "PlanName", total_count AS "TotalCount"
            FROM platform.list_tenants({Session(actor)}, {search}::text, {status}::text, {tenantId}::uuid, {PageSize}, {(page - 1) * PageSize})
            """).ToListAsync(ct));

    private Task AuditAsync(PlatformActor actor, string eventType, Guid? tenantId, object details, CancellationToken ct) =>
        PlatformAuditLog.RecordAsync(db, eventType, actor.Principal.SubjectId, tenantId, actor.IpAddress, details, ct);

    private static Guid Session(PlatformActor actor) => actor.Principal.SessionId;

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string ParseEmail(string? email) =>
        MailAddress.TryCreate(email?.Trim(), out var address) ? address.Address : throw new DomainException("A valid administrator e-mail is required.");

    private static string Limit(string? value, string field)
    {
        var text = Clean(value) ?? throw new DomainException($"{field} is required.");
        return text.Length <= 200 ? text : throw new DomainException($"{field} may have at most 200 characters.");
    }

    /// <summary>Veritabanının yetki ve benzersizlik reddini uygulama hatasına çevirir.</summary>
    private static async Task<T> GuardAsync<T>(Func<Task<T>> action, string duplicateMessage = "The record already exists.")
    {
        try
        {
            return await action();
        }
        catch (Exception ex) when ((ex as PostgresException ?? ex.InnerException as PostgresException) is { } pg
            && pg.SqlState is PostgresErrorCodes.UniqueViolation or PostgresErrorCodes.InsufficientPrivilege)
        {
            throw pg.SqlState == PostgresErrorCodes.UniqueViolation
                ? new ConcurrencyConflictException(duplicateMessage, ex)
                : new InvalidAuthorizationScopeException("An active platform session is required.");
        }
    }
}
