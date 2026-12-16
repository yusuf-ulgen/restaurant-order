using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Orders.Pricing;

namespace RestaurantOrder.Domain.Billing;

public enum BillDiscountType
{
    None = 0,

    /// <summary>Değer baz puandır (1000 = %10).</summary>
    Percent = 1,

    /// <summary>Değer küçük birim tutardır; hesap tutarını aşan kısmı uygulanmaz.</summary>
    Amount = 2
}

/// <summary>İndirim sonrası hesap satırı. Net + vergi + servis = ödenecek tutar.</summary>
public sealed record BillLine(
    Guid OrderItemId,
    string ItemName,
    string? VariantName,
    int Quantity,
    int TaxRateBasisPoints,
    long GrossMinorUnits,
    long NetMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long PayableMinorUnits);

public sealed record BillTaxLine(int TaxRateBasisPoints, long NetMinorUnits, long TaxMinorUnits);

public sealed record BillCalculation(
    long GrossMinorUnits,
    long DiscountMinorUnits,
    long NetMinorUnits,
    long TaxMinorUnits,
    long ServiceChargeMinorUnits,
    long TotalMinorUnits,
    IReadOnlyList<BillLine> Lines,
    IReadOnlyList<BillTaxLine> TaxBreakdown);

/// <summary>
/// Hesabı siparişlerin iptal edilmemiş kalemlerinden hesaplar.
/// </summary>
/// <remarks>
/// <c>Order.TotalMinorUnits</c> gönderim anının anlık görüntüsüdür ve iptal edilen kalemi içermeye devam eder;
/// bu yüzden doğrudan tahsil edilemez. Hiç iptal ve indirim yoksa sonuç, sipariş toplamlarına birebir eşittir.
/// </remarks>
public static class BillCalculator
{
    public static BillCalculation Calculate(
        IEnumerable<Order> orders,
        BillDiscountType discountType = BillDiscountType.None,
        long discountValue = 0)
    {
        var items = new List<(OrderItem Item, long Net, long Tax, long Service)>();
        foreach (var order in orders.OrderBy(o => o.RoundNumber))
        {
            items.AddRange(PriceActiveItems(order));
        }

        var grossPerItem = items.Select(i => i.Net + i.Tax + i.Service).ToArray();
        var gross = grossPerItem.Sum();
        var discount = CalculateDiscount(gross, discountType, discountValue);
        var discountPerItem = MoneyAllocation.Proportionally(discount, grossPerItem);

        var lines = items.Select((entry, index) =>
        {
            // İndirim satırın matrahını, vergisini ve servis payını aynı oranda azaltır.
            var payable = grossPerItem[index] - discountPerItem[index];
            var parts = MoneyAllocation.Proportionally(payable, [entry.Net, entry.Tax, entry.Service]);
            return new BillLine(
                entry.Item.Id.Value, entry.Item.ItemName, entry.Item.VariantName, entry.Item.Quantity,
                entry.Item.TaxRateBasisPoints, grossPerItem[index], parts[0], parts[1], parts[2], payable);
        }).ToList();

        var taxes = lines.GroupBy(l => l.TaxRateBasisPoints).OrderBy(g => g.Key)
            .Select(g => new BillTaxLine(g.Key, g.Sum(l => l.NetMinorUnits), g.Sum(l => l.TaxMinorUnits)))
            .ToList();

        return new BillCalculation(
            gross,
            discount,
            lines.Sum(l => l.NetMinorUnits),
            lines.Sum(l => l.TaxMinorUnits),
            lines.Sum(l => l.ServiceChargeMinorUnits),
            gross - discount,
            lines,
            taxes);
    }

    private static long CalculateDiscount(long gross, BillDiscountType type, long value) => type switch
    {
        BillDiscountType.None => 0,
        BillDiscountType.Percent when value is >= 0 and <= OrderPricingCalculator.BasisPointsDivisor =>
            OrderPricingCalculator.RoundHalfUp(checked(gross * value), OrderPricingCalculator.BasisPointsDivisor),
        BillDiscountType.Amount when value >= 0 => Math.Min(value, gross),
        _ => throw new DomainException("The discount value is out of range.")
    };

    private static IEnumerable<(OrderItem, long, long, long)> PriceActiveItems(Order order)
    {
        // Vergi dahil/hariç politikası siparişte ayrı saklanmaz, donmuş toplamlardan çıkarılır: yalnızca vergi
        // dahil fiyatlarda satır toplamları net + vergiye eşittir. Şube ayarı sonradan değişse de hesap değişmez.
        var listTotal = order.Items.Sum(i => i.LineTotalMinorUnits);
        var pricesIncludeTax = listTotal == order.SubtotalMinorUnits + order.TaxMinorUnits;

        var priced = order.Items.Select(i =>
        {
            var (_, net, tax) = OrderPricingCalculator.CalculateLineItemFinancials(
                i.UnitPriceMinorUnits, i.ModifierTotalMinorUnits, i.Quantity, i.TaxRateBasisPoints, pricesIncludeTax);
            return (Item: i, Net: net, Tax: tax);
        }).ToList();

        var active = priced.Where(p => p.Item.Status != OrderItemStatus.Cancelled).ToList();
        var orderGross = priced.Sum(p => p.Net + p.Tax);
        var activeGross = active.Sum(p => p.Net + p.Tax);

        // Servis ücreti iptal edilen kalemlerin payı kadar azalır.
        var service = orderGross == 0
            ? 0
            : OrderPricingCalculator.RoundHalfUp(checked(order.ServiceChargeMinorUnits * activeGross), orderGross);
        var serviceShares = MoneyAllocation.Proportionally(service, active.Select(p => p.Net + p.Tax).ToArray());

        return active.Select((p, index) => (p.Item, p.Net, p.Tax, serviceShares[index]));
    }
}
