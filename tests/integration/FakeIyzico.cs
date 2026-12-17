using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// iyzico'nun belgelenen davranışının bellek içi karşılığı. Gelen imzayı üretim kodundan bağımsız hesaplar,
/// yanıtları da belgelenen sırayla imzalar.
/// </summary>
internal sealed class FakeIyzico : HttpMessageHandler
{
    public const string ApiKey = "sandbox-synthetic-api-key";
    public const string SecretKey = "sandbox-synthetic-secret-key";

    public sealed class Payment
    {
        public required string Token { get; init; }
        public required JsonObject Request { get; init; }
        public string PaymentId { get; } = RandomNumberGenerator.GetInt32(10_000_000, 99_999_999).ToString(CultureInfo.InvariantCulture);
        public string? Status { get; set; }
        public int FraudStatus { get; set; } = 1;
        public decimal? PaidPrice { get; set; }
        public bool BreakSignature { get; set; }
        public List<string> Cancels { get; } = [];
        public List<(string Reference, decimal Price)> Refunds { get; } = [];
        public string Text(string name) => Request[name]!.GetValue<string>();
        public decimal Price => decimal.Parse(Text("price"), CultureInfo.InvariantCulture);
    }

    public ConcurrentDictionary<string, Payment> Payments { get; } = new();

    public List<string> Calls { get; } = [];

    /// <summary>Geçerli API anahtarı. Değişince eskisi artık kabul edilmez.</summary>
    public string ActiveKey { get; set; } = ApiKey;

    /// <summary>Yol → davranış: "reject", "lose-request" (işlenmez, yanıt yok) veya "lose-response" (işlenir, yanıt yok).</summary>
    public Dictionary<string, string> Faults { get; } = [];

    public Payment Last => Payments.Values.Single(p => p.Token == _lastToken);

    private string? _lastToken;

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = request.RequestUri!.AbsolutePath;
        var body = request.Content == null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
        Calls.Add(path);
        if (!IsAuthorized(request, path, body)) return Json(new JsonObject { ["status"] = "failure", ["errorCode"] = "1001", ["errorMessage"] = "api bilgileri bulunamadı" });

