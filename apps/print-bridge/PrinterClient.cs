using System.Net;
using System.Net.Sockets;

namespace RestaurantOrder.PrintBridge;

/// <summary>Sunucudaki <c>PrintOutcome</c> ile aynı adları taşır.</summary>
public enum PrintOutcome
{
    Succeeded,
    NotSent,
    Uncertain
}

public sealed record PrintResult(PrintOutcome Outcome, string? Error = null);

/// <summary>
/// Yazıcıya ham TCP ile yazar. İlk bayt gönderilmeden oluşan hata güvenle yeniden denenebilir; sonrasındaki hatada
/// fişin basılıp basılmadığı bilinemez ve bu ayrım sunucuya olduğu gibi bildirilir.
/// </summary>
public sealed class PrinterClient
{
    private static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(3);
    private static readonly TimeSpan StatusTimeout = TimeSpan.FromMilliseconds(500);
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(10);

    public async Task<PrintResult> PrintAsync(string host, int port, byte[] payload, CancellationToken ct = default)
    {
        // Sunucu da denetler; köprü, ele geçirilmiş bir sunucunun talimatıyla internete bağlanmamalıdır.
        if (!IPAddress.TryParse(host, out var address) || !IsLocal(address)) return new PrintResult(PrintOutcome.NotSent, "ADDRESS_NOT_LOCAL");

        using var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            using var connect = Timeout(ConnectTimeout, ct);
            await socket.ConnectAsync(address, port, connect.Token);
        }
        catch (Exception ex) when (ex is SocketException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            return new PrintResult(PrintOutcome.NotSent, "PRINTER_UNREACHABLE");
        }

        try
        {
            // DLE EOT n: 2 = çevrimdışı nedeni, 4 = kâğıt algılayıcısı. Yanıtlamayan yazıcıda denetim atlanır.
            if (await QueryAsync(socket, 2, ct) is { } offline && (offline & 0x04) != 0) return new PrintResult(PrintOutcome.NotSent, "COVER_OPEN");
            if (await QueryAsync(socket, 4, ct) is { } paper && (paper & 0x60) != 0) return new PrintResult(PrintOutcome.NotSent, "PAPER_OUT");
        }
        catch (Exception ex) when (ex is SocketException or OperationCanceledException && !ct.IsCancellationRequested)
        {
            return new PrintResult(PrintOutcome.NotSent, "PRINTER_UNREACHABLE");
        }

        var sent = 0;
        try
        {
            using var send = Timeout(SendTimeout, ct);
            while (sent < payload.Length) sent += await socket.SendAsync(payload.AsMemory(sent), send.Token);

            // Karşı taraf bütün veriyi almadan bağlantıyı koparırsa bu aşamada hata oluşur.
            socket.Shutdown(SocketShutdown.Send);
            var buffer = new byte[64];
            using var drain = Timeout(StatusTimeout, ct);
            try
            {
                while (await socket.ReceiveAsync(buffer, drain.Token) > 0)
                {
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                // Çoğu yazıcı bağlantıyı açık tutar; verinin tamamı gönderildiği için sonuç başarılıdır.
            }

            return new PrintResult(PrintOutcome.Succeeded);
        }
        catch (Exception ex) when (ex is SocketException or OperationCanceledException)
        {
            return sent == 0 ? new PrintResult(PrintOutcome.NotSent, "PRINTER_UNREACHABLE") : new PrintResult(PrintOutcome.Uncertain, "CONNECTION_LOST");
        }
    }

    private static async Task<byte?> QueryAsync(Socket socket, byte status, CancellationToken ct)
    {
        await socket.SendAsync(new byte[] { 0x10, 0x04, status }, ct);
        var buffer = new byte[1];
        using var timeout = Timeout(StatusTimeout, ct);
        try
        {
            // Sabit bitler (xxx1xx10) tutmuyorsa yanıt durum baytı değildir.
            return await socket.ReceiveAsync(buffer, timeout.Token) == 1 && (buffer[0] & 0x93) == 0x12 ? buffer[0] : null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return null;
        }
    }

    private static CancellationTokenSource Timeout(TimeSpan duration, CancellationToken ct)
    {
        var source = CancellationTokenSource.CreateLinkedTokenSource(ct);
        source.CancelAfter(duration);
        return source;
    }

    private static bool IsLocal(IPAddress address)
    {
        if (address.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = address.GetAddressBytes();
        return b[0] == 10 || b[0] == 127 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
    }
}
