using System.Net;
using System.Net.Sockets;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Printing;

/// <summary>Yazıcının karakter tablosu. Desteklenmeyen tabloda Türkçe harfler yanlış basılır.</summary>
public enum PrinterCodePage
{
    /// <summary>DOS Türkçe; termal yazıcılarda en yaygın tablo.</summary>
    Pc857 = 1,
    Windows1254 = 2,

    /// <summary>Türkçe tablosu olmayan yazıcılar: harfler sadeleştirilir (ş → s).</summary>
    Ascii = 3
}

public sealed record PrinterSettings(
    string Name,
    string Host,
    int Port,
    int Columns,
    PrinterCodePage CodePage,
    IReadOnlyCollection<Guid> StationIds,
    bool PrintsUnassigned,
    bool PrintsBills,
    Guid? BackupPrinterId,
    bool IsActive);

/// <summary>
/// Şube ağındaki ESC/POS yazıcısı ve yönlendirme kuralları. Bir istasyon birden çok yazıcıya bağlanabilir;
/// her biri fişin bir kopyasını basar.
/// </summary>
public sealed class Printer
{
    public const int MaxNameLength = 60;
    public const int DefaultPort = 9100;

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public string Name { get; private set; } = null!;
    public string Host { get; private set; } = null!;
    public int Port { get; private set; }

    /// <summary>Satır başına karakter: 58 mm kâğıtta 32, 80 mm kâğıtta 48.</summary>
    public int Columns { get; private set; }
    public PrinterCodePage CodePage { get; private set; }
    public List<Guid> StationIds { get; private set; } = [];

    /// <summary>İstasyonu atanmamış ürünleri basar.</summary>
    public bool PrintsUnassigned { get; private set; }
    public bool PrintsBills { get; private set; }
    public Guid? BackupPrinterId { get; private set; }
    public bool IsActive { get; private set; }
    public Guid ConcurrencyToken { get; private set; }
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset UpdatedAtUtc { get; private set; }

    private Printer()
    {
    }

    public static Printer Create(TenantId tenantId, BranchId branchId, PrinterSettings settings, DateTimeOffset nowUtc)
    {
        var printer = new Printer { Id = Guid.NewGuid(), TenantId = tenantId, BranchId = branchId, CreatedAtUtc = nowUtc };
        printer.Update(settings, nowUtc);
        return printer;
    }

    public void Update(PrinterSettings settings, DateTimeOffset nowUtc)
    {
        var name = settings.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength || name.Any(char.IsControl))
        {
            throw new DomainException($"The printer name must contain 1 to {MaxNameLength} printable characters.");
        }

        if (!IsLocalAddress(settings.Host?.Trim())) throw new DomainException("The printer address must be a private IPv4 address of the branch network.");
        if (settings.Port is < 1024 or > 65535) throw new DomainException("The printer port must be between 1024 and 65535.");
        if (settings.Columns is < 24 or > 64) throw new DomainException("The line width must be between 24 and 64 characters.");
        if (!Enum.IsDefined(settings.CodePage)) throw new DomainException("Unknown printer code page.");
        if (settings.BackupPrinterId == Id) throw new DomainException("A printer cannot be its own backup.");

        Name = name;
        Host = settings.Host!.Trim();
        Port = settings.Port;
        Columns = settings.Columns;
        CodePage = settings.CodePage;
        StationIds = settings.StationIds.Distinct().ToList();
        PrintsUnassigned = settings.PrintsUnassigned;
        PrintsBills = settings.PrintsBills;
        BackupPrinterId = settings.BackupPrinterId;
        IsActive = settings.IsActive;
        UpdatedAtUtc = nowUtc;
        ConcurrencyToken = Guid.NewGuid();
    }

    public bool HandlesStation(Guid? stationId) => stationId.HasValue ? StationIds.Contains(stationId.Value) : PrintsUnassigned;

    /// <summary>
    /// Yalnızca özel IPv4 aralıkları ve köprünün kendi makinesi (USB yazıcı paylaşımı) kabul edilir; köprü,
    /// internete veya bulut meta veri adreslerine bağlantı açmak için kullanılamaz. Ad çözümlemesi yapılmaz.
    /// </summary>
    public static bool IsLocalAddress(string? host)
    {
        if (!IPAddress.TryParse(host, out var address) || address.AddressFamily != AddressFamily.InterNetwork || address.ToString() != host)
        {
            return false;
        }

        var b = address.GetAddressBytes();
        return b[0] == 10 || b[0] == 127 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
    }
}
