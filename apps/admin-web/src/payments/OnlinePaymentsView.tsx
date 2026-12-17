import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, EmptyState, Spinner } from '@restaurant-order/ui';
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

const PaymentRow: React.FC<{ payment: OnlinePaymentListItemDto }> = ({ payment }) => (
  <li style={{ borderTop: '1px solid var(--ro-color-border)', padding: 'var(--ro-space-3) 0', overflowWrap: 'anywhere' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--ro-space-2)', alignItems: 'center' }}>
      <strong>{formatCurrency(payment.amountMinorUnits, payment.currency)}</strong>
      {payment.tipMinorUnits > 0 && <span>+ {formatCurrency(payment.tipMinorUnits, payment.currency)} bahşiş</span>}
      <Badge variant={STATUS[payment.status].variant}>{STATUS[payment.status].label}</Badge>
      {payment.needsAttention && <Badge variant="danger">İncelenmeli</Badge>}
    </div>
    <div style={{ color: 'var(--ro-color-text-secondary)' }}>
      Masa {payment.tableNumber} · {new Date(payment.createdAtUtc).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}
      {payment.commissionMinorUnits > 0 && ` · platform komisyonu ${formatCurrency(payment.commissionMinorUnits, payment.currency)}`}
      {payment.providerPaymentId && ` · iyzico no ${payment.providerPaymentId}`}
      {payment.failureCode && ` · kod ${payment.failureCode}`}
    </div>
    {payment.needsAttention && <div role="note">Para çekilmiş olabilir ama işlem tamamlanamadı. Otomatik deneme sürüyor; iyzico panelinden kontrol edin.</div>}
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
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--ro-space-4)' }}>
      <div>
        <h2 style={{ margin: 0 }}>Çevrim İçi Ödeme</h2>
        <p style={{ margin: 0, color: 'var(--ro-color-text-secondary)' }}>Müşteri hesabını telefondan kartla öder; para iyzico üzerinden kendi hesabınıza geçer.</p>
      </div>
      {user?.role === 'RestaurantAdmin' && <PaymentAccountCard />}
      <Card padding="md">
        <section aria-label="Son ödemeler">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--ro-space-3)' }}>
            <h3 style={{ margin: 0 }}>Son ödemeler{selectedBranch ? ` · ${selectedBranch.name}` : ''}</h3>
            <Button variant="outline" onClick={() => void load()} style={{ minHeight: '44px' }}>Yenile</Button>
          </div>
          {hasError && <p role="alert" style={{ color: 'var(--ro-color-error)' }}>Ödemeler yüklenemedi.</p>}
          {payments === null ? !hasError && <Spinner label="Ödemeler yükleniyor..." /> : payments.length === 0
            ? <EmptyState title="Henüz ödeme yok" description="Çevrim içi ödeme, Özellik Yönetimi ekranından şube için açılır." />
            : <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{payments.map((p) => <PaymentRow key={p.id} payment={p} />)}</ul>}
        </section>
      </Card>
    </div>
  );
};
