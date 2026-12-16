using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Api.Orders;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Api.Billing;

/// <summary>Hesap, tahsilat, iade ve gün sonu uçları.</summary>
public static class BillingEndpoints
{
    public static IEndpointRouteBuilder MapBillingEndpoints(this IEndpointRouteBuilder app)
    {
        var bill = app.MapGroup("/api/v1/floor/branches/{branchId:guid}/sessions/{sessionId:guid}/bill")
            .WithTags("Billing")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager,Cashier,Waiter" });

        bill.MapGet("", (
                Guid branchId, Guid sessionId, HttpContext context, IJwtClaimPrincipalParser parser, ITenantContext tenantContext,
                IBillingService billing, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await billing.GetBillAsync(tenant, new BranchId(branchId), new DiningSessionId(sessionId), actor, ct))))
            .WithName("GetSessionBill")
            .WithSummary("Get the current bill, payments and remaining balance of a dining session");

        bill.MapPost("/discount", (
                Guid branchId, Guid sessionId, [FromBody] ApplyDiscountRequest request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IBillingService billing, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await billing.ApplyDiscountAsync(tenant, new BranchId(branchId), new DiningSessionId(sessionId), request, actor, ct))))
            .WithName("ApplyBillDiscount")
            .WithSummary("Set, replace or remove the bill discount with manager authorization");

        bill.MapPost("/payments", (
                Guid branchId, Guid sessionId, [FromBody] RecordPaymentRequest request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IBillingService billing, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await billing.RecordPaymentAsync(
                        tenant, new BranchId(branchId), new DiningSessionId(sessionId), request, IdempotencyKey(context), actor, ct))))
            .WithName("RecordBillPayment")
            .WithSummary("Record a cash or external POS payment against the bill");

        bill.MapPost("/payments/{paymentId:guid}/refunds", (
                Guid branchId, Guid sessionId, Guid paymentId, [FromBody] RefundPaymentRequest request, HttpContext context,
                IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IBillingService billing, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await billing.RefundPaymentAsync(
                        tenant, new BranchId(branchId), new DiningSessionId(sessionId), paymentId, request, IdempotencyKey(context), actor, ct))))
            .WithName("RefundBillPayment")
            .WithSummary("Record a full or partial refund of a payment with manager authorization");

        app.MapGet("/api/v1/customer/bill", (
                HttpContext context, IJwtClaimPrincipalParser parser, ITenantContext tenantContext, IBillingService billing, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (_, actor) => Results.Ok(await billing.GetCustomerBillAsync(actor, ct))))
            .WithTags("Billing")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "Customer" })
            .WithName("GetCustomerBill")
            .WithSummary("Get the bill of the customer's own dining session");

        var days = app.MapGroup("/api/v1/billing/branches/{branchId:guid}/day-closings")
            .WithTags("Billing")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager" });

        days.MapGet("/preview", (
                Guid branchId, HttpContext context, IJwtClaimPrincipalParser parser, ITenantContext tenantContext,
                IDayClosingService closings, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await closings.PreviewAsync(tenant, new BranchId(branchId), actor, ct))))
            .WithName("PreviewDayClosing")
            .WithSummary("Preview the report of all activity since the last day closing");

        days.MapGet("", (
                Guid branchId, [FromQuery] int? limit, [FromQuery] int? offset, HttpContext context, IJwtClaimPrincipalParser parser,
                ITenantContext tenantContext, IDayClosingService closings, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await closings.ListAsync(tenant, new BranchId(branchId), limit ?? 30, offset ?? 0, actor, ct))))
            .WithName("ListDayClosings")
            .WithSummary("List previous day closings, newest first");

        days.MapPost("", (
                Guid branchId, [FromBody] CloseDayRequest request, HttpContext context, IJwtClaimPrincipalParser parser,
                ITenantContext tenantContext, IDayClosingService closings, CancellationToken ct) =>
                ExecuteAsync(context, parser, tenantContext, async (tenant, actor) =>
                    Results.Ok(await closings.CloseAsync(tenant, new BranchId(branchId), request, IdempotencyKey(context), actor, ct))))
            .WithName("CloseDay")
            .WithSummary("Close the day, freeze the Z report and distribute pooled tips");

        return app;
    }

    private static string? IdempotencyKey(HttpContext context) => context.Request.Headers["Idempotency-Key"].ToString();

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
}
