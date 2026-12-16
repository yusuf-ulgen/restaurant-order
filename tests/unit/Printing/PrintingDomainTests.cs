using System.Text;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Catalog;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Printing;
using Xunit;

namespace RestaurantOrder.UnitTests.Printing;

public class PrintingDomainTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 16, 12, 0, 0, TimeSpan.Zero);

    private static PrinterSettings Settings(string host = "192.168.1.50", int port = 9100, int columns = 48, string name = "Mutfak") =>
        new(name, host, port, columns, PrinterCodePage.Pc857, [], true, false, null, true);

    private static Printer CreatePrinter() => Printer.Create(TenantId.New(), BranchId.New(), Settings(), T0);

    private static PrintJob CreateJob() =>
        PrintJob.Create(CreatePrinter(), PrintJobKind.Test, Guid.NewGuid(), "Test", new PrintDocument([new PrintLine("x")]), "k", T0);

    private static string Text(byte[] payload) => Encoding.GetEncoding(857).GetString(payload);

    [Theory]
    [InlineData("10.0.0.5", true)]
    [InlineData("172.16.0.1", true)]
    [InlineData("172.31.255.1", true)]
    [InlineData("192.168.1.50", true)]
    [InlineData("127.0.0.1", true)]
    [InlineData("172.32.0.1", false)]
    [InlineData("8.8.8.8", false)]
    [InlineData("169.254.169.254", false)]
    [InlineData("0.0.0.0", false)]
    [InlineData("printer.local", false)]
    [InlineData("10.1", false)]
    [InlineData("010.0.0.1", false)]
    [InlineData("::1", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void PrinterAddress_MustBeLocal(string? host, bool isValid) => Assert.Equal(isValid, Printer.IsLocalAddress(host));

    [Fact]
    public void Printer_ValidatesSettings_AndRoutesStations()
    {
        foreach (var invalid in new[] { Settings(host: "8.8.8.8"), Settings(port: 80), Settings(port: 70000), Settings(columns: 10), Settings(name: " "), Settings(name: "a\u001Bb") })
        {
            Assert.Throws<DomainException>(() => Printer.Create(TenantId.New(), BranchId.New(), invalid, T0));
        }

        var station = Guid.NewGuid();
        var printer = CreatePrinter();
        var token = printer.ConcurrencyToken;
        Assert.True(printer.HandlesStation(null));
        Assert.Throws<DomainException>(() => printer.Update(Settings() with { BackupPrinterId = printer.Id }, T0));
        printer.Update(Settings() with { StationIds = [station, station], PrintsUnassigned = false }, T0);
        Assert.Equal([station], printer.StationIds);
        Assert.True(printer.HandlesStation(station));
        Assert.False(printer.HandlesStation(null));
        Assert.NotEqual(token, printer.ConcurrencyToken);
    }

    [Fact]
    public void BridgeToken_AuthenticatesOnlyTheRegisteredSecret()
    {
        var tenant = TenantId.New();
        var (bridge, token) = PrintBridge.Register(tenant, BranchId.New(), " Kasa PC ", T0);
        Assert.True(PrintBridge.TryParseToken(token, out var tenantId, out var bridgeId, out var secret));
        Assert.Equal((tenant.Value, bridge.Id, "Kasa PC"), (tenantId, bridgeId, bridge.Name));
        Assert.DoesNotContain(secret, bridge.SecretHash, StringComparison.Ordinal);
        Assert.True(bridge.Authenticate(secret));
        Assert.False(bridge.Authenticate(new string('0', 64)));
        foreach (var bad in new[] { null, "", "x", token[..^1], token.Replace("rpb1", "rpb2"), new string('a', 5000) })
        {
            Assert.False(PrintBridge.TryParseToken(bad, out _, out _, out _));
        }

        Assert.False(bridge.IsOnline(T0));
        bridge.RecordSeen(T0);
        bridge.RecordSeen(T0.AddSeconds(5));
        Assert.Equal(T0, bridge.LastSeenAtUtc);
        Assert.True(bridge.IsOnline(T0.AddSeconds(30)));
        Assert.False(bridge.IsOnline(T0.AddMinutes(2)));
        bridge.Revoke(T0);
        Assert.False(bridge.Authenticate(secret));
        Assert.Throws<DomainException>(() => PrintBridge.Register(tenant, BranchId.New(), "", T0));
    }

    [Fact]
    public void Job_RetriesThreeTimes_ThenFailsOverOnce_ThenNeedsAttention()
    {
        var job = CreateJob();
        var original = job.PrinterId;
        var backup = Guid.NewGuid();
        var delays = new List<double>();
        for (var i = 0; i < 3; i++)
        {
            job.Claim(T0);
            Assert.False(job.Report(job.LeaseId!.Value, PrintOutcome.NotSent, "PAPER_OUT", backup, T0));
            delays.Add((job.NextAttemptAtUtc - T0).TotalSeconds);
        }

        Assert.Equal([5, 20, 0], delays);
        Assert.Equal((backup, original, PrintJobStatus.Retrying), (job.PrinterId, job.FailedOverFromPrinterId!.Value, job.Status));

        for (var i = 0; i < 3; i++)
        {
            job.Claim(T0);
            Assert.Equal(i == 2, job.Report(job.LeaseId!.Value, PrintOutcome.NotSent, new string('e', 300), original, T0));
        }

        Assert.Equal((PrintJobStatus.Failed, true, 200), (job.Status, job.NeedsAttention, job.LastError!.Length));
        Assert.Throws<DomainException>(() => job.Claim(T0));
        job.Resolve(T0);
        Assert.False(job.NeedsAttention);
    }

    [Fact]
    public void UncertainJob_IsNeverRetriedAutomatically_ButLateTruthIsAccepted()
    {
        var job = CreateJob();
        job.Claim(T0);
        var lease = job.LeaseId!.Value;
        Assert.False(job.ExpireIfOverdue(T0.AddSeconds(59)));
        Assert.True(job.ExpireIfOverdue(T0.AddSeconds(60)));
        Assert.Equal((PrintJobStatus.Uncertain, "BRIDGE_TIMEOUT"), (job.Status, job.LastError));
        Assert.Throws<DomainException>(() => job.Claim(T0));
        Assert.Throws<DomainException>(() => job.Report(Guid.NewGuid(), PrintOutcome.Succeeded, null, null, T0));
        Assert.False(job.Report(lease, PrintOutcome.Uncertain, "x", null, T0));
        Assert.False(job.Report(lease, PrintOutcome.Succeeded, null, null, T0));
        Assert.Equal(PrintJobStatus.Succeeded, job.Status);
        Assert.False(job.Report(lease, PrintOutcome.NotSent, "x", null, T0));
        Assert.Equal(PrintJobStatus.Succeeded, job.Status);
        Assert.Throws<DomainException>(() => job.Resolve(T0));

        var broken = CreateJob();
        broken.Claim(T0);
        Assert.True(broken.Report(broken.LeaseId!.Value, PrintOutcome.Uncertain, "CONNECTION_LOST", Guid.NewGuid(), T0));
        Assert.Equal(PrintJobStatus.Uncertain, broken.Status);
    }

    [Fact]
    public void OldJobs_ExpireInsteadOfPrintingLate()
    {
        var job = CreateJob();
        Assert.False(job.ExpireIfOverdue(T0.AddMinutes(29)));
        Assert.True(job.ExpireIfOverdue(T0.AddMinutes(30)));
        Assert.Equal((PrintJobStatus.Failed, "EXPIRED"), (job.Status, job.LastError));
        Assert.Throws<DomainException>(() => PrintJob.Create(CreatePrinter(), PrintJobKind.Test, Guid.NewGuid(), "t", new PrintDocument([]), "", T0));
    }

    private static Order CreateOrder(string name, string? note)
    {
        var tenant = TenantId.New();
        var item = OrderItem.Create(OrderId.New(), tenant, MenuItemId.New(), null, name, "Duble", 2, 1000, 0, null, note);
        return Order.CreateSubmitted(
            tenant, BranchId.New(), DiningSessionId.New(), RestaurantTableId.New(), 3, OrderSource.Staff, Currency.Default, "k", [item]);
    }

    [Fact]
    public void StationTicket_PrintsTurkishContent_AndHighlightsNotes()
    {
        var order = CreateOrder("Çıtır Şiş", "Soğansız, az pişmiş");
        var document = PrintDocument.ForStation("Kadıköy", "Ana Mutfak", "B-7", 3, new DateTime(2026, 12, 16, 15, 0, 0), order.Items);
        var payload = EscPosRenderer.Render(document.AsReprint(), 48, PrinterCodePage.Pc857);

        Assert.Equal([0x1B, 0x40, 0x1B, 0x74, 13], payload[..5]);
        Assert.Equal([0x1D, 0x56, 0x41, 0x03], payload[^4..]);
        var text = Text(payload);
        foreach (var part in new[] { "YENİDEN BASKI", "Kadıköy", "Ana Mutfak", "MASA B-7", "Tur 3", "16.12.2026 15:00", "2 x Çıtır Şiş", "!! NOT: Soğansız, az pişmiş" }) Assert.Contains(part, text);

        var cancellation = Text(EscPosRenderer.Render(
            PrintDocument.ForCancellation("Kadıköy", "Bar", "B-7", 3, DateTime.UnixEpoch, order.Items.Single()), 48, PrinterCodePage.Pc857));
        Assert.Contains("İPTAL", cancellation);
        Assert.Contains("hazırlamayın", cancellation);
    }

    [Fact]
    public void Renderer_NeverLetsTextSendPrinterCommands()
    {
        var document = new PrintDocument([new PrintLine("A\u001Bp\u0000\u0019\u001DVAB\nC\u0010\u0004\u0001")]);
        var payload = EscPosRenderer.Render(document, 48, PrinterCodePage.Pc857);
        // Başlık (5), hizalama/kalın/boyut (9), metin, satır sonu, kesme (4).
        Assert.Equal("ApVAB C\n", Text(payload[14..^4]));
    }

    [Fact]
    public void Renderer_WrapsWithinTheLine_AndAlignsAmounts()
    {
        var document = new PrintDocument([
            PrintLine.Separator,
            new PrintLine("  + Ekstra cheddar peyniri ve karamelize soğan", Bold: true),
            new PrintLine("Çokuzunkesintisizürünadıolanbirşey"),
            new PrintLine("1 x Izgara köfte porsiyon", "1.250,50 TL"),
            new PrintLine("2 x Büyük boy", Large: true)
        ]);
        var rows = string.Concat(Text(EscPosRenderer.Render(document, 32, PrinterCodePage.Pc857)[5..^4])
            .Replace("\u001Ba\0", "").Replace("\u001BE\0", "").Replace("\u001BE\u0001", "").Replace("\u001D!\0", "").Replace("\u001D!\u0011", "")).Split('\n')[..^1];

        Assert.Equal(new string('-', 32), rows[0]);
        Assert.All(rows, r => Assert.True(r.Length <= 32, r));
        Assert.All(rows[1..3], r => Assert.StartsWith("  ", r));
        var amount = Assert.Single(rows, r => r.EndsWith("1.250,50 TL", StringComparison.Ordinal));
        Assert.Equal(32, amount.Length);
        Assert.All(rows.SkipWhile(r => !r.StartsWith("2 x", StringComparison.Ordinal)), r => Assert.True(r.Length <= 16));
    }

    [Fact]
    public void Renderer_SupportsOtherCodePages_AndFormatsMoney()
    {
        var document = new PrintDocument([new PrintLine("Şöyle ₺5 ığ 漢")]);
        Assert.Contains("Soyle TL5 ig ?", Encoding.ASCII.GetString(EscPosRenderer.Render(document, 48, PrinterCodePage.Ascii)));
        var windows = EscPosRenderer.Render(document, 48, PrinterCodePage.Windows1254);
        Assert.Equal(48, windows[4]);
        Assert.Contains("Şöyle TL5 ığ ?", Encoding.GetEncoding(1254).GetString(windows));
        Assert.Equal(("1.234.567,05 TL", "0,00 EUR"), (EscPosRenderer.Money(123456705, "TRY"), EscPosRenderer.Money(0, "EUR")));
    }

    [Fact]
    public void DirectServing_AllowsOnlyItemsOfQueuesWithoutADisplay()
    {
        var order = CreateOrder("Ayran", null);
        var item = order.Items.Single();
        Assert.Throws<DomainException>(() => order.MarkItemServed(item.Id, T0));
        order.MarkItemServed(item.Id, T0, skipPreparation: true);
        Assert.Equal(OrderStatus.Served, order.Status);
        Assert.Throws<DomainException>(() => order.MarkItemServed(item.Id, T0, skipPreparation: true));
    }
}
