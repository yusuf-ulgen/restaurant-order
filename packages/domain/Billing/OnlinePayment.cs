using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Billing;

public enum OnlinePaymentStatus
{
    /// <summary>Müşteri ödeme sayfasında; tutar hesapta ona ayrılır.</summary>
    Pending = 1,

    /// <summary>Müşteri vazgeçti. Açık kalan sayfadan yine de ödeme gelebilir; izlenmeye devam eder.</summary>
    Abandoned = 2,

    /// <summary>Kart reddedildi. Aynı sayfadan yeniden denenebilir; süre dolana kadar izlenir.</summary>
    Failed = 3,
    Succeeded = 4,

    /// <summary>Süre doldu, para çekilmedi.</summary>
    Expired = 5,

    /// <summary>Para çekildi ama hesaba sayılamadı; karta geri gönderiliyor.</summary>
    Reversing = 6,
    Reversed = 7
}

/// <summary>Planın o andaki komisyon koşulları. Sabit ücret yalnızca aynı para biriminde uygulanır.</summary>
public sealed record CommissionTerms(int BasisPoints, long FixedMinorUnits)
{
    public static readonly CommissionTerms None = new(0, 0);

    /// <summary>Komisyon bahşişten alınmaz ve tutarı aşamaz. Tamamı iade edilen ödemede sıfırdır.</summary>
    public long Calculate(long amountMinorUnits) => amountMinorUnits <= 0
        ? 0
        : Math.Min(amountMinorUnits, (long)(((Int128)amountMinorUnits * BasisPoints + 5_000) / 10_000) + FixedMinorUnits);
}

/// <summary>
/// Müşterinin telefondan başlattığı tek ödeme denemesi. Para ancak sağlayıcı sonucu doğrulanınca
/// <see cref="BillPayment"/> olarak hesaba yazılır. Kart bilgisi hiçbir biçimde tutulmaz.
/// </summary>
public sealed class OnlinePayment
{
    /// <summary>Tutarın hesapta ayrıldığı süre.</summary>
    public static readonly TimeSpan ReservationWindow = TimeSpan.FromMinutes(30);

    /// <summary>Ödeme sayfası kapandıktan sonra da geç gelebilecek sonucun izlendiği süre.</summary>
    public static readonly TimeSpan TrackingWindow = TimeSpan.FromMinutes(90);

    /// <summary>Bir işleyici denemeyi üstlendiğinde diğerlerinin bekleyeceği süre.</summary>
    public static readonly TimeSpan ClaimWindow = TimeSpan.FromMinutes(2);

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public DiningSessionId DiningSessionId { get; private set; }
    public long AmountMinorUnits { get; private set; }
    public long TipMinorUnits { get; private set; }
    public Currency Currency { get; private set; }
    public OnlinePaymentStatus Status { get; private set; }
    public string? ProviderToken { get; private set; }
    public string? PageUrl { get; private set; }
    public string? ProviderPaymentId { get; private set; }
    public string? ProviderTransactionId { get; private set; }

    /// <summary>Son ret veya sorun kodu. Müşteri veya kart verisi içermez.</summary>
    public string? FailureCode { get; private set; }
    public Guid? BillPaymentId { get; private set; }
    public int CommissionBasisPoints { get; private set; }
    public long CommissionFixedMinorUnits { get; private set; }
    public long CommissionMinorUnits { get; private set; }
    public string IdempotencyKey { get; private set; } = null!;
    public string RequestFingerprint { get; private set; } = null!;
    public int CheckCount { get; private set; }
    public DateTimeOffset? NextCheckAtUtc { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset ExpiresAtUtc { get; private set; }
    public DateTimeOffset? CompletedAtUtc { get; private set; }
    public Guid ConcurrencyToken { get; private set; }

    public long ChargeMinorUnits => AmountMinorUnits + TipMinorUnits;

    /// <summary>Para çekilmiş veya çekilebilir durumda mı?</summary>
    public bool IsAwaitingResult => Status is OnlinePaymentStatus.Pending or OnlinePaymentStatus.Abandoned or OnlinePaymentStatus.Failed && NextCheckAtUtc.HasValue;

    /// <summary>Para çekilmiş olabilir ama sonuç kesinleşmedi: yönetici listesinde sorun olarak görünür ve izlenmeye devam eder.</summary>
    public bool HasChargeEvidence => IsAwaitingResult && FailureCode is ("SIGNATURE_INVALID" or "RESULT_MISMATCH" or "FRAUD_REVIEW");

    private OnlinePayment()
    {
    }

    public static OnlinePayment Start(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, long amount, long tip, Currency currency,
        string idempotencyKey, string fingerprint, DateTimeOffset nowUtc)
    {
        if (amount <= 0) throw new DomainException("The payment amount must be greater than zero.");
        if (tip < 0 || tip > amount) throw new DomainException("The tip must be between zero and the payment amount.");
        return new OnlinePayment
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            BranchId = branchId,
            DiningSessionId = sessionId,
            AmountMinorUnits = amount,
            TipMinorUnits = tip,
            Currency = currency,
            Status = OnlinePaymentStatus.Pending,
            IdempotencyKey = idempotencyKey,
            RequestFingerprint = fingerprint,
            CreatedAtUtc = nowUtc,
            ExpiresAtUtc = nowUtc + ReservationWindow,
            NextCheckAtUtc = nowUtc + ClaimWindow,
            ConcurrencyToken = Guid.NewGuid()
        };
    }

