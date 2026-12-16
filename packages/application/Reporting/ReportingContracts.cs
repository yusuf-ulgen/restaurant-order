using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Reporting;

public sealed record DailySalesDto(DateOnly Date, int BillCount, long TotalSalesMinorUnits);

public sealed record HourlySalesDto(int Hour, int BillCount, long TotalSalesMinorUnits);

/// <summary><c>ListAmountMinorUnits</c>, indirim ve servis ücreti öncesi liste tutarıdır.</summary>
public sealed record ItemSalesDto(string ItemName, int Quantity, long ListAmountMinorUnits);

/// <summary>
/// Şube satış raporu. Satış, masanın kapandığı güne; tahsilat, ödemenin alındığı güne yazılır. Günler ve saatler
/// şubenin saat dilimindedir. Yalnızca şubenin güncel para birimindeki hesaplar toplanır.
/// </summary>
public sealed record SalesReportDto(
    string Currency,
    DateOnly From,
    DateOnly To,
    int BillCount,
    long GrossSalesMinorUnits,
    long DiscountsMinorUnits,
    long NetSalesMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long TotalSalesMinorUnits,
    long AverageBillMinorUnits,
    IReadOnlyList<BillTaxLine> TaxBreakdown,
    IReadOnlyList<PaymentMethodTotals> Payments,
    IReadOnlyList<DailySalesDto> Days,
    IReadOnlyList<HourlySalesDto> Hours,
    IReadOnlyList<ItemSalesDto> TopItems,
    int OtherCurrencyBillCount);

/// <summary>Hazırlık kuyruğunun anlık durumu. Ortalama, bugün hazır olan fişlerin dakikasıdır.</summary>
public sealed record QueueStatusDto(string Queue, int WaitingTicketCount, int OldestWaitMinutes, int? AveragePreparationMinutes);

public sealed record DashboardDto(
    DateTimeOffset GeneratedAtUtc,
    int OpenTableCount,
    int BillRequestedTableCount,
    int TableCount,
    IReadOnlyList<QueueStatusDto> Queues,
    int OutOfStockItemCount,
    SalesReportDto Today);

public sealed record BranchSalesDto(Guid BranchId, string BranchName, string Currency, int BillCount, long TotalSalesMinorUnits, long AverageBillMinorUnits);

public interface IReportingService
{
    Task<SalesReportDto> GetSalesAsync(
        TenantId tenantId, BranchId branchId, DateOnly from, DateOnly to, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<DashboardDto> GetDashboardAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    Task<IReadOnlyList<BranchSalesDto>> CompareBranchesAsync(
        TenantId tenantId, DateOnly from, DateOnly to, AuthenticatedPrincipal actor, CancellationToken ct = default);
}
