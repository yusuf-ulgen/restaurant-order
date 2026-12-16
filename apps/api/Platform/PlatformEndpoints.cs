using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Auth;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Api.Health;
using RestaurantOrder.Api.Orders;
using RestaurantOrder.Api.Realtime;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Platform;
using RestaurantOrder.Application.RestaurantConfig;

namespace RestaurantOrder.Api.Platform;

/// <summary><c>Instance</c> değerleri yalnızca isteği yanıtlayan API örneğine aittir.</summary>
public sealed record PlatformHealthDto(
    DateTimeOffset CheckedAtUtc,
    long DatabaseMilliseconds,
    bool IsRedisHealthy,
    long RedisMilliseconds,
    IReadOnlyList<QueueHealthDto> Queues,
    InstanceHealthDto Instance);

public sealed record InstanceHealthDto(string Slot, DateTimeOffset StartedAtUtc, int StaffConnections, int CustomerConnections, IReadOnlyList<RequestMinuteDto> Minutes);

/// <summary>Uçların ortak bağlamı. Yetki, <see cref="Permissions"/> anahtarlarıyla uçta denetlenir.</summary>
public readonly record struct PlatformRequest(HttpContext Context, IJwtClaimPrincipalParser Parser)
{
    public async Task<IResult> ExecuteAsync(Func<PlatformActor, Task<IResult>> action)
    {
        try
        {
            var actor = new PlatformActor(FloorEndpointHelpers.GetActor(Context, Parser), Context.Connection.RemoteIpAddress?.ToString());
            return await action(actor);
        }
        catch (Exception ex)
        {
            return StaffOrderEndpoints.HandleException(ex, Context);
        }
    }

    public Guid? ConcurrencyToken => FloorEndpointHelpers.ExtractConcurrencyToken(null, Context.Request);

    public Guid RequiredConcurrencyToken => ConcurrencyToken ?? throw new ConcurrencyPreconditionException("If-Match header is required.");
}

/// <summary>Süper Admin uçları (SPAD-01..05). İşletme kapsamı taşımaz.</summary>
public static class PlatformEndpoints
{
    public static IEndpointRouteBuilder MapPlatformEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/platform").WithTags("Platform");
        MapTenants(group.MapGroup("/tenants").RequireAuthorization(Policy(Permissions.PlatformTenantsManage)));
        MapPlans(group.MapGroup("").RequireAuthorization(Policy(Permissions.PlatformFeesManage)));

        group.MapGet("/audit", (
                [AsParameters] PlatformRequest http, IPlatformService platform, [FromQuery] Guid? tenantId, [FromQuery] string? actor,
                [FromQuery] string? eventType, [FromQuery] DateTimeOffset? before, [FromQuery] Guid? beforeId, CancellationToken ct) =>
                http.ExecuteAsync(async caller => Results.Ok(await platform.SearchAuditAsync(caller, new AuditQuery(tenantId, actor, eventType, before, beforeId), ct))))
            .RequireAuthorization(Policy(Permissions.PlatformAuditView))
            .WithName("SearchPlatformAudit").WithSummary("Search audit events of all tenants, newest first");

        group.MapGet("/health", (
                [AsParameters] PlatformRequest http, IPlatformService platform, IRedisHealthCheck redis, IRealtimeConnectionTracker connections,
                RequestMetrics metrics, IConfiguration configuration, CancellationToken ct) =>
                http.ExecuteAsync(async caller =>
                {
                    var timer = Stopwatch.StartNew();
                    var queues = await platform.GetQueueHealthAsync(caller, ct);
                    var databaseMs = timer.ElapsedMilliseconds;
                    timer.Restart();
                    var redisHealthy = await redis.IsHealthyAsync(ct);
                    var redisMs = timer.ElapsedMilliseconds;
                    var open = connections.GetAllConnections();
                    var customers = open.Count(c => c.DiningSessionId.HasValue);
                    return Results.Ok(new PlatformHealthDto(
                        DateTimeOffset.UtcNow, databaseMs, redisHealthy, redisMs, queues,
                        new InstanceHealthDto(configuration["DEPLOYMENT_COLOR"] ?? "unknown", metrics.StartedAtUtc, open.Count - customers, customers, metrics.Snapshot())));
                }))
            .RequireAuthorization(Policy(Permissions.PlatformAuditView))
            .WithName("GetPlatformHealth").WithSummary("Get database, Redis, queue and realtime health");

