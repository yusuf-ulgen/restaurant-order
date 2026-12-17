using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// Uygulamanın bütün uçlarına oturumsuz istek gönderir. 401 veya 403 dönmeyen uç, aşağıdaki listede nedeniyle yazılı
/// olmalıdır. Yetki denetimi unutulmuş yeni bir uç bu testi durdurur.
/// </summary>
public partial class AnonymousEndpointTests(WebApplicationFactory<RestaurantOrder.Api.Program> factory) : IClassFixture<WebApplicationFactory<RestaurantOrder.Api.Program>>
{
    private static readonly string[] OpenByDesign =
    [
        // Altyapı ölçümleri; giriş sunucusu /health/metrics yolunu dışarıya kapatır.
        "GET /health/live", "GET /health/ready", "GET /health/metrics",
        // Oturum açma ve e-postadaki tek kullanımlık anahtarla hesap açma.
        "POST /api/v1/auth/login", "POST /api/v1/staff/accept-invitation", "POST /api/v1/staff/forgot-password", "POST /api/v1/staff/reset-password",
        // Yalnızca istemcinin kendi çerezlerini siler.
        "POST /api/v1/auth/pin/logout", "POST /api/v1/terminals/deactivate",
        // Yetki, imzalı QR anahtarının kendisidir.
        "GET /api/v1/qr/resolve", "POST /api/v1/qr/resolve", "POST /api/v1/qr/exchange",
        // Köprü anahtarını gövdeden sonra denetler; ödeme dönüşü tek kullanımlık anahtarla iyzico'ya sorulur.
        "POST /api/v1/print-bridge/jobs/{jobId:guid}/result", "POST /api/v1/payments/iyzico/return/{tenantId:guid}/{paymentId:guid}",
        // Yalnızca geliştirme ve test ortamında vardır.
        "POST /api/v1/dev/seed", "GET /api/v1/test/tenant-scope", "GET /openapi/{documentName}.json"
    ];

    [Fact]
    public async Task EveryEndpoint_RefusesAnUnauthenticatedCaller_UnlessListed()
    {
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false, HandleCookies = false });
        var endpoints = factory.Services.GetServices<EndpointDataSource>().SelectMany(source => source.Endpoints).OfType<RouteEndpoint>();
        var open = new List<string>();
        var examined = 0;

        foreach (var endpoint in endpoints)
        {
            var route = "/" + endpoint.RoutePattern.RawText!.Trim('/');
            foreach (var method in endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? ["POST"])
            {
                using var request = new HttpRequestMessage(new HttpMethod(method), RouteParameter().Replace(route, Guid.NewGuid().ToString()));
                request.Headers.TryAddWithoutValidation("If-Match", $"\"{Guid.NewGuid()}\"");
                request.Headers.TryAddWithoutValidation("Idempotency-Key", Guid.NewGuid().ToString());
                if (method != "GET") request.Content = new StringContent("{}", Encoding.UTF8, "application/json");
                using var response = await client.SendAsync(request);
                examined++;
                if (response.StatusCode is not (HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)) open.Add($"{method} {route} {(int)response.StatusCode}");
            }
        }

        Assert.True(examined > 100, $"Yalnızca {examined} uç bulundu.");
        var unexpected = open.Where(entry => !OpenByDesign.Contains(entry[..entry.LastIndexOf(' ')])).Order(StringComparer.Ordinal).ToList();
        Assert.True(unexpected.Count == 0, "Oturumsuz reddedilmeyen uçlar:\n" + string.Join('\n', unexpected));
    }

    [Theory]
    [InlineData("/api/v1/auth/login", "{}")]
    [InlineData("/api/v1/auth/login", "{\"email\":\" \",\"password\":\"x\"}")]
    [InlineData("/api/v1/staff/forgot-password", "{}")]
    public async Task EmptyPublicRequest_IsTheCallersMistake_NotAServerError(string path, string body)
    {
        using var client = factory.CreateClient();
        using var response = await client.PostAsync(path, new StringContent(body, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [GeneratedRegex(@"\{[^}]+\}")]
    private static partial Regex RouteParameter();
}
