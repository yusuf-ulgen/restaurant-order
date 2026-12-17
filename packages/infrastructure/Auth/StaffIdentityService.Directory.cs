using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Auth;

/// <summary>ADM-06 personel dizini: ad, rol, yeniden davet ve PIN yetkisi.</summary>
public sealed partial class StaffIdentityService
{
    public async Task<StaffMemberDto> UpdateStaffAsync(
        TenantId tenantId, Guid userId, UpdateStaffCommand command, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var localTx = _dbContext.Database.CurrentTransaction == null
            ? await _dbContext.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct)
            : null;
        try
        {
            var membership = await FindMembershipAsync(tenantId, userId, command.BranchId, ct);
            EnsureCanManage(actor, tenantId, membership);
            if (command.ConcurrencyToken is null) throw new ConcurrencyPreconditionException("Concurrency token is required via If-Match header.");
            if (membership.ConcurrencyToken != command.ConcurrencyToken) throw new ConcurrencyConflictException("The staff record was changed by another user.");

            var now = DateTimeOffset.UtcNow;
            var previousRole = membership.Role;
            membership.Rename(command.DisplayName, now);
            if (command.Role != previousRole)
            {
                if (!CanAssign(actor.Role, command.Role)) throw new InvalidAuthorizationScopeException($"Role '{command.Role}' cannot be assigned by this user.");
                membership.ChangeRole(command.Role, membership.BranchId, now);

                // Eski rolün yetkilerini taşıyan belirteçler hemen geçersiz olur.
                await _sessionManager.RevokeMembershipSessionsAsync(membership.UserId, tenantId.Value, membership.BranchId?.Value, ct);
            }

            AddDirectoryAudit(SecurityAuditEventType.RoleAssigned, actor, membership, new { action = "updated", from = previousRole.ToString(), to = membership.Role.ToString() });
            try
            {
                await _dbContext.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                throw new ConcurrencyConflictException("The staff record was changed by another user.");
            }

            var dto = (await MapStaffAsync(tenantId, [membership], ct))[0];
            if (localTx != null) await localTx.CommitAsync(ct);
            return dto;
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }

    public async Task<DateTimeOffset> ResendInvitationAsync(
        TenantId tenantId, Guid userId, Guid? branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var localTx = _dbContext.Database.CurrentTransaction == null
            ? await _dbContext.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct)
            : null;
        try
        {
            var membership = await FindMembershipAsync(tenantId, userId, branchId, ct);
            // Süper Admin yalnızca işletme yöneticisinin davetini yeniler.
            if (actor.Role != AuthRole.SuperAdmin || membership.Role != AuthRole.RestaurantAdmin) EnsureCanManage(actor, tenantId, membership);
            if (!membership.IsActive) throw new DomainException("A suspended or disabled staff member cannot be invited. Reactivate the membership first.");
            var user = await _bootstrapGateway.LookupUserByIdAsync(userId, ct);
            if (user?.Status != (int)UserStatus.Pending) throw new DomainException("The staff member has already accepted the invitation.");

            var now = DateTimeOffset.UtcNow;
            await InvalidateInvitationsAsync(tenantId, membership.UserId, now, ct);
            var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
            var invitation = InvitationToken.Create(tenantId, membership.UserId, ComputeSha256(rawToken), DefaultInvitationTtl, now);
            _dbContext.InvitationTokens.Add(invitation);
            AddDirectoryAudit(SecurityAuditEventType.RoleAssigned, actor, membership, new { action = "invitation_resent" });
            await _dbContext.SaveChangesAsync(ct);
            await _notificationSender.SendInvitationAsync(user.Email, rawToken, invitation.ExpiresAtUtc, ct);
            if (localTx != null) await localTx.CommitAsync(ct);
            return invitation.ExpiresAtUtc;
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }

    public async Task EnsureCanSetPinAsync(TenantId tenantId, Guid userId, Guid branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        // Yönetim yetkisi olmayan kişi, başkasının kaydının var olup olmadığını öğrenemez.
        if (actor.SubjectId != userId && actor.Role is not (AuthRole.RestaurantAdmin or AuthRole.BranchManager))
        {
            throw new InvalidAuthorizationScopeException("Staff management permission required.");
        }

        var membership = await FindMembershipAsync(tenantId, userId, branchId, ct);
        if (!membership.IsActive) throw new DomainException("A PIN can only be set for an active staff member.");
        if (actor.SubjectId == userId) return;
        EnsureCanManage(actor, tenantId, membership);
        await EnsureNotSuperiorElsewhereAsync(actor, tenantId, membership.UserId, ct);
    }

    /// <summary>
    /// Kişi işletmenin başka bir yerinde aynı veya üst düzeydeyse, ona düşük bir rol verip PIN'ini belirleyerek adına
    /// oturum açılamaz. Böyle bir kişiyi yalnızca onu yönetebilen rol ekler.
    /// </summary>
    private async Task EnsureNotSuperiorElsewhereAsync(AuthenticatedPrincipal actor, TenantId tenantId, UserId userId, CancellationToken ct)
    {
        if (actor.Role == AuthRole.SuperAdmin) return;
        var roles = await _dbContext.Memberships.AsNoTracking()
            .Where(m => m.TenantId == tenantId && m.UserId == userId && m.IsActive).Select(m => m.Role).ToListAsync(ct);
        if (roles.Any(role => !CanAssign(actor.Role, role)))
        {
            throw new InvalidAuthorizationScopeException("This person holds an equal or higher role in the organization. A restaurant administrator must do this.");
        }
    }

