using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Api.Auth;

public sealed record InviteStaffApiRequest(
    string Email,
    string Role,
    Guid? BranchId = null,
    string? DisplayName = null);

public sealed record InviteStaffApiResponse(
    Guid UserId,
    string Email,
    string Role,
    Guid? BranchId,
    DateTimeOffset ExpiresAtUtc);

public sealed record AcceptInvitationApiRequest(
    string InvitationToken,
    string Password);

public sealed record ForgotPasswordApiRequest(
    string Email,
    string? TenantSlug = null);

public sealed record ResetPasswordApiRequest(
    string ResetToken,
    string NewPassword);

public sealed record UpdateStaffApiRequest(
    string Role,
    string? DisplayName = null,
    Guid? BranchId = null);

public sealed record ResendInvitationApiRequest(Guid? BranchId = null);

public sealed record UpdateStaffStatusApiRequest(
    string Status,
    Guid? BranchId = null);

public static class StaffEndpoints
{
    public static IEndpointRouteBuilder MapStaffEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/staff")
            .WithTags("Staff Identity Management");

        group.MapPost("/invite", async (
            InviteStaffApiRequest request,
            HttpContext httpContext,
            ITenantContext tenantContext,
            IJwtClaimPrincipalParser parser,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            if (!Enum.TryParse<AuthRole>(request.Role, ignoreCase: true, out var role))
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: $"Invalid role '{request.Role}'.", type: "https://httpstatuses.com/400");
            }

            var claimsDict = httpContext.User.Claims
                .GroupBy(c => c.Type)
                .ToDictionary(g => g.Key, g => g.First().Value, StringComparer.Ordinal);
            var actor = parser.ParsePrincipal(claimsDict);

            TenantId? tenantId = tenantContext.TenantId.HasValue ? new TenantId(tenantContext.TenantId.Value) : null;
            var command = new InviteStaffCommand(request.Email, role, request.BranchId, request.DisplayName);

