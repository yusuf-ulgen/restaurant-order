import React, { useCallback, useEffect, useState } from 'react';
import { BottomSheet, Button, Spinner } from '@restaurant-order/ui';
import type { CustomerBillDto } from '@restaurant-order/contracts';
import { customerServiceApi, ServiceApiError } from '../../api/customerServiceApi';
import { formatCurrency } from '../../utils/menuUtils';
import { OnlinePaymentSection } from './OnlinePaymentSection';

export interface CustomerBillSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSessionExpired: () => void;
  /** Sipariş veya ödeme değiştikçe artar; açık hesap yenilenir. */
  revision: number;
  /** Ödeme sayfasından yeni dönen müşterinin ödemesi; sonucu gösterilir. */
  returnedPaymentId?: string | null;
}

/** Masanın güncel hesabı ve açıksa telefondan ödeme. */
export const CustomerBillSheet: React.FC<CustomerBillSheetProps> = ({ isOpen, onClose, onSessionExpired, revision, returnedPaymentId = null }) => {
  const [bill, setBill] = useState<CustomerBillDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    setError(null);
    customerServiceApi.getBill().then(
      (next) => {
        if (isCurrent) setBill(next);
      },
      (err: unknown) => {
        if (!isCurrent) return;
        if (err instanceof ServiceApiError && err.code === 'unauthorized') onSessionExpired();
        else setError('Hesap bilgisi alınamadı.');
      }
    );
    return () => {
      isCurrent = false;
    };
  }, [isOpen, revision, attempt, onSessionExpired]);

  const refresh = useCallback(() => setAttempt((a) => a + 1), []);

  const rows: [string, number][] = bill
    ? ([
        ['İndirim', -bill.discountMinorUnits],
        ['Vergisiz tutar', bill.netMinorUnits],
        ['KDV', bill.taxMinorUnits],
        ['Servis ücreti', bill.serviceChargeMinorUnits],
      ] as [string, number][]).filter(([, value]) => value !== 0)
    : [];
  const line = (label: string, value: number, strong = false) => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '4px 0', fontWeight: strong ? 700 : 400 }}>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
      <span style={{ whiteSpace: 'nowrap' }}>{formatCurrency(value, bill?.currency)}</span>
    </div>
  );

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Hesabım">
      <div data-testid="customer-bill" style={{ paddingBottom: 'var(--ro-space-4)' }}>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <Button variant="secondary" onClick={() => setAttempt((a) => a + 1)} style={{ minHeight: '44px' }}>Tekrar Dene</Button>
          </div>
        ) : !bill ? (
          <Spinner size="md" />
        ) : bill.lines.length === 0 ? (
          <p>Henüz hesaba eklenen bir sipariş yok.</p>
        ) : (
          <>
            {bill.lines.map((l, i) => (
              <React.Fragment key={i}>{line(`${l.quantity}× ${l.itemName}${l.variantName ? ` (${l.variantName})` : ''}`, l.payableMinorUnits)}</React.Fragment>
            ))}
            <hr style={{ border: 0, borderTop: '1px solid var(--ro-color-border)' }} />
            {rows.map(([label, value]) => line(label, value))}
            {line('Toplam', bill.totalMinorUnits, true)}
            {bill.paidMinorUnits > 0 && line('Ödenen', bill.paidMinorUnits)}
            {line('Kalan', bill.balanceMinorUnits, true)}
            <OnlinePaymentSection currency={bill.currency} revision={revision} returnedPaymentId={returnedPaymentId} onChanged={refresh} />
          </>
        )}
      </div>
    </BottomSheet>
  );
};
