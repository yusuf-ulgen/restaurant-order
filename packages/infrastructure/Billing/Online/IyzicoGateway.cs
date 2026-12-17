using System.Globalization;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using RestaurantOrder.Application.Billing;

namespace RestaurantOrder.Infrastructure.Billing.Online;

/// <summary>
/// iyzico Ödeme Formu istemcisi. Müşteri kartını yalnızca iyzico'nun sayfasında girer. İmza kuralları:
/// https://docs.iyzico.com/en/getting-started/preliminaries/authentication/hmacsha256-auth ve
/// https://docs.iyzico.com/en/advanced/response-signature-validation
/// </summary>
public sealed class IyzicoGateway(IHttpClientFactory httpClients, OnlinePaymentOptions options, ILogger<IyzicoGateway> logger) : IPaymentGateway
{
    public const string HttpClientName = "iyzico";

    /// <summary>
    /// iyzico kimlik numarası alanını zorunlu tutar. Misafirden T.C. kimlik numarası istenmez; numarasını vermeyen
    /// alıcılar için kullanılan yer tutucu gönderilir.
    /// </summary>
    private const string UndisclosedIdentityNumber = "11111111111";

    private const string InitializePath = "/payment/iyzipos/checkoutform/initialize/auth/ecom";
    private const string RetrievePath = "/payment/iyzipos/checkoutform/auth/ecom/detail";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public async Task VerifyCredentialsAsync(GatewayCredentials credentials, CancellationToken ct)
    {
        using var response = await PostAsync(credentials, "/payment/bin/check", new { locale = "tr", conversationId = "credential-check", binNumber = "554960" }, ct);
        EnsureSuccess(response.RootElement);
    }

    public async Task<GatewayPage> OpenCheckoutAsync(GatewayCredentials credentials, GatewayCheckout checkout, CancellationToken ct)
    {
        var id = checkout.PaymentId.ToString("D");
        var price = FormatPrice(checkout.ChargeMinorUnits);
        var address = new { address = checkout.Address, contactName = $"{checkout.Payer.Name} {checkout.Payer.Surname}", city = checkout.City, country = "Turkey" };
        using var response = await PostAsync(credentials, InitializePath, new
        {
            locale = "tr",
            conversationId = id,
            price,
            paidPrice = price,
            currency = checkout.Currency,
            basketId = id,
            paymentGroup = "PRODUCT",
            callbackUrl = checkout.CallbackUrl,
            // Taksit farkı tutarı değiştirir; hesapla eşleşmesi için yalnızca tek çekim açılır.
            enabledInstallments = new[] { 1 },
            buyer = new
            {
                id,
                name = checkout.Payer.Name,
                surname = checkout.Payer.Surname,
                identityNumber = UndisclosedIdentityNumber,
                email = checkout.Payer.Email,
                gsmNumber = checkout.Payer.Phone,
                registrationAddress = checkout.Address,
                city = checkout.City,
                country = "Turkey",
                ip = checkout.IpAddress
            },
            shippingAddress = address,
            billingAddress = address,
            basketItems = new[] { new { id, price, name = $"{checkout.MerchantName} hesap ödemesi", category1 = "Restoran", itemType = "VIRTUAL" } }
        }, ct);

        var root = response.RootElement;
        EnsureSuccess(root);
        var token = Text(root, "token");
        var pageUrl = Text(root, "paymentPageUrl");
        if (token == null || !options.IsTrustedPage(pageUrl)) throw new GatewayUnavailableException("unexpected checkout response");
        if (!IsSigned(credentials, root, Text(root, "conversationId"), token)) throw new GatewayUnavailableException("invalid checkout signature");
        return new GatewayPage(token, pageUrl!);
    }

