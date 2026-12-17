import React, { useCallback, useEffect, useState } from 'react';
import { Button, Spinner } from '@restaurant-order/ui';
import type { OnlinePaymentDto, OnlinePaymentOptionsDto, OnlinePaymentStatus } from '@restaurant-order/contracts';
import { onlinePaymentApi, onlinePaymentMessage, paymentNavigation } from '../../api/onlinePaymentApi';
import { formatCurrency } from '../../utils/menuUtils';
import { PayOnlineForm } from './PayOnlineForm';

const POLL_MS = 4000;

const RESULTS: Record<OnlinePaymentStatus, string> = {
  Pending: 'Ödemenizin sonucu bekleniyor. Sonuçlanmadan yeniden ödemeyin.',
  Succeeded: 'Ödemeniz alındı. Teşekkür ederiz.',
  Failed: 'Kartınız onaylanmadı ve hesabınıza ödeme işlenmedi. Başka bir kart deneyebilir veya personele ödeyebilirsiniz.',
  Abandoned: 'Ödemeden vazgeçildi.',
  Expired: 'Ödeme tamamlanmadı. Yeniden deneyebilirsiniz.',
  Reversing: 'Hesap bu arada ödendiği için çekilen tutar kartınıza geri gönderiliyor.',
  Reversed: 'Hesap bu arada ödendiği için çekilen tutar kartınıza geri gönderildi. Bankanıza göre yansıması birkaç gün sürebilir.',
};

/** Ödeme sayfasından dönen müşteriye sonucu gösterir; kesinleşene kadar yeniler. */
const PaymentResult: React.FC<{ paymentId: string; onSettled: () => void }> = ({ paymentId, onSettled }) => {
  const [payment, setPayment] = useState<OnlinePaymentDto | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await onlinePaymentApi.get(paymentId);
        if (!isCurrent) return;
        setPayment(next);
        setHasError(false);
        if (next.status !== 'Pending') return onSettled();
      } catch {
        if (!isCurrent) return;
        setHasError(true);
      }
      timer = setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [paymentId, onSettled]);

  if (!payment) return hasError ? <p role="alert">Ödeme sonucu okunamadı, yeniden deneniyor. Sonucu görmeden tekrar ödemeyin.</p> : <Spinner size="md" label="Ödeme sonucu alınıyor..." />;
  const isGood = payment.status === 'Succeeded';
  return (
    <div
      role="status" data-testid="payment-result"
      style={{ padding: 'var(--ro-space-3)', borderRadius: 'var(--ro-radius-md)', marginBottom: 'var(--ro-space-3)', border: `1px solid ${isGood ? 'var(--ro-color-success-text)' : 'var(--ro-color-border)'}` }}
    >
      <strong>{formatCurrency(payment.amountMinorUnits + payment.tipMinorUnits, payment.currency)}</strong>
      <div>{RESULTS[payment.status]}</div>
    </div>
  );
};

export interface OnlinePaymentSectionProps {
  currency: string;
  revision: number;
  returnedPaymentId: string | null;
  /** Ödeme sonuçlandığında hesabın yenilenmesi için çağrılır. */
  onChanged: () => void;
}

/** CUST-08: masadan kartla ödeme. Kapalıysa veya hesap istenmediyse yalnızca bilgi verir. */
export const OnlinePaymentSection: React.FC<OnlinePaymentSectionProps> = ({ currency, revision, returnedPaymentId, onChanged }) => {
  const [options, setOptions] = useState<OnlinePaymentOptionsDto | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    onlinePaymentApi.options().then(
      (next) => { if (isCurrent) setOptions(next); },
      // Ödeme seçeneği okunamazsa hesap yine görünür ve personele ödenebilir.
      () => { if (isCurrent) setOptions(null); }
    );
    return () => { isCurrent = false; };
  }, [revision, attempt]);

  const refresh = useCallback(() => setAttempt((a) => a + 1), []);
  const handleSettled = useCallback(() => {
    refresh();
    onChanged();
  }, [refresh, onChanged]);

  const abandon = async (id: string) => {
    setIsBusy(true);
    setError(null);
    try {
      const next = await onlinePaymentApi.abandon(id);
      if (next.status !== 'Abandoned') setError(RESULTS[next.status]);
    } catch (e) {
      setError(onlinePaymentMessage(e));
    }
    setIsBusy(false);
    handleSettled();
  };

  const waiting = options?.pending.filter((p) => p.id !== returnedPaymentId) ?? [];
  return (
    <section aria-label="Kartla ödeme" style={{ marginTop: 'var(--ro-space-3)' }}>
      {returnedPaymentId && <PaymentResult paymentId={returnedPaymentId} onSettled={handleSettled} />}
      {error && <p role="alert" style={{ color: 'var(--ro-color-error-text)' }}>{error}</p>}
      {waiting.map((p) => (
        <div key={p.id} style={{ border: '1px solid var(--ro-color-border)', borderRadius: 'var(--ro-radius-md)', padding: 'var(--ro-space-3)', marginBottom: 'var(--ro-space-3)' }}>
          <p style={{ marginTop: 0 }}>{formatCurrency(p.amountMinorUnits + p.tipMinorUnits, p.currency)} tutarında tamamlanmamış bir ödeme var.</p>
          <div style={{ display: 'flex', gap: 'var(--ro-space-2)' }}>
            {p.pageUrl && <Button variant="primary" onClick={() => paymentNavigation.open(p.pageUrl!)} style={{ flex: 1, minHeight: '44px' }}>Ödemeye Devam Et</Button>}
            <Button variant="outline" disabled={isBusy} onClick={() => void abandon(p.id)} style={{ flex: 1, minHeight: '44px' }}>Vazgeç</Button>
          </div>
        </div>
      ))}
      {options?.canPayNow && <PayOnlineForm key={options.availableMinorUnits} options={options} currency={currency} onRejected={refresh} />}
      <p style={{ color: 'var(--ro-color-text-secondary)', fontSize: 'var(--ro-font-size-sm)' }}>
        {options?.isEnabled && !options.canPayNow && waiting.length === 0 && options.availableMinorUnits > 0
          ? 'Hesabınızı istedikten sonra buradan kartla ödeyebilirsiniz. Dilerseniz görevli personele de ödeyebilirsiniz.'
          : 'Ödemenizi görevli personele nakit veya kartla da yapabilirsiniz.'}
      </p>
    </section>
  );
};