        var fault = Faults.GetValueOrDefault(path);
        if (fault == "reject") return Json(new JsonObject { ["status"] = "failure", ["errorCode"] = "5088" });
        if (fault == "lose-request") throw new HttpRequestException("synthetic outage");
        var json = body.Length == 0 ? [] : JsonNode.Parse(body)!.AsObject();
        var response = path switch
        {
            "/payment/bin/check" => new JsonObject { ["status"] = "success" },
            "/payment/iyzipos/checkoutform/initialize/auth/ecom" => Initialize(json),
            "/payment/iyzipos/checkoutform/auth/ecom/detail" => Detail(json),
            "/payment/cancel" => Cancel(json),
            "/payment/refund" => Refund(json),
            "/v2/reporting/payment/details" => Report(request.RequestUri.Query.Split('=')[1]),
            _ => throw new InvalidOperationException(path)
        };
        return fault == "lose-response" ? throw new HttpRequestException("synthetic outage") : Json(response);
    }

    private JsonObject Initialize(JsonObject request)
    {
        var payment = new Payment { Token = Guid.NewGuid().ToString("D"), Request = request };
        Payments[payment.Token] = payment;
        _lastToken = payment.Token;
        return new JsonObject
        {
            ["status"] = "success", ["conversationId"] = payment.Text("conversationId"), ["token"] = payment.Token,
            ["paymentPageUrl"] = $"https://sandbox-cpp.iyzipay.com?token={payment.Token}", ["signature"] = Sign(payment.Text("conversationId"), payment.Token)
        };
    }

    private JsonObject Detail(JsonObject request)
    {
        var p = Payments[request["token"]!.GetValue<string>()];
        if (p.Status == null) return new JsonObject { ["status"] = "failure", ["errorCode"] = "5115" };
        if (p.Status == "FAILURE") return new JsonObject { ["status"] = "failure", ["paymentStatus"] = "FAILURE", ["errorCode"] = "10051", ["token"] = p.Token };

        var paid = p.PaidPrice ?? p.Price;
        var (id, currency) = (p.Text("conversationId"), p.Text("currency"));
        var signature = Sign("SUCCESS", p.PaymentId, currency, id, id, Trim(paid), Trim(p.Price), p.Token);
        return new JsonObject
        {
            ["status"] = "success", ["paymentStatus"] = "SUCCESS", ["paymentId"] = p.PaymentId, ["currency"] = currency, ["basketId"] = p.Text("basketId"),
            // iyzico tutarı sayı olarak ve sondaki sıfırlarla döndürebilir; imza sıfırsız hesaplanır.
            ["conversationId"] = id, ["paidPrice"] = JsonNode.Parse(paid.ToString("0.00######", CultureInfo.InvariantCulture)), ["price"] = p.Price.ToString("0.00", CultureInfo.InvariantCulture),
            ["token"] = p.Token, ["fraudStatus"] = p.FraudStatus, ["signature"] = p.BreakSignature ? new string('0', 64) : signature,
            ["itemTransactions"] = new JsonArray(new JsonObject { ["paymentTransactionId"] = "tx-" + p.PaymentId })
        };
    }

    private JsonObject Cancel(JsonObject request)
    {
        Payments.Values.Single(p => p.PaymentId == request["paymentId"]!.GetValue<string>()).Cancels.Add(request["conversationId"]!.GetValue<string>());
        return new JsonObject { ["status"] = "success" };
    }

    private JsonObject Refund(JsonObject request)
    {
        Payments.Values.Single(p => "tx-" + p.PaymentId == request["paymentTransactionId"]!.GetValue<string>()).Refunds
            .Add((request["conversationId"]!.GetValue<string>(), decimal.Parse(request["price"]!.GetValue<string>(), CultureInfo.InvariantCulture)));
        return new JsonObject { ["status"] = "success" };
    }

    private JsonObject Report(string paymentId)
    {
        var p = Payments.Values.Single(x => x.PaymentId == paymentId);
        return new JsonObject
        {
            ["status"] = "success",
            ["payments"] = new JsonArray(new JsonObject
            {
                ["paymentId"] = paymentId,
                ["paymentRefundStatus"] = p.Refunds.Sum(r => r.Price) >= p.Price ? "TOTALLY_REFUNDED" : p.Refunds.Count > 0 ? "PARTIALLY_REFUNDED" : "NOT_REFUNDED",
                ["cancels"] = new JsonArray(p.Cancels.Select(c => (JsonNode)new JsonObject { ["cancelConversationId"] = c, ["refundStatus"] = 1 }).ToArray()),
                ["itemTransactions"] = new JsonArray(new JsonObject
                {
                    ["refunds"] = new JsonArray(p.Refunds.Select(r => (JsonNode)new JsonObject { ["refundConversationId"] = r.Reference, ["refundStatus"] = 1 }).ToArray())
                })
            })
        };
    }

    private bool IsAuthorized(HttpRequestMessage request, string path, string body)
    {
        var header = request.Headers.GetValues("Authorization").Single();
        if (!header.StartsWith("IYZWSv2 ", StringComparison.Ordinal)) return false;
        var parts = Encoding.UTF8.GetString(Convert.FromBase64String(header["IYZWSv2 ".Length..])).Split('&').Select(p => p.Split(':', 2)).ToDictionary(p => p[0], p => p[1]);
        return parts["apiKey"] == ActiveKey && parts["signature"] == Hash(parts["randomKey"] + path + body);
    }

    private static string Sign(params string[] values) => Hash(string.Join(":", values));

    private static string Hash(string data)
    {
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(SecretKey));
        return BitConverter.ToString(hmac.ComputeHash(Encoding.UTF8.GetBytes(data))).Replace("-", string.Empty).ToLowerInvariant();
    }

    private static string Trim(decimal value) => value.ToString("G29", CultureInfo.InvariantCulture);

    private static HttpResponseMessage Json(JsonObject body) => new(HttpStatusCode.OK) { Content = new StringContent(body.ToJsonString(new JsonSerializerOptions()), Encoding.UTF8, "application/json") };
}
