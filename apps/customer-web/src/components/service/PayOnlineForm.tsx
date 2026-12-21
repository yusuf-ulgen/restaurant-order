import React, { useRef, useState } from 'react';
import { Button, FormField, Icon, Input } from '@restaurant-order/ui';
import { Alert } from '../common/Alert';
import type { OnlinePaymentOptionsDto } from '@restaurant-order/contracts';
import { onlinePaymentApi, onlinePaymentMessage, paymentNavigation } from '../../api/onlinePaymentApi';
import { formatCurrency } from '../../utils/menuUtils';

const TIP_RATES = [0, 5, 10, 15];

/** "120", "120,5" veya "120.50" yazımını kuruşa çevirir. */
export function parseAmount(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}

export interface PayOnlineFormProps {
  options: OnlinePaymentOptionsDto;
  currency: string;
  /** Hata hesabın değişmesinden kaynaklanabilir; güncel tutarlar yeniden okunur. */
  onRejected: () => void;
}

export const PayOnlineForm: React.FC<PayOnlineFormProps> = ({ options, currency, onRejected }) => {
  const [amountText, setAmountText] = useState((options.availableMinorUnits / 100).toFixed(2).replace('.', ','));
  const [tipRate, setTipRate] = useState(0);
  const [payer, setPayer] = useState({ name: '', surname: '', email: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // Aynı bilgilerle yeniden deneme aynı ödemedir; tutar değişince anahtar da değişir.
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  const amount = options.splitEnabled ? parseAmount(amountText) : options.availableMinorUnits;
  const tip = amount === null ? 0 : Math.round((amount * tipRate) / 100);
  const field = (key: keyof typeof payer) => ({
    value: payer[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setPayer({ ...payer, [key]: e.target.value }),
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (amount === null || amount === 0 || amount > options.availableMinorUnits) {
      return setError(`0 ile ${formatCurrency(options.availableMinorUnits, currency)} arasında bir tutar yazın.`);
    }
    if (payer.name.trim().length < 2 || payer.surname.trim().length < 2) return setError('Adınızı ve soyadınızı yazın.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer.email.trim())) return setError('Geçerli bir e-posta adresi yazın.');
    if (payer.phone.replace(/\D/g, '').length < 10) return setError('Telefon numaranızı alan koduyla yazın.');

    const signature = `${amount}:${tip}`;
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    setError(null);
    setIsBusy(true);
    try {
      const payment = await onlinePaymentApi.start({ amountMinorUnits: amount, tipMinorUnits: tip, payer }, attempt.current.key);
      if (payment.pageUrl) return paymentNavigation.open(payment.pageUrl);
      setError('Ödeme sayfası açılamadı. Tekrar deneyin.');
    } catch (e) {
      setError(onlinePaymentMessage(e));
      onRejected();
    }
    attempt.current = null;
    setIsBusy(false);
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} aria-label="Kartla öde" noValidate>
      {options.splitEnabled && (
        <FormField id="pay-amount" label="Ödemek istediğiniz tutar"><Input inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} /></FormField>
      )}
      {options.tipsEnabled && (
        <fieldset className="cw-tips">
          <legend>Bahşiş</legend>
          <div className="cw-tips__grid">
            {TIP_RATES.map((rate) => (
              <button key={rate} type="button" className="cw-chip" aria-pressed={rate === tipRate} onClick={() => setTipRate(rate)} style={{ justifyContent: 'center' }}>
                {rate === 0 ? 'Yok' : `%${rate}`}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="cw-pay__grid">
        <FormField id="pay-name" label="Ad" required><Input autoComplete="given-name" maxLength={60} {...field('name')} /></FormField>
        <FormField id="pay-surname" label="Soyad" required><Input autoComplete="family-name" maxLength={60} {...field('surname')} /></FormField>
      </div>
      <FormField id="pay-email" label="E-posta" required><Input type="email" autoComplete="email" maxLength={120} {...field('email')} /></FormField>
      <FormField id="pay-phone" label="Telefon" required><Input type="tel" autoComplete="tel" maxLength={20} {...field('phone')} /></FormField>
      <p className="cw-fineprint" style={{ display: 'flex', gap: 'var(--ro-space-2)', margin: 'var(--ro-space-2) 0 var(--ro-space-3)' }}>
        <Icon name="lock" size={14} />
        <span>Kart bilgilerinizi iyzico&apos;nun güvenli sayfasında gireceksiniz. Bu bilgiler yalnızca ödeme için iyzico&apos;ya iletilir, burada saklanmaz.</span>
      </p>
      {error && <Alert tone="danger" role="alert" style={{ marginBottom: 'var(--ro-space-3)' }}>{error}</Alert>}
      <Button type="submit" variant="primary" size="lg" loading={isBusy} disabled={isBusy} className="cw-block">
        {amount ? `${formatCurrency(amount + tip, currency)} Öde` : 'Öde'}
      </Button>
    </form>
  );
};
