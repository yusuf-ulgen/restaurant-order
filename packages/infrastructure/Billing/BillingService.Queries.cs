using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Billing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Billing;

public sealed partial class BillingService
{
    public async Task<BillDto> GetBillAsync(
        TenantId tenantId, BranchId branchId, DiningSessionId sessionId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        if (!permissions.IsPermitted(actor, Permissions.FloorStatusView))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission to view the bill.");
        }

        var session = await LoadSessionAsync(tenantId, branchId, sessionId, ct);
        var orders = await SessionSettlement.LoadOrdersAsync(db, tenantId, sessionId, ct);
        return await BuildBillAsync(session, orders, actor, ct);
    }

    public async Task<CustomerBillDto> GetCustomerBillAsync(AuthenticatedPrincipal customer, CancellationToken ct = default)
    {
        if (customer.Role != AuthRole.Customer ||
            customer.Scope.TenantId is not { } tenantId || customer.Scope.BranchId is not { } branchId || customer.TableSessionId is not { } rawSessionId)
        {
            throw new InvalidAuthorizationScopeException("An active customer session is required.");
        }

        var sessionId = new DiningSessionId(rawSessionId);
        var session = await LoadSessionAsync(tenantId, branchId, sessionId, ct);
        if (session.Status == DiningSessionStatus.Closed)
        {
            throw new InvalidAuthorizationScopeException("The dining session is closed.");
        }

        var orders = await SessionSettlement.LoadOrdersAsync(db, tenantId, sessionId, ct);
        var (bill, calculation) = await CurrentStateAsync(session, orders, ct);
        var paid = Paid(bill);
        return new CustomerBillDto(
            (bill?.Status ?? BillStatus.Open).ToString(),
            await CurrencyAsync(session, orders, ct),
            calculation.GrossMinorUnits,
            calculation.DiscountMinorUnits,
            calculation.NetMinorUnits,
            calculation.TaxMinorUnits,
            calculation.ServiceChargeMinorUnits,
            calculation.TotalMinorUnits,
            paid,
            calculation.TotalMinorUnits - paid,
            calculation.Lines.Select(l => new CustomerBillLineDto(l.ItemName, l.VariantName, l.Quantity, l.PayableMinorUnits)).ToList());
    }

    private async Task<(Bill? Bill, BillCalculation Calculation)> CurrentStateAsync(
        DiningSession session, List<Order> orders, CancellationToken ct)
    {
        var bill = await SessionSettlement.FindBillAsync(db, session.TenantId, session.Id, ct);
        return (bill, SessionSettlement.Calculate(bill, orders));
    }

    private static long Paid(Bill? bill) => bill == null ? 0 : bill.CollectedMinorUnits - bill.RefundedMinorUnits;

    private async Task<string> CurrencyAsync(DiningSession session, List<Order> orders, CancellationToken ct) =>
        orders.Count > 0
            ? orders[0].Currency.Code
            : (await db.Branches.AsNoTracking().FirstAsync(b => b.TenantId == session.TenantId && b.Id == session.BranchId, ct)).Currency.Code;

    private async Task<BillDto> BuildBillAsync(DiningSession session, List<Order> orders, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        var (bill, calculation) = await CurrentStateAsync(session, orders, ct);
        var billId = bill?.Id ?? Guid.Empty;
        var payments = await db.BillPayments.AsNoTracking().Include(p => p.Items)
            .Where(p => p.TenantId == session.TenantId && p.BillId == billId)
            .OrderBy(p => p.CreatedAtUtc).ThenBy(p => p.Id)
            .ToListAsync(ct);
        var refunds = await db.BillRefunds.AsNoTracking()
            .Where(r => r.TenantId == session.TenantId && r.BillId == billId)
            .ToListAsync(ct);
        var paidQuantities = CountPaidQuantities(payments, refunds);
        var table = await db.RestaurantTables.AsNoTracking()
            .FirstAsync(t => t.TenantId == session.TenantId && t.BranchId == session.BranchId && t.Id == session.TableId, ct);
        var flags = await GetFlagsAsync(session.TenantId, session.BranchId, actor, ct);

        return new BillDto(
            session.Id.Value,
            table.TableNumber,
            session.Status.ToString(),
            session.AssignedWaiterId,
            (bill?.Status ?? BillStatus.Open).ToString(),
            await CurrencyAsync(session, orders, ct),
            calculation.GrossMinorUnits,
            bill is { DiscountType: not BillDiscountType.None }
                ? new BillDiscountDto(bill.DiscountType.ToString(), bill.DiscountValue, bill.DiscountReason!)
                : null,
            calculation.DiscountMinorUnits,
            calculation.NetMinorUnits,
            calculation.TaxMinorUnits,
            calculation.ServiceChargeMinorUnits,
            calculation.TotalMinorUnits,
            Paid(bill),
            bill is { IsFinalized: true } ? 0 : calculation.TotalMinorUnits - Paid(bill),
            calculation.TaxBreakdown,
            calculation.Lines.Select(l =>
            {
                var paid = Math.Min(paidQuantities.GetValueOrDefault(l.OrderItemId), l.Quantity);
                return new BillLineDto(
                    l.OrderItemId, l.ItemName, l.VariantName, l.Quantity, paid, l.PayableMinorUnits,
                    Enumerable.Range(paid, l.Quantity - paid).Select(i => MoneyAllocation.UnitShare(l.PayableMinorUnits, l.Quantity, i)).ToList());
            }).ToList(),
            payments.Select(p =>
            {
                var own = refunds.Where(r => r.PaymentId == p.Id).ToList();
                return new BillPaymentDto(
                    p.Id, p.Method.ToString(), p.AmountMinorUnits, p.TipMinorUnits, p.TipDestination?.ToString(),
                    own.Sum(r => r.AmountMinorUnits), own.Sum(r => r.TipMinorUnits), p.CashTenderedMinorUnits, p.ChangeMinorUnits,
                    p.Reference, p.CreatedAtUtc, p.Items.Select(i => new BillPaymentItemDto(i.OrderItemId, i.Quantity)).ToList());
            }).ToList(),
            SessionSettlement.CountUnservedItems(orders),
            flags.Tips,
            flags.Split);
    }

    private async Task<Dictionary<Guid, int>> GetPaidQuantitiesAsync(TenantId tenantId, Guid billId, CancellationToken ct)
    {
        var payments = await db.BillPayments.AsNoTracking().Include(p => p.Items)
            .Where(p => p.TenantId == tenantId && p.BillId == billId).ToListAsync(ct);
        var refunds = await db.BillRefunds.AsNoTracking()
            .Where(r => r.TenantId == tenantId && r.BillId == billId).ToListAsync(ct);
        return CountPaidQuantities(payments, refunds);
    }

    /// <summary>Tamamı iade edilen ödemenin ürünleri yeniden ödenebilir; kısmi iade ürün seçimini değiştirmez.</summary>
    private static Dictionary<Guid, int> CountPaidQuantities(List<BillPayment> payments, List<BillRefund> refunds) =>
        payments
            .Where(p => refunds.Where(r => r.PaymentId == p.Id).Sum(r => r.AmountMinorUnits) < p.AmountMinorUnits)
            .SelectMany(p => p.Items)
            .GroupBy(i => i.OrderItemId)
            .ToDictionary(g => g.Key, g => g.Sum(i => i.Quantity));
}
