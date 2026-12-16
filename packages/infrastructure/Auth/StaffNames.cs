using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Auth;

/// <summary>Fiş ve KDS kartı için personelin görünen adları. Adı girilmemiş personel listede yer almaz; e-posta gösterilmez.</summary>
internal static class StaffNames
{
    public static async Task<Dictionary<Guid, string>> LoadAsync(
        RestaurantOrderDbContext db, TenantId tenantId, BranchId branchId, IEnumerable<Guid?> userIds, CancellationToken ct)
    {
        var ids = userIds.Where(id => id.HasValue).Select(id => new UserId(id!.Value)).Distinct().ToList();
        if (ids.Count == 0) return [];
        var rows = await db.Memberships.AsNoTracking()
            .Where(m => m.TenantId == tenantId && m.BranchId == branchId && ids.Contains(m.UserId) && m.DisplayName != null)
            .OrderBy(m => m.CreatedAtUtc)
            .ToListAsync(ct);
        return rows.GroupBy(m => m.UserId.Value).ToDictionary(g => g.Key, g => g.Last().DisplayName!);
    }
}
