using RestaurantOrder.Application.Billing;
using RestaurantOrder.Domain.Printing;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>Müşteriye verilen hesap dökümü. Mali belge değildir; bu bilgi fişin üzerinde yazar.</summary>
internal static class BillPrintDocument
{
    public static PrintDocument Build(string branchName, DateTime localTime, BillDto bill)
    {
        string Money(long value) => EscPosRenderer.Money(value, bill.Currency);
        List<PrintLine> lines =
        [
            new(branchName, Bold: true, Large: true, Center: true),
            new("HESAP DÖKÜMÜ", Bold: true, Center: true),
            new($"Masa {bill.TableNumber}", localTime.ToString("dd.MM.yyyy HH:mm")),
            PrintLine.Separator,
            .. bill.Lines.Select(l => new PrintLine($"{l.Quantity} x {l.ItemName}{(l.VariantName is null ? "" : $" ({l.VariantName})")}", Money(l.PayableMinorUnits))),
            PrintLine.Separator
        ];
        if (bill.DiscountMinorUnits > 0) lines.Add(new PrintLine("İndirim (tutarlara yansıtıldı)", Money(bill.DiscountMinorUnits)));
        lines.Add(new PrintLine("Vergisiz tutar", Money(bill.NetMinorUnits)));
        lines.AddRange(bill.TaxBreakdown.Where(t => t.TaxMinorUnits > 0)
            .Select(t => new PrintLine($"KDV %{(t.TaxRateBasisPoints / 100m).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture)}", Money(t.TaxMinorUnits))));
        if (bill.ServiceChargeMinorUnits > 0) lines.Add(new PrintLine("Servis ücreti", Money(bill.ServiceChargeMinorUnits)));
        lines.Add(new PrintLine("TOPLAM", Money(bill.TotalMinorUnits), Bold: true, Large: true));
        if (bill.PaidMinorUnits > 0)
        {
            lines.Add(new PrintLine("Ödenen", Money(bill.PaidMinorUnits)));
            lines.Add(new PrintLine("Kalan", Money(bill.BalanceMinorUnits), Bold: true));
        }

        lines.Add(PrintLine.Separator);
        lines.Add(new PrintLine("Bilgi amaçlıdır, mali değeri yoktur.", Center: true));
        lines.Add(new PrintLine("Teşekkür ederiz", Center: true));
        return new PrintDocument(lines);
    }
}
