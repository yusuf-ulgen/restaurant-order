using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Options;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Infrastructure.Auth;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Platform;

/// <summary>
/// Süper Admin hesabını açar veya parolasını yeniler. Yalnızca sunucuda komutla çalışır; HTTP ucu yoktur.
/// </summary>
public sealed class SuperAdminProvisioner(
    RestaurantOrderDbContext db,
    IIamUserLookupGateway users,
    IIamBootstrapGateway gateway,
    IPasswordHasher hasher,
    IAuthSessionManager sessions,
    IOptions<AuthSettings> settings)
{
    public const string CommandName = "provision-super-admin";
    public const int MinPasswordLength = 14;

    /// <returns>Hesap yeni açıldıysa <c>true</c>, parolası yenilendiyse <c>false</c>.</returns>
    public async Task<bool> RunAsync(string? email, string? password, CancellationToken ct = default)
    {
        var normalized = User.NormalizeEmail(email ?? string.Empty);
        if (!settings.Value.IsSuperAdmin(normalized)) throw new DomainException("The e-mail is not listed in SUPER_ADMIN_EMAILS.");
        if (password is null || password.Length < MinPasswordLength) throw new DomainException($"The password must have at least {MinPasswordLength} characters.");

        var now = DateTimeOffset.UtcNow;
        var hash = hasher.HashPassword(password).Hash;
        var existing = await users.LookupUserForLoginAsync(normalized, ct);
        Guid userId;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            if (existing == null)
            {
                var user = User.Create(normalized, hash, now);
                db.Users.Add(user);
                await db.SaveChangesAsync(ct);
                userId = user.Id.Value;
            }
            else
            {
                userId = existing.UserId;
                await gateway.ActivateUserAndSetPasswordInTransactionAsync(db.Database.GetDbConnection(), tx.GetDbTransaction(), userId, hash, now, ct);
            }

            await PlatformAuditLog.RecordAsync(db, SecurityAuditEventType.SuperAdminProvisioned, userId, null, null, new { created = existing == null }, ct);
            await tx.CommitAsync(ct);
        }

        if (existing != null) await sessions.LogoutAllAsync(UserId.From(userId), ct);
        return existing == null;
    }
}
