using RestaurantOrder.Domain.Auth;

namespace RestaurantOrder.Application.Platform;

/// <summary>İsteği yapan Süper Admin ve denetim kaydına yazılacak adresi.</summary>
public sealed record PlatformActor(AuthenticatedPrincipal Principal, string? IpAddress);

public sealed record PlatformTenantDto(
    Guid Id,
    string Name,
    string Slug,
    string Status,
    DateTimeOffset CreatedAtUtc,
    Guid ConcurrencyToken,
    int ActiveBranches,
    int OpenTables,
    Guid? PlanId,
    string? PlanName);

public sealed record PlatformTenantPageDto(IReadOnlyList<PlatformTenantDto> Items, int TotalCount, int Page, int PageSize);

public sealed record CreateTenantCommand(
    string Name,
    string Slug,
    string BrandName,
    string BranchName,
    string BranchSlug,
    string Timezone,
    string Currency,
    string AdminEmail,
    string? AdminName,
    Guid? PlanId);

/// <summary><c>Status</c>: Active veya Suspended. Askıya alırken gerekçe zorunludur.</summary>
public sealed record SetTenantStatusCommand(string Status, string? Reason);

public sealed record AssignPlanCommand(Guid PlanId);

public sealed record InviteTenantAdminCommand(string Email, string? Name);

public sealed record SavePlanCommand(
    string Name,
    long MonthlyFeeMinorUnits,
    string Currency,
    int CommissionBasisPoints,
    long FixedFeeMinorUnits,
    bool IsActive);

public sealed record SubscriptionPlanDto(
    Guid Id,
    string Name,
    long MonthlyFeeMinorUnits,
    string Currency,
    int CommissionBasisPoints,
    long FixedFeeMinorUnits,
    bool IsActive,
    Guid ConcurrencyToken,
    int ActiveTenants);

public sealed record TenantVolumeDto(Guid TenantId, string TenantName, string Currency, int BillCount, long VolumeMinorUnits);

public sealed record TenantCommissionDto(Guid TenantId, string TenantName, string Currency, int PaymentCount, long VolumeMinorUnits, long CommissionMinorUnits);

public sealed record CurrencyAmountDto(string Currency, long AmountMinorUnits);

/// <summary>
/// Bir ayın platform özeti. <c>MonthlyPlanFees</c> etkin işletmelerin bugünkü planlarına göre aylık toplamdır; fatura
/// değildir. <c>Volumes</c> kapanan hesapların tutarıdır. <c>Commissions</c> o ay alınan çevrim içi ödemelerin, iadeler
/// düşülmüş komisyonudur.
/// </summary>
public sealed record PlatformRevenueDto(string Month, IReadOnlyList<CurrencyAmountDto> MonthlyPlanFees, IReadOnlyList<TenantVolumeDto> Volumes, IReadOnlyList<TenantCommissionDto> Commissions);

public sealed record AuditQuery(Guid? TenantId, string? Actor, string? EventType, DateTimeOffset? Before, Guid? BeforeId);

/// <summary><c>Source</c>: işletme içi olaylar için Tenant, Süper Admin işlemleri için Platform.</summary>
public sealed record AuditEventDto(
    Guid Id,
    string Source,
    string EventType,
    DateTimeOffset CreatedAtUtc,
    Guid? TenantId,
    string? TenantName,
    string? ActorEmail,
    string? IpAddress,
    string? DetailsJson);

public sealed record AuditPageDto(IReadOnlyList<AuditEventDto> Items, bool HasMore);

/// <summary><c>Failed</c>, son 24 saatte oluşup kalıcı olarak başarısız olan kayıtlardır.</summary>
public sealed record QueueHealthDto(string Queue, int Pending, DateTimeOffset? OldestPendingAtUtc, int Failed);

public interface IPlatformService
{
    Task<PlatformTenantPageDto> ListTenantsAsync(PlatformActor actor, string? search, string? status, int page, CancellationToken ct = default);

    Task<PlatformTenantDto> CreateTenantAsync(PlatformActor actor, CreateTenantCommand command, CancellationToken ct = default);

    Task<PlatformTenantDto> SetTenantStatusAsync(PlatformActor actor, Guid tenantId, SetTenantStatusCommand command, Guid concurrencyToken, CancellationToken ct = default);

    Task<PlatformTenantDto> AssignPlanAsync(PlatformActor actor, Guid tenantId, AssignPlanCommand command, CancellationToken ct = default);

    /// <summary>Yeni bir işletme yöneticisi davet eder; kişi daveti henüz kabul etmediyse bağlantıyı yeniler.</summary>
    Task InviteTenantAdminAsync(PlatformActor actor, Guid tenantId, InviteTenantAdminCommand command, CancellationToken ct = default);

    Task<IReadOnlyList<SubscriptionPlanDto>> ListPlansAsync(PlatformActor actor, CancellationToken ct = default);

    /// <summary><paramref name="concurrencyToken"/> yoksa <paramref name="planId"/> kimliğiyle yeni plan açılır.</summary>
    Task<SubscriptionPlanDto> SavePlanAsync(PlatformActor actor, Guid planId, SavePlanCommand command, Guid? concurrencyToken, CancellationToken ct = default);

    Task<PlatformRevenueDto> GetRevenueAsync(PlatformActor actor, int year, int month, CancellationToken ct = default);

    Task<AuditPageDto> SearchAuditAsync(PlatformActor actor, AuditQuery query, CancellationToken ct = default);

    Task<IReadOnlyList<QueueHealthDto>> GetQueueHealthAsync(PlatformActor actor, CancellationToken ct = default);
}
