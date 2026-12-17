namespace RestaurantOrder.Application.Auth;

public sealed class AuthSettings
{
    public const string SectionName = "Auth";

    /// <summary>
    /// Platforma girebilen hesaplar. Varsayılanı boştur: yapılandırma listeye ekleme yaptığından koddaki bir değer
    /// üretimde de geçerli kalırdı. <c>SUPER_ADMIN_EMAILS</c> ile virgülle ayrılarak verilir.
    /// </summary>
    public List<string> SuperAdminEmails { get; set; } = [];

    public bool IsSuperAdmin(string normalizedEmail) =>
        SuperAdminEmails.Any(e => string.Equals(e.Trim(), normalizedEmail, StringComparison.OrdinalIgnoreCase));

    public int MaxFailedLoginAttempts { get; set; } = 5;
    public int LockoutMinutes { get; set; } = 15;
    public int RefreshTokenLifetimeDays { get; set; } = 7;
}