    public async Task<GatewayResult> GetResultAsync(
        GatewayCredentials credentials, Guid paymentId, string token, long chargeMinorUnits, string currency, CancellationToken ct)
    {
        var id = paymentId.ToString("D");
        using var response = await PostAsync(credentials, RetrievePath, new { locale = "tr", conversationId = id, token }, ct);
        var root = response.RootElement;
        var paymentStatus = Text(root, "paymentStatus");
        var code = Text(root, "errorCode");
        if (paymentStatus == "FAILURE") return new GatewayResult(GatewayState.Declined, Code: code ?? "DECLINED");
        // Anahtar, istek sınırı veya sistem hatası ödeme hakkında bir şey söylemez; "ödenmedi" sayılırsa çekilmiş para izlenmez olurdu.
        if (paymentStatus != "SUCCESS" && code is (null or "1000" or "1001" or "1002" or "50000" or "100001")) throw new GatewayUnavailableException($"code {code ?? "UNKNOWN"}");
        if (paymentStatus != "SUCCESS") return new GatewayResult(GatewayState.Unsettled, Code: code);

        var providerPaymentId = Text(root, "paymentId");
        if (!IsSigned(credentials, root, paymentStatus, providerPaymentId, Text(root, "currency"), Text(root, "basketId"), Text(root, "conversationId"),
                Price(root, "paidPrice"), Price(root, "price"), Text(root, "token")))
        {
            logger.LogError("iyzico result signature is invalid for online payment {PaymentId}.", paymentId);
            return new GatewayResult(GatewayState.Unverifiable, Code: "SIGNATURE_INVALID");
        }

        var transactionId = root.TryGetProperty("itemTransactions", out var items) && items.ValueKind == JsonValueKind.Array && items.GetArrayLength() == 1
            ? Text(items[0], "paymentTransactionId")
            : null;
        if (Text(root, "basketId") != id || Text(root, "currency") != currency || Amount(root, "paidPrice") != chargeMinorUnits || providerPaymentId == null || transactionId == null)
        {
            logger.LogError("iyzico result does not match online payment {PaymentId}.", paymentId);
            return new GatewayResult(GatewayState.Unverifiable, Code: "RESULT_MISMATCH");
        }

        // 1: onaylandı, 0: inceleniyor, -1: reddedildi (para çekilmez).
        return Text(root, "fraudStatus") switch
        {
            "1" => new GatewayResult(GatewayState.Paid, providerPaymentId, transactionId),
            "-1" => new GatewayResult(GatewayState.Declined, Code: "FRAUD_REJECTED"),
            // İnceleme saatler sürebilir ve onayla bitebilir; süre dolunca kapatılmaz.
            _ => new GatewayResult(GatewayState.Unverifiable, Code: "FRAUD_REVIEW")
        };
    }

    public async Task CancelAsync(GatewayCredentials credentials, string paymentId, string reference, CancellationToken ct)
    {
        using var response = await PostAsync(credentials, "/payment/cancel", new { locale = "tr", conversationId = reference, paymentId }, ct);
        EnsureSuccess(response.RootElement);
    }

    public async Task RefundAsync(GatewayCredentials credentials, string transactionId, long amountMinorUnits, string currency, string reference, CancellationToken ct)
    {
        using var response = await PostAsync(credentials, "/payment/refund",
            new { locale = "tr", conversationId = reference, paymentTransactionId = transactionId, price = FormatPrice(amountMinorUnits), currency }, ct);
        EnsureSuccess(response.RootElement);
    }

    public async Task<GatewayReturns> GetReturnsAsync(GatewayCredentials credentials, string paymentId, CancellationToken ct)
    {
        using var response = await SendAsync(credentials, HttpMethod.Get, "/v2/reporting/payment/details", $"?paymentId={Uri.EscapeDataString(paymentId)}", null, ct);
        var root = response.RootElement;
        EnsureSuccess(root);
        if (!root.TryGetProperty("payments", out var payments) || payments.ValueKind != JsonValueKind.Array || payments.GetArrayLength() != 1)
        {
            throw new GatewayUnavailableException("payment is not in the provider report");
        }

        var payment = payments[0];
        var cancels = Items(payment, "cancels").ToList();
        var refunds = Items(payment, "itemTransactions").SelectMany(i => Items(i, "refunds")).ToList();
        // Yalnızca 1 (başarılı) bilinir. Başka kodda karar verilmez; kayıt sonra yeniden sorulur.
        if (cancels.Concat(refunds).Any(r => Text(r, "refundStatus") != "1")) throw new GatewayUnavailableException("unrecognized refund status");
        var references = cancels.Select(c => Text(c, "cancelConversationId")).Concat(refunds.Select(r => Text(r, "refundConversationId")))
            .OfType<string>().ToHashSet(StringComparer.Ordinal);
        return new GatewayReturns(cancels.Count > 0 || Text(payment, "paymentRefundStatus") == "TOTALLY_REFUNDED", references);
    }

