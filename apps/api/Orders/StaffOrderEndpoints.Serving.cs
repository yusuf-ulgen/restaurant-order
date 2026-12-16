using RestaurantOrder.Api.Floor;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;

namespace RestaurantOrder.Api.Orders;

/// <summary>Hazır kalemin masaya teslimi (DELIVER_TO_TABLE).</summary>
public static partial class StaffOrderEndpoints
{
    private static void MapServeStaffOrderItem(RouteGroupBuilder group)
    {
        // POST /api/v1/floor/branches/{branchId}/sessions/{sessionId}/orders/{orderId}/items/{itemId}/serve
        group.MapPost("/{orderId:guid}/items/{itemId:guid}/serve", (
            Guid branchId,
            Guid sessionId,
            Guid orderId,
            Guid itemId,
            HttpContext context,
            IJwtClaimPrincipalParser parser,
            ITenantContext tenantContext,
            IStaffOrderService staffOrderService,
            CancellationToken ct) => ServeStaffOrderItemAsync(branchId, sessionId, orderId, itemId, context, parser, tenantContext, staffOrderService, ct))
        .WithName("ServeStaffOrderItem")
        .WithSummary("Confirm that a ready item was delivered to the table");
    }

    internal static async Task<IResult> ServeStaffOrderItemAsync(
        Guid branchId,
        Guid sessionId,
        Guid orderId,
        Guid itemId,
        HttpContext context,
        IJwtClaimPrincipalParser parser,
        ITenantContext tenantContext,
        IStaffOrderService staffOrderService,
        CancellationToken ct)
    {
        try
        {
            var actor = FloorEndpointHelpers.GetActor(context, parser);
            var tenantId = FloorEndpointHelpers.ResolveTenantId(tenantContext, actor);

            var updatedOrder = await staffOrderService.ServeOrderItemAsync(
                tenantId,
                new BranchId(branchId),
                new DiningSessionId(sessionId),
                new OrderId(orderId),
                new OrderItemId(itemId),
                FloorEndpointHelpers.ExtractConcurrencyToken(null, context.Request),
                actor,
                ct);

            context.Response.Headers.ETag = $"\"{updatedOrder.ConcurrencyToken:D}\"";
            return Results.Ok(updatedOrder);
        }
        catch (Exception ex)
        {
            return HandleException(ex, context);
        }
    }
}
