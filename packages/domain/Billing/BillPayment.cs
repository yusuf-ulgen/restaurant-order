using System.Text.RegularExpressions;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Domain.Billing;

public enum PaymentMethod
{
    Cash = 1,

    /// <summary>Ayrı banka terminalinden çekilmiş kart ödemesinin elle kaydı.</summary>
    ExternalPos = 2,

    /// <summary>Müşterinin telefondan yaptığı, sağlayıcıdan doğrulanmış kart ödemesi. Elle kaydedilemez.</summary>
    Online = 3
}

public enum TipDestination
{
    /// <summary>Masaya atanmış garson.</summary>
    Waiter = 1,

    /// <summary>Gün sonunda çalışılan süreye göre dağıtılan ortak havuz.</summary>
    Pool = 2
}

public sealed record PaymentActor(Guid UserId, string Role);

/// <summary>Ödenen ürün adedi; hangi ürünün kimin payında olduğunu belirler.</summary>
public sealed class BillPaymentItem
{
    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public Guid PaymentId { get; private set; }
    public Guid OrderItemId { get; private set; }
    public int Quantity { get; private set; }

    private BillPaymentItem()
    {
    }

    internal static BillPaymentItem Create(TenantId tenantId, Guid paymentId, Guid orderItemId, int quantity) =>
        quantity < 1
            ? throw new DomainException("The paid item quantity must be at least one.")
            : new() { Id = Guid.NewGuid(), TenantId = tenantId, PaymentId = paymentId, OrderItemId = orderItemId, Quantity = quantity };
}

/// <summary>Değiştirilemez tahsilat kaydı. Yanlış kayıt silinmez, iade ile düzeltilir.</summary>
public sealed partial class BillPayment
{
    public const int MaxReferenceLength = 50;

    private readonly List<BillPaymentItem> _items = [];

    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public Guid BillId { get; private set; }
    public PaymentMethod Method => IsOnline ? PaymentMethod.Online : RecordedMethod;

    /// <summary>
    /// Saklanan yöntem. Çevrim içi ödeme kart ödemesi olarak, <see cref="IsOnline"/> işaretiyle saklanır: Faz 16
    /// öncesi sürüm de onu kart tahsilatı sayar ve gün sonu toplamı doğru kalır.
    /// </summary>
    public PaymentMethod RecordedMethod { get; private set; }
    public bool IsOnline { get; private set; }

    /// <summary>Hesaba sayılan tutar; bahşiş dahil değildir.</summary>
    public long AmountMinorUnits { get; private set; }
    public long TipMinorUnits { get; private set; }
    public TipDestination? TipDestination { get; private set; }
    public Guid? TipRecipientUserId { get; private set; }

    /// <summary>Nakitte müşterinin verdiği tutar; para üstü bundan hesaplanır.</summary>
    public long? CashTenderedMinorUnits { get; private set; }
    public string? Reference { get; private set; }
    public Guid CollectedByUserId { get; private set; }
    public string CollectedByRole { get; private set; } = null!;
    public string IdempotencyKey { get; private set; } = null!;
    public string RequestFingerprint { get; private set; } = null!;
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public Guid? DayClosingId { get; private set; }
    public IReadOnlyCollection<BillPaymentItem> Items => _items.AsReadOnly();

    public long ChangeMinorUnits => CashTenderedMinorUnits.HasValue ? CashTenderedMinorUnits.Value - AmountMinorUnits - TipMinorUnits : 0;

    private BillPayment()
    {
    }

    public static BillPayment Create(
        Bill bill,
        PaymentMethod method,
        long amountMinorUnits,
        long tipMinorUnits,
        TipDestination? tipDestination,
        Guid? assignedWaiterId,
        long? cashTenderedMinorUnits,
        string? reference,
        IReadOnlyCollection<(Guid OrderItemId, int Quantity)> items,
        PaymentActor collectedBy,
        string idempotencyKey,
        string requestFingerprint,
        DateTimeOffset nowUtc)
    {
        if (amountMinorUnits <= 0) throw new DomainException("The payment amount must be greater than zero.");
        if (tipMinorUnits < 0) throw new DomainException("The tip cannot be negative.");
        // Sınırsız bahşiş, yanlış yazılan bir tutarı sessizce kabul eder ve gün sonu toplamını taşırabilirdi; ödeme kaydı sonradan değiştirilemez.
        if (tipMinorUnits > amountMinorUnits) throw new DomainException("The tip cannot exceed the payment amount.");
        if (tipMinorUnits > 0 && tipDestination is null) throw new DomainException("A tip requires a destination.");
        if (tipMinorUnits > 0 && tipDestination == Billing.TipDestination.Waiter && assignedWaiterId is null)
        {
            throw new DomainException("The table has no assigned waiter. Send the tip to the pool or assign a waiter first.");
        }

        if (cashTenderedMinorUnits.HasValue)
        {
            if (method != PaymentMethod.Cash) throw new DomainException("Tendered cash applies only to cash payments.");
            if (cashTenderedMinorUnits.Value < checked(amountMinorUnits + tipMinorUnits))
            {
                throw new DomainException("The tendered cash does not cover the payment and tip.");
            }
        }

        var payment = new BillPayment
        {
            Id = Guid.NewGuid(),
            TenantId = bill.TenantId,
            BranchId = bill.BranchId,
            BillId = bill.Id,
            RecordedMethod = method == PaymentMethod.Online ? PaymentMethod.ExternalPos : method,
            IsOnline = method == PaymentMethod.Online,
            AmountMinorUnits = amountMinorUnits,
            TipMinorUnits = tipMinorUnits,
            TipDestination = tipMinorUnits > 0 ? tipDestination : null,
            TipRecipientUserId = tipMinorUnits > 0 && tipDestination == Billing.TipDestination.Waiter ? assignedWaiterId : null,
            CashTenderedMinorUnits = cashTenderedMinorUnits,
            Reference = ValidateReference(reference),
            CollectedByUserId = collectedBy.UserId,
            CollectedByRole = collectedBy.Role,
            IdempotencyKey = idempotencyKey,
            RequestFingerprint = requestFingerprint,
            CreatedAtUtc = nowUtc
        };
        payment._items.AddRange(items.Select(i => BillPaymentItem.Create(bill.TenantId, payment.Id, i.OrderItemId, i.Quantity)));
        return payment;
    }

