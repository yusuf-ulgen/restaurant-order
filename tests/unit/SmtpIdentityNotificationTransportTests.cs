using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using RestaurantOrder.Infrastructure.Auth;
using Xunit;

namespace RestaurantOrder.UnitTests;

public class SmtpIdentityNotificationTransportTests
{
    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
    }

    private static IConfiguration Config(params (string Key, string? Value)[] overrides)
    {
        var values = new Dictionary<string, string?>
        {
            ["SMTP_HOST"] = "smtp.example.test",
            ["SMTP_FROM"] = "noreply@example.test",
            ["ADMIN_WEB_URL"] = "https://admin.example.test/"
        };
        foreach (var (key, value) in overrides) values[key] = value;
        return new ConfigurationBuilder().AddInMemoryCollection(values).Build();
    }

    private static string Payload(string tokenName) => JsonSerializer.Serialize(new Dictionary<string, object>
    {
        [tokenName] = "a+b/c=",
        ["expiresAtUtc"] = new DateTimeOffset(2026, 12, 18, 9, 30, 0, TimeSpan.Zero)
    });

    [Theory]
    [InlineData("SMTP_PORT", "abc", "SMTP_PORT")]
    [InlineData("SMTP_PORT", "465", "465")]
    [InlineData("SMTP_FROM", "not-an-address", "SMTP_FROM")]
    [InlineData("SMTP_USERNAME", "user", "SMTP_USERNAME and SMTP_PASSWORD")]
    [InlineData("ADMIN_WEB_URL", "http://admin.example.test", "ADMIN_WEB_URL")]
    [InlineData("ADMIN_WEB_URL", null, "ADMIN_WEB_URL")]
    [InlineData("SMTP_USE_TLS", "false", "SMTP_USE_TLS")]
    public void Read_InProduction_RejectsUnsafeOrIncompleteSettings(string key, string? value, string expected)
    {
        var exception = Assert.Throws<InvalidOperationException>(() => SmtpOptions.Read(Config((key, value)), new FakeEnvironment(Environments.Production)));
        Assert.Contains(expected, exception.Message);
    }

    [Theory]
    [InlineData("StaffInvitation", "invitationToken", "Ekibe davet edildiniz", "https://admin.example.test/#/accept-invitation?token=a%2Bb%2Fc%3D")]
    [InlineData("PasswordReset", "resetToken", "Parola yenileme", "https://admin.example.test/#/reset-password?token=a%2Bb%2Fc%3D")]
    public void BuildMessage_LinksToTheAdminPanel(string type, string tokenName, string subject, string link)
    {
        var options = SmtpOptions.Read(Config(), new FakeEnvironment(Environments.Production));
        using var message = SmtpIdentityNotificationTransport.BuildMessage(options, type, "davetli@example.test", Payload(tokenName));

        Assert.Equal(subject, message.Subject);
        Assert.Equal("davetli@example.test", Assert.Single(message.To).Address);
        Assert.Contains(link + "\n", message.Body);
        Assert.Contains("18.12.2026 09:30 (UTC)", message.Body);
    }

    [Fact]
    public void BuildMessage_RejectsUnknownTypes()
    {
        var options = SmtpOptions.Read(Config(), new FakeEnvironment(Environments.Production));
        Assert.Throws<InvalidOperationException>(() => SmtpIdentityNotificationTransport.BuildMessage(options, "Other", "a@example.test", Payload("resetToken")));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SendAsync_DeliversOrFailsWithoutRevealingTheRecipient(bool reject)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var server = ServeOneMessageAsync(listener, reject);
        var options = SmtpOptions.Read(Config(
            ("SMTP_HOST", "127.0.0.1"), ("SMTP_PORT", ((IPEndPoint)listener.LocalEndpoint).Port.ToString()), ("SMTP_USE_TLS", "false")),
            new FakeEnvironment(Environments.Development));
        var transport = new SmtpIdentityNotificationTransport(options, NullLogger<SmtpIdentityNotificationTransport>.Instance);

        if (reject)
        {
            var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => transport.SendAsync("PasswordReset", "davetli@example.test", Payload("resetToken"), "key"));
            Assert.DoesNotContain("davetli", exception.ToString());
            return;
        }

        await transport.SendAsync("PasswordReset", "davetli@example.test", Payload("resetToken"), "key");
        Assert.Contains("To: davetli@example.test", await server);
    }

    private static async Task<string> ServeOneMessageAsync(TcpListener listener, bool reject)
    {
        using var client = await listener.AcceptTcpClientAsync();
        await using var stream = client.GetStream();
        using var reader = new StreamReader(stream, Encoding.UTF8);
        await using var writer = new StreamWriter(stream, new UTF8Encoding(false)) { NewLine = "\r\n", AutoFlush = true };
        await writer.WriteLineAsync("220 test");
        while (await reader.ReadLineAsync() is { } line)
        {
            if (line.StartsWith("RCPT", StringComparison.Ordinal) && reject) await writer.WriteLineAsync("550 davetli@example.test rejected");
            else if (line == "DATA")
            {
                await writer.WriteLineAsync("354 go");
                var message = new StringBuilder();
                while (await reader.ReadLineAsync() is { } body && body != ".") message.AppendLine(body);
                await writer.WriteLineAsync("250 ok");
                return message.ToString();
            }
            else await writer.WriteLineAsync("250 ok");
        }
        return string.Empty;
    }
}
