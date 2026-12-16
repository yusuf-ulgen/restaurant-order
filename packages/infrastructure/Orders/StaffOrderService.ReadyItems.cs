using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Orders;

public sealed partial class StaffOrderService
{
    public async Task<IReadOnlyList<ReadyOrderItemDto>> ListReadyItemsAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId? sessionFilter,
        RestaurantTableId? tableFilter,
        int limit,
        int offset,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default)
    {
        ValidateStaffActor(actor, branchId);

        var safeLimit = Math.Clamp(limit, 1, 100);
        var safeOffset = Math.Max(0, offset);

        // Filtre ve sıralama, değer dönüştürücülü kimlik sütunları üzerinden yapılır. Projeksiyondaki
        // `.Value` üyeleri üzerinden filtre/sıralama PostgreSQL sağlayıcısında SQL'e çevrilemez.
        var orders = _dbContext.Orders.AsNoTracking()
            .Where(order => order.TenantId == tenantId &&
                            order.BranchId == branchId &&
                            order.Status != OrderStatus.Cancelled);

        if (sessionFilter != null)
        {
            var sessionId = sessionFilter.Value;
            orders = orders.Where(order => order.DiningSessionId == sessionId);
        }

        if (tableFilter != null)
        {
            var tableId = tableFilter.Value;
            orders = orders.Where(order => order.TableId == tableId);
        }

        var query = from order in orders
                    from item in order.Items
                    where item.Status == OrderItemStatus.Ready
                    join table in _dbContext.RestaurantTables.AsNoTracking()
                        on new { order.TenantId, order.BranchId, order.TableId }
                        equals new { table.TenantId, table.BranchId, TableId = table.Id }
                    orderby item.CreatedAtUtc, item.Id
                    select new
                    {
                        OrderId = order.Id,
                        ItemId = item.Id,
                        order.DiningSessionId,
                        order.TableId,
                        table.TableNumber,
                        order.RoundNumber,
                        item.ItemName,
                        item.VariantName,
                        item.Quantity,
                        item.Status,
                        item.CreatedAtUtc,
                        item.UpdatedAtUtc
                    };

        var results = await query
            .Skip(safeOffset)
            .Take(safeLimit)
            .ToListAsync(cancellationToken);

        return results.Select(r => new ReadyOrderItemDto(
            r.OrderId.Value,
            r.ItemId.Value,
            r.DiningSessionId.Value,
            r.TableId.Value,
            r.TableNumber,
            r.RoundNumber,
            r.ItemName,
            r.VariantName,
            r.Quantity,
            r.Status.ToString(),
            r.CreatedAtUtc,
            r.UpdatedAtUtc
        )).ToList();
    }
}
