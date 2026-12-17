using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Orders;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing.Online;

/// <summary>Sonuçların kesinleşmesi: hesaba yazma, karta geri gönderme ve iade.</summary>
public sealed partial class OnlinePaymentService
{
    private sealed record DueRow(string Kind, Guid TenantId, Guid Id);

    public async Task<int> ReconcileDueAsync(int limit = 20, CancellationToken ct = default)
    {
        if (!options.IsAvailable) return 0;
        List<DueRow> due;
        await using (var scope = scopes.CreateAsyncScope())
        {
            // İşlev satırları üstlenir; aynı kaydı iki API örneği birlikte işlemez.
            var db = scope.ServiceProvider.GetRequiredService<RestaurantOrderDbContext>();
            due = await db.Database.SqlQuery<DueRow>(
                $"SELECT kind AS \"Kind\", tenant_id AS \"TenantId\", id AS \"Id\" FROM tenancy.claim_due_online_payments({limit}, {(int)OnlinePayment.ClaimWindow.TotalSeconds})").ToListAsync(ct);
        }

        foreach (var row in due)
        {
            try
            {
                var tenant = TenantId.From(row.TenantId);
                if (row.Kind == "Refund") await ResolveRefundAsync(tenant, row.Id, ct);
                else await SettleAsync(tenant, row.Id, ct, isClaimed: true);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                logger.LogError(ex, "Online {Kind} {Id} could not be reconciled; it will be checked again.", row.Kind, row.Id);
            }
        }

        return due.Count;
    }

    /// <summary>
    /// Sonucu sağlayıcıdan okur ve işler. Aynı ödeme için tekrar ve eşzamanlı çağrılabilir. Geri göndermeyi yalnızca
    /// onu başlatan çağrı veya kaydı üstlenmiş (<paramref name="isClaimed"/>) denetim yapar.
    /// </summary>
    private async Task<OnlinePayment?> SettleAsync(TenantId tenantId, Guid paymentId, CancellationToken ct, bool isClaimed = false)
    {
        var (payment, credentials) = await LoadAsync(tenantId, paymentId, ct);
        if (payment is null) return null;
        if (payment.Status == OnlinePaymentStatus.Reversing && isClaimed) return await ReverseAsync(payment, credentials);
        if (!payment.IsAwaitingResult) return payment;
        if (payment.ProviderToken == null)
        {
            // Sayfa adresi müşteriye ulaşmadan süreç kesilmiş; ödeme yapılmış olamaz.
            return DateTimeOffset.UtcNow < payment.CreatedAtUtc + OnlinePayment.ClaimWindow
                ? payment
                : await UpdateAsync(tenantId, paymentId, p => { if (p.IsAwaitingResult && p.ProviderToken == null) p.FailToOpen("NOT_OPENED", DateTimeOffset.UtcNow); });
        }

        if (credentials == null) return payment;
        GatewayResult result;
        try
        {
            result = await gateway.GetResultAsync(credentials, payment.Id, payment.ProviderToken, payment.ChargeMinorUnits, payment.Currency.Code, ct);
        }
        catch (GatewayUnavailableException ex)
        {
            logger.LogWarning("Result of online payment {PaymentId} is not available yet: {Reason}", paymentId, ex.Message);
            return payment;
        }

        var (settled, mustReverse) = await InTenantAsync(tenantId, (db, services) => ApplyResultAsync(db, services, payment, result), CancellationToken.None);
        return mustReverse ? await ReverseAsync(settled, credentials) : settled;
    }

    private async Task<(OnlinePayment Payment, bool MustReverse)> ApplyResultAsync(RestaurantOrderDbContext db, IServiceProvider services, OnlinePayment snapshot, GatewayResult result)
    {
        await OrderSessionLock.AcquireAsync(db, snapshot.TenantId, snapshot.BranchId, snapshot.DiningSessionId, CancellationToken.None);
        var payment = await db.OnlinePayments.FirstAsync(p => p.TenantId == snapshot.TenantId && p.Id == snapshot.Id);
        if (!payment.IsAwaitingResult) return (payment, false);

        var now = DateTimeOffset.UtcNow;
        switch (result.State)
        {
            case GatewayState.Paid:
                await RecordPaidAsync(db, services, payment, result, now);
                break;
            case GatewayState.Unverifiable:
                payment.RecordUnverifiable(result.Code!, now);
                break;
            default:
                payment.RecordUnsettled(result.State == GatewayState.Declined, result.Code, now);
                break;
        }

        await db.SaveChangesAsync();
        return (payment, payment.Status == OnlinePaymentStatus.Reversing);
    }

