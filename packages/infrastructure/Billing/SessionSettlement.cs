using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Billing;

/// <summary>
/// Oturum ve sipariş akışlarının hesabı aynı veritabanı işleminde tutarlı tutması için ortak adımlar.
/// Çağıran oturum kilidini (<c>OrderSessionLock</c>) almış olmalı ve SaveChanges'i kendisi yapmalıdır.
/// </summary>
internal static class SessionSettlement
{
    public static Task<List<Order>> LoadOrdersAsync(
        RestaurantOrderDbContext db, TenantId tenantId, DiningSessionId sessionId, CancellationToken ct) =>
        db.Orders
            .Include(o => o.Items)
            .Where(o => o.TenantId == tenantId && o.DiningSessionId == sessionId)
            .OrderBy(o => o.RoundNumber)
            .ToListAsync(ct);

    public static Task<Bill?> FindBillAsync(
        RestaurantOrderDbContext db, TenantId tenantId, DiningSessionId sessionId, CancellationToken ct) =>
        db.Bills.FirstOrDefaultAsync(b => b.TenantId == tenantId && b.DiningSessionId == sessionId, ct);

    public static int CountUnservedItems(IEnumerable<Order> orders) =>
        orders.SelectMany(o => o.Items).Count(i => i.Status is not (OrderItemStatus.Served or OrderItemStatus.Cancelled));

    public static BillCalculation Calculate(Bill? bill, IReadOnlyCollection<Order> orders)
    {
        if (orders.Select(o => o.Currency.Code).Distinct().Count() > 1)
        {
            throw new BillingConflictException(BillingConflictException.CodeMixedCurrency, "The session contains orders in different currencies.");
        }

        return BillCalculator.Calculate(orders, bill?.DiscountType ?? BillDiscountType.None, bill?.DiscountValue ?? 0);
    }

    /// <summary>Açılmış bir hesap varsa kalem iptalini toplamlara yansıtır; ödenmiş tutarın altına düşüren iptali reddeder.</summary>
    public static async Task RecalculateAfterCancellationAsync(
        RestaurantOrderDbContext db, TenantId tenantId, DiningSessionId sessionId, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var bill = await FindBillAsync(db, tenantId, sessionId, ct);
        if (bill == null) return;
        bill.ApplyCalculation(Calculate(bill, await LoadOrdersAsync(db, tenantId, sessionId, ct)), nowUtc);
    }

    /// <summary>
    /// Kapanış koşulları: servis edilmemiş kalem ve borç kalmamalıdır. Hesabı kesinleştirir ve oturumun açık
    /// servis çağrılarını tamamlar. Hiç sipariş verilmemiş oturum için hesap oluşturulmaz.
    /// </summary>
    public static async Task SettleOnCloseAsync(
        RestaurantOrderDbContext db, TenantId tenantId, BranchId branchId, DiningSessionId sessionId, DateTimeOffset nowUtc, CancellationToken ct)
    {
        var orders = await LoadOrdersAsync(db, tenantId, sessionId, ct);
        var unserved = CountUnservedItems(orders);
        if (unserved > 0)
        {
            throw new BillingConflictException(
                BillingConflictException.CodeUnservedItems,
                $"The session has {unserved} item(s) that are neither served nor cancelled.");
        }

        if (orders.Count > 0)
        {
            var bill = await FindBillAsync(db, tenantId, sessionId, ct);
            if (bill == null)
            {
                bill = Bill.Open(tenantId, branchId, sessionId, orders[0].Currency, nowUtc);
                db.Bills.Add(bill);
            }

            bill.ApplyCalculation(Calculate(bill, orders), nowUtc);
            bill.FinalizeOnClose(nowUtc);
        }

        var openCalls = await db.ServiceRequests
            .Where(r => r.TenantId == tenantId && r.DiningSessionId == sessionId &&
                        (r.Status == ServiceRequestStatus.Open || r.Status == ServiceRequestStatus.Acknowledged))
            .ToListAsync(ct);
        foreach (var call in openCalls)
        {
            call.Complete();
        }
    }
}
