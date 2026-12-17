using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing.Online;

/// <summary>İşletmenin kendi iyzico hesabı. Anahtarlar sağlayıcıya sorulmadan kaydedilmez ve geri okunamaz.</summary>
public sealed class PaymentAccountService(RestaurantOrderDbContext db, IPaymentGateway gateway, OnlinePaymentOptions options) : IPaymentAccountService
{
    public async Task<PaymentAccountDto> GetAsync(TenantId tenantId, CancellationToken ct = default) =>
        Map(await db.PaymentAccounts.AsNoTracking().FirstOrDefaultAsync(a => a.TenantId == tenantId, ct));

    public async Task<PaymentAccountDto> SaveAsync(
        TenantId tenantId, SavePaymentAccountRequest request, Guid? concurrencyToken, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        if (!options.IsAvailable)
        {
            throw new BillingConflictException(BillingConflictException.CodeOnlineUnavailable, "Online payments are not configured on this server.");
        }

        var address = Text(request.BillingAddress, 5, 250, "Billing address");
        var city = Text(request.BillingCity, 2, 60, "City");
        var (apiKey, secretKey) = (request.ApiKey?.Trim() ?? string.Empty, request.SecretKey?.Trim() ?? string.Empty);
        if (apiKey.Length == 0 != (secretKey.Length == 0)) throw new DomainException("The API key and the secret key must be changed together.");

        var account = await db.PaymentAccounts.FirstOrDefaultAsync(a => a.TenantId == tenantId, ct);
        if (account != null && concurrencyToken == null) throw new ConcurrencyPreconditionException("If-Match header is required.");
        if (account?.ConcurrencyToken != concurrencyToken) throw new ConcurrencyConflictException("The payment account was changed by someone else.");
        if (account == null && apiKey.Length == 0) throw new DomainException("The API key and the secret key are required.");

        if (apiKey.Length > 0)
        {
            Text(apiKey, 10, 200, "API key");
            Text(secretKey, 10, 200, "Secret key");
            // Sonucu beklenen işlem eski hesaba aittir; anahtar değişirse sonucu okunamaz. Eski anahtarlar artık
            // çalışmıyorsa beklemenin anlamı yoktur: yenileri girilmeden o işlemler hiç sonuçlanamaz.
            // İncelemede takılı kalan ödeme saatlerce veya hiç sonuçlanmayabilir; listede işaretli kalır ama değişikliği engellemez.
            var stuckSince = DateTimeOffset.UtcNow - OnlinePayment.TrackingWindow;
            var isBusy = await db.OnlinePayments.AnyAsync(p => p.TenantId == tenantId && p.NextCheckAtUtc != null
                    && !(p.CreatedAtUtc < stuckSince && (p.FailureCode == "SIGNATURE_INVALID" || p.FailureCode == "RESULT_MISMATCH" || p.FailureCode == "FRAUD_REVIEW")), ct)
                || await db.OnlineRefunds.AnyAsync(r => r.TenantId == tenantId && r.NextCheckAtUtc != null, ct);
            if (isBusy && !await AreRevokedAsync(tenantId, account, ct)) throw new BillingConflictException(BillingConflictException.CodePaymentInProgress, "Keys cannot be changed while payments or refunds are in progress.");
            await VerifyAsync(new GatewayCredentials(apiKey, secretKey), ct);
        }

        if (account == null)
        {
            account = PaymentAccount.Create(tenantId);
            db.PaymentAccounts.Add(account);
        }

        if (apiKey.Length > 0) account.SetKeys(options.Protect(tenantId.Value, apiKey), options.Protect(tenantId.Value, secretKey), apiKey[^4..]);
        account.SetAddress(address, city, DateTimeOffset.UtcNow);
        db.SecurityAuditEvents.Add(SecurityAuditEvent.Create(
            tenantId, SecurityAuditEventType.PaymentAccountUpdated, DateTimeOffset.UtcNow, new UserId(actor.SubjectId),
            detailsJson: System.Text.Json.JsonSerializer.Serialize(new { keysChanged = apiKey.Length > 0, isLive = options.IsLive })));
        await db.SaveChangesAsync(ct);
        return Map(account);
    }

    private async Task<bool> AreRevokedAsync(TenantId tenantId, PaymentAccount? account, CancellationToken ct)
    {
        if (account == null) return false;
        try
        {
            await gateway.VerifyCredentialsAsync(new GatewayCredentials(options.Unprotect(tenantId.Value, account.ProtectedApiKey), options.Unprotect(tenantId.Value, account.ProtectedSecretKey)), ct);
            return false;
        }
        catch (GatewayRejectedException)
        {
            return true;
        }
        catch (GatewayUnavailableException)
        {
            return false;
        }
    }

    private async Task VerifyAsync(GatewayCredentials credentials, CancellationToken ct)
    {
        try
        {
            await gateway.VerifyCredentialsAsync(credentials, ct);
        }
        catch (GatewayRejectedException ex)
        {
            throw new BillingConflictException(BillingConflictException.CodeProviderRejected, $"The payment provider did not accept these keys ({ex.Code}).");
        }
        catch (GatewayUnavailableException)
        {
            throw new BillingConflictException(BillingConflictException.CodeProviderUncertain, "The keys could not be verified because the payment provider did not answer.");
        }
    }

    private PaymentAccountDto Map(PaymentAccount? a) =>
        new(options.IsAvailable, options.IsLive, a != null, a?.ApiKeyHint, a?.BillingAddress, a?.BillingCity, a?.UpdatedAtUtc, a?.ConcurrencyToken);

    private static string Text(string? value, int min, int max, string field)
    {
        var text = value?.Trim() ?? string.Empty;
        return text.Length >= min && text.Length <= max && !text.Any(char.IsControl) ? text : throw new DomainException($"{field} must have {min} to {max} characters.");
    }
}
