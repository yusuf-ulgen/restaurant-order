namespace RestaurantOrder.Application.Kds;

/// <summary>Fişlerin istenen görünümü.</summary>
public enum KdsBoardView
{
    /// <summary>Hazırlanacak ve hazırlanan fişler, en eski önce.</summary>
    Active = 1,

    /// <summary>Son hazırlanan fişler (geri çağırma penceresi), en yeni önce.</summary>
    Completed = 2
}

public sealed record KdsTicketModifierDto(string GroupName, string OptionName);

/// <summary>Hazırlık kalemi. Fiyat bilgisi bilerek taşınmaz.</summary>
public sealed record KdsTicketItemDto(
    Guid Id,
    Guid MenuItemId,
    string ItemName,
    string? VariantName,
    int Quantity,
    string? CustomerNote,
    string Status,
    IReadOnlyList<KdsTicketModifierDto> Modifiers);

public sealed record KdsTicketDto(
    Guid Id,
    Guid OrderId,
    Guid TableId,
    string TableNumber,
    int RoundNumber,
    string OrderSource,
    string Queue,
    Guid? StationId,
    string? StationName,
    string Status,
    int RecallCount,
    Guid ConcurrencyToken,
    DateTimeOffset CreatedAtUtc,
    DateTimeOffset? AcknowledgedAtUtc,
    DateTimeOffset? ReadyAtUtc,
    DateTimeOffset? LastRecalledAtUtc,
    IReadOnlyList<KdsTicketItemDto> Items,
    string? WaiterName = null);

/// <summary>
/// Kuyruk görünümü. <c>TotalCount</c> dönen fiş sayısından büyükse liste kısaltılmıştır.
/// <c>ServerTimeUtc</c>, istemci saati yanlışken zamanlayıcıların sapmaması içindir.
/// </summary>
public sealed record KdsBoardDto(
    string Queue,
    DateTimeOffset ServerTimeUtc,
    int TotalCount,
    IReadOnlyList<KdsTicketDto> Tickets);

/// <summary>
/// Hızlı 86 listesindeki ürün. <c>ConcurrencyToken</c>, katalog quick-86/restock uçlarının beklediği
/// geçerli belirteçtir (varsa bulunabilirlik kaydının, yoksa ürünün).
/// </summary>
public sealed record KdsStockItemDto(
    Guid MenuId,
    Guid MenuItemId,
    string ItemName,
    string CategoryName,
    bool IsAvailable,
    Guid ConcurrencyToken);

public sealed record KdsTicketActionRequest(Guid? ItemId = null, Guid? ConcurrencyToken = null);
