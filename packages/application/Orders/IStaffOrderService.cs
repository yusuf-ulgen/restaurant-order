using RestaurantOrder.Application.Auth;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Application.Orders;

public interface IStaffOrderService
{
    Task<CreateStaffOrderResult> CreateStaffOrderAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        CreateStaffOrderRequest request,
        string idempotencyKey,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<StaffOrderResponseDto>> GetSessionOrdersAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);

    Task<StaffOrderResponseDto> GetOrderByIdAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        OrderId orderId,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);

    Task<StaffOrderResponseDto> CancelOrderItemAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        OrderId orderId,
        OrderItemId itemId,
        CancelOrderItemRequest request,
        Guid? ifMatchConcurrencyToken,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);

    /// <summary>Çağıranın şu anda servis edildi işaretleyebileceği kalemler (hazır olanlar ve KDS'siz kuyruktakiler).</summary>
    Task<IReadOnlyList<Guid>> ListServableItemsAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, AuthenticatedPrincipal actor, CancellationToken cancellationToken = default);

    Task<StaffOrderResponseDto> ServeOrderItemAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId sessionId,
        OrderId orderId,
        OrderItemId itemId,
        Guid? ifMatchConcurrencyToken,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<ReadyOrderItemDto>> ListReadyItemsAsync(
        TenantId tenantId,
        BranchId branchId,
        DiningSessionId? sessionFilter,
        RestaurantTableId? tableFilter,
        int limit,
        int offset,
        AuthenticatedPrincipal actor,
        CancellationToken cancellationToken = default);
}
