using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Api.Orders;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Kds;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Api.Kds;

/// <summary>Mutfak ve bar hazırlık ekranı (KDS-01–KDS-04) uçları.</summary>
public static class KdsEndpoints
{
    public static IEndpointRouteBuilder MapKdsEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/kds/branches/{branchId:guid}")
            .WithTags("KDS")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager,Kitchen,Bar" });

        group.MapGet("/tickets", (
                Guid branchId, [FromQuery] string? queue, [FromQuery] string? view, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IKdsService kds, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenantId, actor) =>
                    Results.Ok(await kds.GetBoardAsync(
                        tenantId, new BranchId(branchId), Parse<KdsQueue>(queue, nameof(queue)),
                        Parse<KdsBoardView>(view ?? nameof(KdsBoardView.Active), nameof(view)), actor, ct))))
            .WithName("GetKdsTickets")
            .WithSummary("List active or recently completed station tickets for a kitchen or bar queue");

        group.MapGet("/stock-items", (
                Guid branchId, [FromQuery] string? queue, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IKdsService kds, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenantId, actor) =>
                    Results.Ok(await kds.GetStockItemsAsync(
                        tenantId, new BranchId(branchId), Parse<KdsQueue>(queue, nameof(queue)), actor, ct))))
            .WithName("GetKdsStockItems")
            .WithSummary("List menu items of a queue with the token required by the quick-86 endpoints");

        group.MapPost("/tickets/{ticketId:guid}/acknowledge", (
                Guid branchId, Guid ticketId, [FromBody] KdsTicketActionRequest? request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IKdsService kds, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenantId, actor) =>
                    TicketResult(context, await kds.AcknowledgeAsync(
                        tenantId, new BranchId(branchId), new StationTicketId(ticketId), Token(request, context), actor, ct))))
            .WithName("AcknowledgeKdsTicket")
            .WithSummary("Accept a queued ticket and start preparing its items");

        group.MapPost("/tickets/{ticketId:guid}/ready", (
                Guid branchId, Guid ticketId, [FromBody] KdsTicketActionRequest? request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IKdsService kds, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenantId, actor) =>
                    TicketResult(context, await kds.MarkReadyAsync(
                        tenantId, new BranchId(branchId), new StationTicketId(ticketId), ItemId(request), Token(request, context), actor, ct))))
            .WithName("MarkKdsTicketReady")
            .WithSummary("Mark one item, or every item being prepared, as ready");

        group.MapPost("/tickets/{ticketId:guid}/recall", (
                Guid branchId, Guid ticketId, [FromBody] KdsTicketActionRequest? request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IKdsService kds, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenantId, actor) =>
                    TicketResult(context, await kds.RecallAsync(
                        tenantId, new BranchId(branchId), new StationTicketId(ticketId), ItemId(request), Token(request, context), actor, ct))))
            .WithName("RecallKdsTicket")
            .WithSummary("Return ready items that have not been served to preparation");

        return app;
    }

    private static async Task<IResult> ExecuteAsync(
        HttpContext context,
        IJwtClaimPrincipalParser parser,
        ITenantContext tenantContext,
        Func<TenantId, AuthenticatedPrincipal, Task<IResult>> action)
    {
        try
        {
            var actor = FloorEndpointHelpers.GetActor(context, parser);
            return await action(FloorEndpointHelpers.ResolveTenantId(tenantContext, actor), actor);
        }
        catch (Exception ex)
        {
            return StaffOrderEndpoints.HandleException(ex, context);
        }
    }

    private static IResult TicketResult(HttpContext context, KdsTicketDto ticket)
    {
        context.Response.Headers.ETag = $"\"{ticket.ConcurrencyToken:D}\"";
        return Results.Ok(ticket);
    }

    private static Guid? Token(KdsTicketActionRequest? request, HttpContext context) =>
        FloorEndpointHelpers.ExtractConcurrencyToken(request?.ConcurrencyToken, context.Request);

    private static OrderItemId? ItemId(KdsTicketActionRequest? request) =>
        request?.ItemId is { } id ? new OrderItemId(id) : null;

    /// <summary>Yalnızca tanımlı adları kabul eder; "1" gibi sayısal enum değerleri reddedilir.</summary>
    private static TEnum Parse<TEnum>(string? value, string parameter) where TEnum : struct, Enum =>
        Enum.GetNames<TEnum>().FirstOrDefault(n => string.Equals(n, value, StringComparison.OrdinalIgnoreCase)) is { } name
            ? Enum.Parse<TEnum>(name)
            : throw new ArgumentException($"Query parameter '{parameter}' must be one of: {string.Join(", ", Enum.GetNames<TEnum>())}.");
}
