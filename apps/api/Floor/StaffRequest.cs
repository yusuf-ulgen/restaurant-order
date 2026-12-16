using RestaurantOrder.Api.Orders;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Api.Floor;

/// <summary>Personel uçlarının ortak bağlamı: kimlik, işletme ve hata eşlemesi.</summary>
public readonly record struct StaffRequest(HttpContext Context, IJwtClaimPrincipalParser Parser, ITenantContext TenantContext)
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
