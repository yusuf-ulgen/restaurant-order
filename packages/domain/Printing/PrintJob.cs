using RestaurantOrder.Domain.Common;

namespace RestaurantOrder.Domain.Printing;

public enum PrintJobKind
{
    StationTicket = 1,
    Cancellation = 2,
    Bill = 3,
    Test = 4
}

public enum PrintJobStatus
{
    Pending = 1,

    /// <summary>Köprü işi aldı; sonucu bekleniyor.</summary>
    Sending = 2,
    Retrying = 3,

    /// <summary>Veri yazıcıya eksiksiz iletildi.</summary>
    Succeeded = 4,
    Failed = 5,

    /// <summary>Fiş basılmış olabilir de olmayabilir de. Kendiliğinden yeniden basılmaz; personel karar verir.</summary>
    Uncertain = 6
}

public enum PrintOutcome
{
    Succeeded = 1,

    /// <summary>Yazıcıya hiçbir veri gitmedi; yeniden denemek güvenlidir.</summary>
    NotSent = 2,

    /// <summary>Aktarım yarıda kesildi.</summary>
    Uncertain = 3
}

/// <summary>
/// Kalıcı yazdırma işi. İçerik oluşturulurken donar; biçimlendirme, gönderileceği yazıcıya göre teslim anında yapılır.
/// </summary>
public sealed class PrintJob
{
    public const int MaxAttempts = 3;
    public const int MaxTitleLength = 160;
    public const int MaxErrorLength = 200;
    public const int MaxIdempotencyKeyLength = 160;

    /// <summary>Köprü bir işi bu süre içinde sonuçlandırmalıdır; aşılırsa sonuç belirsiz sayılır.</summary>
    public static readonly TimeSpan LeaseDuration = TimeSpan.FromSeconds(60);

    /// <summary>Uzun kesintiden sonra eski fişler toplu basılmaz; personele sorun olarak gösterilir.</summary>
    public static readonly TimeSpan MaxAge = TimeSpan.FromMinutes(30);

    private static readonly TimeSpan[] Backoff = [TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(20)];

    public Guid Id { get; private set; }
    public Tenants.TenantId TenantId { get; private set; }
    public Branches.BranchId BranchId { get; private set; }
    public Guid PrinterId { get; private set; }
    public PrintJobKind Kind { get; private set; }

    /// <summary>Fişin kaynağı: istasyon fişi, sipariş kalemi, oturum veya yazıcı.</summary>
    public Guid SourceId { get; private set; }
    public string Title { get; private set; } = null!;
    public PrintDocument Document { get; private set; } = null!;
    public PrintJobStatus Status { get; private set; }
    public int AttemptCount { get; private set; }
    public DateTimeOffset NextAttemptAtUtc { get; private set; }
    public Guid? LeaseId { get; private set; }
    public DateTimeOffset? LeaseExpiresAtUtc { get; private set; }
    public string? LastError { get; private set; }
    public Guid? FailedOverFromPrinterId { get; private set; }
    public Guid? ReprintOfJobId { get; private set; }
    public Guid? RequestedByUserId { get; private set; }
    public string IdempotencyKey { get; private set; } = null!;
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public DateTimeOffset? CompletedAtUtc { get; private set; }

    /// <summary>Personelin sorunu gördüğü (yeniden bastığı veya kapattığı) an.</summary>
    public DateTimeOffset? ResolvedAtUtc { get; private set; }

    public bool NeedsAttention => Status is PrintJobStatus.Failed or PrintJobStatus.Uncertain && ResolvedAtUtc is null;

    private PrintJob()
    {
    }

    public static PrintJob Create(
        Printer printer, PrintJobKind kind, Guid sourceId, string title, PrintDocument document, string idempotencyKey, DateTimeOffset nowUtc,
        Guid? requestedByUserId = null, Guid? reprintOfJobId = null)
    {
        if (idempotencyKey.Length is 0 or > MaxIdempotencyKeyLength) throw new DomainException("The print job key is missing or too long.");
        return new PrintJob
        {
            Id = Guid.NewGuid(),
            TenantId = printer.TenantId,
            BranchId = printer.BranchId,
            PrinterId = printer.Id,
            Kind = kind,
            SourceId = sourceId,
            Title = title.Length > MaxTitleLength ? title[..MaxTitleLength] : title,
            Document = document,
            Status = PrintJobStatus.Pending,
            NextAttemptAtUtc = nowUtc,
            IdempotencyKey = idempotencyKey,
            CreatedAtUtc = nowUtc,
            RequestedByUserId = requestedByUserId,
            ReprintOfJobId = reprintOfJobId
        };
    }

