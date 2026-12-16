using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Auth;

/// <summary>
/// Service contract for staff provisioning, role-scoped invitations,
/// single-use activation tokens, password reset flows, and staff lifecycle operations.
/// </summary>
public interface IStaffIdentityService
{
    Task<InviteStaffResult> InviteStaffAsync(
        TenantId? tenantId,
        InviteStaffCommand command,
        AuthenticatedPrincipal actor,
        CancellationToken ct = default);

    Task AcceptInvitationAsync(
        AcceptInvitationCommand command,
        CancellationToken ct = default);

    Task<string?> RequestPasswordResetAsync(
        RequestPasswordResetCommand command,
        CancellationToken ct = default);

    Task ResetPasswordAsync(
        ResetPasswordCommand command,
        CancellationToken ct = default);

    Task<IReadOnlyList<StaffMemberDto>> ListStaffAsync(
        TenantId? tenantId,
        Guid? branchId,
        AuthenticatedPrincipal actor,
        CancellationToken ct = default);

    /// <summary>Ad ve rolü değiştirir. Rol değişirse kişinin o kapsamdaki oturumları kapatılır.</summary>
    Task<StaffMemberDto> UpdateStaffAsync(
        TenantId tenantId, Guid userId, UpdateStaffCommand command, AuthenticatedPrincipal actor, CancellationToken ct = default);

    /// <summary>Yeni davet gönderir; önceki bağlantılar geçersiz olur.</summary>
    Task<DateTimeOffset> ResendInvitationAsync(
        TenantId tenantId, Guid userId, Guid? branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    /// <summary>Hedefin şubede etkin olduğunu ve çağıranın onun PIN'ini belirleyebileceğini doğrular.</summary>
    Task EnsureCanSetPinAsync(TenantId tenantId, Guid userId, Guid branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<SupervisorDto>> ListSupervisorsAsync(TenantId tenantId, Guid branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task UpdateStaffStatusAsync(
        TenantId? tenantId,
        UpdateStaffStatusCommand command,
        AuthenticatedPrincipal actor,
        CancellationToken ct = default);
}
