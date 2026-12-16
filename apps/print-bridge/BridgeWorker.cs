using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace RestaurantOrder.PrintBridge;

public sealed record ClaimedJob(Guid JobId, Guid LeaseId, Guid PrinterId, string Host, int Port, byte[] Payload, int LeaseSeconds);

/// <summary>Sunucudan iş alır, yazıcıya gönderir ve sonucu bildirir. Yerelde hiçbir iş saklamaz; kuyruk sunucudadır.</summary>
public sealed class BridgeWorker(HttpClient http, PrinterClient printer, ILogger<BridgeWorker> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan MaxBackoff = TimeSpan.FromSeconds(30);

    public static HttpClient CreateHttpClient(BridgeOptions options, HttpMessageHandler? handler = null)
    {
        var client = new HttpClient(handler ?? new SocketsHttpHandler { AllowAutoRedirect = false }) { BaseAddress = options.ApiUrl, Timeout = TimeSpan.FromSeconds(15) };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("PrintBridge", options.Token);
        return client;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("Yazdırma köprüsü başladı: {ApiUrl}", http.BaseAddress);
        var failures = 0;
        while (!stoppingToken.IsCancellationRequested)
        {
            var delay = PollInterval;
            try
            {
                // Kuyrukta iş kaldığı sürece beklemeden devam edilir.
                if (await RunOnceAsync(stoppingToken) > 0) delay = TimeSpan.Zero;
                if (failures > 0) logger.LogInformation("Sunucu bağlantısı yeniden kuruldu.");
                failures = 0;
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                failures++;
                delay = TimeSpan.FromSeconds(Math.Min(MaxBackoff.TotalSeconds, Math.Pow(2, Math.Min(failures, 6))));
                if (ex is HttpRequestException { StatusCode: HttpStatusCode.Unauthorized }) logger.LogError("Köprü anahtarı geçersiz veya iptal edilmiş. Yönetim panelinden yeni köprü ekleyin.");
                else logger.LogWarning("Sunucuya ulaşılamadı ({Reason}); {Delay} sn sonra denenecek.", ex.Message, delay.TotalSeconds);
            }

            try
            {
                await Task.Delay(delay, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }

    /// <summary>Bir tur iş alıp sonuçlandırır. Yazıcılar paralel, aynı yazıcının işleri sırayla işlenir.</summary>
    public async Task<int> RunOnceAsync(CancellationToken ct)
    {
        var claimedAt = Stopwatch.GetTimestamp();
        using var response = await http.PostAsync("/api/v1/print-bridge/claim", null, ct);
        response.EnsureSuccessStatusCode();
        var jobs = await response.Content.ReadFromJsonAsync<List<ClaimedJob>>(ct) ?? [];
        await Task.WhenAll(jobs.GroupBy(j => j.PrinterId).Select(async group =>
        {
            foreach (var job in group)
            {
                // Kira dolmak üzereyse basılmaz: sunucu işi belirsiz sayarken fişin çıkması önlenir.
                var isLeaseSafe = Stopwatch.GetElapsedTime(claimedAt) < TimeSpan.FromSeconds(job.LeaseSeconds * 0.6);
                var result = isLeaseSafe ? await printer.PrintAsync(job.Host, job.Port, job.Payload, ct) : new PrintResult(PrintOutcome.NotSent, "LEASE_EXPIRING");
                await ReportAsync(job, result, ct);
            }
        }));
        return jobs.Count;
    }

    private async Task ReportAsync(ClaimedJob job, PrintResult result, CancellationToken ct)
    {
        if (result.Outcome == PrintOutcome.Succeeded) logger.LogInformation("Basıldı: {JobId}", job.JobId);
        else logger.LogWarning("Basılamadı: {JobId} {Host}:{Port} {Outcome} {Error}", job.JobId, job.Host, job.Port, result.Outcome, result.Error);

        // Bildirim kaybolursa sunucu işi belirsiz sayar; bu yüzden birkaç kez denenir. Tekrar bildirim zararsızdır.
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                using var response = await http.PostAsJsonAsync(
                    $"/api/v1/print-bridge/jobs/{job.JobId}/result", new { job.LeaseId, Outcome = result.Outcome.ToString(), result.Error }, ct);
                if ((int)response.StatusCode < 500)
                {
                    if (!response.IsSuccessStatusCode) logger.LogWarning("Sonuç kabul edilmedi: {JobId} {StatusCode}", job.JobId, (int)response.StatusCode);
                    return;
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger.LogWarning("Sonuç bildirilemedi: {JobId} {Reason}", job.JobId, ex.Message);
            }

            if (attempt == 4) return;
            await Task.Delay(TimeSpan.FromSeconds(attempt), ct);
        }
    }
}
