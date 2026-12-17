using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using RestaurantOrder.Infrastructure.Auth;

namespace RestaurantOrder.Infrastructure.Billing.Online;

/// <summary>
/// Çevrim içi ödemenin ortam ayarları. Canlı iyzico yalnızca Production ortamında, deneme ortamı diğerlerinde
/// kullanılır: deneme kartıyla gerçek hesap kapatılamaz, geliştirmede gerçek para çekilemez.
/// </summary>
public sealed class OnlinePaymentOptions
{
    private const int NonceSize = 12;
    private const int TagSize = 16;

    private static readonly byte[] DevelopmentKey = Encoding.UTF8.GetBytes("dev-only-payment-key-32-chars!!!");

    private readonly byte[]? _key;
    private readonly bool _isGatewayOverridden;

    public OnlinePaymentOptions(IConfiguration configuration, IHostEnvironment environment)
    {
        var isLocal = environment.IsDevelopment() || environment.IsEnvironment("Testing");
        IsLive = environment.IsProduction();
        var overrideUrl = configuration["IYZICO_TEST_BASE_URL"];
        if (!string.IsNullOrWhiteSpace(overrideUrl) && !isLocal)
        {
            throw new InvalidOperationException("FATAL CONFIGURATION ERROR: IYZICO_TEST_BASE_URL is allowed only in Development.");
        }

        _isGatewayOverridden = !string.IsNullOrWhiteSpace(overrideUrl);
        GatewayBaseUrl = new Uri(_isGatewayOverridden ? overrideUrl! : IsLive ? "https://api.iyzipay.com" : "https://sandbox-api.iyzipay.com");

        var rawKey = configuration["PAYMENT_ENCRYPTION_KEY"];
        _key = !string.IsNullOrWhiteSpace(rawKey) ? AesKeyValidator.ParseKey(rawKey.Trim()) : isLocal ? DevelopmentKey : null;

        var url = configuration["CUSTOMER_WEB_URL"];
        if (string.IsNullOrWhiteSpace(url) && isLocal) url = "http://127.0.0.1:3001";
        if (!string.IsNullOrWhiteSpace(url))
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed) || (!isLocal && parsed.Scheme != Uri.UriSchemeHttps))
            {
                throw new InvalidOperationException("FATAL CONFIGURATION ERROR: CUSTOMER_WEB_URL must be an absolute https address.");
            }

            CustomerWebUrl = parsed;
        }
    }

    public bool IsLive { get; }

    public Uri GatewayBaseUrl { get; }

    /// <summary>Müşterinin ödemeden sonra döneceği adres; API aynı adresin <c>/api</c> yolundadır.</summary>
    public Uri? CustomerWebUrl { get; }

    public bool IsAvailable => _key != null && CustomerWebUrl != null;

    public string ReturnUrl(Guid paymentId) => new Uri(CustomerWebUrl!, $"/?payment={paymentId:D}").ToString();

    public string CallbackUrl(Guid tenantId, Guid paymentId) => new Uri(CustomerWebUrl!, $"/api/v1/payments/iyzico/return/{tenantId:D}/{paymentId:D}").ToString();

    /// <summary>Müşteri yalnızca iyzico'nun güvenli sayfasına gönderilir.</summary>
    public bool IsTrustedPage(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var page) &&
        (_isGatewayOverridden
            ? page.Host == GatewayBaseUrl.Host
            : page.Scheme == Uri.UriSchemeHttps && (page.Host.EndsWith(".iyzipay.com", StringComparison.OrdinalIgnoreCase) || page.Host.EndsWith(".iyzico.com", StringComparison.OrdinalIgnoreCase)));

    /// <summary>Anahtarı işletme kimliğine bağlı şifreler: başka işletmenin satırına taşınan veri çözülmez.</summary>
    public string Protect(Guid tenantId, string value)
    {
        var plain = Encoding.UTF8.GetBytes(value);
        var output = new byte[NonceSize + TagSize + plain.Length];
        RandomNumberGenerator.Fill(output.AsSpan(0, NonceSize));
        using var aes = new AesGcm(RequireKey(), TagSize);
        aes.Encrypt(output.AsSpan(0, NonceSize), plain, output.AsSpan(NonceSize + TagSize), output.AsSpan(NonceSize, TagSize), tenantId.ToByteArray());
        return Convert.ToBase64String(output);
    }

    public string Unprotect(Guid tenantId, string value)
    {
        var data = Convert.FromBase64String(value);
        var plain = new byte[data.Length - NonceSize - TagSize];
        using var aes = new AesGcm(RequireKey(), TagSize);
        aes.Decrypt(data.AsSpan(0, NonceSize), data.AsSpan(NonceSize + TagSize), data.AsSpan(NonceSize, TagSize), plain, tenantId.ToByteArray());
        return Encoding.UTF8.GetString(plain);
    }

    private byte[] RequireKey() => _key ?? throw new InvalidOperationException("PAYMENT_ENCRYPTION_KEY is not configured.");
}
