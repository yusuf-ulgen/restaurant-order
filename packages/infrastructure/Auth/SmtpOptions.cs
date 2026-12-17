using System.Net.Mail;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace RestaurantOrder.Infrastructure.Auth;

/// <summary>
/// Davet ve parola e-postalarının SMTP ayarları. <c>SMTP_HOST</c> boşsa SMTP kullanılmaz ve webhook taşıması geçerlidir.
/// Üretimde bağlantı her zaman STARTTLS ile şifrelenir; şifresiz gönderim yalnızca geliştirmede açılabilir.
/// </summary>
public sealed record SmtpOptions(
    string Host, int Port, string? Username, string? Password, MailAddress From, Uri AdminWebUrl, bool UseTls)
{
    public static bool IsConfigured(IConfiguration configuration) => !string.IsNullOrWhiteSpace(configuration["SMTP_HOST"]);

    public static SmtpOptions Read(IConfiguration configuration, IHostEnvironment environment)
    {
        var strict = environment.IsProduction() || environment.IsEnvironment("Staging");

        var rawPort = configuration["SMTP_PORT"];
        var port = 587;
        if (!string.IsNullOrWhiteSpace(rawPort) && (!int.TryParse(rawPort, out port) || port is < 1 or > 65535))
            throw Invalid("SMTP_PORT must be a port number.");
        if (port == 465)
            throw Invalid("SMTP_PORT 465 (implicit TLS) is not supported; use the provider's STARTTLS port, usually 587.");

        if (!MailAddress.TryCreate(configuration["SMTP_FROM"], configuration["SMTP_FROM_NAME"] ?? "Restoran Sipariş", out var from))
            throw Invalid("SMTP_FROM must be a valid e-mail address.");

        var username = configuration["SMTP_USERNAME"];
        var password = configuration["SMTP_PASSWORD"];
        if (string.IsNullOrEmpty(username) != string.IsNullOrEmpty(password))
            throw Invalid("SMTP_USERNAME and SMTP_PASSWORD must be set together.");

        if (!Uri.TryCreate(configuration["ADMIN_WEB_URL"], UriKind.Absolute, out var adminUrl)
            || (adminUrl.Scheme != Uri.UriSchemeHttps && (strict || adminUrl.Scheme != Uri.UriSchemeHttp)))
            throw Invalid("ADMIN_WEB_URL must be the absolute https address of the admin panel; e-mail links point there.");

        var useTls = !string.Equals(configuration["SMTP_USE_TLS"], "false", StringComparison.OrdinalIgnoreCase);
        if (strict && !useTls) throw Invalid("SMTP_USE_TLS cannot be turned off in Staging/Production.");

        return new SmtpOptions(configuration["SMTP_HOST"]!.Trim(), port,
            string.IsNullOrEmpty(username) ? null : username, string.IsNullOrEmpty(password) ? null : password, from, adminUrl, useTls);
    }

    private static InvalidOperationException Invalid(string reason) => new($"FATAL CONFIGURATION ERROR: {reason}");
}