    private async Task RecordPaidAsync(RestaurantOrderDbContext db, IServiceProvider services, OnlinePayment payment, GatewayResult result, DateTimeOffset now)
    {
        var bill = await OpenBillForAsync(db, payment, now);
        if (bill == null)
        {
            logger.LogWarning("Online payment {PaymentId} arrived after its balance was settled; the card will be credited.", payment.Id);
            payment.BeginReversal(result.PaymentId!, result.TransactionId!, now);
            return;
        }

        var session = await db.DiningSessions.AsNoTracking().FirstAsync(s => s.TenantId == payment.TenantId && s.Id == payment.DiningSessionId);
        TipDestination? tipTo = payment.TipMinorUnits == 0 ? null : session.AssignedWaiterId.HasValue ? TipDestination.Waiter : TipDestination.Pool;
        var record = BillPayment.Create(
            bill, PaymentMethod.Online, payment.AmountMinorUnits, payment.TipMinorUnits, tipTo, session.AssignedWaiterId, null, null, [],
            new PaymentActor(payment.DiningSessionId.Value, "Customer"), $"online-{payment.Id:N}", payment.RequestFingerprint, now);
        bill.RecordPayment(record, now);
        db.BillPayments.Add(record);

        var terms = (await db.Database.SqlQuery<CommissionRow>(
            $"SELECT basis_points AS \"BasisPoints\", fixed_minor_units AS \"FixedMinorUnits\", currency AS \"Currency\" FROM platform.current_commission_terms()").ToListAsync()).SingleOrDefault();
        payment.Succeed(result.PaymentId!, result.TransactionId!, record.Id, terms == null
            ? CommissionTerms.None
            : new CommissionTerms(terms.BasisPoints, terms.Currency == payment.Currency.Code ? terms.FixedMinorUnits : 0), now);
        EnqueueBillUpdated(services, payment, bill);
    }

    private sealed record CommissionRow(int BasisPoints, long FixedMinorUnits, string Currency);

    /// <summary>Ödemenin sayılabileceği açık hesabı döndürür; borç bu arada kapandıysa veya azaldıysa <c>null</c>.</summary>
    private static async Task<Bill?> OpenBillForAsync(RestaurantOrderDbContext db, OnlinePayment payment, DateTimeOffset now)
    {
        var session = await db.DiningSessions.AsNoTracking().FirstOrDefaultAsync(s => s.TenantId == payment.TenantId && s.Id == payment.DiningSessionId);
        if (session == null || session.Status == DiningSessionStatus.Closed) return null;
        var orders = await SessionSettlement.LoadOrdersAsync(db, payment.TenantId, payment.DiningSessionId, CancellationToken.None);
        var bill = await SessionSettlement.FindBillAsync(db, payment.TenantId, payment.DiningSessionId, CancellationToken.None);
        if (orders.Count == 0 || bill is { IsFinalized: true }) return null;

        var calculation = SessionSettlement.Calculate(bill, orders);
        var paid = bill == null ? 0 : bill.CollectedMinorUnits - bill.RefundedMinorUnits;
        if (orders[0].Currency != payment.Currency || payment.AmountMinorUnits > calculation.TotalMinorUnits - paid) return null;
        if (bill == null)
        {
            bill = Bill.Open(payment.TenantId, payment.BranchId, payment.DiningSessionId, payment.Currency, now);
            db.Bills.Add(bill);
        }

        bill.ApplyCalculation(calculation, now);
        return bill;
    }

    /// <summary>
    /// Hesaba sayılamayan parayı karta geri gönderir. Önceki deneme belirsiz kaldıysa yeniden göndermeden önce
    /// sağlayıcının kaydına bakar.
    /// </summary>
    private async Task<OnlinePayment> ReverseAsync(OnlinePayment payment, GatewayCredentials? credentials)
    {
        string? problem = credentials == null ? "ACCOUNT_MISSING" : null;
        if (credentials != null)
        {
            var reference = payment.Id.ToString("D");
            try
            {
                var isDone = false;
                if (payment.CheckCount > 0)
                {
                    var returns = await gateway.GetReturnsAsync(credentials, payment.ProviderPaymentId!, CancellationToken.None);
                    isDone = returns.IsFullyReturned || returns.References.Contains(reference);
                }

                if (!isDone)
                {
                    try
                    {
                        await gateway.CancelAsync(credentials, payment.ProviderPaymentId!, reference, CancellationToken.None);
                    }
                    catch (GatewayRejectedException)
                    {
                        // Banka gün sonundan sonra iptali kabul etmez; aynı tutar iade edilir.
                        await gateway.RefundAsync(credentials, payment.ProviderTransactionId!, payment.ChargeMinorUnits, payment.Currency.Code, reference, CancellationToken.None);
                    }
                }
            }
            catch (GatewayRejectedException ex)
            {
                problem = ex.Code;
            }
            catch (GatewayUnavailableException)
            {
                problem = "UNAVAILABLE";
            }
        }

        if (problem != null) logger.LogError("Online payment {PaymentId} could not be returned to the card ({Code}); it will be retried.", payment.Id, problem);
        return await UpdateAsync(payment.TenantId, payment.Id, p =>
        {
            if (p.Status != OnlinePaymentStatus.Reversing) return;
            if (problem == null) p.CompleteReversal(DateTimeOffset.UtcNow);
            else p.RetryReversalLater(problem, DateTimeOffset.UtcNow);
        });
    }