    /// <summary>İşi köprüye kiralar.</summary>
    public void Claim(DateTimeOffset nowUtc)
    {
        if (Status is not (PrintJobStatus.Pending or PrintJobStatus.Retrying)) throw new DomainException($"A print job in status '{Status}' cannot be claimed.");
        Status = PrintJobStatus.Sending;
        AttemptCount++;
        LeaseId = Guid.NewGuid();
        LeaseExpiresAtUtc = nowUtc + LeaseDuration;
    }

    /// <summary>
    /// Süresi dolan kirayı veya bekleyişi kapatır. Kira dolduysa köprünün fişi basıp basmadığı bilinemez (R07).
    /// </summary>
    /// <returns>İş personelin ilgisini gerektirir hale geldiyse <c>true</c>.</returns>
    public bool ExpireIfOverdue(DateTimeOffset nowUtc)
    {
        if (Status == PrintJobStatus.Sending && LeaseExpiresAtUtc <= nowUtc)
        {
            Finish(PrintJobStatus.Uncertain, "BRIDGE_TIMEOUT", nowUtc);
            return true;
        }

        if (Status is PrintJobStatus.Pending or PrintJobStatus.Retrying && CreatedAtUtc + MaxAge <= nowUtc)
        {
            Finish(PrintJobStatus.Failed, "EXPIRED", nowUtc);
            return true;
        }

        return false;
    }

    /// <summary>
    /// Köprünün bildirdiği sonucu işler. Aynı kiranın tekrarlanan bildirimi etkisizdir; kira dolduktan sonra gelen
    /// kesin sonuç, belirsiz işi düzeltir. <paramref name="backupPrinterId"/> denemeler bitince kullanılır.
    /// </summary>
    /// <returns>İş personelin ilgisini gerektirir hale geldiyse <c>true</c>.</returns>
    public bool Report(Guid leaseId, PrintOutcome outcome, string? error, Guid? backupPrinterId, DateTimeOffset nowUtc)
    {
        if (LeaseId != leaseId) throw new DomainException("The print job lease is not held by this bridge.");
        if (Status is not (PrintJobStatus.Sending or PrintJobStatus.Uncertain) || ResolvedAtUtc.HasValue) return false;
        if (Status == PrintJobStatus.Uncertain && outcome == PrintOutcome.Uncertain) return false;

        LastError = error?.Length > MaxErrorLength ? error[..MaxErrorLength] : error;
        switch (outcome)
        {
            case PrintOutcome.Succeeded:
                Finish(PrintJobStatus.Succeeded, null, nowUtc);
                return false;

            case PrintOutcome.Uncertain:
                Finish(PrintJobStatus.Uncertain, LastError, nowUtc);
                return true;

            case PrintOutcome.NotSent when AttemptCount < MaxAttempts:
                Retry(Backoff[AttemptCount - 1], nowUtc);
                return false;

            // Yedeğe yalnızca bir kez geçilir; iki yazıcı birbirinin yedeğiyse sonsuz döngü oluşmaz.
            case PrintOutcome.NotSent when backupPrinterId.HasValue && FailedOverFromPrinterId is null:
                FailedOverFromPrinterId = PrinterId;
                PrinterId = backupPrinterId.Value;
                AttemptCount = 0;
                Retry(TimeSpan.Zero, nowUtc);
                return false;

            case PrintOutcome.NotSent:
                Finish(PrintJobStatus.Failed, LastError, nowUtc);
                return true;

            default:
                throw new DomainException("Unknown print outcome.");
        }
    }

    public void Resolve(DateTimeOffset nowUtc)
    {
        if (Status is not (PrintJobStatus.Failed or PrintJobStatus.Uncertain)) throw new DomainException("Only failed or uncertain print jobs can be resolved.");
        ResolvedAtUtc ??= nowUtc;
    }

    private void Retry(TimeSpan delay, DateTimeOffset nowUtc)
    {
        Status = PrintJobStatus.Retrying;
        NextAttemptAtUtc = nowUtc + delay;
        LeaseExpiresAtUtc = null;
        CompletedAtUtc = null;
    }

    private void Finish(PrintJobStatus status, string? error, DateTimeOffset nowUtc)
    {
        Status = status;
        LastError = error;
        LeaseExpiresAtUtc = null;
        CompletedAtUtc = nowUtc;
    }
}
