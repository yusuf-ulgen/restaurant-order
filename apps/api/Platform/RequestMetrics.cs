namespace RestaurantOrder.Api.Platform;

public sealed record RequestMinuteDto(DateTimeOffset MinuteUtc, int Requests, int ServerErrors);

/// <summary>
/// Bu API örneğinin son bir saatlik istek ve sunucu hatası sayaçları. Bellektedir: yeniden başlatmada sıfırlanır ve
/// diğer örnekleri kapsamaz.
/// </summary>
public sealed class RequestMetrics(TimeProvider? time = null)
{
    public const int WindowMinutes = 60;

    private readonly TimeProvider _time = time ?? TimeProvider.System;
    private readonly Lock _lock = new();
    private readonly (long Minute, int Requests, int Errors)[] _buckets = new (long, int, int)[WindowMinutes];

    public DateTimeOffset StartedAtUtc { get; } = (time ?? TimeProvider.System).GetUtcNow();

    public void Record(int statusCode)
    {
        var minute = CurrentMinute();
        lock (_lock)
        {
            ref var bucket = ref _buckets[minute % WindowMinutes];
            if (bucket.Minute != minute) bucket = (minute, 0, 0);
            bucket.Requests++;
            if (statusCode >= 500) bucket.Errors++;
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