    public async Task RefundAsync(
        TenantId tenantId, DiningSessionId sessionId, Guid billPaymentId, RefundPaymentRequest request, Guid requestedBy, PaymentActor authorizedBy,
        string idempotencyKey, string fingerprint, CancellationToken ct = default)
    {
        var (refund, payment, credentials) = await InTenantAsync(tenantId, async (db, _) =>
        {
            var online = await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId && p.DiningSessionId == sessionId && p.BillPaymentId == billPaymentId, ct)
                ?? throw new ResourceNotFoundException("Payment not found.");
            await OrderSessionLock.AcquireAsync(db, tenantId, online.BranchId, sessionId, ct);
            var replay = await db.OnlineRefunds.AsNoTracking().FirstOrDefaultAsync(r => r.TenantId == tenantId && r.IdempotencyKey == idempotencyKey, ct);
            if (replay != null)
            {
                BillingAccess.EnsureSameRequest(replay.RequestFingerprint, fingerprint);
                return (replay, online, (GatewayCredentials?)null);
            }

            // Anahtar başka bir iadede kullanıldıysa karta para gitmeden önce durulur; sonra hesaba yazılamazdı.
            var used = await db.BillRefunds.AsNoTracking().FirstOrDefaultAsync(r => r.TenantId == tenantId && r.IdempotencyKey == idempotencyKey, ct);
            if (used != null) BillingAccess.EnsureSameRequest(used.RequestFingerprint, fingerprint);

            if (await db.OnlineRefunds.AnyAsync(r => r.TenantId == tenantId && r.OnlinePaymentId == online.Id && r.Status == OnlineRefundStatus.Pending, ct)) throw Uncertain();
            var record = await db.BillPayments.AsNoTracking().FirstAsync(p => p.TenantId == tenantId && p.Id == billPaymentId, ct);
            var previous = await db.BillRefunds.AsNoTracking().Where(r => r.TenantId == tenantId && r.PaymentId == billPaymentId).ToListAsync(ct);
            var now = DateTimeOffset.UtcNow;
            var draft = BillRefund.Create(record, previous, request.AmountMinorUnits, request.TipMinorUnits, request.Reason, requestedBy, authorizedBy, idempotencyKey, fingerprint, now);
            var account = await db.PaymentAccounts.AsNoTracking().FirstOrDefaultAsync(a => a.TenantId == tenantId, ct) ?? throw Unavailable("The payment account is not configured.");
            var started = OnlineRefund.Start(online, draft, now);
            db.OnlineRefunds.Add(started);
            await db.SaveChangesAsync(ct);
            return (started, online, Open(account));
        }, ct);

        if (credentials == null)
        {
            if (refund.Status == OnlineRefundStatus.Pending) throw Uncertain();
            return;
        }

        try
        {
            await gateway.RefundAsync(credentials, payment.ProviderTransactionId!, refund.AmountMinorUnits + refund.TipMinorUnits, payment.Currency.Code, refund.Id.ToString("D"), CancellationToken.None);
        }
        catch (GatewayRejectedException ex)
        {
            await FinishRefundAsync(tenantId, refund.Id, ex.Code);
            throw new BillingConflictException(BillingConflictException.CodeProviderRejected, $"The payment provider rejected the refund ({ex.Code}).");
        }
        catch (GatewayUnavailableException ex)
        {
            logger.LogWarning("Outcome of online refund {RefundId} is unknown: {Reason}", refund.Id, ex.Message);
            throw Uncertain();
        }

