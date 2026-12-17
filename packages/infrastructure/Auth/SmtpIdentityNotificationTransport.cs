using System.Globalization;
using System.Net;
using System.Net.Mail;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace RestaurantOrder.Infrastructure.Auth;

/// <summary>Davet ve parola bağlantılarını doğrudan e-posta olarak gönderir; ayrı bir alıcı sistem gerekmez.</summary>
public sealed class SmtpIdentityNotificationTransport(SmtpOptions options, ILogger<SmtpIdentityNotificationTransport> logger)
    : IIdentityNotificationTransport
{
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(20);

    public async Task SendAsync(
        string notificationType, string recipientEmail, string plaintextPayloadJson, string idempotencyKey, CancellationToken ct = default)
    {
        using var message = BuildMessage(options, notificationType, recipientEmail, plaintextPayloadJson);
        using var client = new SmtpClient(options.Host, options.Port) { EnableSsl = options.UseTls, DeliveryMethod = SmtpDeliveryMethod.Network };
        if (options.Username is not null) client.Credentials = new NetworkCredential(options.Username, options.Password);

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(SendTimeout);
        try
        {
            await client.SendMailAsync(message, timeout.Token);
        }
        catch (SmtpException ex)
        {
            // Sunucunun yanıtı alıcı adresini veya bağlantıyı yansıtabilir; kuyruk kaydına ve günlüğe yalnızca kod yazılır.
            throw new InvalidOperationException($"SMTP delivery failed (Status: {ex.StatusCode}).");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new TimeoutException("SMTP delivery timed out.");
        }

        logger.LogInformation("Identity notification of type '{NotificationType}' was accepted by the SMTP server.", notificationType);
    }

    public static MailMessage BuildMessage(SmtpOptions options, string notificationType, string recipientEmail, string payloadJson)
    {
        using var payload = JsonDocument.Parse(payloadJson);
        var root = payload.RootElement;
        var expires = root.GetProperty("expiresAtUtc").GetDateTimeOffset().UtcDateTime.ToString("dd.MM.yyyy HH:mm", CultureInfo.InvariantCulture);

        var (subject, text) = notificationType switch
        {
            "StaffInvitation" => ("Ekibe davet edildiniz",
                $"Merhaba,\n\nRestoran yönetim sistemine davet edildiniz. Parolanızı belirleyip hesabınızı açmak için bağlantıyı kullanın:\n\n{Link("accept-invitation", "invitationToken")}"),
            "PasswordReset" => ("Parola yenileme",
                $"Merhaba,\n\nHesabınız için parola yenileme istendi. Yeni parolanızı belirlemek için bağlantıyı kullanın:\n\n{Link("reset-password", "resetToken")}"),
            _ => throw new InvalidOperationException($"Unknown identity notification type '{notificationType}'.")
        };

        return new MailMessage(options.From, new MailAddress(recipientEmail))
        {
            Subject = subject,
            SubjectEncoding = Encoding.UTF8,
            Body = $"{text}\n\nBağlantı {expires} (UTC) tarihine kadar geçerlidir ve bir kez kullanılır.\nBu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz.\n",
            BodyEncoding = Encoding.UTF8,
            IsBodyHtml = false
        };

        string Link(string path, string tokenProperty) =>
            $"{options.AdminWebUrl.GetLeftPart(UriPartial.Path).TrimEnd('/')}/#/{path}?token={Uri.EscapeDataString(root.GetProperty(tokenProperty).GetString()!)}";
    }
}
