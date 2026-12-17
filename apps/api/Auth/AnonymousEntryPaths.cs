namespace RestaurantOrder.Api.Auth;

/// <summary>
/// Oturum açan uçlar. İstek geçerli bir belirteç taşısa bile kimliksiz işlenir: aksi hâlde işlem çağıranın işletme
/// bağlamında ve onun veritabanı işleminde çalışır. O durumda yanlış parola sayacı hata yanıtıyla geri alınır, doğru
/// parola ise sunucu hatası verip kendini belli eder.
/// </summary>
public static class AnonymousEntryPaths
{
    private static readonly PathString[] Paths =
    [
        "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/pin/login",
        "/api/v1/staff/accept-invitation", "/api/v1/staff/forgot-password", "/api/v1/staff/reset-password",
        "/api/v1/terminals/activate", "/api/v1/qr"
    ];

    public static bool Contains(PathString path) => Array.Exists(Paths, entry => path.StartsWithSegments(entry));
}
