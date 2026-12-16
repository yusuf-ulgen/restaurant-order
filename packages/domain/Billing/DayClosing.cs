using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Billing;

public sealed record PaymentMethodTotals(
    string Method, int PaymentCount, long CollectedMinorUnits, long TipsMinorUnits, long RefundedMinorUnits, long RefundedTipsMinorUnits)
{
    public long NetMinorUnits => CollectedMinorUnits + TipsMinorUnits - RefundedMinorUnits - RefundedTipsMinorUnits;
}

public sealed record StaffTipTotal(Guid StaffUserId, long TipsMinorUnits);

public sealed record TipPoolWork(Guid StaffUserId, int MinutesWorked);

public sealed record TipPoolShare(Guid StaffUserId, int MinutesWorked, long AmountMinorUnits);

public sealed record CashCount(long OpeningFloatMinorUnits, long ExpectedMinorUnits, long CountedMinorUnits)
{
    public long DifferenceMinorUnits => CountedMinorUnits - ExpectedMinorUnits;
}

/// <summary>
/// Z raporu içeriği. Satışlar, dönemde oturumu kapanmış hesaplardan; tahsilat ise dönemde alınan ödeme ve
/// iadelerden gelir. İkisi yalnızca açık masalarda alınmış kısmi ödemeler ve eski hesap iadeleri kadar ayrışır.
/// </summary>
public sealed record DayReport(
    string Currency,
    int ClosedBillCount,
    int VoidedBillCount,
    long GrossSalesMinorUnits,
    long DiscountsMinorUnits,
    long NetSalesMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long TotalSalesMinorUnits,
    IReadOnlyList<BillTaxLine> TaxBreakdown,
    IReadOnlyList<PaymentMethodTotals> Payments,
    IReadOnlyList<StaffTipTotal> WaiterTips,
    long TipPoolMinorUnits,
    IReadOnlyList<TipPoolShare> TipPoolShares,
    CashCount? Cash);

/// <summary>Değiştirilemez gün sonu kapanışı. Sıra numarası şube içinde boşluksuz artar.</summary>
public sealed class DayClosing
{
    public const int MaxStaffInPool = 200;
    public const int MaxMinutesWorked = 24 * 60;

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public int SequenceNumber { get; private set; }
    public DateTimeOffset? PeriodStartUtc { get; private set; }
    public DateTimeOffset ClosedAtUtc { get; private set; }
    public DayReport Report { get; private set; } = null!;
    public Guid ClosedByUserId { get; private set; }
    public string ClosedByRole { get; private set; } = null!;
    public string IdempotencyKey { get; private set; } = null!;
    public string RequestFingerprint { get; private set; } = null!;

    private DayClosing()
    {
    }

    /// <summary>Henüz raporlanmamış kayıtların raporu; kapanıştan önceki önizleme için de kullanılır.</summary>
    public static DayReport BuildReport(
        string currency,
        IReadOnlyCollection<Bill> bills,
        IReadOnlyCollection<BillPayment> payments,
        IReadOnlyCollection<(BillRefund Refund, BillPayment Payment)> refunds)
    {
        if (bills.Any(b => b.Currency.Code != currency))
        {
            throw new BillingConflictException(BillingConflictException.CodeMixedCurrency, "Bills in different currencies cannot be reported together.");
        }

        var methods = Enum.GetValues<PaymentMethod>().Select(method =>
        {
            var own = payments.Where(p => p.Method == method).ToList();
            var back = refunds.Where(r => r.Payment.Method == method).Select(r => r.Refund).ToList();
            return new PaymentMethodTotals(
                method.ToString(), own.Count,
                own.Sum(p => p.AmountMinorUnits), own.Sum(p => p.TipMinorUnits),
                back.Sum(r => r.AmountMinorUnits), back.Sum(r => r.TipMinorUnits));
        }).ToList();

        var tips = payments.Where(p => p.TipMinorUnits > 0).Select(p => (p.TipRecipientUserId, Amount: p.TipMinorUnits))
            .Concat(refunds.Where(r => r.Refund.TipMinorUnits > 0).Select(r => (r.Payment.TipRecipientUserId, Amount: -r.Refund.TipMinorUnits)))
            .ToList();

        return new DayReport(
            currency,
            bills.Count,
            bills.Count(b => b.Status == BillStatus.Voided),
            bills.Sum(b => b.GrossMinorUnits),
            bills.Sum(b => b.DiscountMinorUnits),
            bills.Sum(b => b.NetMinorUnits),
            bills.Sum(b => b.TaxMinorUnits),
            bills.Sum(b => b.ServiceChargeMinorUnits),
            bills.Sum(b => b.TotalMinorUnits),
            bills.SelectMany(b => b.TaxBreakdown).GroupBy(t => t.TaxRateBasisPoints).OrderBy(g => g.Key)
                .Select(g => new BillTaxLine(g.Key, g.Sum(t => t.NetMinorUnits), g.Sum(t => t.TaxMinorUnits))).ToList(),
            methods,
            tips.Where(t => t.TipRecipientUserId.HasValue).GroupBy(t => t.TipRecipientUserId!.Value).OrderBy(g => g.Key)
                .Select(g => new StaffTipTotal(g.Key, g.Sum(t => t.Amount))).ToList(),
            tips.Where(t => t.TipRecipientUserId is null).Sum(t => t.Amount),
            [],
            null);
    }

