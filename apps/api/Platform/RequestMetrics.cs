namespace RestaurantOrder.Api.Platform;

public sealed record RequestMinuteDto(DateTimeOffset MinuteUtc, int Requests, int ServerErrors);

/// <summary>Yayın gözlemi ve izleme için son saniyelerin özeti. İstek yoksa oran ve süre sıfırdır.</summary>
public sealed record RequestWindowDto(int WindowSeconds, int Requests, int ServerErrors, double ErrorRate, int P95LatencyMs);

/// <summary>
/// Bu API örneğinin son bir saatlik istek ve sunucu hatası sayaçları. Bellektedir: yeniden başlatmada sıfırlanır ve
/// diğer örnekleri kapsamaz.
/// </summary>
public sealed class RequestMetrics(TimeProvider? time = null)
{
    public const int WindowMinutes = 60;
    public const int MaxWindowSeconds = 600;

    /// <summary>Süre dilimlerinin üst sınırları (ms). Son dilim daha uzun her isteği toplar.</summary>
    private static readonly int[] LatencyBoundsMs = [10, 25, 50, 100, 200, 300, 500, 750, 1000, 2000, 5000, 30000];

    private readonly TimeProvider _time = time ?? TimeProvider.System;
    private readonly Lock _lock = new();
    private readonly (long Minute, int Requests, int Errors)[] _buckets = new (long, int, int)[WindowMinutes];
    private readonly SecondBucket[] _seconds = [.. Enumerable.Range(0, MaxWindowSeconds).Select(_ => new SecondBucket())];

    public DateTimeOffset StartedAtUtc { get; } = (time ?? TimeProvider.System).GetUtcNow();

    public void Record(int statusCode, TimeSpan elapsed = default)
    {
        var second = _time.GetUtcNow().ToUnixTimeSeconds();
        var minute = second / 60;
        lock (_lock)
        {
            ref var bucket = ref _buckets[minute % WindowMinutes];
            if (bucket.Minute != minute) bucket = (minute, 0, 0);
            bucket.Requests++;
            if (statusCode >= 500) bucket.Errors++;

            var live = _seconds[second % MaxWindowSeconds];
            if (live.Second != second) live.Reset(second);
            live.Latencies[LatencySlot(elapsed)]++;
            if (statusCode >= 500) live.Errors++;
        }
    }

    public RequestWindowDto Window(int seconds)
    {
        var window = Math.Clamp(seconds, 1, MaxWindowSeconds);
        var oldest = _time.GetUtcNow().ToUnixTimeSeconds() - window + 1;
        var latencies = new int[LatencyBoundsMs.Length];
        var errors = 0;
        lock (_lock)
        {
            foreach (var bucket in _seconds.Where(b => b.Second >= oldest))
            {
                errors += bucket.Errors;
                for (var i = 0; i < latencies.Length; i++) latencies[i] += bucket.Latencies[i];
            }
        }

        var requests = latencies.Sum();
        if (requests == 0) return new RequestWindowDto(window, 0, 0, 0, 0);

        var target = (int)Math.Ceiling(requests * 0.95);
        var seen = 0;
        var slot = 0;
        while ((seen += latencies[slot]) < target) slot++;
        return new RequestWindowDto(window, requests, errors, (double)errors / requests, LatencyBoundsMs[slot]);
    }

    private static int LatencySlot(TimeSpan elapsed)
    {
        var slot = Array.FindIndex(LatencyBoundsMs, bound => elapsed.TotalMilliseconds <= bound);
        return slot < 0 ? LatencyBoundsMs.Length - 1 : slot;
    }

    private sealed class SecondBucket
    {
        public long Second { get; private set; }
        public int Errors { get; set; }
        public int[] Latencies { get; } = new int[LatencyBoundsMs.Length];

        public void Reset(long second)
        {
            Second = second;
            Errors = 0;
            Array.Clear(Latencies);
        }
    }

    public IReadOnlyList<RequestMinuteDto> Snapshot()
    {
        var now = CurrentMinute();
        lock (_lock)
        {
            return Enumerable.Range(0, WindowMinutes).Select(i =>
            {
                var minute = now - WindowMinutes + 1 + i;
                var bucket = _buckets[minute % WindowMinutes];
                var current = bucket.Minute == minute;
                return new RequestMinuteDto(DateTimeOffset.FromUnixTimeSeconds(minute * 60), current ? bucket.Requests : 0, current ? bucket.Errors : 0);
            }).ToList();
        }
    }

    private long CurrentMinute() => _time.GetUtcNow().ToUnixTimeSeconds() / 60;
}
