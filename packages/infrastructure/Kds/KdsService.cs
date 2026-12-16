using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Application.Kds;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Kds;

public sealed partial class KdsService : IKdsService
{
    private readonly RestaurantOrderDbContext _dbContext;
    private readonly IPermissionRegistry _permissionRegistry;
    private readonly IOperationalOutboxWriter _outboxWriter;

    public KdsService(
        RestaurantOrderDbContext dbContext,
        IPermissionRegistry permissionRegistry,
        IOperationalOutboxWriter outboxWriter)
    {
        _dbContext = dbContext ?? throw new ArgumentNullException(nameof(dbContext));
        _permissionRegistry = permissionRegistry ?? throw new ArgumentNullException(nameof(permissionRegistry));
        _outboxWriter = outboxWriter ?? throw new ArgumentNullException(nameof(outboxWriter));
    }

    public Task<KdsTicketDto> AcknowledgeAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default) =>
        ExecuteAsync(tenantId, branchId, ticketId, concurrencyToken, actor, Permissions.KdsTicketUpdate,
            "KdsTicketAcknowledged", (ticket, order, now) => ticket.Acknowledge(order, now), cancellationToken);

    public Task<KdsTicketDto> MarkReadyAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, OrderItemId? itemId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default) =>
        ExecuteAsync(tenantId, branchId, ticketId, concurrencyToken, actor, Permissions.KdsTicketUpdate,
            "KdsItemsReady", (ticket, order, now) => ticket.MarkReady(order, itemId, now), cancellationToken);

    public Task<KdsTicketDto> RecallAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, OrderItemId? itemId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default) =>
        ExecuteAsync(tenantId, branchId, ticketId, concurrencyToken, actor, Permissions.KdsTicketRecall,
            "KdsItemsRecalled", (ticket, order, now) => ticket.Recall(order, itemId, now), cancellationToken);

    private async Task<KdsTicketDto> ExecuteAsync(
        TenantId tenantId,
        BranchId branchId,
        StationTicketId ticketId,
        Guid? concurrencyToken,
        AuthenticatedPrincipal actor,
        string permission,
        string auditAction,
        Func<StationTicket, Order, DateTimeOffset, IReadOnlyList<OrderItem>> transition,
        CancellationToken ct)
    {
        EnsureBranchScope(actor, branchId);
        if (concurrencyToken is null || concurrencyToken == Guid.Empty)
        {
            throw new ConcurrencyPreconditionException("If-Match header or concurrency token is required.");
        }

        var localTx = _dbContext.Database.CurrentTransaction == null
            ? await _dbContext.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct)
            : null;

        try
        {
            // Kilitten önce izlenen kopya alınmaz; aksi halde bayat durumla geçiş yapılırdı.
            var target = await _dbContext.StationTickets.AsNoTracking()
                .Where(t => t.TenantId == tenantId && t.BranchId == branchId && t.Id == ticketId)
                .Select(t => new { t.OrderId, t.Queue })
                .FirstOrDefaultAsync(ct)
                ?? throw new ResourceNotFoundException("Station ticket not found.");

            EnsureQueueVisible(actor, target.Queue);
            EnsurePermitted(actor, permission, target.Queue);
            await StationTicketStore.LockOrderAsync(_dbContext, tenantId, target.OrderId, ct);

            var order = await _dbContext.Orders
                .Include(o => o.Items)
                    .ThenInclude(i => i.Modifiers)
                .FirstAsync(o => o.TenantId == tenantId && o.Id == target.OrderId, ct);
            var ticket = await _dbContext.StationTickets
                .FirstAsync(t => t.TenantId == tenantId && t.Id == ticketId, ct);

            if (ticket.ConcurrencyToken != concurrencyToken)
            {
                throw new ConcurrencyConflictException("The station ticket has changed. Refresh the queue and try again.");
            }

            var now = DateTimeOffset.UtcNow;
            var previousTicketStatus = ticket.Status;
            var previousOrderStatus = order.Status;
            var changed = transition(ticket, order, now);

            _dbContext.OrderAuditEntries.Add(OrderAuditEntry.Record(
                tenantId,
                order.Id,
                order.DiningSessionId,
                actor.SubjectId,
                actor.Role.ToString(),
                auditAction,
                previousOrderStatus,
                order.Status,
                reason: null,
                detailsJson: JsonSerializer.Serialize(new
                {
                    ticketId = ticket.Id.Value,
                    queue = ticket.Queue.ToString(),
                    previousTicketStatus = previousTicketStatus.ToString(),
                    newTicketStatus = ticket.Status.ToString(),
                    changedItemCount = changed.Count,
                    singleItemId = changed.Count == 1 ? changed[0].Id.Value : (Guid?)null
                }),
                nowUtc: now));

            foreach (var item in changed)
            {
                StationTicketStore.EnqueueItemStatusChanged(_outboxWriter, order, item, now);
            }

            if (ticket.Status == StationTicketStatus.Ready && previousTicketStatus != StationTicketStatus.Ready)
            {
                _outboxWriter.EnqueueEvent(
                    tenantId: tenantId.Value,
                    branchId: branchId.Value,
                    aggregateId: ticket.Id.Value.ToString(),
                    eventType: RealtimeEventTypes.KdsTicketBumped,
                    data: new KdsTicketBumpedEventData(ticket.Id.Value, order.TableId.Value, ticket.Queue.ToString(), now),
                    idempotencyKey: $"kds-bumped-{ticket.Id.Value}-{ticket.ConcurrencyToken}",
                    occurredAtUtc: now);
            }

            await _dbContext.SaveChangesAsync(ct);
            if (localTx != null)
            {
                await localTx.CommitAsync(ct);
            }

            return (await MapAsync(tenantId, branchId, [ticket], [order], ct))[0];
        }
        finally
        {
            if (localTx != null)
            {
                await localTx.DisposeAsync();
            }
        }
    }

    private static void EnsureBranchScope(AuthenticatedPrincipal actor, BranchId branchId)
    {
        var isTenantWideAdmin = actor.Role == AuthRole.RestaurantAdmin && !actor.Scope.BranchId.HasValue;
        if (!isTenantWideAdmin && actor.Scope.BranchId != branchId)
        {
            throw new InvalidAuthorizationScopeException("Staff member is not assigned to the requested branch.");
        }
    }

    private void EnsureQueueVisible(AuthenticatedPrincipal actor, KdsQueue queue) =>
        EnsurePermitted(actor, queue == KdsQueue.Bar ? Permissions.KdsBarView : Permissions.KdsKitchenView, queue);

    private void EnsurePermitted(AuthenticatedPrincipal actor, string permission, KdsQueue queue)
    {
        if (!_permissionRegistry.IsPermitted(actor, permission, ResourceOwnershipContext.ForStation(queue.ToString())))
        {
            throw new InvalidAuthorizationScopeException($"Missing required permission '{permission}' for the {queue} queue.");
        }
    }
}