    public static DayClosing Close(
        TenantId tenantId,
        BranchId branchId,
        int sequenceNumber,
        DateTimeOffset? periodStartUtc,
        DayReport report,
        IReadOnlyCollection<Bill> bills,
        IReadOnlyCollection<BillPayment> payments,
        IReadOnlyCollection<BillRefund> refunds,
        long openingFloatMinorUnits,
        long countedCashMinorUnits,
        IReadOnlyCollection<TipPoolWork> poolWork,
        PaymentActor closedBy,
        string idempotencyKey,
        string requestFingerprint,
        DateTimeOffset nowUtc)
    {
        if (bills.Count + payments.Count + refunds.Count == 0)
        {
            throw new BillingConflictException(BillingConflictException.CodeNothingToClose, "There is no unreported activity to close.");
        }

        if (openingFloatMinorUnits < 0 || countedCashMinorUnits < 0) throw new DomainException("Cash amounts cannot be negative.");

        var cashNet = report.Payments.Single(p => p.Method == nameof(PaymentMethod.Cash)).NetMinorUnits;
        var closing = new DayClosing
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            BranchId = branchId,
            SequenceNumber = sequenceNumber,
            PeriodStartUtc = periodStartUtc,
            ClosedAtUtc = nowUtc,
            Report = report with
            {
                TipPoolShares = DistributePool(report.TipPoolMinorUnits, poolWork),
                Cash = new CashCount(openingFloatMinorUnits, openingFloatMinorUnits + cashNet, countedCashMinorUnits)
            },
            ClosedByUserId = closedBy.UserId,
            ClosedByRole = closedBy.Role,
            IdempotencyKey = idempotencyKey,
            RequestFingerprint = requestFingerprint
        };

        foreach (var bill in bills) bill.AssignToDayClosing(closing.Id);
        foreach (var payment in payments) payment.AssignToDayClosing(closing.Id);
        foreach (var refund in refunds) refund.AssignToDayClosing(closing.Id);
        return closing;
    }

    /// <summary>Havuzu çalışılan dakikaya orantılı ve kuruşu kuruşuna dağıtır. Süre girilmezse havuz dağıtılmadan raporlanır.</summary>
    public static IReadOnlyList<TipPoolShare> DistributePool(long poolMinorUnits, IReadOnlyCollection<TipPoolWork> work)
    {
        if (work.Count == 0) return [];
        if (work.Count > MaxStaffInPool) throw new DomainException($"At most {MaxStaffInPool} staff members can share the pool.");
        if (work.Any(w => w.StaffUserId == Guid.Empty || w.MinutesWorked is < 1 or > MaxMinutesWorked))
        {
            throw new DomainException($"Minutes worked must be between 1 and {MaxMinutesWorked} for every staff member.");
        }

        if (work.Select(w => w.StaffUserId).Distinct().Count() != work.Count) throw new DomainException("A staff member can appear only once in the tip pool.");
        if (poolMinorUnits <= 0) throw new DomainException("There are no pooled tips to distribute.");

        var ordered = work.OrderBy(w => w.StaffUserId).ToList();
        var shares = MoneyAllocation.Proportionally(poolMinorUnits, ordered.Select(w => (long)w.MinutesWorked).ToArray());
        return ordered.Select((w, i) => new TipPoolShare(w.StaffUserId, w.MinutesWorked, shares[i])).ToList();
    }
}
