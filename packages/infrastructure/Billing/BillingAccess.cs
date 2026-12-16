using System.Security.Cryptography;
using System.Text.Json;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Orders;

namespace RestaurantOrder.Infrastructure.Billing;

internal static class BillingAccess
{
    public static void EnsureBranchScope(AuthenticatedPrincipal actor, BranchId branchId)
    {
        var isTenantWideAdmin = actor.Role == AuthRole.RestaurantAdmin && !actor.Scope.BranchId.HasValue;
        if (!isTenantWideAdmin && actor.Scope.BranchId != branchId)
        {
            throw new InvalidAuthorizationScopeException("Staff member is not assigned to the requested branch.");
        }
    }

    public static string RequireKey(string? idempotencyKey)
    {
        var key = idempotencyKey?.Trim();
        if (string.IsNullOrEmpty(key)) throw new DomainException("Idempotency-Key header is required.");
        if (key.Length > Order.MaxIdempotencyKeyLength) throw new DomainException($"Idempotency key cannot exceed {Order.MaxIdempotencyKeyLength} characters.");
        return key;
    }

    public static string Fingerprint(object request) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(request))).ToLowerInvariant();

    public static void EnsureSameRequest(string stored, string incoming)
    {
        if (!string.Equals(stored, incoming, StringComparison.Ordinal))
        {
            throw new IdempotencyConflictException("The Idempotency-Key has already been used for a different request.");
        }
    }

    /// <summary>Yalnızca tanımlı adları kabul eder; sayısal enum değerleri reddedilir.</summary>
    public static TEnum ParseName<TEnum>(string? value, string field) where TEnum : struct, Enum =>
        Enum.GetNames<TEnum>().FirstOrDefault(n => string.Equals(n, value, StringComparison.OrdinalIgnoreCase)) is { } name
            ? Enum.Parse<TEnum>(name)
            : throw new DomainException($"'{field}' must be one of: {string.Join(", ", Enum.GetNames<TEnum>())}.");
}
