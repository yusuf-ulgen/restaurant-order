using System.Security.Cryptography;
using System.Text;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Printing;

/// <summary>
/// Şubede çalışan yazdırma köprüsünün cihaz kaydı. Anahtar yalnızca oluşturulurken gösterilir; özeti saklanır.
/// </summary>
public sealed class PrintBridge
{
    public const int MaxNameLength = 60;
    public static readonly TimeSpan OnlineWindow = TimeSpan.FromSeconds(60);
    private const string TokenPrefix = "rpb1";

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public string Name { get; private set; } = null!;
    public string SecretHash { get; private set; } = null!;
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset? LastSeenAtUtc { get; private set; }
    public DateTimeOffset? RevokedAtUtc { get; private set; }

    private PrintBridge()
    {
    }

    public static (PrintBridge Bridge, string Token) Register(TenantId tenantId, BranchId branchId, string? name, DateTimeOffset nowUtc)
    {
        var trimmed = name?.Trim();
        if (string.IsNullOrEmpty(trimmed) || trimmed.Length > MaxNameLength)
        {
            throw new DomainException($"The bridge name must contain 1 to {MaxNameLength} characters.");
        }

        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var bridge = new PrintBridge
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            BranchId = branchId,
            Name = trimmed,
            SecretHash = Hash(secret),
            CreatedAtUtc = nowUtc
        };
        // İşletme kimliği anahtarda taşınır: satır düzeyi güvenlik, kayıt aranmadan önce işletmeyi bilmelidir.
        return (bridge, $"{TokenPrefix}.{tenantId.Value:N}.{bridge.Id:N}.{secret}");
    }

    public static bool TryParseToken(string? token, out Guid tenantId, out Guid bridgeId, out string secret)
    {
        tenantId = bridgeId = Guid.Empty;
        secret = string.Empty;
        var parts = token?.Length <= 200 ? token.Split('.') : [];
        if (parts.Length != 4 || parts[0] != TokenPrefix || parts[3].Length != 64 ||
            !Guid.TryParseExact(parts[1], "N", out tenantId) || !Guid.TryParseExact(parts[2], "N", out bridgeId))
        {
            return false;
        }

        secret = parts[3];
        return true;
    }

    public bool Authenticate(string secret) =>
        CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(SecretHash), Encoding.ASCII.GetBytes(Hash(secret))) && RevokedAtUtc is null;

    public bool IsOnline(DateTimeOffset nowUtc) => RevokedAtUtc is null && LastSeenAtUtc > nowUtc - OnlineWindow;

    /// <summary>Yoklamalar sıktır; görülme zamanı gereksiz yazma üretmemek için seyrek güncellenir.</summary>
    public void RecordSeen(DateTimeOffset nowUtc)
    {
        if (LastSeenAtUtc is null || nowUtc - LastSeenAtUtc > OnlineWindow / 4) LastSeenAtUtc = nowUtc;
    }

    public void Revoke(DateTimeOffset nowUtc) => RevokedAtUtc ??= nowUtc;

    private static string Hash(string secret) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(secret))).ToLowerInvariant();
}
