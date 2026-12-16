using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.FeatureFlags;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Orders;

/// <summary>
/// Hazırlık ekranı kapalı kuyruklarda (yalnızca fiş yazıcısı kullanan şube) kimse kalemi "hazır" işaretlemez.
/// Bu kuyrukların kalemlerini garson hazırlık adımlarını beklemeden servis edebilir.
/// </summary>
internal sealed record DirectServing(bool Kitchen, bool Bar, IReadOnlySet<Guid> BarStationIds)
{
    public bool IsServable(OrderItem item)
    {
        if (item.Status == OrderItemStatus.Ready) return true;
        if (item.Status is not (OrderItemStatus.Submitted or OrderItemStatus.InPreparation)) return false;
        return item.PreparationStationId.HasValue && BarStationIds.Contains(item.PreparationStationId.Value) ? Bar : Kitchen;
    }

    public static async Task<DirectServing> LoadAsync(RestaurantOrderDbContext db, TenantId tenantId, BranchId branchId, CancellationToken ct)
    {
        var branch = (await db.BranchFeatureFlags.AsNoTracking().FirstOrDefaultAsync(f => f.TenantId == tenantId && f.BranchId == branchId, ct))?.GetOverrides();
        var tenant = (await db.TenantFeatureFlags.AsNoTracking().FirstOrDefaultAsync(f => f.TenantId == tenantId, ct))?.GetFlags();
        bool IsOff(string key) => !(branch != null && branch.TryGetValue(key, out var b) ? b
            : tenant != null && tenant.TryGetValue(key, out var t) ? t
            : FeatureFlagKey.SystemDefaults[key]);

        var (kitchen, bar) = (IsOff(FeatureFlagKey.KitchenDisplay), IsOff(FeatureFlagKey.BarDisplay));
        if (kitchen == bar) return new DirectServing(kitchen, bar, new HashSet<Guid>());

        var stations = await db.PreparationStations.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.BranchId == branchId && s.StationType == PreparationStationType.Bar).ToListAsync(ct);
        return new DirectServing(kitchen, bar, stations.Select(s => s.Id.Value).ToHashSet());
    }
}
