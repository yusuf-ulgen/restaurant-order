using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Kds;

namespace RestaurantOrder.Infrastructure.Orders;

public sealed partial class StaffOrderService
{
    public async Task<IReadOnlyList<Guid>> ListServableItemsAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, AuthenticatedPrincipal actor, CancellationToken cancellationToken = default)
    {
        ValidateStaffActor(actor, branchId);
        if (!_permissionRegistry.IsPermitted(actor, Permissions.OrdersItemsServe)) return [];

        var directServing = await DirectServing.LoadAsync(_dbContext, tenantId, branchId, cancellationToken);
        var orders = await _dbContext.Orders.AsNoTracking().Include(o => o.Items)
            .Where(o => o.TenantId == tenantId && o.BranchId == branchId && o.DiningSessionId == sessionId)
            .ToListAsync(cancellationToken);
        return orders.SelectMany(o => o.Items).Where(directServing.IsServable).Select(i => i.Id.Value).ToList();
    }

    public async Task<StaffOrderResponseDto> ServeOrderItemAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        OrderId orderId,
        OrderItemId itemId,
        Guid? ifMatchConcurrencyToken,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default)
    {
        ValidateStaffActor(actor, branchId);
        if (!_permissionRegistry.IsPermitted(actor, Permissions.OrdersItemsServe))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'orders.items.serve'.");
        }

        var localTx = _dbContext.Database.CurrentTransaction == null
            ? await _dbContext.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: cancellationToken)
            : null;

        try
        {
            await StationTicketStore.LockOrderAsync(_dbContext, tenantId, orderId, cancellationToken);

            var order = await _dbContext.Orders
                .Include(o => o.Items)
                    .ThenInclude(i => i.Modifiers)
                .FirstOrDefaultAsync(
                    o => o.TenantId == tenantId &&
                         o.BranchId == branchId &&
                         o.DiningSessionId == sessionId &&
                         o.Id == orderId,
                    cancellationToken)
                ?? throw new ResourceNotFoundException("Order not found.");

            var item = order.Items.FirstOrDefault(i => i.Id == itemId)
                ?? throw new ResourceNotFoundException("Order item not found.");

            // Sipariş belirteci isteğe bağlıdır: başka istasyonun ilerlemesi de onu yeniler ve garsonu
            // gereksiz çakışmaya düşürürdü. Asıl önkoşul, kilit altında doğrulanan kalem durumudur.
            if (ifMatchConcurrencyToken.HasValue && order.ConcurrencyToken != ifMatchConcurrencyToken.Value)
            {
                throw new ConcurrencyConflictException("The order has been modified by another process. Concurrency conflict detected.");
            }

            var directServing = await DirectServing.LoadAsync(_dbContext, tenantId, branchId, cancellationToken);
            if (!directServing.IsServable(item))
            {
                throw new ConcurrencyConflictException($"The item is no longer ready to be served. Current status: '{item.Status}'.");
            }

            var nowUtc = DateTimeOffset.UtcNow;
            var previousOrderStatus = order.Status;
            order.MarkItemServed(item.Id, nowUtc, skipPreparation: item.Status != OrderItemStatus.Ready);
            await StationTicketStore.ApplyItemChangeAsync(_dbContext, order, item, nowUtc, cancellationToken);

            _dbContext.OrderAuditEntries.Add(OrderAuditEntry.Record(
                tenantId,
                order.Id,
                sessionId,
                actor.SubjectId,
                actor.Role.ToString(),
                action: "ItemServed",
                previousStatus: previousOrderStatus,
                newStatus: order.Status,
                reason: null,
                detailsJson: JsonSerializer.Serialize(new { itemId = item.Id.Value, itemName = item.ItemName, quantity = item.Quantity }),
                nowUtc: nowUtc));

            StationTicketStore.EnqueueItemStatusChanged(_outboxWriter, order, item, nowUtc);

            await _dbContext.SaveChangesAsync(cancellationToken);
            if (localTx != null)
            {
                await localTx.CommitAsync(cancellationToken);
            }

            return MapToDto(order);
        }
        finally
        {
            if (localTx != null)
            {
                await localTx.DisposeAsync();
            }
        }
    }
}
