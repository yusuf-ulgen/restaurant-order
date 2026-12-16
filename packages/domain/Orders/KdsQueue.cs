using RestaurantOrder.Domain.Branches;

namespace RestaurantOrder.Domain.Orders;

/// <summary>
/// KDS ekran kuyruğu. Kuyruk, görme ve değiştirme yetkisinin sınırıdır.
/// </summary>
public enum KdsQueue
{
    Kitchen = 1,
    Bar = 2
}

public static class KdsQueueRouting
{
    /// <summary>
    /// Yalnızca Bar istasyonları bar kuyruğuna gider. İstasyonu atanmamış kalemler ve "Other" türü
    /// istasyonlar mutfağa yönlendirilir; aksi halde hiçbir ekranda görünmez ve sipariş kaybolurdu.
    /// </summary>
    public static KdsQueue FromStationType(PreparationStationType? stationType) =>
        stationType == PreparationStationType.Bar ? KdsQueue.Bar : KdsQueue.Kitchen;
}
