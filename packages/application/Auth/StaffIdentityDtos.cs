using RestaurantOrder.Domain.Auth;

namespace RestaurantOrder.Application.Auth;

public sealed record InviteStaffCommand(
    string Email,
    AuthRole Role,
    Guid? BranchId = null,
    string? DisplayName = null);

public sealed record InviteStaffResult(
    Guid UserId,
    string Email,
    AuthRole Role,
    Guid? BranchId,
    DateTimeOffset ExpiresAtUtc);

public sealed record AcceptInvitationCommand(
    string InvitationToken,
    string Password);

public sealed record RequestPasswordResetCommand(
    string Email,
    string? TenantSlug = null);

public sealed record ResetPasswordCommand(
    string ResetToken,
    string NewPassword);

public sealed record UpdateStaffStatusCommand(
    Guid UserId,
    UserMembershipStatus Status,
    Guid? BranchId = null);

public sealed record StaffMemberDto(
    Guid UserId,
    string Email,
    string Role,
    Guid? BranchId,
    string Status,
    DateTimeOffset CreatedAtUtc,
    string? DisplayName = null,
    bool IsInvitationPending = false,
    bool HasPin = false,
    Guid? ConcurrencyToken = null);

public sealed record UpdateStaffCommand(
    string? DisplayName,
    AuthRole Role,
    Guid? BranchId,
    Guid? ConcurrencyToken);

/// <summary>PIN'iyle onay verebilecek şube müdürü.</summary>
public sealed record SupervisorDto(Guid UserId, string DisplayName);
