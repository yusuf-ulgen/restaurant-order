using System.Net.Mail;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.FeatureFlags;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Orders;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing.Online;

/// <summary>
/// Müşterinin telefondan kartla ödemesi. Sağlayıcıya giden her çağrı veritabanı işleminin dışındadır: niyet önce
/// kaydedilir, sonra istek gönderilir, sonra sonuç yazılır. Araya giren hata parayı kayıtsız bırakmaz; bekleyen
/// kayıtlar <see cref="ReconcileDueAsync"/> ile sağlayıcıdan sorulur.
/// </summary>
public sealed partial class OnlinePaymentService(
    IServiceScopeFactory scopes, IPaymentGateway gateway, OnlinePaymentOptions options, ILogger<OnlinePaymentService> logger) : IOnlinePaymentService
{
    private const int MaxAttemptsPerHour = 10;

    private sealed record CustomerScope(TenantId TenantId, BranchId BranchId, DiningSessionId SessionId);

    private sealed record Flags(bool Online, bool Tips, bool Split);

    public Task<OnlinePaymentOptionsDto> GetOptionsAsync(AuthenticatedPrincipal customer, CancellationToken ct = default)
    {
        var scope = Scope(customer);
        return InTenantAsync(scope.TenantId, async (db, _) =>
        {
            var flags = await LoadFlagsAsync(db, scope.TenantId, scope.BranchId, ct);
            var isEnabled = flags.Online && options.IsAvailable && await db.PaymentAccounts.AnyAsync(a => a.TenantId == scope.TenantId, ct);
            if (!isEnabled) return new OnlinePaymentOptionsDto(false, false, false, false, 0, []);

            var session = await db.DiningSessions.AsNoTracking().FirstOrDefaultAsync(s => s.TenantId == scope.TenantId && s.Id == scope.SessionId, ct);
            var now = DateTimeOffset.UtcNow;
            var pending = (await LoadReservingAsync(db, scope, now, ct)).ToList();
            var available = Math.Max(0, await BalanceAsync(db, scope, ct) - pending.Sum(p => p.AmountMinorUnits));
            return new OnlinePaymentOptionsDto(
                true, session?.Status == DiningSessionStatus.BillRequested && available > 0, flags.Tips, flags.Split, available, pending.Select(ToDto).ToList());
        }, ct);
    }

    public async Task<OnlinePaymentDto> StartAsync(
        AuthenticatedPrincipal customer, StartOnlinePaymentRequest request, string? idempotencyKey, string? ipAddress, CancellationToken ct = default)
    {
        var scope = Scope(customer);
        var key = BillingAccess.RequireKey(idempotencyKey);
        var payer = NormalizePayer(request.Payer);
        if (request.AmountMinorUnits <= 0 || request.TipMinorUnits < 0) throw new DomainException("The payment amount must be greater than zero.");
        // Kişi bilgisi parmak izine de girmez; aynı tutarın tekrarı aynı denemedir.
        var fingerprint = BillingAccess.Fingerprint(new { sessionId = scope.SessionId.Value, request.AmountMinorUnits, request.TipMinorUnits });

        var (payment, isReplay, credentials, checkout) = await InTenantAsync(scope.TenantId, async (db, _) =>
        {
            await OrderSessionLock.AcquireAsync(db, scope.TenantId, scope.BranchId, scope.SessionId, ct);
            var existing = await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == scope.TenantId && p.IdempotencyKey == key, ct);
            if (existing != null)
            {
                BillingAccess.EnsureSameRequest(existing.RequestFingerprint, fingerprint);
                return (existing, true, (GatewayCredentials?)null, (GatewayCheckout?)null);
            }

            var flags = await LoadFlagsAsync(db, scope.TenantId, scope.BranchId, ct);
            var account = await db.PaymentAccounts.AsNoTracking().FirstOrDefaultAsync(a => a.TenantId == scope.TenantId, ct);
            if (!flags.Online || !options.IsAvailable || account == null) throw Unavailable("Online payment is not available at this restaurant.");
            if (!flags.Tips && request.TipMinorUnits > 0) throw new BillingConflictException(BillingConflictException.CodeFeatureDisabled, "Tips are disabled for this branch.");

            var session = await db.DiningSessions.AsNoTracking().FirstAsync(s => s.TenantId == scope.TenantId && s.Id == scope.SessionId, ct);
            if (session.Status != DiningSessionStatus.BillRequested)
            {
                throw new BillingConflictException(BillingConflictException.CodeBillNotRequested, "The bill must be requested before paying.");
            }

            var now = DateTimeOffset.UtcNow;
            var balance = await BalanceAsync(db, scope, ct);
            var reserved = (await LoadReservingAsync(db, scope, now, ct)).Sum(p => p.AmountMinorUnits);
            if (request.AmountMinorUnits > balance) throw new BillingConflictException(BillingConflictException.CodeBalanceExceeded, $"The payment exceeds the remaining balance of {balance}.");
            if (request.AmountMinorUnits > balance - reserved)
            {
                throw new BillingConflictException(BillingConflictException.CodePaymentInProgress, "Another online payment for this table is in progress.");
            }

            if (!flags.Split && request.AmountMinorUnits != balance)
            {
                throw new BillingConflictException(BillingConflictException.CodeFeatureDisabled, "Bill splitting is disabled for this branch; the full balance must be paid at once.");
            }

            var recent = await db.OnlinePayments.CountAsync(p => p.TenantId == scope.TenantId && p.DiningSessionId == scope.SessionId && p.CreatedAtUtc > now.AddHours(-1), ct);
            if (recent >= MaxAttemptsPerHour) throw new BillingConflictException(BillingConflictException.CodeTooManyAttempts, "Too many online payment attempts for this table.");

            var branch = await db.Branches.AsNoTracking().FirstAsync(b => b.TenantId == scope.TenantId && b.Id == scope.BranchId, ct);
            var orders = await SessionSettlement.LoadOrdersAsync(db, scope.TenantId, scope.SessionId, ct);
            var started = OnlinePayment.Start(
                scope.TenantId, scope.BranchId, scope.SessionId, request.AmountMinorUnits, request.TipMinorUnits, orders[0].Currency, key, fingerprint, now);
            db.OnlinePayments.Add(started);
            await db.SaveChangesAsync(ct);
            return (started, false, Open(account), new GatewayCheckout(
                started.Id, started.ChargeMinorUnits, started.Currency.Code, options.CallbackUrl(scope.TenantId.Value, started.Id), payer, ipAddress,
                branch.Name, account.BillingAddress, account.BillingCity));
        }, ct);
        if (isReplay) return ToDto(payment);

        GatewayPage? page = null;
        string? failure = null;
        try
        {
            page = await gateway.OpenCheckoutAsync(credentials!, checkout!, ct);
        }
        catch (Exception ex) when (ex is GatewayRejectedException or GatewayUnavailableException)
        {
            logger.LogWarning("Online payment {PaymentId} could not be opened: {Reason}", payment.Id, ex.Message);
            failure = (ex as GatewayRejectedException)?.Code ?? "UNAVAILABLE";
        }

        // İstemci bağlantıyı kesse de sağlayıcının yanıtı kaydedilir.
        var opened = await UpdateAsync(scope.TenantId, payment.Id, p =>
        {
            if (page != null) p.OpenPage(page.Token, page.PageUrl, DateTimeOffset.UtcNow);
            else p.FailToOpen(failure!, DateTimeOffset.UtcNow);
        });
        return page != null ? ToDto(opened) : throw Unavailable("The payment page could not be opened.");
    }

    public Task<OnlinePaymentDto> GetAsync(AuthenticatedPrincipal customer, Guid paymentId, CancellationToken ct = default)
    {
        var scope = Scope(customer);
        return InTenantAsync(scope.TenantId, async (db, _) => ToDto(await FindOwnAsync(db, scope, paymentId, ct)), ct);
    }

    public async Task<OnlinePaymentDto> AbandonAsync(AuthenticatedPrincipal customer, Guid paymentId, CancellationToken ct = default)
    {
        var scope = Scope(customer);
        await InTenantAsync(scope.TenantId, (db, _) => FindOwnAsync(db, scope, paymentId, ct), ct);
        var payment = await SettleAsync(scope.TenantId, paymentId, ct);
        if (payment!.IsAwaitingResult) payment = await UpdateAsync(scope.TenantId, paymentId, p => p.Abandon());
        return ToDto(payment);
    }

    public async Task<string> CompleteReturnAsync(Guid tenantId, Guid paymentId, string? token, CancellationToken ct = default)
    {
        if (!options.IsAvailable) throw new ResourceNotFoundException("Online payment not found.");
        var id = TenantId.From(tenantId);
        var payment = await InTenantAsync(id, (db, _) => db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == id && p.Id == paymentId, ct), ct)
            ?? throw new ResourceNotFoundException("Online payment not found.");
        // Anahtar eşleşmezse sonuç sorulmaz; müşteri yine de ekranına döner ve güncel durumu görür.
        if (payment.ProviderToken != null && token == payment.ProviderToken)
        {
            try
            {
                await SettleAsync(id, paymentId, CancellationToken.None);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Online payment {PaymentId} could not be settled on return; it will be checked again.", paymentId);
            }
        }

        return options.ReturnUrl(paymentId);
    }

    public Task<IReadOnlyList<OnlinePaymentListItemDto>> ListAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        return InTenantAsync<IReadOnlyList<OnlinePaymentListItemDto>>(tenantId, async (db, _) =>
        {
            var rows = await (
                from p in db.OnlinePayments.AsNoTracking()
                join s in db.DiningSessions on p.DiningSessionId equals s.Id
                join t in db.RestaurantTables on s.TableId equals t.Id
                where p.TenantId == tenantId && p.BranchId == branchId
                orderby p.CreatedAtUtc descending
                select new { Payment = p, t.TableNumber }).Take(100).ToListAsync(ct);
            return rows.Select(r => new OnlinePaymentListItemDto(
                r.Payment.Id, r.TableNumber, r.Payment.Status.ToString(), r.Payment.AmountMinorUnits, r.Payment.TipMinorUnits, r.Payment.CommissionMinorUnits,
                r.Payment.Currency.Code, r.Payment.ProviderPaymentId, r.Payment.FailureCode, NeedsAttention(r.Payment), r.Payment.CreatedAtUtc, r.Payment.CompletedAtUtc)).ToList();
        }, ct);
    }

    private static bool NeedsAttention(OnlinePayment p) =>
        (p.Status == OnlinePaymentStatus.Reversing && p.CheckCount > 0) || (p.IsAwaitingResult && p.FailureCode is "SIGNATURE_INVALID" or "RESULT_MISMATCH");

    private static async Task<long> BalanceAsync(RestaurantOrderDbContext db, CustomerScope scope, CancellationToken ct)
    {
        var bill = await db.Bills.AsNoTracking().FirstOrDefaultAsync(b => b.TenantId == scope.TenantId && b.DiningSessionId == scope.SessionId, ct);
        if (bill is { IsFinalized: true }) return 0;
        var orders = await SessionSettlement.LoadOrdersAsync(db, scope.TenantId, scope.SessionId, ct);
        return SessionSettlement.Calculate(bill, orders).TotalMinorUnits - (bill == null ? 0 : bill.CollectedMinorUnits - bill.RefundedMinorUnits);
    }

    private static async Task<IEnumerable<OnlinePayment>> LoadReservingAsync(RestaurantOrderDbContext db, CustomerScope scope, DateTimeOffset now, CancellationToken ct) =>
        (await db.OnlinePayments.AsNoTracking()
            .Where(p => p.TenantId == scope.TenantId && p.DiningSessionId == scope.SessionId && p.Status == OnlinePaymentStatus.Pending && p.ExpiresAtUtc > now)
            .OrderBy(p => p.CreatedAtUtc).ToListAsync(ct));

    private static async Task<OnlinePayment> FindOwnAsync(RestaurantOrderDbContext db, CustomerScope scope, Guid paymentId, CancellationToken ct) =>
        await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == scope.TenantId && p.DiningSessionId == scope.SessionId && p.Id == paymentId, ct)
        ?? throw new ResourceNotFoundException("Online payment not found.");

    private static async Task<Flags> LoadFlagsAsync(RestaurantOrderDbContext db, TenantId tenantId, BranchId branchId, CancellationToken ct)
    {
        var tenant = (await db.TenantFeatureFlags.AsNoTracking().FirstOrDefaultAsync(f => f.TenantId == tenantId, ct))?.GetFlags();
        var branch = (await db.BranchFeatureFlags.AsNoTracking().FirstOrDefaultAsync(f => f.TenantId == tenantId && f.BranchId == branchId, ct))?.GetOverrides();
        bool Evaluate(string key) =>
            branch != null && branch.TryGetValue(key, out var own) ? own : tenant != null && tenant.TryGetValue(key, out var shared) ? shared : FeatureFlagKey.SystemDefaults[key];
        return new Flags(Evaluate(FeatureFlagKey.OnlinePayments), Evaluate(FeatureFlagKey.Tips), Evaluate(FeatureFlagKey.SplitBilling));
    }

    private GatewayCredentials Open(PaymentAccount account) =>
        new(options.Unprotect(account.TenantId.Value, account.ProtectedApiKey), options.Unprotect(account.TenantId.Value, account.ProtectedSecretKey));

    private static CustomerScope Scope(AuthenticatedPrincipal customer) =>
        customer.Role == AuthRole.Customer && customer.Scope.TenantId is { } tenant && customer.Scope.BranchId is { } branch && customer.TableSessionId is { } session
            ? new CustomerScope(tenant, branch, new DiningSessionId(session))
            : throw new InvalidAuthorizationScopeException("An active customer session is required.");

    private static OnlinePaymentDto ToDto(OnlinePayment p) => new(
        p.Id, p.Status.ToString(), p.AmountMinorUnits, p.TipMinorUnits, p.Currency.Code, p.Status == OnlinePaymentStatus.Pending ? p.PageUrl : null, p.ExpiresAtUtc);

    private static BillingConflictException Unavailable(string message) => new(BillingConflictException.CodeOnlineUnavailable, message);

    private static PayerDto NormalizePayer(PayerDto? payer)
    {
        static string Name(string? value, string field)
        {
            var text = value?.Trim() ?? string.Empty;
            return text.Length is >= 2 and <= 60 && !text.Any(char.IsControl) ? text : throw new DomainException($"{field} must have 2 to 60 characters.");
        }

        var email = payer?.Email?.Trim() ?? string.Empty;
        if (email.Length > 120 || !MailAddress.TryCreate(email, out _)) throw new DomainException("A valid e-mail address is required.");
        var digits = new string((payer!.Phone ?? string.Empty).Where(char.IsAsciiDigit).ToArray());
        // Türkiye numaraları 0 5xx veya 5xx biçiminde yazılır; diğer ülkeler ülke koduyla girilmelidir.
        if (digits.StartsWith("05", StringComparison.Ordinal)) digits = "9" + digits;
        else if (digits.Length == 10 && digits[0] == '5') digits = "90" + digits;
        if (digits.Length is < 10 or > 15 || digits[0] == '0') throw new DomainException("A valid phone number is required.");
        return new PayerDto(Name(payer.Name, "Name"), Name(payer.Surname, "Surname"), email, "+" + digits);
    }

    /// <summary>Kendi bağlantısında tek veritabanı işlemi çalıştırır; istek işleminden bağımsız kesinleşir.</summary>
    private async Task<T> InTenantAsync<T>(TenantId tenantId, Func<RestaurantOrderDbContext, IServiceProvider, Task<T>> action, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<RestaurantOrderDbContext>();
        await using var tx = await db.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct);
        var result = await action(db, scope.ServiceProvider);
        await tx.CommitAsync(ct);
        return result;
    }

    private Task<OnlinePayment> UpdateAsync(TenantId tenantId, Guid paymentId, Action<OnlinePayment> change) =>
        InTenantAsync(tenantId, async (db, _) =>
        {
            await db.Database.ExecuteSqlAsync($"SELECT id FROM tenancy.online_payments WHERE tenant_id = {tenantId.Value} AND id = {paymentId} FOR UPDATE");
            var payment = await db.OnlinePayments.FirstAsync(p => p.TenantId == tenantId && p.Id == paymentId);
            change(payment);
            await db.SaveChangesAsync();
            return payment;
        }, CancellationToken.None);
}