    public bool IsReserving(DateTimeOffset nowUtc) => Status == OnlinePaymentStatus.Pending && ExpiresAtUtc > nowUtc;

    public void OpenPage(string token, string pageUrl, DateTimeOffset nowUtc)
    {
        (ProviderToken, PageUrl, NextCheckAtUtc) = (token, pageUrl, nowUtc + TimeSpan.FromSeconds(30));
        Touch();
    }

    /// <summary>Ödeme sayfası hiç açılamadı; müşteri ödeme yapmış olamaz.</summary>
    public void FailToOpen(string code, DateTimeOffset nowUtc)
    {
        Finish(OnlinePaymentStatus.Failed, nowUtc);
        FailureCode = Truncate(code);
    }

    public void Abandon()
    {
        if (Status is not (OnlinePaymentStatus.Pending or OnlinePaymentStatus.Failed)) return;
        Status = OnlinePaymentStatus.Abandoned;
        Touch();
    }

    /// <summary>Sonuç henüz kesin değil veya kart reddedildi; izleme süresi dolana kadar yeniden sorulur.</summary>
    public void RecordUnsettled(bool isDeclined, string? code, DateTimeOffset nowUtc)
    {
        if (!IsAwaitingResult) return;
        CheckCount++;

        // Para çekildiğine dair iz varsa belirsiz bir yanıt denemeyi kapatamaz; yalnızca ödeme veya kesin ret kapatır.
        if (HasChargeEvidence && !isDeclined)
        {
            NextCheckAtUtc = nowUtc + TimeSpan.FromHours(1);
            Touch();
            return;
        }

        FailureCode = Truncate(code);
        if (isDeclined && Status == OnlinePaymentStatus.Pending) Status = OnlinePaymentStatus.Failed;
        NextCheckAtUtc = nowUtc + (nowUtc - CreatedAtUtc < TimeSpan.FromMinutes(10) ? TimeSpan.FromSeconds(30) : TimeSpan.FromMinutes(2));
        if (nowUtc >= CreatedAtUtc + TrackingWindow) Finish(OnlinePaymentStatus.Expired, nowUtc);
        else Touch();
    }

    /// <summary>
    /// Sağlayıcı yanıtı doğrulanamadı (imza veya tutar) ya da ödeme incelemede. Para çekilmiş olabileceği için deneme hiçbir zaman
    /// kendiliğinden kapanmaz; yönetici listesinde sorun olarak görünür.
    /// </summary>
    public void RecordUnverifiable(string code, DateTimeOffset nowUtc)
    {
        if (!IsAwaitingResult) return;
        CheckCount++;
        FailureCode = Truncate(code);
        NextCheckAtUtc = nowUtc + (nowUtc >= CreatedAtUtc + TrackingWindow ? TimeSpan.FromHours(1) : TimeSpan.FromMinutes(2));
        Touch();
    }

    public void Succeed(string paymentId, string transactionId, Guid billPaymentId, CommissionTerms terms, DateTimeOffset nowUtc)
    {
        Finish(OnlinePaymentStatus.Succeeded, nowUtc);
        (ProviderPaymentId, ProviderTransactionId, BillPaymentId, FailureCode) = (paymentId, transactionId, billPaymentId, null);
        (CommissionBasisPoints, CommissionFixedMinorUnits) = (terms.BasisPoints, terms.FixedMinorUnits);
        CommissionMinorUnits = terms.Calculate(AmountMinorUnits);
    }

    /// <summary>Çekilen para hesaba sayılamıyor (borç bu arada kapandı); karta geri gönderilecek.</summary>
    public void BeginReversal(string paymentId, string transactionId, DateTimeOffset nowUtc)
    {
        Status = OnlinePaymentStatus.Reversing;
        (ProviderPaymentId, ProviderTransactionId, FailureCode) = (paymentId, transactionId, null);
        CheckCount = 0;
        NextCheckAtUtc = nowUtc + ClaimWindow;
        Touch();
    }

    public void RetryReversalLater(string code, DateTimeOffset nowUtc)
    {
        CheckCount++;
        FailureCode = Truncate(code);
        NextCheckAtUtc = nowUtc + TimeSpan.FromMinutes(Math.Min(60, 1 << Math.Min(CheckCount, 6)));
        Touch();
    }

    public void CompleteReversal(DateTimeOffset nowUtc)
    {
        Finish(OnlinePaymentStatus.Reversed, nowUtc);
        FailureCode = null;
    }

    /// <summary>İadeden sonra kalan tutara göre komisyonu yeniler.</summary>
    public void ApplyRefundedTotal(long refundedAmountMinorUnits)
    {
        CommissionMinorUnits = new CommissionTerms(CommissionBasisPoints, CommissionFixedMinorUnits).Calculate(AmountMinorUnits - refundedAmountMinorUnits);
        Touch();
    }

    private void Finish(OnlinePaymentStatus status, DateTimeOffset nowUtc)
    {
        Status = status;
        CompletedAtUtc = nowUtc;
        NextCheckAtUtc = null;
        Touch();
    }

    private void Touch() => ConcurrencyToken = Guid.NewGuid();

    internal static string? Truncate(string? code) => string.IsNullOrWhiteSpace(code) ? null : code.Length <= 60 ? code : code[..60];
}
