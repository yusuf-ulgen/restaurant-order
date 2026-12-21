import React, { useCallback, useEffect, useState } from 'react';
import { BottomSheet, Button, Icon, Spinner } from '@restaurant-order/ui';
import { Alert } from '../common/Alert';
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
  const line = (label: string, value: number) => (
    <div key={label} className="cw-totals__row">
      <span>{label}</span>
      <span>{formatCurrency(value, bill?.currency)}</span>
    </div>
  );

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Hesabım" description="Masanın güncel hesabı">
      <div className="cw-sheet" style={{ gap: 0 }} data-testid="customer-bill">
        {error ? (
          <Alert tone="danger" role="alert">
            <span>{error} Bağlantınızı kontrol edip yeniden deneyin.</span>
            <div className="cw-alert__actions">
              <Button variant="outline" onClick={() => setAttempt((a) => a + 1)}>Tekrar Dene</Button>
            </div>
          </Alert>
        ) : !bill ? (
          <div className="cw-empty"><Spinner size="md" /></div>
        ) : bill.lines.length === 0 ? (
          <div className="cw-empty">
            <span className="cw-empty__icon" aria-hidden="true"><Icon name="receipt" size={26} /></span>
            <p className="cw-muted">Henüz hesaba eklenen bir sipariş yok. Menüden sipariş verdiğinizde burada görünür.</p>
          </div>
        ) : (
          <>
            <div className="cw-lines">
              {bill.lines.map((l, i) => (
                <div key={i} className="cw-line" style={{ padding: 'var(--ro-space-2) 0' }}>
                  <div className="cw-line__head">
                    <span>{`${l.quantity}× ${l.itemName}${l.variantName ? ` (${l.variantName})` : ''}`}</span>
                    <span style={{ whiteSpace: 'nowrap' }}>{formatCurrency(l.payableMinorUnits, bill.currency)}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="cw-totals" style={{ marginTop: 'var(--ro-space-3)' }}>
              {rows.map(([label, value]) => line(label, value))}
              <div className="cw-totals__row" style={{ color: 'var(--ro-color-text-primary)', fontWeight: 600 }}>
                <span>Toplam</span>
                <span>{formatCurrency(bill.totalMinorUnits, bill.currency)}</span>
              </div>
              {bill.paidMinorUnits > 0 && line('Ödenen', bill.paidMinorUnits)}
            </div>
            <div className="cw-bill-balance">
              <span>Kalan</span>
              <span className="ro-figure">{formatCurrency(bill.balanceMinorUnits, bill.currency)}</span>
            </div>
            <OnlinePaymentSection currency={bill.currency} revision={revision} returnedPaymentId={returnedPaymentId} onChanged={refresh} />
          </>
        )}
      </div>
    </BottomSheet>
  );
};
