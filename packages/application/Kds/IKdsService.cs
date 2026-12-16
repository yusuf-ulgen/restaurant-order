using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Kds;

/// <summary>
/// Mutfak ve bar hazırlık ekranlarının okuma modeli ve fiş geçişleri.
/// </summary>
public interface IKdsService
{
    Task<KdsBoardDto> GetBoardAsync(
        TenantId tenantId, BranchId branchId, KdsQueue queue, KdsBoardView view,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<KdsStockItemDto>> GetStockItemsAsync(
        TenantId tenantId, BranchId branchId, KdsQueue queue,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);

    Task<KdsTicketDto> AcknowledgeAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);

    Task<KdsTicketDto> MarkReadyAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, OrderItemId? itemId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);

    Task<KdsTicketDto> RecallAsync(
        TenantId tenantId, BranchId branchId, StationTicketId ticketId, OrderItemId? itemId, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);
}