    private Task<JsonDocument> PostAsync(GatewayCredentials credentials, string path, object body, CancellationToken ct) =>
        SendAsync(credentials, HttpMethod.Post, path, string.Empty, JsonSerializer.Serialize(body, Json), ct);

    private async Task<JsonDocument> SendAsync(GatewayCredentials credentials, HttpMethod method, string path, string query, string? body, CancellationToken ct)
    {
        var randomKey = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
        using var request = new HttpRequestMessage(method, new Uri(options.GatewayBaseUrl, path + query));
        request.Headers.TryAddWithoutValidation("Authorization", BuildAuthorization(credentials, randomKey, path, body));
        request.Headers.TryAddWithoutValidation("x-iyzi-rnd", randomKey);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body != null) request.Content = new StringContent(body, Encoding.UTF8, new MediaTypeHeaderValue("application/json"));

        try
        {
            using var response = await httpClients.CreateClient(HttpClientName).SendAsync(request, ct);
            // Sunucu hatasında işlemin yapılıp yapılmadığı bilinmez; 4xx gövdesi kesin ret taşır.
            if ((int)response.StatusCode >= 500) throw new GatewayUnavailableException($"HTTP {(int)response.StatusCode}");
            return JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new GatewayUnavailableException("timeout", ex);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException)
        {
            throw new GatewayUnavailableException(ex.GetType().Name, ex);
        }
    }

    internal static string BuildAuthorization(GatewayCredentials credentials, string randomKey, string path, string? body)
    {
        var signature = Hmac(credentials.SecretKey, randomKey + path + body);
        return "IYZWSv2 " + Convert.ToBase64String(Encoding.UTF8.GetBytes($"apiKey:{credentials.ApiKey}&randomKey:{randomKey}&signature:{signature}"));
    }

    private static bool IsSigned(GatewayCredentials credentials, JsonElement response, params string?[] values) =>
        Text(response, "signature") is { } signature && CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(Hmac(credentials.SecretKey, string.Join(':', values))), Encoding.ASCII.GetBytes(signature.ToLowerInvariant()));

    private static string Hmac(string key, string data) =>
        Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(data))).ToLowerInvariant();

    private static void EnsureSuccess(JsonElement response)
    {
        if (Text(response, "status") == "success") return;
        // Sağlayıcının mesajı müşteri verisi taşıyabilir; yalnızca kod aktarılır. İstek sınırı (50000) geçicidir.
        var code = Text(response, "errorCode") ?? "UNKNOWN";
        throw code is "UNKNOWN" or "50000" ? new GatewayUnavailableException($"code {code}") : new GatewayRejectedException(code);
    }

    internal static string FormatPrice(long minorUnits) => (minorUnits / 100m).ToString("0.0#", CultureInfo.InvariantCulture);

    private static string? Text(JsonElement element, string name) => !element.TryGetProperty(name, out var value) ? null : value.ValueKind switch
    {
        JsonValueKind.String => value.GetString(),
        JsonValueKind.Number => value.GetRawText(),
        _ => null
    };

    private static decimal? Decimal(JsonElement element, string name) =>
        decimal.TryParse(Text(element, name), NumberStyles.Number, CultureInfo.InvariantCulture, out var value) ? value : null;

    /// <summary>İmzada sondaki sıfırlar atılır: "50.00" → "50", "10.510" → "10.51".</summary>
    private static string? Price(JsonElement element, string name) => Decimal(element, name)?.ToString("0.########", CultureInfo.InvariantCulture);

    private static long? Amount(JsonElement element, string name) =>
        Decimal(element, name) is { } value && value * 100 == decimal.Truncate(value * 100) ? (long)(value * 100) : null;

    private static IEnumerable<JsonElement> Items(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Array ? value.EnumerateArray() : [];
}
