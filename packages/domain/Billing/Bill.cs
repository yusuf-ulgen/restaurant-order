using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Billing;

public enum BillStatus
{
    Open = 1,
    PartiallyPaid = 2,
    Paid = 3,

    /// <summary>Tahsil edilecek kalem kalmadı (tüm siparişler iptal).</summary>
    Voided = 4
}

/// <summary>
/// Bir yemek oturumunun hesabı. Toplamlar kesinleşene kadar siparişlerden yeniden hesaplanır; oturum kapanınca
/// donar. Ödeme ve iadeler ayrı, değiştirilemez kayıtlardır; hesap yalnızca bunların toplamını taşır.
/// </summary>
public sealed class Bill
{
    public const int MaxReasonLength = 500;

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public DiningSessionId DiningSessionId { get; private set; }
    public Currency Currency { get; private set; }
    public BillStatus Status { get; private set; }

    public BillDiscountType DiscountType { get; private set; }
    public long DiscountValue { get; private set; }
    public string? DiscountReason { get; private set; }
    public Guid? DiscountAuthorizedBy { get; private set; }

    public long GrossMinorUnits { get; private set; }
    public long DiscountMinorUnits { get; private set; }
    public long NetMinorUnits { get; private set; }
    public long TaxMinorUnits { get; private set; }
    public long ServiceChargeMinorUnits { get; private set; }
    public long TotalMinorUnits { get; private set; }
    public List<BillTaxLine> TaxBreakdown { get; private set; } = [];

    /// <summary>Brüt tahsilat (bahşiş hariç). İadeler ayrı tutulur.</summary>
    public long CollectedMinorUnits { get; private set; }
    public long RefundedMinorUnits { get; private set; }

    public Guid ConcurrencyToken { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset UpdatedAtUtc { get; private set; }
    public DateTimeOffset? FinalizedAtUtc { get; private set; }
    public Guid? DayClosingId { get; private set; }

    public bool IsFinalized => FinalizedAtUtc.HasValue;

    /// <summary>Kalan borç. Kesinleşmiş hesapta sonraki iade borcu yeniden açmaz.</summary>
    public long BalanceMinorUnits => IsFinalized ? 0 : TotalMinorUnits - CollectedMinorUnits + RefundedMinorUnits;

    private Bill()
    {
    }

    public static Bill Open(TenantId tenantId, BranchId branchId, DiningSessionId sessionId, Currency currency, DateTimeOffset nowUtc) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = tenantId,
        BranchId = branchId,
        DiningSessionId = sessionId,
        Currency = currency,
        Status = BillStatus.Open,
        ConcurrencyToken = Guid.NewGuid(),
        CreatedAtUtc = nowUtc,
        UpdatedAtUtc = nowUtc
    };

    /// <summary>Siparişlerden hesaplanan güncel toplamları uygular.</summary>
    public void ApplyCalculation(BillCalculation calculation, DateTimeOffset nowUtc)
    {
        EnsureNotFinalized();
        if (calculation.TotalMinorUnits < CollectedMinorUnits - RefundedMinorUnits)
        {
            throw new BillingConflictException(
                BillingConflictException.CodeOverpaid,
                "The change would reduce the bill below the amount already paid. Refund the difference first.");
        }

        GrossMinorUnits = calculation.GrossMinorUnits;
        DiscountMinorUnits = calculation.DiscountMinorUnits;
        NetMinorUnits = calculation.NetMinorUnits;
        TaxMinorUnits = calculation.TaxMinorUnits;
        ServiceChargeMinorUnits = calculation.ServiceChargeMinorUnits;
        TotalMinorUnits = calculation.TotalMinorUnits;
        TaxBreakdown = calculation.TaxBreakdown.ToList();
        RefreshStatus(calculation.Lines.Count > 0, nowUtc);
    }

    /// <summary>İndirimi değiştirir. Çağıran, ardından <see cref="ApplyCalculation"/> ile toplamları yenilemelidir.</summary>
    public void SetDiscount(BillDiscountType type, long value, string? reason, Guid authorizedBy)
    {
        EnsureNotFinalized();
        if (type == BillDiscountType.None)
        {
            (DiscountType, DiscountValue, DiscountReason, DiscountAuthorizedBy) = (BillDiscountType.None, 0, null, null);
            return;
        }

        if (value <= 0) throw new DomainException("The discount must be greater than zero.");
        DiscountType = type;
        DiscountValue = value;
        DiscountReason = RequireReason(reason);
        DiscountAuthorizedBy = authorizedBy;
    }

    public void RecordPayment(BillPayment payment, DateTimeOffset nowUtc)
    {
        EnsureNotFinalized();
        if (payment.AmountMinorUnits > BalanceMinorUnits)
        {
            throw new BillingConflictException(
                BillingConflictException.CodeBalanceExceeded,
                $"The payment exceeds the remaining balance of {BalanceMinorUnits}.");
        }

        CollectedMinorUnits += payment.AmountMinorUnits;
        RefreshStatus(hasLines: true, nowUtc);
    }

    /// <summary>İade toplamını işler. Açık hesapta borç yeniden doğar; kesinleşmiş hesapta yalnızca iade kaydedilir.</summary>
    public void RecordRefund(BillRefund refund, DateTimeOffset nowUtc)
    {
        RefundedMinorUnits += refund.AmountMinorUnits;
        if (!IsFinalized)
        {
            RefreshStatus(hasLines: GrossMinorUnits > 0, nowUtc);
            return;
        }

        UpdatedAtUtc = nowUtc;
        ConcurrencyToken = Guid.NewGuid();
    }

    /// <summary>Oturum kapanırken hesabı kesinleştirir; borç kalmamış olmalıdır.</summary>
    public void FinalizeOnClose(DateTimeOffset nowUtc)
    {
        EnsureNotFinalized();
        if (BalanceMinorUnits != 0)
        {
            throw new BillingConflictException(
                BillingConflictException.CodeUnpaidBalance,
                $"The session cannot be closed with an unpaid balance of {BalanceMinorUnits}.");
        }

        FinalizedAtUtc = nowUtc;
        UpdatedAtUtc = nowUtc;
        ConcurrencyToken = Guid.NewGuid();
    }

    internal void AssignToDayClosing(Guid dayClosingId)
    {
        if (!IsFinalized || DayClosingId.HasValue) throw new DomainException("Only unreported, finalized bills can be assigned to a day closing.");
        DayClosingId = dayClosingId;
        ConcurrencyToken = Guid.NewGuid();
    }

    internal static string RequireReason(string? reason)
    {
        var trimmed = reason?.Trim();
        if (string.IsNullOrEmpty(trimmed)) throw new DomainException("A reason is required.");
        if (trimmed.Length > MaxReasonLength) throw new DomainException($"The reason cannot exceed {MaxReasonLength} characters.");
        return trimmed;
    }

    private void RefreshStatus(bool hasLines, DateTimeOffset nowUtc)
    {
        Status = (hasLines, BalanceMinorUnits) switch
        {
            (false, 0) => BillStatus.Voided,
            (_, 0) => BillStatus.Paid,
            _ => CollectedMinorUnits > RefundedMinorUnits ? BillStatus.PartiallyPaid : BillStatus.Open
        };
        UpdatedAtUtc = nowUtc;
        ConcurrencyToken = Guid.NewGuid();
    }

    private void EnsureNotFinalized()
    {
        if (IsFinalized)
        {
            throw new BillingConflictException(BillingConflictException.CodeBillFinalized, "The bill is finalized and can no longer change.");
        }
    }
}
