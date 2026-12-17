namespace RestaurantOrder.Api.Platform;

/// <summary>
/// Süper Admin uçlarını yalnızca <c>PLATFORM_HOST</c> adresinde açar. HTTPS ucu bu adresi izin verilen IP'lerle sınırlar;
/// aynı API'ye <c>order</c> veya <c>admin</c> adresinden de ulaşıldığı için sınırın burada da uygulanması gerekir.
/// Ayar boşsa (geliştirme) adres denetlenmez.
/// </summary>
public sealed class PlatformHostMiddleware(RequestDelegate next)
{
    public static bool IsPlatformHost(HttpContext context)
    {
        var expected = context.RequestServices.GetRequiredService<IConfiguration>()["PLATFORM_HOST"];
        return string.IsNullOrWhiteSpace(expected) || string.Equals(context.Request.Host.Host, expected.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    public Task InvokeAsync(HttpContext context)
    {
        if (!context.Request.Path.StartsWithSegments("/api/v1/platform") || IsPlatformHost(context)) return next(context);
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return Task.CompletedTask;
    }
}