    public async Task<IReadOnlyList<SupervisorDto>> ListSupervisorsAsync(TenantId tenantId, Guid branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        if (actor.Scope.TenantId != tenantId || (actor.Scope.BranchId.HasValue && actor.Scope.BranchId.Value.Value != branchId))
        {
            throw new InvalidAuthorizationScopeException("Staff member is not assigned to the requested branch.");
        }

        var branch = new BranchId(branchId);
        var managers = await _dbContext.Memberships.AsNoTracking()
            .Where(m => m.TenantId == tenantId && m.BranchId == branch && m.Role == AuthRole.BranchManager && m.IsActive)
            .ToListAsync(ct);
        var withPin = await _dbContext.PinCredentials.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.BranchId == branch).Select(p => p.UserId).ToListAsync(ct);

        var result = new List<SupervisorDto>();
        foreach (var manager in managers.Where(m => withPin.Contains(m.UserId)))
        {
            // E-postanın tamamı diğer personele gösterilmez; ad yoksa @ öncesi kullanılır.
            var name = manager.DisplayName ?? (await _bootstrapGateway.LookupUserByIdAsync(manager.UserId.Value, ct))?.Email.Split('@')[0] ?? "Müdür";
            result.Add(new SupervisorDto(manager.UserId.Value, name));
        }

        return result.OrderBy(s => s.DisplayName, StringComparer.Ordinal).ToList();
    }

    /// <summary>Kimse kendi düzeyindeki veya üstündeki personeli yönetemez.</summary>
    private static bool CanAssign(AuthRole actorRole, AuthRole targetRole) => actorRole switch
    {
        AuthRole.RestaurantAdmin => targetRole.IsBranchRole(),
        AuthRole.BranchManager => targetRole.IsBranchRole() && targetRole != AuthRole.BranchManager,
        _ => false
    };

    private static void EnsureCanManage(AuthenticatedPrincipal actor, TenantId tenantId, UserMembership membership)
    {
        var isInScope = actor.Scope.TenantId == tenantId && (!actor.Scope.BranchId.HasValue || actor.Scope.BranchId == membership.BranchId);
        if (!isInScope || !CanAssign(actor.Role, membership.Role))
        {
            throw new InvalidAuthorizationScopeException("Staff at or above your own level, or in another branch, cannot be managed.");
        }
    }

    private async Task<UserMembership> FindMembershipAsync(TenantId tenantId, Guid userId, Guid? branchId, CancellationToken ct)
    {
        var target = new UserId(userId);
        var branch = branchId.HasValue ? new BranchId(branchId.Value) : (BranchId?)null;
        return await _dbContext.Memberships
                   .Where(m => m.TenantId == tenantId && m.UserId == target && m.BranchId == branch)
                   // Daha önce kapatılıp yeniden davet edilen kişinin birden çok kaydı olabilir; etkin olan geçerlidir.
                   .OrderByDescending(m => m.IsActive).ThenByDescending(m => m.CreatedAtUtc)
                   .FirstOrDefaultAsync(ct)
               ?? throw new ResourceNotFoundException("Staff membership not found.");
    }

    /// <summary>Bekleyen davet bağlantılarını geçersiz kılar.</summary>
    private async Task InvalidateInvitationsAsync(TenantId tenantId, UserId userId, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var pending = await _dbContext.InvitationTokens
            .Where(t => t.TenantId == tenantId && t.UserId == userId && !t.IsConsumed && t.ExpiresAtUtc > nowUtc).ToListAsync(ct);
        foreach (var token in pending) token.Consume(nowUtc);
    }

    private async Task<List<StaffMemberDto>> MapStaffAsync(TenantId tenantId, IReadOnlyCollection<UserMembership> memberships, CancellationToken ct)
    {
        var pins = (await _dbContext.PinCredentials.AsNoTracking()
            .Where(p => p.TenantId == tenantId).Select(p => new { p.UserId, p.BranchId }).ToListAsync(ct))
            .Select(p => (p.UserId, p.BranchId)).ToHashSet();
        var result = new List<StaffMemberDto>();
        foreach (var m in memberships)
        {
            var user = await _bootstrapGateway.LookupUserByIdAsync(m.UserId.Value, ct);
            result.Add(new StaffMemberDto(
                m.UserId.Value, user?.Email ?? "unknown", m.Role.ToString(), m.BranchId?.Value, m.Status.ToString(), m.CreatedAtUtc,
                m.DisplayName, user?.Status == (int)UserStatus.Pending, m.BranchId.HasValue && pins.Contains((m.UserId, m.BranchId.Value)), m.ConcurrencyToken));
        }

        return result;
    }

    private void AddDirectoryAudit(string eventType, AuthenticatedPrincipal actor, UserMembership membership, object details) =>
        _dbContext.SecurityAuditEvents.Add(SecurityAuditEvent.Create(
            membership.TenantId, eventType, DateTimeOffset.UtcNow, membership.UserId, membership.BranchId,
            detailsJson: JsonSerializer.Serialize(new { details, updatedBy = actor.SubjectId })));
}
