using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Application.Reporting;
using RestaurantOrder.Domain.Branches;

namespace RestaurantOrder.Api.Reporting;

/// <summary>Kontrol paneli ve satış raporu uçları (ADM-01, ADM-08).</summary>
public static class ReportingEndpoints
{
    public static IEndpointRouteBuilder MapReportingEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/reports")
            .WithTags("Reports")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager" });

        group.MapGet("/branches/{branchId:guid}/dashboard", (Guid branchId, [AsParameters] StaffRequest http, IReportingService reports, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await reports.GetDashboardAsync(tenant, new BranchId(branchId), actor, ct))))
            .WithName("GetBranchDashboard").WithSummary("Get live floor, kitchen and sales figures of today");

        group.MapGet("/branches/{branchId:guid}/sales", (
                Guid branchId, [FromQuery] DateOnly from, [FromQuery] DateOnly to, [AsParameters] StaffRequest http, IReportingService reports, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await reports.GetSalesAsync(tenant, new BranchId(branchId), from, to, actor, ct))))
            .WithName("GetBranchSales").WithSummary("Get the sales report of a branch for a local date range");

        group.MapGet("/branches", (
                [FromQuery] DateOnly from, [FromQuery] DateOnly to, [AsParameters] StaffRequest http, IReportingService reports, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await reports.CompareBranchesAsync(tenant, from, to, actor, ct))))
            .WithName("CompareBranchSales").WithSummary("Compare the sales of all branches of the tenant");

        return app;
    }
}
