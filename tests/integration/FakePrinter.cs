using System.Net;
using System.Net.Sockets;
using System.Text;

namespace RestaurantOrder.IntegrationTests;

/// <summary>Yerel TCP portunda çalışan sahte termal yazıcı. Durum sorgularını yanıtlar ve aldığı fişleri saklar.</summary>
internal sealed class FakePrinter : IAsyncDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _stop = new();
    private readonly Task _loop;

    public FakePrinter()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        _listener.Start();
        Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        _loop = AcceptAsync();
    }

    public int Port { get; }
    public bool IsPaperOut { get; set; }

    /// <summary>Kapak sorusunu yanıtlar ama kâğıt sorusunda susar.</summary>
    public bool IgnoresPaperQuery { get; set; }

    /// <summary>İlk veriden sonra bağlantıyı koparır; fişin yarıda kalmasını benzetir.</summary>
    public bool DropsConnection { get; set; }
    public List<string> Tickets { get; } = [];

    public async ValueTask DisposeAsync()
    {
        await _stop.CancelAsync();
        _listener.Stop();
        await _loop;
        _stop.Dispose();
    }

    private async Task AcceptAsync()
    {
        while (!_stop.IsCancellationRequested)
        {
            try
            {
                using var client = await _listener.AcceptSocketAsync(_stop.Token);
                await HandleAsync(client);
            }
            catch (Exception ex) when (ex is OperationCanceledException or SocketException or ObjectDisposedException)
            {
            }
        }
    }

    private async Task HandleAsync(Socket client)
    {
        using var received = new MemoryStream();
        var buffer = new byte[4096];
        int count;
        while ((count = await client.ReceiveAsync(buffer, _stop.Token)) > 0)
        {
            if (count == 3 && buffer[0] == 0x10 && buffer[1] == 0x04)
            {
                if (buffer[2] == 4 && IgnoresPaperQuery) continue;
                await client.SendAsync(new byte[] { (byte)(buffer[2] == 4 && IsPaperOut ? 0x72 : 0x12) }, _stop.Token);
                continue;
            }

            if (DropsConnection)
            {
                client.LingerState = new LingerOption(true, 0);
                return;
            }

            received.Write(buffer, 0, count);
        }

        if (received.Length > 0) Tickets.Add(Encoding.GetEncoding(857).GetString(received.ToArray()));
    }
}
