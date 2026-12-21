import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon, Spinner } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead, Section } from '../layout/AdminPage';
import { OnlinePaymentListItemDto, OnlinePaymentStatus } from '@restaurant-order/contracts';
import { apiRequest } from '../apiRequest';
import { useAuth } from '../auth/AuthContext';
import { formatCurrency } from '../catalog/currencyUtils';
import { useAdminConfig } from '../config/AdminConfigContext';
import { PaymentAccountCard } from './PaymentAccountCard';

const STATUS: Record<OnlinePaymentStatus, { label: string; variant: 'success' | 'warning' | 'neutral' }> = {
  Pending: { label: 'Bekliyor', variant: 'warning' },
  Abandoned: { label: 'Vazgeçildi', variant: 'neutral' },
  Failed: { label: 'Reddedildi', variant: 'neutral' },
  Succeeded: { label: 'Ödendi', variant: 'success' },
  Expired: { label: 'Süresi doldu', variant: 'neutral' },
  Reversing: { label: 'Karta geri gönderiliyor', variant: 'warning' },
  Reversed: { label: 'Karta geri gönderildi', variant: 'neutral' },
};

const when = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

const PaymentRow: React.FC<{ payment: OnlinePaymentListItemDto }> = ({ payment }) => (
  <li className="adm-row" style={payment.needsAttention ? { boxShadow: 'inset 3px 0 0 var(--ro-color-error)' } : undefined}>
    <div className="adm-row__main" style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--ro-space-5)', flexWrap: 'wrap' }}>
      <div style={{ minWidth: '120px' }}>
        <span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-2xl)' }}>{formatCurrency(payment.amountMinorUnits, payment.currency)}</span>
        {payment.tipMinorUnits > 0 && <span className="adm-row__meta" style={{ display: 'block' }}>+ {formatCurrency(payment.tipMinorUnits, payment.currency)} bahşiş</span>}
      </div>
      <div style={{ minWidth: 0, flex: '1 1 220px' }}>
        <p className="adm-row__title" style={{ fontWeight: 500 }}>
          Masa <span className="ro-figure">{payment.tableNumber}</span>
          <span style={{ marginLeft: 'var(--ro-space-3)', color: 'var(--ro-color-text-secondary)' }}>{when(payment.createdAtUtc)}</span>
        </p>
        <p className="adm-row__meta" style={{ display: 'flex', flexWrap: 'wrap', gap: '0 var(--ro-space-4)', overflowWrap: 'anywhere' }}>
          {payment.commissionMinorUnits > 0 && <span>platform komisyonu {formatCurrency(payment.commissionMinorUnits, payment.currency)}</span>}
          {payment.providerPaymentId && <span>iyzico no {payment.providerPaymentId}</span>}
          {payment.failureCode && <span>kod {payment.failureCode}</span>}
        </p>
        {payment.needsAttention && (
          <p role="note" className="adm-row__meta" style={{ color: 'var(--ro-color-error-text)' }}>
            Para çekilmiş olabilir ama işlem tamamlanamadı. Otomatik deneme sürüyor; iyzico panelinden kontrol edin.
          </p>
        )}
      </div>
    </div>
    <div className="adm-row__actions">
      <Badge variant={STATUS[payment.status].variant}>{STATUS[payment.status].label}</Badge>
      {payment.needsAttention && <Badge variant="danger">İncelenmeli</Badge>}
    </div>
  </li>
);

/** ADM-16: işletmenin iyzico hesabı ve şubenin son çevrim içi ödemeleri. */
export const OnlinePaymentsView: React.FC = () => {
  const { user } = useAuth();
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  const [payments, setPayments] = useState<OnlinePaymentListItemDto[] | null>(null);
  const [hasError, setHasError] = useState(false);

  const load = useCallback(async () => {
    if (!selectedBranchId) return;
    setHasError(false);
    try {
      setPayments(await apiRequest<OnlinePaymentListItemDto[]>(`/api/v1/payments/branches/${selectedBranchId}/online`));
    } catch {
      setHasError(true);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    setPayments(null);
    void load();
  }, [load]);

  return (
    <div className="adm-page">
      <PageHead
        title="Çevrim İçi Ödeme"
        description="Müşteri hesabını telefondan kartla öder; para iyzico üzerinden doğrudan işletmenin hesabına geçer."
      />
      {user?.role === 'RestaurantAdmin' && <PaymentAccountCard />}
      <Section
        aria-label="Son ödemeler"
        title="Son ödemeler"
        description={selectedBranch?.name}
        actions={<Button variant="outline" onClick={() => void load()} style={{ minHeight: '44px' }}><Icon name="refresh" size={18} /> Yenile</Button>}
      >
        {hasError && <Note tone="error" role="alert">Ödemeler yüklenemedi.</Note>}
        {payments === null ? !hasError && <Spinner label="Ödemeler yükleniyor..." /> : payments.length === 0
          ? <EmptyBlock title="Henüz ödeme yok" description="Çevrim içi ödeme, Özellik Yönetimi ekranından şube için açılır." />
          : <ul className="adm-list">{payments.map((p) => <PaymentRow key={p.id} payment={p} />)}</ul>}
      </Section>
    </div>
  );
};
