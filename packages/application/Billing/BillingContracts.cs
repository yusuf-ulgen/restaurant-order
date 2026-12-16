using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Billing;

/// <summary>
/// Hesap satırı. <c>RemainingUnitAmounts</c>, henüz ödenmemiş her adedin tutarıdır; ürüne göre ödemede ilk N
/// değerin toplamı gönderilmelidir.
/// </summary>
public sealed record BillLineDto(
    Guid OrderItemId,
    string ItemName,
    string? VariantName,
    int Quantity,
    int PaidQuantity,
    long PayableMinorUnits,
    IReadOnlyList<long> RemainingUnitAmounts);

public sealed record BillPaymentItemDto(Guid OrderItemId, int Quantity);

public sealed record BillPaymentDto(
    Guid Id,
    string Method,
    long AmountMinorUnits,
    long TipMinorUnits,
    string? TipDestination,
    long RefundedAmountMinorUnits,
    long RefundedTipMinorUnits,
    long? CashTenderedMinorUnits,
    long ChangeMinorUnits,
    string? Reference,
    DateTimeOffset CreatedAtUtc,
    IReadOnlyList<BillPaymentItemDto> Items);

public sealed record BillDiscountDto(string Type, long Value, string Reason);

public sealed record BillDto(
    Guid DiningSessionId,
    string TableNumber,
    string SessionStatus,
    Guid? AssignedWaiterId,
    string Status,
    string Currency,
    long GrossMinorUnits,
    BillDiscountDto? Discount,
    long DiscountMinorUnits,
    long NetMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long TotalMinorUnits,
    long PaidMinorUnits,
    long BalanceMinorUnits,
    IReadOnlyList<BillTaxLine> TaxBreakdown,
    IReadOnlyList<BillLineDto> Lines,
    IReadOnlyList<BillPaymentDto> Payments,
    int UnservedItemCount,
    bool TipsEnabled,
    bool SplitEnabled);

public sealed record CustomerBillLineDto(string ItemName, string? VariantName, int Quantity, long PayableMinorUnits);

/// <summary>Müşterinin kendi oturumuna ait hesap. Ödeme ve personel ayrıntısı taşımaz.</summary>
public sealed record CustomerBillDto(
    string Status,
    string Currency,
    long GrossMinorUnits,
    long DiscountMinorUnits,
    long NetMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long TotalMinorUnits,
    long PaidMinorUnits,
    long BalanceMinorUnits,
    IReadOnlyList<CustomerBillLineDto> Lines);

public sealed record RecordPaymentRequest(
    string Method,
    long AmountMinorUnits,
    long TipMinorUnits = 0,
    string? TipDestination = null,
    long? CashTenderedMinorUnits = null,
    string? Reference = null,
    IReadOnlyList<BillPaymentItemDto>? Items = null);

/// <summary>İndirimi kaldırmak için <c>Type = "None"</c>.</summary>
public sealed record ApplyDiscountRequest(
    string Type,
    long Value = 0,
    string? Reason = null,
    Guid? SupervisorUserId = null,
    string? SupervisorPin = null);

public sealed record RefundPaymentRequest(
    long AmountMinorUnits,
    long TipMinorUnits,
    string Reason,
    Guid? SupervisorUserId = null,
    string? SupervisorPin = null);

public sealed record TipPoolWorkDto(Guid StaffUserId, int MinutesWorked);

public sealed record CloseDayRequest(
    long OpeningFloatMinorUnits,
    long CountedCashMinorUnits,
    IReadOnlyList<TipPoolWorkDto>? TipPoolWork = null);

public sealed record DayClosingPreviewDto(DateTimeOffset? PeriodStartUtc, int OpenSessionCount, DayReport Report);

public sealed record DayClosingDto(
    Guid Id,
    int SequenceNumber,
    DateTimeOffset? PeriodStartUtc,
    DateTimeOffset ClosedAtUtc,
    Guid ClosedByUserId,
    DayReport Report);

public interface IBillingService
{
    Task<BillDto> GetBillAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<CustomerBillDto> GetCustomerBillAsync(AuthenticatedPrincipal customer, CancellationToken ct = default);

    Task<BillDto> ApplyDiscountAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, ApplyDiscountRequest request,
        AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<BillDto> RecordPaymentAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, RecordPaymentRequest request, string? idempotencyKey,
        AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<BillDto> RefundPaymentAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, Guid paymentId, RefundPaymentRequest request,
        string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default);
}

public interface IDayClosingService
{
    Task<DayClosingPreviewDto> PreviewAsync(
        TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<DayClosingDto> CloseAsync(
        TenantId tenantId, BranchId branchId, CloseDayRequest request, string? idempotencyKey,
        AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<DayClosingDto>> ListAsync(
        TenantId tenantId, BranchId branchId, int limit, int offset, AuthenticatedPrincipal actor, CancellationToken ct = default);
}
