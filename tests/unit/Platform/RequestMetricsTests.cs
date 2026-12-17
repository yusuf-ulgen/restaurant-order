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
}
