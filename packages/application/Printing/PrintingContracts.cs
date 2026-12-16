using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Printing;

public sealed record PrinterDto(
    Guid Id, string Name, string Host, int Port, int Columns, string CodePage, IReadOnlyList<Guid> StationIds,
    bool PrintsUnassigned, bool PrintsBills, Guid? BackupPrinterId, bool IsActive, Guid ConcurrencyToken);

public sealed record SavePrinterRequest(
    string Name, string Host, int Port, int Columns, string CodePage, IReadOnlyList<Guid>? StationIds = null,
    bool PrintsUnassigned = false, bool PrintsBills = false, Guid? BackupPrinterId = null, bool IsActive = true);

public sealed record PrintBridgeDto(Guid Id, string Name, bool IsOnline, DateTimeOffset? LastSeenAtUtc, DateTimeOffset CreatedAtUtc);

public sealed record RegisterPrintBridgeRequest(string Name);

/// <summary><c>Token</c> yalnızca bu yanıtta bulunur; yeniden okunamaz.</summary>
public sealed record RegisteredPrintBridgeDto(PrintBridgeDto Bridge, string Token);

public sealed record PrintJobDto(
    Guid Id, string Kind, string Title, string Status, string PrinterName, string? FailedOverFromPrinterName, int AttemptCount, string? LastError,
    bool NeedsAttention, bool IsReprint, DateTimeOffset CreatedAtUtc, DateTimeOffset? CompletedAtUtc);

/// <summary>
/// Salon ekranının yazdırma göstergesi. <c>WaitingJobCount</c>, bir dakikadan uzun süredir bekleyen işlerdir.
/// </summary>
public sealed record PrintingStatusDto(bool IsConfigured, bool IsBridgeOnline, int ProblemJobCount, int WaitingJobCount);

/// <summary>Köprüye kiralanan iş. <c>Payload</c>, yazıcıya olduğu gibi gönderilecek ESC/POS baytlarıdır.</summary>
public sealed record ClaimedPrintJobDto(Guid JobId, Guid LeaseId, Guid PrinterId, string Host, int Port, byte[] Payload, int LeaseSeconds);

public sealed record PrintResultRequest(Guid LeaseId, string Outcome, string? Error = null);

public interface IPrintingAdminService
{
    Task<IReadOnlyList<PrinterDto>> ListPrintersAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<PrinterDto> CreatePrinterAsync(
        TenantId tenantId, BranchId branchId, SavePrinterRequest request, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<PrinterDto> UpdatePrinterAsync(
        TenantId tenantId, BranchId branchId, Guid printerId, SavePrinterRequest request, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<PrintJobDto> PrintTestPageAsync(
        TenantId tenantId, BranchId branchId, Guid printerId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<PrintBridgeDto>> ListBridgesAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<RegisteredPrintBridgeDto> RegisterBridgeAsync(
        TenantId tenantId, BranchId branchId, RegisterPrintBridgeRequest request, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task RevokeBridgeAsync(TenantId tenantId, BranchId branchId, Guid bridgeId, AuthenticatedPrincipal actor, CancellationToken ct = default);
}

public interface IPrintJobService
{
    Task<PrintingStatusDto> GetStatusAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<PrintJobDto>> ListJobsAsync(
        TenantId tenantId, BranchId branchId, bool problemsOnly, AuthenticatedPrincipal actor, CancellationToken ct = default);

    /// <summary>Tek işi yeniden basar ve asıl işin sorununu kapatır.</summary>
    Task<PrintJobDto> ReprintJobAsync(
        TenantId tenantId, BranchId branchId, Guid jobId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<PrintJobDto> ResolveJobAsync(TenantId tenantId, BranchId branchId, Guid jobId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    /// <summary>Siparişin iptal edilmemiş kalemleriyle hazırlık fişlerini yeniden basar.</summary>
    Task<IReadOnlyList<PrintJobDto>> ReprintOrderAsync(
        TenantId tenantId, BranchId branchId, OrderId orderId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<PrintJobDto>> PrintBillAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default);
}

/// <summary>Şube köprüsünün uçları. Köprü personel oturumu değil, kendi cihaz anahtarını kullanır.</summary>
public interface IPrintBridgeGateway
{
    /// <returns>Anahtar geçersiz veya iptal edilmişse <c>null</c>.</returns>
    Task<IReadOnlyList<ClaimedPrintJobDto>?> ClaimAsync(string? token, CancellationToken ct = default);

    /// <returns>Anahtar geçersiz veya iptal edilmişse <c>false</c>.</returns>
    Task<bool> ReportAsync(string? token, Guid jobId, PrintResultRequest request, CancellationToken ct = default);
}
