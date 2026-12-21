export type StatusTone = 'info' | 'warning' | 'success' | 'danger' | 'neutral';

export interface OrderStatusView {
  label: string;
  tone: StatusTone;
}

const VIEWS: Record<string, OrderStatusView> = {
  Submitted: { label: 'Mutfak Onayı Bekliyor', tone: 'info' },
  Accepted: { label: 'Mutfak onayladı', tone: 'info' },
  InPreparation: { label: 'Hazırlanıyor', tone: 'warning' },
  Ready: { label: 'Hazır', tone: 'success' },
  Served: { label: 'Servis Edildi', tone: 'neutral' },
  Cancelled: { label: 'İptal Edildi', tone: 'danger' },
};

/** Sipariş ve kalem durumunu müşterinin anlayacağı Türkçe etikete ve anlam rengine çevirir. */
export function orderStatusView(status: string): OrderStatusView {
  return VIEWS[status] ?? { label: status, tone: 'neutral' };
}
