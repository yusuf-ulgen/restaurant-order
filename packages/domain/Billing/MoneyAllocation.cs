using RestaurantOrder.Domain.Common;

namespace RestaurantOrder.Domain.Billing;

/// <summary>
/// Küçük birim (kuruş) tamsayılarla kayıpsız dağıtım. Her sonuç girdinin toplamını birebir korur.
/// </summary>
public static class MoneyAllocation
{
    /// <summary>
    /// Tutarı N paya böler. Kalan kuruşlar sondan başlayarak kişi başına en fazla bir kuruş dağıtılır:
    /// 10001 / 3 = 3333, 3334, 3334.
    /// </summary>
    public static IReadOnlyList<long> SplitEqually(long total, int parts)
    {
        if (total < 0) throw new DomainException("The amount to split cannot be negative.");
        if (parts < 1) throw new DomainException("The number of shares must be at least one.");

        var share = total / parts;
        var remainder = (int)(total % parts);
        return Enumerable.Range(0, parts).Select(i => share + (i >= parts - remainder ? 1 : 0)).ToArray();
    }

    /// <summary>
    /// Tutarı ağırlıklara orantılı dağıtır; yuvarlama artığı en büyük kalanlı paylara birer kuruş verilir.
    /// </summary>
    public static long[] Proportionally(long total, IReadOnlyList<long> weights)
    {
        if (total < 0 || weights.Any(w => w < 0)) throw new DomainException("Amounts and weights cannot be negative.");

        Int128 weightSum = 0;
        foreach (var weight in weights) weightSum += weight;
        var result = new long[weights.Count];
        if (total == 0) return result;
        if (weightSum == 0) throw new DomainException("A positive amount cannot be allocated to zero weights.");

        var remainders = new Int128[weights.Count];
        long allocated = 0;
        for (var i = 0; i < weights.Count; i++)
        {
            var product = (Int128)total * weights[i];
            result[i] = (long)(product / weightSum);
            remainders[i] = product % weightSum;
            allocated += result[i];
        }

        foreach (var index in Enumerable.Range(0, weights.Count)
                     .OrderByDescending(i => remainders[i]).ThenBy(i => i).Take((int)(total - allocated)))
        {
            result[index]++;
        }

        return result;
    }

    /// <summary>
    /// Satır tutarının <paramref name="index"/> numaralı (sıfırdan) adedine düşen pay. Tüm adetlerin toplamı satıra eşittir.
    /// </summary>
    public static long UnitShare(long lineAmount, int quantity, int index) =>
        (long)((Int128)lineAmount * (index + 1) / quantity - (Int128)lineAmount * index / quantity);
}
