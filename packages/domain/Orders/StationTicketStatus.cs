namespace RestaurantOrder.Domain.Orders;

/// <summary>
/// KDS fişinin, kendi kalemlerinin durumundan türetilen yaşam döngüsü durumu.
/// </summary>
public enum StationTicketStatus
{
    /// <summary>İstasyon henüz teslim almadı; kalemler Submitted.</summary>
    Queued = 1,

    /// <summary>İstasyon kabul etti; en az bir kalem hazırlıkta.</summary>
    Acknowledged = 2,

    /// <summary>İptal edilmemiş tüm kalemler hazır; garson servisi bekleniyor.</summary>
    Ready = 3,

    /// <summary>İptal edilmemiş tüm kalemler servis edildi.</summary>
    Completed = 4,

    /// <summary>Fişteki tüm kalemler iptal edildi.</summary>
    Cancelled = 5
}