        return app;
    }

    private static void MapTenants(RouteGroupBuilder tenants)
    {
        tenants.MapGet("", ([AsParameters] PlatformRequest http, IPlatformService platform, [FromQuery] string? search, [FromQuery] string? status, [FromQuery] int? page, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.ListTenantsAsync(actor, search, status, page ?? 1, ct))))
            .WithName("ListPlatformTenants").WithSummary("Search tenants by name, code or status");

        tenants.MapPost("", ([AsParameters] PlatformRequest http, [FromBody] CreateTenantCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor =>
                {
                    var tenant = await platform.CreateTenantAsync(actor, body, ct);
                    return Results.Created($"/api/v1/platform/tenants/{tenant.Id}", tenant);
                }))
            .WithName("CreatePlatformTenant").WithSummary("Create a tenant with its first brand, branch and invited administrator");

        tenants.MapPut("/{tenantId:guid}/status", (Guid tenantId, [AsParameters] PlatformRequest http, [FromBody] SetTenantStatusCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.SetTenantStatusAsync(actor, tenantId, body, http.RequiredConcurrencyToken, ct))))
            .WithName("SetPlatformTenantStatus").WithSummary("Suspend or reactivate a tenant");

        tenants.MapPut("/{tenantId:guid}/plan", (Guid tenantId, [AsParameters] PlatformRequest http, [FromBody] AssignPlanCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.AssignPlanAsync(actor, tenantId, body, ct))))
            .RequireAuthorization(Policy(Permissions.PlatformFeesManage))
            .WithName("AssignPlatformTenantPlan").WithSummary("Assign a subscription plan to a tenant");

        tenants.MapPost("/{tenantId:guid}/admin-invitation", (Guid tenantId, [AsParameters] PlatformRequest http, [FromBody] InviteTenantAdminCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor =>
                {
                    await platform.InviteTenantAdminAsync(actor, tenantId, body, ct);
                    return Results.NoContent();
                }))
            .WithName("InvitePlatformTenantAdmin").WithSummary("Invite a tenant administrator or renew a pending invitation");
    }

    private static void MapPlans(RouteGroupBuilder fees)
    {
        fees.MapGet("/plans", ([AsParameters] PlatformRequest http, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.ListPlansAsync(actor, ct))))
            .WithName("ListSubscriptionPlans").WithSummary("List subscription plans");

        fees.MapPost("/plans", ([AsParameters] PlatformRequest http, [FromBody] SavePlanCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor =>
                {
                    var plan = await platform.SavePlanAsync(actor, Guid.CreateVersion7(), body, null, ct);
                    return Results.Created($"/api/v1/platform/plans/{plan.Id}", plan);
                }))
            .WithName("CreateSubscriptionPlan").WithSummary("Create a subscription plan");

        fees.MapPut("/plans/{planId:guid}", (Guid planId, [AsParameters] PlatformRequest http, [FromBody] SavePlanCommand body, IPlatformService platform, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.SavePlanAsync(actor, planId, body, http.RequiredConcurrencyToken, ct))))
            .WithName("UpdateSubscriptionPlan").WithSummary("Update fees and availability of a subscription plan");

        fees.MapGet("/revenue", ([AsParameters] PlatformRequest http, IPlatformService platform, [FromQuery] int year, [FromQuery] int month, CancellationToken ct) =>
                http.ExecuteAsync(async actor => Results.Ok(await platform.GetRevenueAsync(actor, year, month, ct))))
            .WithName("GetPlatformRevenue").WithSummary("Get plan fees and closed bill volume of a month");
    }

    private static string Policy(string permission) => PermissionPolicyProvider.PolicyPrefix + permission;
}