        await FinishRefundAsync(tenantId, refund.Id, null);
    }

    /// <summary>Yanıtı alınamamış iadeyi sağlayıcının kaydından kesinleştirir.</summary>
    private async Task ResolveRefundAsync(TenantId tenantId, Guid refundId, CancellationToken ct)
    {
        var refund = await InTenantAsync(tenantId, (db, _) => db.OnlineRefunds.AsNoTracking().FirstOrDefaultAsync(r => r.TenantId == tenantId && r.Id == refundId, ct), ct);
        if (refund is not { Status: OnlineRefundStatus.Pending }) return;
        var (payment, credentials) = await LoadAsync(tenantId, refund.OnlinePaymentId, ct);
        if (payment == null || credentials == null) return;

        GatewayReturns returns;
        try
        {
            returns = await gateway.GetReturnsAsync(credentials, payment.ProviderPaymentId!, ct);
        }
        catch (Exception ex) when (ex is GatewayUnavailableException or GatewayRejectedException)
        {
            logger.LogWarning("Online refund {RefundId} cannot be verified yet: {Reason}", refundId, ex.Message);
            return;
        }

        if (returns.References.Contains(refund.Id.ToString("D"))) await FinishRefundAsync(tenantId, refundId, null);
        else if (DateTimeOffset.UtcNow >= refund.CreatedAtUtc + OnlineRefund.ResolutionWindow) await FinishRefundAsync(tenantId, refundId, "NOT_PROCESSED");
    }

    private Task<bool> FinishRefundAsync(TenantId tenantId, Guid refundId, string? failureCode) => InTenantAsync(tenantId, async (db, services) =>
    {
        var owner = await (
            from r in db.OnlineRefunds.AsNoTracking()
            join p in db.OnlinePayments on r.OnlinePaymentId equals p.Id
            where r.TenantId == tenantId && r.Id == refundId
            select p).FirstAsync();
        await OrderSessionLock.AcquireAsync(db, tenantId, owner.BranchId, owner.DiningSessionId, CancellationToken.None);
        var refund = await db.OnlineRefunds.FirstAsync(r => r.TenantId == tenantId && r.Id == refundId);
        if (refund.Status != OnlineRefundStatus.Pending) return false;
        if (failureCode != null)
        {
            refund.Fail(failureCode);
        }
        else
        {
            var now = DateTimeOffset.UtcNow;
            var payment = await db.OnlinePayments.FirstAsync(p => p.TenantId == tenantId && p.Id == refund.OnlinePaymentId);
            var record = await db.BillPayments.AsNoTracking().FirstAsync(p => p.TenantId == tenantId && p.Id == payment.BillPaymentId);
            var bill = await db.Bills.FirstAsync(b => b.TenantId == tenantId && b.Id == record.BillId);
            var previous = await db.BillRefunds.AsNoTracking().Where(r => r.TenantId == tenantId && r.PaymentId == record.Id).ToListAsync();
            var done = BillRefund.Create(
                record, previous, refund.AmountMinorUnits, refund.TipMinorUnits, refund.Reason, refund.RequestedByUserId,
                new PaymentActor(refund.AuthorizedByUserId, refund.AuthorizedByRole), refund.IdempotencyKey, refund.RequestFingerprint, now);
            bill.RecordRefund(done, now);
            db.BillRefunds.Add(done);
            payment.ApplyRefundedTotal(previous.Sum(r => r.AmountMinorUnits) + done.AmountMinorUnits);
            refund.Succeed();
            EnqueueBillUpdated(services, payment, bill);
        }

        await db.SaveChangesAsync();
        return true;
    }, CancellationToken.None);

    private Task<(OnlinePayment? Payment, GatewayCredentials? Credentials)> LoadAsync(TenantId tenantId, Guid paymentId, CancellationToken ct) =>
        InTenantAsync(tenantId, async (db, _) =>
        {
            var payment = await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId && p.Id == paymentId, ct);
            var account = await db.PaymentAccounts.AsNoTracking().FirstOrDefaultAsync(a => a.TenantId == tenantId, ct);
            return (payment, account == null ? null : Open(account));
        }, ct);

    private static void EnqueueBillUpdated(IServiceProvider services, OnlinePayment payment, Bill bill) =>
        services.GetRequiredService<IOperationalOutboxWriter>().EnqueueEvent(
            payment.TenantId.Value, payment.BranchId.Value, bill.Id.ToString(), RealtimeEventTypes.BillUpdated,
            new BillUpdatedEventData(payment.DiningSessionId.Value, bill.Status.ToString(), bill.BalanceMinorUnits, bill.UpdatedAtUtc),
            $"bill-updated-{bill.Id}-{bill.ConcurrencyToken}", bill.UpdatedAtUtc);

    private static BillingConflictException Uncertain() => new(
        BillingConflictException.CodeProviderUncertain, "The refund was sent, but the provider has not confirmed it yet. It is being checked automatically; do not repeat it.");
}
