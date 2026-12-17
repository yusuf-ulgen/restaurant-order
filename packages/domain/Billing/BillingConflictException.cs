namespace RestaurantOrder.Domain.Billing;

/// <summary>
/// Hesabın güncel durumu isteğe izin vermiyor (HTTP 409). <see cref="Code"/> istemcinin doğru yönlendirmesi içindir.
/// </summary>
public sealed class BillingConflictException(string code, string message) : Exception(message)
{
    public const string CodeBalanceExceeded = "BILL_BALANCE_EXCEEDED";
    public const string CodeOverpaid = "BILL_OVERPAID";
    public const string CodeBillFinalized = "BILL_FINALIZED";
    public const string CodeUnpaidBalance = "BILL_UNPAID_BALANCE";
    public const string CodeUnservedItems = "SESSION_HAS_UNSERVED_ITEMS";
    public const string CodeBillNotRequested = "BILL_NOT_REQUESTED";
    public const string CodeAmountMismatch = "PAYMENT_AMOUNT_MISMATCH";
    public const string CodeItemsAlreadyPaid = "ITEMS_ALREADY_PAID";
    public const string CodeRefundExceeded = "REFUND_EXCEEDS_PAYMENT";
    public const string CodeFeatureDisabled = "BILLING_FEATURE_DISABLED";
    public const string CodeNothingToClose = "DAY_HAS_NO_ACTIVITY";
    public const string CodeMixedCurrency = "BILL_MIXED_CURRENCY";
    public const string CodePaymentInProgress = "ONLINE_PAYMENT_IN_PROGRESS";
    public const string CodeTooManyAttempts = "ONLINE_PAYMENT_TOO_MANY_ATTEMPTS";
    public const string CodeOnlineUnavailable = "ONLINE_PAYMENT_UNAVAILABLE";
    public const string CodeProviderRejected = "PAYMENT_PROVIDER_REJECTED";
    public const string CodeProviderUncertain = "PAYMENT_PROVIDER_UNCERTAIN";

    public string Code { get; } = code;
}
