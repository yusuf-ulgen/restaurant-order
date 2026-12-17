using RestaurantOrder.Application.Auth;

namespace RestaurantOrder.Infrastructure.Auth;

/// <summary>Worker'ın göndericisi: davet ve parola bildirimi yalnızca API'den çıkar, burada istenirse hata verir.</summary>
public sealed class RefusingIdentityNotificationSender : IIdentityNotificationSender
{
    public Task SendInvitationAsync(string email, string invitationToken, DateTimeOffset expiresAtUtc, CancellationToken ct = default) => throw Refused();

    public Task SendPasswordResetAsync(string email, string resetToken, DateTimeOffset expiresAtUtc, CancellationToken ct = default) => throw Refused();

    private static InvalidOperationException Refused() => new("Identity notifications are sent by the API only.");
}
