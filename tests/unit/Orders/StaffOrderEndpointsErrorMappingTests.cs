using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestaurantOrder.Api.Orders;
using RestaurantOrder.Domain.Catalog;
using RestaurantOrder.Domain.Orders.Pricing;
using Xunit;

namespace RestaurantOrder.UnitTests.Orders;

/// <summary>
/// Personel sipariş uçlarının hata eşlemesi: her fiyatlandırma hata kodunun HTTP durumu ve başlığı,
/// bilinen sipariş benzersizlik kısıtı ihlallerinin 409 çakışmasına çevrilmesi.
/// </summary>
public class StaffOrderEndpointsErrorMappingTests
{
    public static TheoryData<OrderPricingException, int, string> PricingExceptionCases() => new()
    {
        { OrderPricingException.PriceChanged(MenuItemId.New(), null, 100, 200), StatusCodes.Status409Conflict, "Order Price Changed" },
        { OrderPricingException.PricingPolicyChanged("old-fingerprint", "new-fingerprint"), StatusCodes.Status409Conflict, "Pricing Policy Changed" },
        { OrderPricingException.OrderTotalChanged(1000, 1200), StatusCodes.Status409Conflict, "Order Total Changed" },
        { OrderPricingException.ItemOutOfStock(MenuItemId.New()), StatusCodes.Status409Conflict, "Item Out of Stock" },
        { OrderPricingException.SessionNotActive(Guid.NewGuid()), StatusCodes.Status409Conflict, "Session Not Active" },
        { OrderPricingException.OrderTakingDisabled(), StatusCodes.Status403Forbidden, "Order Taking Disabled" },
        { OrderPricingException.InvalidModifierSelection("Zorunlu grup eksik"), StatusCodes.Status400BadRequest, "Invalid Modifier Selection" },
        { OrderPricingException.DuplicateModifier(Guid.NewGuid()), StatusCodes.Status400BadRequest, "Invalid Modifier Selection" },
        { OrderPricingException.CurrencyMismatch("TRY", "USD"), StatusCodes.Status400BadRequest, "Invalid Modifier Selection" },
        { OrderPricingException.ItemNotActive(MenuItemId.New()), StatusCodes.Status400BadRequest, "Invalid Modifier Selection" },
    };

    [Theory]
    [MemberData(nameof(PricingExceptionCases))]
    public void HandleException_MapsEveryPricingErrorCodeToStatusTitleAndErrorCode(
        OrderPricingException exception,
        int expectedStatus,
        string expectedTitle)
    {
        var context = new DefaultHttpContext { TraceIdentifier = "staff-pricing-corr" };

        var result = StaffOrderEndpoints.HandleException(exception, context);

        var problem = Assert.IsType<ProblemHttpResult>(result);
        Assert.Equal(expectedStatus, problem.StatusCode);
        Assert.Equal(expectedTitle, problem.ProblemDetails.Title);
        Assert.Equal(exception.ErrorCode, problem.ProblemDetails.Extensions["errorCode"]);
        Assert.Equal("staff-pricing-corr", problem.ProblemDetails.Extensions["correlationId"]);
    }

    [Theory]
    [InlineData("ix_orders_tenant_session_round")]
    [InlineData("ix_orders_tenant_idempotency_key")]
    public void HandleException_KnownOrderUniqueViolation_ReturnsConcurrencyConflict(string constraintName)
    {
        var context = new DefaultHttpContext { TraceIdentifier = "staff-constraint-corr" };
        var dbException = new DbUpdateException("Unique violation", CreatePostgresException("23505", constraintName));

        Assert.True(StaffOrderEndpoints.IsKnownOrderConstraintViolation(dbException));

        var problem = Assert.IsType<ProblemHttpResult>(StaffOrderEndpoints.HandleException(dbException, context));
        Assert.Equal(StatusCodes.Status409Conflict, problem.StatusCode);
        Assert.Equal("CONCURRENCY_CONFLICT", problem.ProblemDetails.Extensions["errorCode"]);
        Assert.DoesNotContain(constraintName, problem.ProblemDetails.Detail);
    }

    [Fact]
    public void IsKnownOrderConstraintViolation_RejectsUnknownConstraintOtherSqlStateAndNonPostgresInner()
    {
        var unknownConstraint = new DbUpdateException("Unique violation", CreatePostgresException("23505", "ix_some_other_table_unique"));
        var missingConstraint = new DbUpdateException("Unique violation", CreatePostgresException("23505", null));
        var foreignKeyViolation = new DbUpdateException("FK violation", CreatePostgresException("23503", "ix_orders_tenant_session_round"));
        var nonPostgresInner = new DbUpdateException("Wrapped", new InvalidOperationException("not postgres"));
        var noInner = new DbUpdateException("No inner exception");

        Assert.False(StaffOrderEndpoints.IsKnownOrderConstraintViolation(unknownConstraint));
        Assert.False(StaffOrderEndpoints.IsKnownOrderConstraintViolation(missingConstraint));
        Assert.False(StaffOrderEndpoints.IsKnownOrderConstraintViolation(foreignKeyViolation));
        Assert.False(StaffOrderEndpoints.IsKnownOrderConstraintViolation(nonPostgresInner));
        Assert.False(StaffOrderEndpoints.IsKnownOrderConstraintViolation(noInner));

        // Bilinmeyen kısıt ihlali çakışma gibi sunulmaz; genel sunucu hatası olarak maskelenir.
        var context = new DefaultHttpContext { TraceIdentifier = "staff-unknown-constraint" };
        var result = StaffOrderEndpoints.HandleException(unknownConstraint, context);
        Assert.Equal(StatusCodes.Status500InternalServerError, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
    }

    private static PostgresException CreatePostgresException(string sqlState, string? constraintName) =>
        new(
            messageText: "synthetic database error",
            severity: "ERROR",
            invariantSeverity: "ERROR",
            sqlState: sqlState,
            constraintName: constraintName);
}
