using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Platform;

/// <summary>Süper Admin işlemlerinin değiştirilemez kaydı. Açık işlem varsa onunla birlikte kesinleşir.</summary>
internal static class PlatformAuditLog
{
    public static async Task RecordAsync(
        RestaurantOrderDbContext db, string eventType, Guid? actorUserId, Guid? tenantId, string? ipAddress, object? details, CancellationToken ct)
    {
        var json = details == null ? null : System.Text.Json.JsonSerializer.Serialize(details);
        await db.Database.ExecuteSqlAsync(
            $"SELECT platform.record_audit({eventType}::text, {actorUserId}::uuid, {tenantId}::uuid, {ipAddress}::text, {json}::text)", ct);
    }
}
