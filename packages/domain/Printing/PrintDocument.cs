using RestaurantOrder.Domain.Orders;

namespace RestaurantOrder.Domain.Printing;

/// <summary>
/// Yazıcıdan bağımsız fiş satırı. <c>Right</c> doluysa sağa yaslanır (ör. tutar); <c>Rule</c> ayraç çizgisidir.
/// </summary>
public sealed record PrintLine(string Text, string? Right = null, bool Bold = false, bool Large = false, bool Center = false, bool Rule = false)
{
    public static readonly PrintLine Separator = new(string.Empty, Rule: true);
}

public sealed record PrintDocument(IReadOnlyList<PrintLine> Lines)
{
    /// <summary>Yeniden basılan fişin asıl fişle karışmaması için başlık ekler.</summary>
    public PrintDocument AsReprint() => new([new PrintLine("*** YENİDEN BASKI ***", Bold: true, Center: true), .. Lines]);

    public static PrintDocument ForStation(
        string branchName, string stationName, string tableNumber, int roundNumber, DateTime localTime, IEnumerable<OrderItem> items, string? waiterName = null)
    {
        List<PrintLine> lines = [.. Header(branchName, stationName, tableNumber, roundNumber, localTime, waiterName)];
        foreach (var item in items) lines.AddRange(Item(item));
        return new PrintDocument(lines);
    }

    public static PrintDocument ForCancellation(
        string branchName, string stationName, string tableNumber, int roundNumber, DateTime localTime, OrderItem item, string? waiterName = null) =>
        new([
            new PrintLine("İPTAL", Bold: true, Large: true, Center: true),
            .. Header(branchName, stationName, tableNumber, roundNumber, localTime, waiterName),
            new PrintLine($"{item.Quantity} x {Name(item)}", Bold: true, Large: true),
            new PrintLine("Bu ürünü hazırlamayın.", Center: true)
        ]);

    public static PrintDocument ForTest(string branchName, string printerName, DateTime localTime) =>
        new([
            new PrintLine("TEST BASKISI", Bold: true, Large: true, Center: true),
            new PrintLine(branchName, Center: true),
            new PrintLine(printerName, Center: true),
            new PrintLine(localTime.ToString("dd.MM.yyyy HH:mm"), Center: true),
            PrintLine.Separator,
            new PrintLine("Türkçe: ğüşıöç ĞÜŞİÖÇ"),
            new PrintLine("Sol", "Sağ")
        ]);

    private static IEnumerable<PrintLine> Header(string branchName, string stationName, string tableNumber, int roundNumber, DateTime localTime, string? waiterName) =>
    [
        new PrintLine(branchName, Center: true),
        new PrintLine(stationName, Bold: true, Center: true),
        new PrintLine($"MASA {tableNumber}", Bold: true, Large: true, Center: true),
        new PrintLine($"Tur {roundNumber}", localTime.ToString("dd.MM.yyyy HH:mm")),
        .. waiterName is null ? [] : new[] { new PrintLine($"Garson: {waiterName}") },
        PrintLine.Separator
    ];

    private static IEnumerable<PrintLine> Item(OrderItem item)
    {
        yield return new PrintLine($"{item.Quantity} x {Name(item)}", Bold: true, Large: true);
        foreach (var modifier in item.Modifiers) yield return new PrintLine($"  + {modifier.ModifierOptionName}");
        if (!string.IsNullOrWhiteSpace(item.CustomerNote)) yield return new PrintLine($"  !! NOT: {item.CustomerNote}", Bold: true);
    }

    private static string Name(OrderItem item) => item.VariantName is null ? item.ItemName : $"{item.ItemName} ({item.VariantName})";
}