            try
            {
                var result = await staffService.InviteStaffAsync(tenantId, command, actor, ct);
                var response = new InviteStaffApiResponse(
                    result.UserId,
                    result.Email,
                    result.Role.ToString(),
                    result.BranchId,
                    result.ExpiresAtUtc);
                return Results.Ok(response);
            }
            catch (InvalidAuthorizationScopeException ex)
            {
                return Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Forbidden", detail: ex.Message, type: "https://httpstatuses.com/403");
            }
            catch (Exception ex) when (ex is InvalidOperationException or DomainException)
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: ex.Message, type: "https://httpstatuses.com/400");
            }
        })
        .RequireAuthorization()
        .RequirePermission(Permissions.BranchStaffManage)
        .WithName("InviteStaff")
        .WithSummary("Invite new staff member with role and branch assignment");

        group.MapPost("/accept-invitation", async (
            AcceptInvitationApiRequest request,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            try
            {
                var command = new AcceptInvitationCommand(request.InvitationToken, request.Password);
                await staffService.AcceptInvitationAsync(command, ct);
                return Results.Ok(new { message = "Invitation accepted successfully." });
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: ex.Message, type: "https://httpstatuses.com/400");
            }
        })
        .WithName("AcceptInvitation")
        .WithSummary("Activate staff account and set initial password using single-use invitation token");

        group.MapPost("/forgot-password", async (
            ForgotPasswordApiRequest request,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(request.Email))
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: "Email is required.", type: "https://httpstatuses.com/400");
            }

            var command = new RequestPasswordResetCommand(request.Email, request.TenantSlug);
            await staffService.RequestPasswordResetAsync(command, ct);

            // Generic non-enumerating response
            return Results.Ok(new { message = "If the account exists, a password reset link has been dispatched." });
        })
        .WithName("ForgotPassword")
        .WithSummary("Initiate self-service password reset (non-enumerating)");

        group.MapPost("/reset-password", async (
            ResetPasswordApiRequest request,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            try
            {
                var command = new ResetPasswordCommand(request.ResetToken, request.NewPassword);
                await staffService.ResetPasswordAsync(command, ct);
                return Results.Ok(new { message = "Password reset successfully." });
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: ex.Message, type: "https://httpstatuses.com/400");
            }
        })
        .WithName("ResetPassword")
        .WithSummary("Complete self-service password reset using single-use reset token");

        group.MapGet("/", async (
            Guid? branchId,
            HttpContext httpContext,
            ITenantContext tenantContext,
            IJwtClaimPrincipalParser parser,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            var claimsDict = httpContext.User.Claims
                .GroupBy(c => c.Type)
                .ToDictionary(g => g.Key, g => g.First().Value, StringComparer.Ordinal);
            var actor = parser.ParsePrincipal(claimsDict);

            TenantId? tenantId = tenantContext.TenantId.HasValue ? new TenantId(tenantContext.TenantId.Value) : null;
            try
            {
                var list = await staffService.ListStaffAsync(tenantId, branchId, actor, ct);
                return Results.Ok(list);
            }
            catch (InvalidAuthorizationScopeException ex)
            {
                return Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Forbidden", detail: ex.Message, type: "https://httpstatuses.com/403");
            }
            catch (InvalidOperationException ex)
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: ex.Message, type: "https://httpstatuses.com/400");
            }
        })
        .RequireAuthorization()
        .RequirePermission(Permissions.BranchStaffManage)
        .WithName("ListStaff")
        .WithSummary("List staff members within tenant and optional branch");

        group.MapPost("/{id:guid}/status", async (
            Guid id,
            UpdateStaffStatusApiRequest request,
            HttpContext httpContext,
            ITenantContext tenantContext,
            IJwtClaimPrincipalParser parser,
            IStaffIdentityService staffService,
            CancellationToken ct) =>
        {
            if (!Enum.TryParse<UserMembershipStatus>(request.Status, ignoreCase: true, out var status))
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: $"Invalid status '{request.Status}'.", type: "https://httpstatuses.com/400");
            }

            var claimsDict = httpContext.User.Claims
                .GroupBy(c => c.Type)
                .ToDictionary(g => g.Key, g => g.First().Value, StringComparer.Ordinal);
            var actor = parser.ParsePrincipal(claimsDict);

            var verifiedTenantId = actor.TenantId ?? tenantContext.TenantId;
            TenantId? tenantId = verifiedTenantId.HasValue ? new TenantId(verifiedTenantId.Value) : null;
            var command = new UpdateStaffStatusCommand(id, status, request.BranchId);

            try
            {
                await staffService.UpdateStaffStatusAsync(tenantId, command, actor, ct);
                return Results.Ok(new { message = "Staff status updated successfully." });
            }
            catch (InvalidAuthorizationScopeException ex)
            {
                return Results.Problem(statusCode: StatusCodes.Status403Forbidden, title: "Forbidden", detail: ex.Message, type: "https://httpstatuses.com/403");
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Not Found", detail: ex.Message, type: "https://httpstatuses.com/404");
            }
            catch (InvalidOperationException ex)
            {
                return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Bad Request", detail: ex.Message, type: "https://httpstatuses.com/400");
            }
        })
        .RequireAuthorization()
        .RequirePermission(Permissions.BranchStaffManage)
        .WithName("UpdateStaffStatus")
        .WithSummary("Update staff lifecycle status (Active, Suspended, Disabled)");

        group.MapPut("/{id:guid}", (Guid id, UpdateStaffApiRequest request, [AsParameters] StaffRequest http, IStaffIdentityService staffService, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) =>
                {
                    var role = Enum.GetNames<AuthRole>().Contains(request.Role, StringComparer.OrdinalIgnoreCase)
                        ? Enum.Parse<AuthRole>(request.Role, ignoreCase: true)
                        : throw new DomainException($"Invalid role '{request.Role}'.");
                    return Results.Ok(await staffService.UpdateStaffAsync(
                        tenant, id,
                        new UpdateStaffCommand(request.DisplayName, role, request.BranchId, FloorEndpointHelpers.ExtractConcurrencyToken(null, http.Context.Request)),
                        actor, ct));
                }))
            .RequireAuthorization()
            .RequirePermission(Permissions.BranchStaffManage)
            .WithName("UpdateStaff")
            .WithSummary("Update the display name and role of a staff member");

        group.MapPost("/{id:guid}/resend-invitation", (Guid id, ResendInvitationApiRequest request, [AsParameters] StaffRequest http, IStaffIdentityService staffService, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) =>
                    Results.Ok(new { expiresAtUtc = await staffService.ResendInvitationAsync(tenant, id, request.BranchId, actor, ct) })))
            .RequireAuthorization()
            .RequirePermission(Permissions.BranchStaffManage)
            .WithName("ResendStaffInvitation")
            .WithSummary("Send a new invitation and invalidate the previous links");

        group.MapGet("/branches/{branchId:guid}/supervisors", (Guid branchId, [AsParameters] StaffRequest http, IStaffIdentityService staffService, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await staffService.ListSupervisorsAsync(tenant, branchId, actor, ct))))
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager,Cashier,Waiter" })
            .WithName("ListSupervisors")
            .WithSummary("List branch managers who can approve actions with their PIN");

        return app;
    }
}
