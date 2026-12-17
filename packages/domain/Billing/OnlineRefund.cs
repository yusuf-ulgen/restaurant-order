using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Billing;

public enum OnlineRefundStatus
{
    /// <summary>Sağlayıcıya gönderildi veya gönderilmek üzere; sonucu kesin değil.</summary>
    Pending = 1,
    Succeeded = 2,
    Failed = 3
}

/// <summary>
/// Çevrim içi ödemenin iade isteği. Sağlayıcıya gitmeden önce kaydedilir: yanıt gelmezse aynı para ikinci kez
/// iade edilmez, sonuç sağlayıcıdan sorulur. Kesinleşen iade <see cref="BillRefund"/> olarak hesaba yazılır.
/// </summary>
public sealed class OnlineRefund
{
    /// <summary>Sağlayıcının kayıtlarında bu süre sonunda da görünmeyen iade yapılmamış sayılır.</summary>
    public static readonly TimeSpan ResolutionWindow = TimeSpan.FromMinutes(30);

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public Guid OnlinePaymentId { get; private set; }
    public long AmountMinorUnits { get; private set; }
    public long TipMinorUnits { get; private set; }
    public string Reason { get; private set; } = null!;
    public Guid RequestedByUserId { get; private set; }
    public Guid AuthorizedByUserId { get; private set; }
    public string AuthorizedByRole { get; private set; } = null!;
    public OnlineRefundStatus Status { get; private set; }
    public string? FailureCode { get; private set; }
    public string IdempotencyKey { get; private set; } = null!;
    public string RequestFingerprint { get; private set; } = null!;
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset? NextCheckAtUtc { get; private set; }
    public Guid ConcurrencyToken { get; private set; }

    private OnlineRefund()
    {
    }

    /// <param name="draft">Tutar, gerekçe ve üst sınır denetimini geçmiş iade taslağı.</param>
    public static OnlineRefund Start(OnlinePayment payment, BillRefund draft, DateTimeOffset nowUtc) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = payment.TenantId,
        BranchId = payment.BranchId,
        OnlinePaymentId = payment.Id,
        AmountMinorUnits = draft.AmountMinorUnits,
        TipMinorUnits = draft.TipMinorUnits,
        Reason = draft.Reason,
        RequestedByUserId = draft.RequestedByUserId,
        AuthorizedByUserId = draft.AuthorizedByUserId,
        AuthorizedByRole = draft.AuthorizedByRole,
        Status = OnlineRefundStatus.Pending,
        IdempotencyKey = draft.IdempotencyKey,
        RequestFingerprint = draft.RequestFingerprint,
        CreatedAtUtc = nowUtc,
        NextCheckAtUtc = nowUtc + OnlinePayment.ClaimWindow,
        ConcurrencyToken = Guid.NewGuid()
    };

    public void Succeed() => Finish(OnlineRefundStatus.Succeeded, null);

    /// <summary>Kesin ret: para hareketi olmadı. İstek anahtarı serbest kalır, aynı iade yeniden denenebilir.</summary>
    public void Fail(string code)
    {
        Finish(OnlineRefundStatus.Failed, code);
        IdempotencyKey = $"{IdempotencyKey}#{Id:N}";
    }

    private void Finish(OnlineRefundStatus status, string? code)
    {
        (Status, FailureCode, NextCheckAtUtc) = (status, OnlinePayment.Truncate(code), null);
        ConcurrencyToken = Guid.NewGuid();
    }
}

/// <summary>İşletmenin kendi ödeme kuruluşu hesabı. Anahtarlar yalnızca şifreli tutulur ve geri gösterilmez.</summary>
public sealed class PaymentAccount
{
    public TenantId TenantId { get; private set; }
    public string ProtectedApiKey { get; private set; } = null!;
    public string ProtectedSecretKey { get; private set; } = null!;

    /// <summary>Anahtarı tanımak için son dört karakter.</summary>
    public string ApiKeyHint { get; private set; } = null!;

    /// <summary>Ödeme kuruluşuna müşterinin adresi yerine verilen işletme adresi.</summary>
    public string BillingAddress { get; private set; } = null!;
    public string BillingCity { get; private set; } = null!;
    public DateTimeOffset UpdatedAtUtc { get; private set; }
    public Guid ConcurrencyToken { get; private set; }

    private PaymentAccount()
    {
    }

    public static PaymentAccount Create(TenantId tenantId) => new() { TenantId = tenantId, ConcurrencyToken = Guid.NewGuid() };

    public void SetKeys(string protectedApiKey, string protectedSecretKey, string apiKeyHint) =>
        (ProtectedApiKey, ProtectedSecretKey, ApiKeyHint) = (protectedApiKey, protectedSecretKey, apiKeyHint);

    public void SetAddress(string address, string city, DateTimeOffset nowUtc)
    {
        (BillingAddress, BillingCity, UpdatedAtUtc) = (address, city, nowUtc);
        ConcurrencyToken = Guid.NewGuid();
    }
}
