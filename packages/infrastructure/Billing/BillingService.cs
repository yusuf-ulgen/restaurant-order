using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.Events;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.FeatureFlags;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Orders;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing;

public sealed partial class BillingService(
    RestaurantOrderDbContext db,
    IPermissionRegistry permissions,
    ISupervisorPinService supervisorPins,
    IRestaurantConfigService config,
    IOperationalOutboxWriter outbox,
    IOnlinePaymentService onlinePayments) : IBillingService
{
    public async Task<BillDto> ApplyDiscountAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, ApplyDiscountRequest request,
        AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        var type = BillingAccess.ParseName<BillDiscountType>(request.Type, nameof(request.Type));
        var authorizedBy = await AuthorizeAsync(
            tenantId, branchId, Permissions.BillingDiscountApply, request.SupervisorUserId, request.SupervisorPin, actor, ct);

        return await ExecuteAsync(tenantId, branchId, sessionId, actor, async (session, orders) =>
        {
            EnsureBillRequested(session);
            var bill = await GetOrOpenBillAsync(session, orders, ct);
            bill.SetDiscount(type, request.Value, request.Reason, authorizedBy.UserId);
            bill.ApplyCalculation(SessionSettlement.Calculate(bill, orders), DateTimeOffset.UtcNow);
            AddAudit(SecurityAuditEventType.BillDiscountChanged, actor, branchId, new
            {
                sessionId = sessionId.Value,
                type = type.ToString(),
                request.Value,
                bill.DiscountMinorUnits,
                bill.DiscountReason,
                authorizedBy = authorizedBy.UserId
            });
            return bill;
        }, ct);
    }

    public async Task<BillDto> RecordPaymentAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, RecordPaymentRequest request, string? idempotencyKey,
        AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        var key = BillingAccess.RequireKey(idempotencyKey);
        var method = BillingAccess.ParseName<PaymentMethod>(request.Method, nameof(request.Method));
        if (method == PaymentMethod.Online) throw new DomainException("Online payments are recorded only after the provider confirms them.");
        TipDestination? tipDestination = request.TipDestination is null
            ? null
            : BillingAccess.ParseName<TipDestination>(request.TipDestination, nameof(request.TipDestination));
        var items = (request.Items ?? []).Select(i => (i.OrderItemId, i.Quantity)).ToList();
        if (items.Select(i => i.OrderItemId).Distinct().Count() != items.Count)
        {
            throw new DomainException("Each item can be listed only once in a payment.");
        }

        var fingerprint = BillingAccess.Fingerprint(new { sessionId = sessionId.Value, request });

        return await ExecuteAsync(tenantId, branchId, sessionId, actor, async (session, orders) =>
        {
            var permission = method == PaymentMethod.Cash ? Permissions.BillingPaymentCash : Permissions.BillingPaymentPosCard;
            var ownership = new ResourceOwnershipContext { AssignedStaffId = session.AssignedWaiterId };
            if (!permissions.IsPermitted(actor, permission, ownership))
            {
                throw new InvalidAuthorizationScopeException($"Missing required permission '{permission}' for this table.");
            }

            var replay = await db.BillPayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId && p.IdempotencyKey == key, ct);
            if (replay != null)
            {
                BillingAccess.EnsureSameRequest(replay.RequestFingerprint, fingerprint);
                return null;
            }

            EnsureBillRequested(session);
            var now = DateTimeOffset.UtcNow;
            var bill = await GetOrOpenBillAsync(session, orders, ct);
            var calculation = SessionSettlement.Calculate(bill, orders);
            bill.ApplyCalculation(calculation, now);

            var flags = await GetFlagsAsync(tenantId, branchId, actor, ct);
            if (!flags.Split && (items.Count > 0 || request.AmountMinorUnits != bill.BalanceMinorUnits))
            {
                throw new BillingConflictException(BillingConflictException.CodeFeatureDisabled, "Bill splitting is disabled for this branch; the full balance must be paid at once.");
            }

            if (!flags.Tips && request.TipMinorUnits > 0)
            {
                throw new BillingConflictException(BillingConflictException.CodeFeatureDisabled, "Tips are disabled for this branch.");
            }

            if (items.Count > 0)
            {
                EnsureItemAmount(calculation, await GetPaidQuantitiesAsync(tenantId, bill.Id, ct), items, request.AmountMinorUnits);
            }

            var payment = BillPayment.Create(
                bill, method, request.AmountMinorUnits, request.TipMinorUnits, tipDestination, session.AssignedWaiterId,
                request.CashTenderedMinorUnits, request.Reference, items,
                new PaymentActor(actor.SubjectId, actor.Role.ToString()), key, fingerprint, now);
            bill.RecordPayment(payment, now);
            db.BillPayments.Add(payment);
            return bill;
        }, ct);
    }

    public async Task<BillDto> RefundPaymentAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, Guid paymentId, RefundPaymentRequest request,
        string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        var key = BillingAccess.RequireKey(idempotencyKey);
        // Yönetici PIN'i parmak izine ve kayıtlara girmez.
        var fingerprint = BillingAccess.Fingerprint(new
        {
            sessionId = sessionId.Value, paymentId, request.AmountMinorUnits, request.TipMinorUnits, request.Reason
        });
        var authorizedBy = await AuthorizeAsync(
            tenantId, branchId, Permissions.BillingRefundAuthorize, request.SupervisorUserId, request.SupervisorPin, actor, ct);
        if (await db.BillPayments.AnyAsync(p => p.TenantId == tenantId && p.BranchId == branchId && p.Id == paymentId && p.IsOnline, ct))
        {
            // Para karttan döner; önce ödeme kuruluşuna gidilir, hesaba ancak onaylanınca yazılır.
            await onlinePayments.RefundAsync(tenantId, sessionId, paymentId, request, actor.SubjectId, authorizedBy, key, fingerprint, ct);
            return await GetBillAsync(tenantId, branchId, sessionId, actor, ct);
        }

        return await ExecuteAsync(tenantId, branchId, sessionId, actor, async (_, _) =>
        {
            var replay = await db.BillRefunds.AsNoTracking().FirstOrDefaultAsync(r => r.TenantId == tenantId && r.IdempotencyKey == key, ct);
            if (replay != null)
            {
                BillingAccess.EnsureSameRequest(replay.RequestFingerprint, fingerprint);
                return null;
            }

            var bill = await SessionSettlement.FindBillAsync(db, tenantId, sessionId, ct);
            var payment = bill == null
                ? null
                : await db.BillPayments.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId && p.BillId == bill.Id && p.Id == paymentId, ct);
            if (bill == null || payment == null)
            {
                throw new ResourceNotFoundException("Payment not found.");
            }

            var now = DateTimeOffset.UtcNow;
            var previous = await db.BillRefunds.AsNoTracking().Where(r => r.TenantId == tenantId && r.PaymentId == paymentId).ToListAsync(ct);
            var refund = BillRefund.Create(
                payment, previous, request.AmountMinorUnits, request.TipMinorUnits, request.Reason,
                actor.SubjectId, authorizedBy, key, fingerprint, now);
            bill.RecordRefund(refund, now);
            db.BillRefunds.Add(refund);
            return bill;
        }, ct);
    }

    /// <summary>
    /// Oturum kilidi altında tek işlemde çalışır. <paramref name="mutate"/> <c>null</c> dönerse istek daha önce
    /// işlenmiştir; yeni kayıt ve olay üretilmeden güncel hesap döner.
    /// </summary>
    private async Task<BillDto> ExecuteAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, AuthenticatedPrincipal actor,
        Func<DiningSession, List<Order>, Task<Bill?>> mutate, CancellationToken ct)
    {
        var localTx = db.Database.CurrentTransaction == null
            ? await db.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct)
            : null;
        try
        {
            await OrderSessionLock.AcquireAsync(db, tenantId, branchId, sessionId, ct);
            var session = await LoadSessionAsync(tenantId, branchId, sessionId, ct);
            var orders = await SessionSettlement.LoadOrdersAsync(db, tenantId, sessionId, ct);

            var bill = await mutate(session, orders);
            if (bill != null)
            {
                outbox.EnqueueEvent(
                    tenantId: tenantId.Value,
                    branchId: branchId.Value,
                    aggregateId: bill.Id.ToString(),
                    eventType: RealtimeEventTypes.BillUpdated,
                    data: new BillUpdatedEventData(sessionId.Value, bill.Status.ToString(), bill.BalanceMinorUnits, bill.UpdatedAtUtc),
                    idempotencyKey: $"bill-updated-{bill.Id}-{bill.ConcurrencyToken}",
                    occurredAtUtc: bill.UpdatedAtUtc);
                try
                {
                    await db.SaveChangesAsync(ct);
                }
                catch (DbUpdateException ex) when (ex.InnerException is Npgsql.PostgresException { SqlState: "23505", ConstraintName: "ix_bill_payments_tenant_idempotency_key" or "ix_bill_refunds_tenant_idempotency_key" })
                {
                    throw new IdempotencyConflictException("The Idempotency-Key is already used by another table's request.");
                }
            }

            var dto = await BuildBillAsync(session, orders, actor, ct);
            if (localTx != null) await localTx.CommitAsync(ct);
            return dto;
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }

    private async Task<DiningSession> LoadSessionAsync(TenantId tenantId, BranchId branchId, DiningSessionId sessionId, CancellationToken ct) =>
        await db.DiningSessions.AsNoTracking()
            .FirstOrDefaultAsync(s => s.TenantId == tenantId && s.BranchId == branchId && s.Id == sessionId, ct)
        ?? throw new ResourceNotFoundException("Dining session not found.");

    private static void EnsureBillRequested(DiningSession session)
    {
        // Hesap istenmeden yeni sipariş eklenebilir; tahsilat ancak sipariş alımı durduktan sonra başlar.
        if (session.Status != DiningSessionStatus.BillRequested)
        {
            throw new BillingConflictException(
                BillingConflictException.CodeBillNotRequested,
                $"The bill must be requested before this operation. Session status: '{session.Status}'.");
        }
    }

    private async Task<Bill> GetOrOpenBillAsync(DiningSession session, List<Order> orders, CancellationToken ct)
    {
        var bill = await SessionSettlement.FindBillAsync(db, session.TenantId, session.Id, ct);
        if (bill != null) return bill;
        if (orders.Count == 0) throw new DomainException("The session has no orders to bill.");

        bill = Bill.Open(session.TenantId, session.BranchId, session.Id, orders[0].Currency, DateTimeOffset.UtcNow);
        db.Bills.Add(bill);
        return bill;
    }

    private static void EnsureItemAmount(
        BillCalculation calculation, Dictionary<Guid, int> paidQuantities, List<(Guid OrderItemId, int Quantity)> items, long amount)
    {
        long expected = 0;
        foreach (var (orderItemId, quantity) in items)
        {
            var line = calculation.Lines.FirstOrDefault(l => l.OrderItemId == orderItemId)
                ?? throw new DomainException("A selected item is not on this bill.");
            var paid = paidQuantities.GetValueOrDefault(orderItemId);
            if (quantity < 1 || paid + quantity > line.Quantity)
            {
                throw new BillingConflictException(BillingConflictException.CodeItemsAlreadyPaid, $"'{line.ItemName}' has only {line.Quantity - paid} unpaid unit(s).");
            }

            expected += Enumerable.Range(paid, quantity).Sum(i => MoneyAllocation.UnitShare(line.PayableMinorUnits, line.Quantity, i));
        }

        if (expected != amount)
        {
            throw new BillingConflictException(BillingConflictException.CodeAmountMismatch, $"The selected items cost {expected}, but the payment amount is {amount}.");
        }
    }

    /// <summary>İndirim ve iade: yetkili rol kendi oturumuyla, diğer personel şube müdürünün PIN onayıyla yapar.</summary>
    private async Task<PaymentActor> AuthorizeAsync(
        TenantId tenantId, BranchId branchId, string permission, Guid? supervisorUserId, string? supervisorPin,
        AuthenticatedPrincipal actor, CancellationToken ct)
    {
        if (permissions.IsPermitted(actor, permission))
        {
            return new PaymentActor(actor.SubjectId, actor.Role.ToString());
        }

        // PIN onayı yalnızca tahsilat yapabilen personelin isteğini yükseltir.
        if (!permissions.IsPermitted(actor, Permissions.BillingBillSplit) || supervisorUserId is null || string.IsNullOrWhiteSpace(supervisorPin))
        {
            throw new InvalidAuthorizationScopeException($"Supervisor authorization is required for '{permission}'.");
        }

        var (userId, role) = await supervisorPins.VerifySupervisorPinAsync(tenantId, branchId, supervisorUserId, supervisorPin, ct);
        return new PaymentActor(userId, role);
    }

    private async Task<(bool Tips, bool Split)> GetFlagsAsync(
        TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        var flags = (await config.GetEffectiveFeatureFlagsAsync(tenantId, branchId, actor, ct)).EvaluatedFlags;
        return (flags[FeatureFlagKey.Tips], flags[FeatureFlagKey.SplitBilling]);
    }

    private void AddAudit(string eventType, AuthenticatedPrincipal actor, BranchId branchId, object details) =>
        db.SecurityAuditEvents.Add(SecurityAuditEvent.Create(
            tenantId: actor.Scope.TenantId!.Value,
            eventType: eventType,
            nowUtc: DateTimeOffset.UtcNow,
            userId: new UserId(actor.SubjectId),
            branchId: branchId,
            detailsJson: JsonSerializer.Serialize(details)));
}
