using Microsoft.Extensions.Configuration;

namespace RestaurantOrder.PrintBridge;

public sealed record BridgeOptions(Uri ApiUrl, string Token)
{
    /// <summary>
    /// Ayarları ortamdan okur. Anahtar açık ağdan gönderilmesin diye HTTPS zorunludur; yalnızca aynı makinedeki API HTTP olabilir.
    /// </summary>
    public static BridgeOptions Read(IConfiguration configuration)
    {
        var token = configuration["PRINT_BRIDGE_TOKEN"]?.Trim();
        if (string.IsNullOrEmpty(token)) throw new InvalidOperationException("PRINT_BRIDGE_TOKEN tanımlanmalıdır (yönetim paneli > Yazıcılar > Köprü ekle).");
        if (!Uri.TryCreate(configuration["PRINT_BRIDGE_API_URL"]?.Trim(), UriKind.Absolute, out var url) ||
            !(url.Scheme == Uri.UriSchemeHttps || (url.Scheme == Uri.UriSchemeHttp && url.IsLoopback)))
        {
            throw new InvalidOperationException("PRINT_BRIDGE_API_URL geçerli bir https:// adresi olmalıdır.");
        }

        return new BridgeOptions(url, token);
    }
}