    internal void AssignToDayClosing(Guid dayClosingId) =>
        DayClosingId = DayClosingId is null ? dayClosingId : throw new DomainException("The payment is already reported.");

    /// <summary>Fiş/onay numarası kabul eder; kart numarası olabilecek uzun rakam dizilerini reddeder.</summary>
    private static string? ValidateReference(string? reference)
    {
        var trimmed = reference?.Trim();
        if (string.IsNullOrEmpty(trimmed)) return null;
        if (trimmed.Length > MaxReferenceLength || !ReferencePattern().IsMatch(trimmed))
        {
            throw new DomainException($"The reference may contain up to {MaxReferenceLength} letters, digits, spaces, and - / . # characters.");
        }

        if (trimmed.Count(char.IsDigit) >= 13)
        {
            throw new DomainException("The reference looks like a card number. Card numbers must never be recorded.");
        }

        return trimmed;
    }

    [GeneratedRegex(@"^[\p{L}\p{Nd} \-/.#]+$")]
    private static partial Regex ReferencePattern();
}

/// <summary>Değiştirilemez iade kaydı. Tek ödemeye bağlıdır ve o ödemenin kalan tutarını aşamaz.</summary>
public sealed class BillRefund
{
    public Guid Id { get; private set; }
    public TenantId TenantId { get; private set; }
    public BranchId BranchId { get; private set; }
    public Guid BillId { get; private set; }
    public Guid PaymentId { get; private set; }
    public long AmountMinorUnits { get; private set; }
    public long TipMinorUnits { get; private set; }
    public string Reason { get; private set; } = null!;
    public Guid RequestedByUserId { get; private set; }
    public Guid AuthorizedByUserId { get; private set; }
    public string AuthorizedByRole { get; private set; } = null!;
    public string IdempotencyKey { get; private set; } = null!;
    public string RequestFingerprint { get; private set; } = null!;
    public DateTimeOffset CreatedAtUtc { get; private set; }
    public Guid? DayClosingId { get; private set; }

    private BillRefund()
    {
    }

    public static BillRefund Create(
        BillPayment payment,
        IReadOnlyCollection<BillRefund> previousRefunds,
        long amountMinorUnits,
        long tipMinorUnits,
        string? reason,
        Guid requestedByUserId,
        PaymentActor authorizedBy,
        string idempotencyKey,
        string requestFingerprint,
        DateTimeOffset nowUtc)
    {
        if (amountMinorUnits < 0 || tipMinorUnits < 0 || (amountMinorUnits == 0 && tipMinorUnits == 0))
        {
            throw new DomainException("The refund must be greater than zero.");
        }

        var own = previousRefunds.Where(r => r.PaymentId == payment.Id).ToList();
        if (amountMinorUnits > payment.AmountMinorUnits - own.Sum(r => r.AmountMinorUnits) ||
            tipMinorUnits > payment.TipMinorUnits - own.Sum(r => r.TipMinorUnits))
        {
            throw new BillingConflictException(
                BillingConflictException.CodeRefundExceeded, "The refund exceeds the refundable amount of this payment.");
        }

        return new BillRefund
        {
            Id = Guid.NewGuid(),
            TenantId = payment.TenantId,
            BranchId = payment.BranchId,
            BillId = payment.BillId,
            PaymentId = payment.Id,
            AmountMinorUnits = amountMinorUnits,
            TipMinorUnits = tipMinorUnits,
            Reason = Bill.RequireReason(reason),
            RequestedByUserId = requestedByUserId,
            AuthorizedByUserId = authorizedBy.UserId,
            AuthorizedByRole = authorizedBy.Role,
            IdempotencyKey = idempotencyKey,
            RequestFingerprint = requestFingerprint,
            CreatedAtUtc = nowUtc
        };
    }

    internal void AssignToDayClosing(Guid dayClosingId) =>
        DayClosingId = DayClosingId is null ? dayClosingId : throw new DomainException("The refund is already reported.");
}
