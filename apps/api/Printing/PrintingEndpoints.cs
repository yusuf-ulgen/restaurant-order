using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Api.Orders;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Printing;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Api.Printing;

/// <summary>Yazıcı yönetimi, yazdırma işleri ve şube köprüsü uçları.</summary>
public static class PrintingEndpoints
{
    private const string BridgeScheme = "PrintBridge ";

    public static IEndpointRouteBuilder MapPrintingEndpoints(this IEndpointRouteBuilder app)
    {
        MapAdministration(app);
        MapJobs(app);
        MapBridge(app);
        return app;
    }

    private static void MapAdministration(IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/v1/printing/branches/{branchId:guid}")
            .WithTags("Printing")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager" });

        admin.MapGet("/printers", (Guid branchId, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ListPrintersAsync(tenant, new BranchId(branchId), actor, ct))))
            .WithName("ListPrinters").WithSummary("List the printers of a branch");

        admin.MapPost("/printers", (Guid branchId, [FromBody] SavePrinterRequest request, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) =>
                {
                    var printer = await printing.CreatePrinterAsync(tenant, new BranchId(branchId), request, actor, ct);
                    return Results.Created($"/api/v1/printing/branches/{branchId}/printers/{printer.Id}", printer);
                }))
            .WithName("CreatePrinter").WithSummary("Add a network printer and its station routing");

        admin.MapPut("/printers/{printerId:guid}", (Guid branchId, Guid printerId, [FromBody] SavePrinterRequest request, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.UpdatePrinterAsync(
                    tenant, new BranchId(branchId), printerId, request, FloorEndpointHelpers.ExtractConcurrencyToken(null, http.Context.Request), actor, ct))))
            .WithName("UpdatePrinter").WithSummary("Update a printer and its station routing");

        admin.MapPost("/printers/{printerId:guid}/test", (Guid branchId, Guid printerId, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.PrintTestPageAsync(tenant, new BranchId(branchId), printerId, http.IdempotencyKey, actor, ct))))
            .WithName("PrintTestPage").WithSummary("Queue a test page");

        admin.MapGet("/bridges", (Guid branchId, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ListBridgesAsync(tenant, new BranchId(branchId), actor, ct))))
            .WithName("ListPrintBridges").WithSummary("List active print bridges and their connection state");

        admin.MapPost("/bridges", (Guid branchId, [FromBody] RegisterPrintBridgeRequest request, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) =>
                {
                    // Anahtar yalnızca bu yanıtta bulunur; ara belleklerde kalmamalıdır.
                    http.Context.Response.Headers.CacheControl = "no-store";
                    return Results.Ok(await printing.RegisterBridgeAsync(tenant, new BranchId(branchId), request, actor, ct));
                }))
            .WithName("RegisterPrintBridge").WithSummary("Register a print bridge and return its one-time token");

        admin.MapPost("/bridges/{bridgeId:guid}/revoke", (Guid branchId, Guid bridgeId, [AsParameters] PrintingRequest http, IPrintingAdminService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) =>
                {
                    await printing.RevokeBridgeAsync(tenant, new BranchId(branchId), bridgeId, actor, ct);
                    return Results.NoContent();
                }))
            .WithName("RevokePrintBridge").WithSummary("Revoke the token of a print bridge");
    }

    private static void MapJobs(IEndpointRouteBuilder app)
    {
        var staff = app.MapGroup("/api/v1/printing/branches/{branchId:guid}")
            .WithTags("Printing")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager,Cashier,Waiter" });

        staff.MapGet("/status", (Guid branchId, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.GetStatusAsync(tenant, new BranchId(branchId), actor, ct))))
            .WithName("GetPrintingStatus").WithSummary("Get bridge connectivity and the number of problem jobs");

        staff.MapGet("/jobs", (Guid branchId, [FromQuery] bool? problemsOnly, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ListJobsAsync(tenant, new BranchId(branchId), problemsOnly ?? false, actor, ct))))
            .WithName("ListPrintJobs").WithSummary("List recent print jobs or only those needing attention");

        staff.MapPost("/jobs/{jobId:guid}/reprint", (Guid branchId, Guid jobId, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ReprintJobAsync(tenant, new BranchId(branchId), jobId, http.IdempotencyKey, actor, ct))))
            .WithName("ReprintJob").WithSummary("Print a job again and close its problem");

        staff.MapPost("/jobs/{jobId:guid}/resolve", (Guid branchId, Guid jobId, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ResolveJobAsync(tenant, new BranchId(branchId), jobId, actor, ct))))
            .WithName("ResolvePrintJob").WithSummary("Close a failed or uncertain job without printing it again");

        staff.MapPost("/orders/{orderId:guid}/reprint", (Guid branchId, Guid orderId, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.ReprintOrderAsync(tenant, new BranchId(branchId), new OrderId(orderId), http.IdempotencyKey, actor, ct))))
            .WithName("ReprintOrderTickets").WithSummary("Print the preparation tickets of an order again");

        staff.MapPost("/sessions/{sessionId:guid}/bill", (Guid branchId, Guid sessionId, [AsParameters] PrintingRequest http, IPrintJobService printing, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await printing.PrintBillAsync(tenant, new BranchId(branchId), new DiningSessionId(sessionId), http.IdempotencyKey, actor, ct))))
            .WithName("PrintSessionBill").WithSummary("Print the current bill on the bill printers");
    }

    private static void MapBridge(IEndpointRouteBuilder app)
    {
        var bridge = app.MapGroup("/api/v1/print-bridge").WithTags("Print Bridge").AllowAnonymous();

        bridge.MapPost("/claim", async (HttpContext context, IPrintBridgeGateway gateway, CancellationToken ct) =>
            {
                context.Response.Headers.CacheControl = "no-store";
                return await gateway.ClaimAsync(BridgeToken(context), ct) is { } jobs ? Results.Ok(jobs) : Unauthorized();
            })
            .WithName("ClaimPrintJobs").WithSummary("Lease due print jobs of the bridge's own branch");

        bridge.MapPost("/jobs/{jobId:guid}/result", async (Guid jobId, [FromBody] PrintResultRequest request, HttpContext context, IPrintBridgeGateway gateway, CancellationToken ct) =>
            {
                try
                {
                    return await gateway.ReportAsync(BridgeToken(context), jobId, request, ct) ? Results.NoContent() : Unauthorized();
                }
                catch (Exception ex)
                {
                    return StaffOrderEndpoints.HandleException(ex, context);
                }
            })
            .WithName("ReportPrintResult").WithSummary("Report the outcome of a leased print job");
    }

    private static string? BridgeToken(HttpContext context)
    {
        var header = context.Request.Headers.Authorization.ToString();
        return header.StartsWith(BridgeScheme, StringComparison.Ordinal) ? header[BridgeScheme.Length..].Trim() : null;
    }

    private static IResult Unauthorized() => Results.Problem(
        statusCode: StatusCodes.Status401Unauthorized, title: "Unauthorized", detail: "Invalid or revoked print bridge token.", type: "https://httpstatuses.com/401");
}

/// <summary>Personel uçlarının ortak bağlamı: kimlik, işletme ve hata eşlemesi.</summary>
public readonly record struct PrintingRequest(HttpContext Context, IJwtClaimPrincipalParser Parser, ITenantContext TenantContext)
{
    public string? IdempotencyKey => Context.Request.Headers["Idempotency-Key"].ToString();

    public async Task<IResult> ExecuteAsync(Func<TenantId, AuthenticatedPrincipal, Task<IResult>> action)
    {
        try
        {
            var actor = FloorEndpointHelpers.GetActor(Context, Parser);
            return await action(FloorEndpointHelpers.ResolveTenantId(TenantContext, actor), actor);
        }
        catch (Exception ex)
        {
            return StaffOrderEndpoints.HandleException(ex, Context);
        }
    }
}
