/**
 * `Failed` kartın reddidir. `Abandoned` ve `Expired`: ödeme alınmadı. `Reversing`/`Reversed`: çekilen tutar hesaba
 * sayılamadığı için karta geri gönderiliyor / gönderildi.
 */
export type OnlinePaymentStatus = 'Pending' | 'Abandoned' | 'Failed' | 'Succeeded' | 'Expired' | 'Reversing' | 'Reversed';

export interface PayerDto {
  name: string;
  surname: string;
  email: string;
  phone: string;
}

export interface StartOnlinePaymentRequest {
  amountMinorUnits: number;
  tipMinorUnits: number;
  payer: PayerDto;
}

/** `pageUrl` yalnızca ödeme beklenirken doludur ve ödeme kuruluşunun sayfasıdır. */
export interface OnlinePaymentDto {
  id: string;
  status: OnlinePaymentStatus;
  amountMinorUnits: number;
  tipMinorUnits: number;
  currency: string;
  pageUrl?: string | null;
  expiresAtUtc: string;
}

/** `availableMinorUnits`: süren diğer ödemeler düşüldükten sonra ödenebilecek tutar. */
export interface OnlinePaymentOptionsDto {
  isEnabled: boolean;
  canPayNow: boolean;
  tipsEnabled: boolean;
  splitEnabled: boolean;
  availableMinorUnits: number;
  pending: OnlinePaymentDto[];
}

export interface OnlinePaymentListItemDto {
  id: string;
  tableNumber: string;
  status: OnlinePaymentStatus;
  amountMinorUnits: number;
  tipMinorUnits: number;
  commissionMinorUnits: number;
  currency: string;
  providerPaymentId?: string | null;
  failureCode?: string | null;
  /** Para çekilmiş olabilir ama hesaba işlenemedi veya geri gönderilemedi. */
  needsAttention: boolean;
  createdAtUtc: string;
  completedAtUtc?: string | null;
}

/** Anahtarlar hiçbir zaman geri dönmez; `apiKeyHint` son dört karakterdir. */
export interface PaymentAccountDto {
  isAvailable: boolean;
  isLive: boolean;
  isConfigured: boolean;
  apiKeyHint?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  updatedAtUtc?: string | null;
  concurrencyToken?: string | null;
}

export interface SavePaymentAccountRequest {
  apiKey?: string | null;
  secretKey?: string | null;
  billingAddress: string;
  billingCity: string;
}
