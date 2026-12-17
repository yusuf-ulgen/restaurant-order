using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Billing;

/// <summary>Ödeme kuruluşunun istediği kişi bilgisi. Saklanmaz ve günlüğe yazılmaz.</summary>
public sealed record PayerDto(string Name, string Surname, string Email, string Phone);

public sealed record StartOnlinePaymentRequest(long AmountMinorUnits, long TipMinorUnits, PayerDto Payer);

/// <summary><c>PageUrl</c> yalnızca ödeme beklenirken doludur.</summary>
public sealed record OnlinePaymentDto(Guid Id, string Status, long AmountMinorUnits, long TipMinorUnits, string Currency, string? PageUrl, DateTimeOffset ExpiresAtUtc);

/// <summary>Müşterinin hesap ekranındaki çevrim içi ödeme durumu.</summary>
public sealed record OnlinePaymentOptionsDto(
    bool IsEnabled, bool CanPayNow, bool TipsEnabled, bool SplitEnabled, long AvailableMinorUnits, IReadOnlyList<OnlinePaymentDto> Pending);

/// <summary><c>NeedsAttention</c>: para çekilmiş olabilir ama hesaba işlenemedi veya geri gönderilemedi.</summary>
public sealed record OnlinePaymentListItemDto(
    Guid Id, string TableNumber, string Status, long AmountMinorUnits, long TipMinorUnits, long CommissionMinorUnits, string Currency,
    string? ProviderPaymentId, string? FailureCode, bool NeedsAttention, DateTimeOffset CreatedAtUtc, DateTimeOffset? CompletedAtUtc);

/// <summary><c>IsAvailable</c>: sunucuda şifreleme anahtarı ve müşteri adresi tanımlı mı?</summary>
public sealed record PaymentAccountDto(
    bool IsAvailable, bool IsLive, bool IsConfigured, string? ApiKeyHint, string? BillingAddress, string? BillingCity, DateTimeOffset? UpdatedAtUtc, Guid? ConcurrencyToken);

/// <summary>Anahtarlar boş bırakılırsa kayıtlı olanlar korunur.</summary>
public sealed record SavePaymentAccountRequest(string? ApiKey, string? SecretKey, string BillingAddress, string BillingCity);

public interface IOnlinePaymentService
{
    Task<OnlinePaymentOptionsDto> GetOptionsAsync(AuthenticatedPrincipal customer, CancellationToken ct = default);

    Task<OnlinePaymentDto> StartAsync(
        AuthenticatedPrincipal customer, StartOnlinePaymentRequest request, string? idempotencyKey, string? ipAddress, CancellationToken ct = default);

    Task<OnlinePaymentDto> GetAsync(AuthenticatedPrincipal customer, Guid paymentId, CancellationToken ct = default);

    /// <summary>Ayrılan tutarı serbest bırakır. Önce sonuç sorulur; ödeme yapılmışsa vazgeçilmez.</summary>
    Task<OnlinePaymentDto> AbandonAsync(AuthenticatedPrincipal customer, Guid paymentId, CancellationToken ct = default);

    /// <summary>Müşterinin ödeme sayfasından dönüşü. Dönüş verisine güvenilmez; sonuç sağlayıcıdan okunur.</summary>
    Task<string> CompleteReturnAsync(Guid tenantId, Guid paymentId, string? token, CancellationToken ct = default);

    /// <summary>Çevrim içi ödemeyi sağlayıcı üzerinden karta iade eder ve hesaba yazar.</summary>
    Task RefundAsync(
        TenantId tenantId, DiningSessionId sessionId, Guid billPaymentId, RefundPaymentRequest request, Guid requestedBy, PaymentActor authorizedBy,
        string idempotencyKey, string fingerprint, CancellationToken ct = default);

    Task<IReadOnlyList<OnlinePaymentListItemDto>> ListAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default);

    /// <summary>Sonucu beklenen ödeme ve iadeleri sağlayıcıdan sorar. İşlenen kayıt sayısını döndürür.</summary>
    Task<int> ReconcileDueAsync(int limit = 20, CancellationToken ct = default);
}

public interface IPaymentAccountService
{
    Task<PaymentAccountDto> GetAsync(TenantId tenantId, CancellationToken ct = default);

    Task<PaymentAccountDto> SaveAsync(TenantId tenantId, SavePaymentAccountRequest request, Guid? concurrencyToken, AuthenticatedPrincipal actor, CancellationToken ct = default);
}

/// <summary>İşletmenin açık hâldeki anahtarları. Yalnızca istek süresince bellekte bulunur.</summary>
public sealed record GatewayCredentials(string ApiKey, string SecretKey)
{
    public override string ToString() => "GatewayCredentials { *** }";
}

public sealed record GatewayCheckout(
    Guid PaymentId, long ChargeMinorUnits, string Currency, string CallbackUrl, PayerDto Payer, string? IpAddress, string MerchantName, string Address, string City);

public sealed record GatewayPage(string Token, string PageUrl);

public enum GatewayState
{
    /// <summary>Müşteri henüz ödemedi veya sağlayıcı inceliyor.</summary>
    Unsettled,
    Declined,
    Paid,

    /// <summary>Yanıtın imzası, tutarı veya kimliği beklenenle uyuşmuyor.</summary>
    Unverifiable
}

public sealed record GatewayResult(GatewayState State, string? PaymentId = null, string? TransactionId = null, string? Code = null);

/// <summary>Sağlayıcının kayıtlarındaki iptal ve iadeler; <c>References</c> isteklerimizin kimlikleridir.</summary>
public sealed record GatewayReturns(bool IsFullyReturned, IReadOnlySet<string> References);

/// <summary>Sağlayıcı isteği kesin olarak reddetti; para hareketi olmadı.</summary>
public sealed class GatewayRejectedException(string code) : Exception($"The payment provider rejected the request ({code}).")
{
    public string Code { get; } = code;
}

/// <summary>Yanıt alınamadı. İşlemin yapılıp yapılmadığı bilinmez; yeniden denemeden önce sorulmalıdır.</summary>
public sealed class GatewayUnavailableException(string reason, Exception? inner = null) : Exception($"The payment provider did not answer ({reason}).", inner);

public interface IPaymentGateway
{
    Task VerifyCredentialsAsync(GatewayCredentials credentials, CancellationToken ct);

    Task<GatewayPage> OpenCheckoutAsync(GatewayCredentials credentials, GatewayCheckout checkout, CancellationToken ct);

    Task<GatewayResult> GetResultAsync(GatewayCredentials credentials, Guid paymentId, string token, long chargeMinorUnits, string currency, CancellationToken ct);

    /// <summary>Ödemenin tamamını iptal eder; aynı gün içinde ekstreye yansımaz.</summary>
    Task CancelAsync(GatewayCredentials credentials, string paymentId, string reference, CancellationToken ct);

    Task RefundAsync(GatewayCredentials credentials, string transactionId, long amountMinorUnits, string currency, string reference, CancellationToken ct);

    Task<GatewayReturns> GetReturnsAsync(GatewayCredentials credentials, string paymentId, CancellationToken ct);
}
