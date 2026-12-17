namespace RestaurantOrder.Application.Auth;

/// <summary>
/// Configuration settings for JWT generation and verification.
/// </summary>
public sealed class JwtSettings
{
    public const string SectionName = "Jwt";

    public string Secret { get; set; } = string.Empty;
    public string Issuer { get; set; } = "restaurant-order";
    public string Audience { get; set; } = "restaurant-order-clients";
    public int AccessTokenLifetimeMinutes { get; set; } = 10;

    /// <summary>
    /// Müşterinin yenileme belirteci yoktur; süre bir yemeği kapsamalıdır. Masa kapanınca belirteç süresi dolmadan da
    /// geçersizdir: her istekte masa oturumunun açık olduğu denetlenir.
    /// </summary>
    public int CustomerAccessTokenLifetimeMinutes { get; set; } = 240;
    public string KeyId { get; set; } = "k1";
    public int ClockSkewSeconds { get; set; } = 5;
}
