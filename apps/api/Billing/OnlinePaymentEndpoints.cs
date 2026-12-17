using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RestaurantOrder.Api.Floor;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Branches;

namespace RestaurantOrder.Api.Billing;

/// <summary>Müşterinin telefondan ödemesi, işletmenin ödeme hesabı ve sağlayıcıdan dönüş.</summary>
public static class OnlinePaymentEndpoints
{
    public const string ReturnPath = "/api/v1/payments/iyzico/return/";

    public static IEndpointRouteBuilder MapOnlinePaymentEndpoints(this IEndpointRouteBuilder app)
    {
        var customer = app.MapGroup("/api/v1/customer/bill/online-payments").WithTags("OnlinePayments")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "Customer" });
        customer.MapGet("", ([AsParameters] StaffRequest http, IOnlinePaymentService payments, CancellationToken ct) =>
                http.ExecuteAsync(async (_, actor) => Results.Ok(await payments.GetOptionsAsync(actor, ct))))
            .WithName("GetOnlinePaymentOptions").WithSummary("Get whether the table can pay online and its payments in progress");
        customer.MapPost("", ([FromBody] StartOnlinePaymentRequest body, [AsParameters] StaffRequest http, IOnlinePaymentService payments, CancellationToken ct) =>
                http.ExecuteAsync(async (_, actor) => Results.Ok(
                    await payments.StartAsync(actor, body, http.IdempotencyKey, http.Context.Connection.RemoteIpAddress?.ToString(), ct))))
            .WithName("StartOnlinePayment").WithSummary("Open the hosted payment page of the provider");
        customer.MapGet("/{paymentId:guid}", (Guid paymentId, [AsParameters] StaffRequest http, IOnlinePaymentService payments, CancellationToken ct) =>
                http.ExecuteAsync(async (_, actor) => Results.Ok(await payments.GetAsync(actor, paymentId, ct))))
            .WithName("GetOnlinePayment").WithSummary("Get the result of an online payment of the own table");
        customer.MapPost("/{paymentId:guid}/abandon", (Guid paymentId, [AsParameters] StaffRequest http, IOnlinePaymentService payments, CancellationToken ct) =>
                http.ExecuteAsync(async (_, actor) => Results.Ok(await payments.AbandonAsync(actor, paymentId, ct))))
            .WithName("AbandonOnlinePayment").WithSummary("Release the amount reserved by an unfinished online payment");

        // Sağlayıcı müşterinin tarayıcısından form gönderir; oturum veya CSRF jetonu taşımaz. Sonuç sağlayıcıdan ayrıca okunur.
        app.MapPost(ReturnPath + "{tenantId:guid}/{paymentId:guid}", async (Guid tenantId, Guid paymentId, HttpContext context, IOnlinePaymentService payments, CancellationToken ct) =>
            {
                var token = context.Request.HasFormContentType && context.Request.ContentLength is null or <= 16_384 ? (await context.Request.ReadFormAsync(ct))["token"].ToString() : null;
                try
                {
                    var url = await payments.CompleteReturnAsync(tenantId, paymentId, token, ct);
                    context.Response.StatusCode = StatusCodes.Status303SeeOther;
                    context.Response.Headers.Location = url;
                    return Results.Empty;
                }
                catch (ResourceNotFoundException)
                {
                    return Results.NotFound();
                }
            })
            .AllowAnonymous().DisableAntiforgery().WithTags("OnlinePayments")
            .WithName("CompleteOnlinePaymentReturn").WithSummary("Receive the customer returning from the hosted payment page");

        var account = app.MapGroup("/api/v1/payments/account").WithTags("OnlinePayments")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin" });
        account.MapGet("", ([AsParameters] StaffRequest http, IPaymentAccountService accounts, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, _) => Results.Ok(await accounts.GetAsync(tenant, ct))))
            .WithName("GetPaymentAccount").WithSummary("Get the payment account status without its keys");
        account.MapPut("", ([FromBody] SavePaymentAccountRequest body, [AsParameters] StaffRequest http, IPaymentAccountService accounts, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(
                    await accounts.SaveAsync(tenant, body, FloorEndpointHelpers.ExtractConcurrencyToken(null, http.Context.Request), actor, ct))))
            .WithName("SavePaymentAccount").WithSummary("Verify and store the payment account keys of the tenant");

        app.MapGet("/api/v1/payments/branches/{branchId:guid}/online", (Guid branchId, [AsParameters] StaffRequest http, IOnlinePaymentService payments, CancellationToken ct) =>
                http.ExecuteAsync(async (tenant, actor) => Results.Ok(await payments.ListAsync(tenant, new BranchId(branchId), actor, ct))))
            .RequireAuthorization(new AuthorizeAttribute { Roles = "RestaurantAdmin,BranchManager" }).WithTags("OnlinePayments")
            .WithName("ListOnlinePayments").WithSummary("List the latest online payments of a branch");

        return app;
    }
}

/// <summary>
/// Sonucu beklenen ödeme ve iadeleri düzenli olarak sağlayıcıdan sorar. API'de çalışır, çünkü hesaba yazma yetkisi
/// yalnızca API'nin veritabanı rolündedir. Birden çok örnek güvenle birlikte çalışır.
/// </summary>
public sealed class OnlinePaymentReconciler(IServiceScopeFactory scopes, IConfiguration configuration, ILogger<OnlinePaymentReconciler> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var seconds = configuration.GetValue("ONLINE_PAYMENT_CHECK_SECONDS", 15);
        if (seconds <= 0) return;
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(seconds));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<IOnlinePaymentService>().ReconcileDueAsync(ct: stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(ex, "Online payments could not be checked; the next run will try again.");
            }
        }
    }
}
