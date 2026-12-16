using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Kds;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Catalog;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Kds;

public sealed partial class KdsService
{
    internal const int MaxActiveTickets = 200;
    internal const int RecallWindowSize = 20;

    public async Task<KdsBoardDto> GetBoardAsync(
        TenantId tenantId, BranchId branchId, KdsQueue queue, KdsBoardView view,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default)
    {
        await EnsureCanReadAsync(tenantId, branchId, queue, actor, cancellationToken);

        var scoped = _dbContext.StationTickets.AsNoTracking()
            .Where(t => t.TenantId == tenantId && t.BranchId == branchId && t.Queue == queue);

        List<StationTicket> tickets;
        int total;
        if (view == KdsBoardView.Active)
        {
            var active = scoped.Where(t => t.Status == StationTicketStatus.Queued || t.Status == StationTicketStatus.Acknowledged);
            tickets = await active.OrderBy(t => t.CreatedAtUtc).ThenBy(t => t.Id).Take(MaxActiveTickets).ToListAsync(cancellationToken);
            total = tickets.Count < MaxActiveTickets ? tickets.Count : await active.CountAsync(cancellationToken);
        }
        else
        {
            tickets = await scoped
                .Where(t => t.Status == StationTicketStatus.Ready || t.Status == StationTicketStatus.Completed)
                .OrderByDescending(t => t.ReadyAtUtc).ThenBy(t => t.Id)
                .Take(RecallWindowSize)
                .ToListAsync(cancellationToken);
            total = tickets.Count;
        }

        var orderIds = tickets.Select(t => t.OrderId).Distinct().ToList();
        var orders = await _dbContext.Orders.AsNoTracking()
            .Include(o => o.Items)
                .ThenInclude(i => i.Modifiers)
            .Where(o => o.TenantId == tenantId && orderIds.Contains(o.Id))
            .ToListAsync(cancellationToken);

        return new KdsBoardDto(
            queue.ToString(),
            DateTimeOffset.UtcNow,
            total,
            await MapAsync(tenantId, branchId, tickets, orders, cancellationToken));
    }

    public async Task<IReadOnlyList<KdsStockItemDto>> GetStockItemsAsync(
        TenantId tenantId, BranchId branchId, KdsQueue queue,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default)
    {
        await EnsureCanReadAsync(tenantId, branchId, queue, actor, cancellationToken);

        // Katalog quick-86 uçlarıyla aynı kapsam: yalnızca bu türde bir istasyona atanmış ürünler.
        var stationType = queue == KdsQueue.Bar ? PreparationStationType.Bar : PreparationStationType.Kitchen;
        var stationIds = await _dbContext.PreparationStations.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.BranchId == branchId && s.StationType == stationType)
            .Select(s => (PreparationStationId?)s.Id)
            .ToListAsync(cancellationToken);

        var rows = await (
            from item in _dbContext.MenuItems.AsNoTracking()
            join menu in _dbContext.Menus.AsNoTracking() on item.MenuId equals menu.Id
            join category in _dbContext.MenuCategories.AsNoTracking() on item.CategoryId equals category.Id
            where item.TenantId == tenantId && item.BranchId == branchId && item.IsActive
                  && menu.Status == MenuStatus.Active && category.IsActive && stationIds.Contains(item.PreparationStationId)
            orderby category.SortOrder, category.Name, item.SortOrder, item.Name
            select new { item.MenuId, item.Id, item.Name, CategoryName = category.Name, item.ConcurrencyToken })
            .ToListAsync(cancellationToken);

        var stock = await _dbContext.BranchItemAvailabilities.AsNoTracking()
            .Where(a => a.TenantId == tenantId && a.BranchId == branchId && a.ItemVariantId == null)
            .ToDictionaryAsync(a => a.MenuItemId, cancellationToken);

        return rows.Select(r =>
        {
            var record = stock.GetValueOrDefault(r.Id);
            return new KdsStockItemDto(
                r.MenuId.Value, r.Id.Value, r.Name, r.CategoryName,
                record?.IsAvailable ?? true, record?.ConcurrencyToken ?? r.ConcurrencyToken);
        }).ToList();
    }

    private async Task EnsureCanReadAsync(
        TenantId tenantId, BranchId branchId, KdsQueue queue, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        EnsureBranchScope(actor, branchId);
        EnsureQueueVisible(actor, queue);
        if (!await _dbContext.Branches.AsNoTracking().AnyAsync(b => b.TenantId == tenantId && b.Id == branchId, ct))
        {
            throw new ResourceNotFoundException("Branch not found.");
        }
    }

    private async Task<List<KdsTicketDto>> MapAsync(
        TenantId tenantId, BranchId branchId, IReadOnlyList<StationTicket> tickets, IReadOnlyList<Order> orders, CancellationToken ct)
    {
        var ordersById = orders.ToDictionary(o => o.Id);
        var tableIds = orders.Select(o => o.TableId).Distinct().ToList();
        var tableNumbers = await _dbContext.RestaurantTables.AsNoTracking()
            .Where(t => t.TenantId == tenantId && t.BranchId == branchId && tableIds.Contains(t.Id))
            .ToDictionaryAsync(t => t.Id, t => t.TableNumber, ct);

        var stationIds = tickets.Where(t => t.PreparationStationId.HasValue).Select(t => t.PreparationStationId!.Value).Distinct().ToList();
        var stationNames = await _dbContext.PreparationStations.AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.BranchId == branchId && stationIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, s => s.DisplayName, ct);

        // Garson, siparişi veren değil masadan sorumlu kişidir; hazır ürünü o teslim alır.
        var sessionIds = orders.Select(o => o.DiningSessionId).Distinct().ToList();
        var waiterIds = await _dbContext.DiningSessions.AsNoTracking()
            .Where(s => s.TenantId == tenantId && sessionIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, s => s.AssignedWaiterId, ct);
        var waiterNames = await RestaurantOrder.Infrastructure.Auth.StaffNames.LoadAsync(_dbContext, tenantId, branchId, waiterIds.Values, ct);

        return tickets.Select(ticket =>
        {
            var order = ordersById[ticket.OrderId];
            var items = order.Items
                .Where(ticket.Owns)
                .OrderBy(i => i.ItemName, StringComparer.Ordinal)
                .ThenBy(i => i.Id)
                .Select(i => new KdsTicketItemDto(
                    i.Id.Value,
                    i.MenuItemId.Value,
                    i.ItemName,
                    i.VariantName,
                    i.Quantity,
                    i.CustomerNote,
                    i.Status.ToString(),
                    i.Modifiers.Select(m => new KdsTicketModifierDto(m.ModifierGroupName, m.ModifierOptionName)).ToList()))
                .ToList();

            return new KdsTicketDto(
                ticket.Id.Value,
                order.Id.Value,
                order.TableId.Value,
                tableNumbers[order.TableId],
                order.RoundNumber,
                order.OrderSource.ToString(),
                ticket.Queue.ToString(),
                ticket.PreparationStationId?.Value,
                ticket.PreparationStationId is { } stationId ? stationNames[stationId] : null,
                ticket.Status.ToString(),
                ticket.RecallCount,
                ticket.ConcurrencyToken,
                ticket.CreatedAtUtc,
                ticket.AcknowledgedAtUtc,
                ticket.ReadyAtUtc,
                ticket.LastRecalledAtUtc,
                items,
                waiterIds.GetValueOrDefault(order.DiningSessionId) is { } waiterId ? waiterNames.GetValueOrDefault(waiterId) : null);
        }).ToList();
    }
}
