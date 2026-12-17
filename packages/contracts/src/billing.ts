export type BillStatus = 'Open' | 'PartiallyPaid' | 'Paid' | 'Voided';
export type PaymentMethod = 'Cash' | 'ExternalPos' | 'Online';

/** Personelin elle kaydedebildiği yöntemler. Çevrim içi ödemeyi yalnızca sunucu, sağlayıcı onayından sonra yazar. */
export type ManualPaymentMethod = Exclude<PaymentMethod, 'Online'>;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = { Cash: 'Nakit', ExternalPos: 'Kart (POS)', Online: 'Çevrim içi kart' };
export type TipDestination = 'Waiter' | 'Pool';
export type BillDiscountType = 'None' | 'Percent' | 'Amount';

export interface BillTaxLineDto {
  taxRateBasisPoints: number;
  netMinorUnits: number;
  taxMinorUnits: number;
}

/** `remainingUnitAmounts`: ödenmemiş her adedin tutarı. N adet öderken ilk N değerin toplamı gönderilir. */
export interface BillLineDto {
  orderItemId: string;
  itemName: string;
  variantName?: string | null;
  quantity: number;
  paidQuantity: number;
  payableMinorUnits: number;
  remainingUnitAmounts: number[];
}

export interface BillPaymentItemDto {
  orderItemId: string;
  quantity: number;
}

export interface BillPaymentDto {
  id: string;
  method: PaymentMethod;
  amountMinorUnits: number;
  tipMinorUnits: number;
  tipDestination?: TipDestination | null;
  refundedAmountMinorUnits: number;
  refundedTipMinorUnits: number;
  cashTenderedMinorUnits?: number | null;
  changeMinorUnits: number;
  reference?: string | null;
  createdAtUtc: string;
  items: BillPaymentItemDto[];
}

export interface BillDiscountDto {
  type: BillDiscountType;
  value: number;
  reason: string;
}

export interface BillDto {
  diningSessionId: string;
  tableNumber: string;
  sessionStatus: string;
  assignedWaiterId?: string | null;
  status: BillStatus;
  currency: string;
  grossMinorUnits: number;
  discount?: BillDiscountDto | null;
  discountMinorUnits: number;
  netMinorUnits: number;
  taxMinorUnits: number;
  serviceChargeMinorUnits: number;
  totalMinorUnits: number;
  paidMinorUnits: number;
  balanceMinorUnits: number;
  taxBreakdown: BillTaxLineDto[];
  lines: BillLineDto[];
  payments: BillPaymentDto[];
  unservedItemCount: number;
  tipsEnabled: boolean;
  splitEnabled: boolean;
}

/** Müşterinin gördüğü hesap. Ödeme ve personel ayrıntısı taşımaz. */
export interface CustomerBillDto {
  status: BillStatus;
  currency: string;
  grossMinorUnits: number;
  discountMinorUnits: number;
  netMinorUnits: number;
  taxMinorUnits: number;
  serviceChargeMinorUnits: number;
  totalMinorUnits: number;
  paidMinorUnits: number;
  balanceMinorUnits: number;
  lines: { itemName: string; variantName?: string | null; quantity: number; payableMinorUnits: number }[];
}

export interface RecordPaymentRequest {
  method: ManualPaymentMethod;
  amountMinorUnits: number;
  tipMinorUnits?: number;
  tipDestination?: TipDestination | null;
  cashTenderedMinorUnits?: number | null;
  reference?: string | null;
  items?: BillPaymentItemDto[];
}

export interface SupervisorApproval {
  supervisorUserId?: string;
  supervisorPin?: string;
}

/** Yüzde indirimde `value` baz puandır (1000 = %10). Kaldırmak için `type: 'None'`. */
export interface ApplyDiscountRequest extends SupervisorApproval {
  type: BillDiscountType;
  value?: number;
  reason?: string;
}

export interface RefundPaymentRequest extends SupervisorApproval {
  amountMinorUnits: number;
  tipMinorUnits: number;
  reason: string;
}

export interface PaymentMethodTotalsDto {
  method: PaymentMethod;
  paymentCount: number;
  collectedMinorUnits: number;
  tipsMinorUnits: number;
  refundedMinorUnits: number;
  refundedTipsMinorUnits: number;
  netMinorUnits: number;
}

/** Satış, bahşiş ve tahsilat ayrı tutulan Z raporu. `cash` yalnızca kapanmış raporda bulunur. */
export interface DayReportDto {
  currency: string;
  closedBillCount: number;
  voidedBillCount: number;
  grossSalesMinorUnits: number;
  discountsMinorUnits: number;
  netSalesMinorUnits: number;
  taxMinorUnits: number;
  serviceChargeMinorUnits: number;
  totalSalesMinorUnits: number;
  taxBreakdown: BillTaxLineDto[];
  payments: PaymentMethodTotalsDto[];
  waiterTips: { staffUserId: string; tipsMinorUnits: number }[];
  tipPoolMinorUnits: number;
  tipPoolShares: { staffUserId: string; minutesWorked: number; amountMinorUnits: number }[];
  cash?: {
    openingFloatMinorUnits: number;
    expectedMinorUnits: number;
    countedMinorUnits: number;
    differenceMinorUnits: number;
  } | null;
}

export interface DayClosingPreviewDto {
  periodStartUtc?: string | null;
  openSessionCount: number;
  report: DayReportDto;
}

export interface DayClosingDto {
  id: string;
  sequenceNumber: number;
  periodStartUtc?: string | null;
  closedAtUtc: string;
  closedByUserId: string;
  report: DayReportDto;
}

export interface CloseDayRequest {
  openingFloatMinorUnits: number;
  countedCashMinorUnits: number;
  tipPoolWork?: { staffUserId: string; minutesWorked: number }[];
}
