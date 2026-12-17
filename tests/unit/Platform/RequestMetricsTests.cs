using RestaurantOrder.Api.Platform;
using Xunit;

namespace RestaurantOrder.UnitTests.Platform;

public class RequestMetricsTests
{
    private sealed class FakeTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 12, 17, 10, 0, 30, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public void Snapshot_CountsServerErrorsPerMinute_AndForgetsAnHourLater()
    {
        var time = new FakeTime();
        var metrics = new RequestMetrics(time);
        metrics.Record(200);
        metrics.Record(404);
        metrics.Record(500);
        time.Now = time.Now.AddMinutes(1);
        metrics.Record(503);

        var snapshot = metrics.Snapshot();
        Assert.Equal(RequestMetrics.WindowMinutes, snapshot.Count);
        Assert.Equal(new RequestMinuteDto(new DateTimeOffset(2026, 12, 17, 10, 0, 0, TimeSpan.Zero), 3, 1), snapshot[^2]);
        Assert.Equal((1, 1), (snapshot[^1].Requests, snapshot[^1].ServerErrors));

        time.Now = time.Now.AddMinutes(59);
        Assert.Equal((1, 1), (metrics.Snapshot().Sum(m => m.Requests), metrics.Snapshot().Sum(m => m.ServerErrors)));
        metrics.Record(200);
        Assert.Equal((2, 1), (metrics.Snapshot().Sum(m => m.Requests), metrics.Snapshot().Sum(m => m.ServerErrors)));
        time.Now = time.Now.AddHours(2);
        Assert.Equal(0, metrics.Snapshot().Sum(m => m.Requests));
    }

    [Fact]
    public void Window_ReportsErrorRateAndLatencyOfTheLastSecondsOnly()
    {
        var time = new FakeTime();
        var metrics = new RequestMetrics(time);
        Assert.Equal(new RequestWindowDto(60, 0, 0, 0, 0), metrics.Window(60));

        metrics.Record(500, TimeSpan.FromSeconds(40));
        time.Now = time.Now.AddSeconds(30);
        for (var i = 0; i < 19; i++) metrics.Record(200, TimeSpan.FromMilliseconds(20));
        metrics.Record(503, TimeSpan.FromMilliseconds(400));

        Assert.Equal(new RequestWindowDto(10, 20, 1, 0.05, 25), metrics.Window(10));
        Assert.Equal((21, 2, 500), (metrics.Window(60).Requests, metrics.Window(60).ServerErrors, metrics.Window(60).P95LatencyMs));
        Assert.Equal((1, RequestMetrics.MaxWindowSeconds), (metrics.Window(0).WindowSeconds, metrics.Window(9999).WindowSeconds));

        time.Now = time.Now.AddSeconds(RequestMetrics.MaxWindowSeconds);
        metrics.Record(200);
        Assert.Equal((1, 0), (metrics.Window(RequestMetrics.MaxWindowSeconds).Requests, metrics.Window(RequestMetrics.MaxWindowSeconds).ServerErrors));
    }
}
