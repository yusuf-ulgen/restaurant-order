import React, { useState } from 'react';
import { Button, FormField, Icon, Input, Select } from '@restaurant-order/ui';
import { BillDto, ManualPaymentMethod, RecordPaymentRequest, TipDestination } from '@restaurant-order/contracts';
import { formatMoney, nextEqualShare, parseMoney, percentOf } from './money';

type Mode = 'full' | 'equal' | 'items' | 'custom';

export interface PaymentFormProps {
  bill: BillDto;
  methods: ManualPaymentMethod[];
  isBusy: boolean;
  /** `true` dönerse ödeme kaydedilmiştir ve form sıfırlanır. */
  onSubmit: (request: RecordPaymentRequest) => Promise<boolean>;
}

const TIP_PERCENTAGES = [5, 10, 15, 20];

export const PaymentForm: React.FC<PaymentFormProps> = ({ bill, methods, isBusy, onSubmit }) => {
  const [selectedMethod, setMethod] = useState<ManualPaymentMethod | null>(null);
  const [mode, setMode] = useState<Mode>('full');
  const [people, setPeople] = useState(2);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [customAmount, setCustomAmount] = useState('');
  const [tipPercent, setTipPercent] = useState(0);
  const [customTip, setCustomTip] = useState('');
  const [tipTo, setTipTo] = useState<TipDestination | null>(null);
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  const method = selectedMethod && methods.includes(selectedMethod) ? selectedMethod : methods[0];
  const unpaidLines = bill.lines.filter((l) => l.remainingUnitAmounts.length > 0);
  // Hesap arada değiştiyse seçim, kalan adedi aşamaz.
  const items = unpaidLines
    .map((l) => ({ line: l, quantity: Math.min(quantities[l.orderItemId] ?? 0, l.remainingUnitAmounts.length) }))
    .filter((i) => i.quantity > 0);

  const amount: number | null =
    mode === 'full' ? bill.balanceMinorUnits
    : mode === 'equal' ? nextEqualShare(bill.balanceMinorUnits, people)
    : mode === 'custom' ? parseMoney(customAmount)
    : items.reduce((sum, i) => sum + i.line.remainingUnitAmounts.slice(0, i.quantity).reduce((a, b) => a + b, 0), 0);
  const tip = !bill.tipsEnabled ? 0 : customTip.trim() ? parseMoney(customTip) : percentOf(amount ?? 0, tipPercent);
  const tipDestination: TipDestination = bill.assignedWaiterId ? (tipTo ?? 'Waiter') : 'Pool';
  const tenderedAmount = method === 'Cash' && tendered.trim() ? parseMoney(tendered) : undefined;
  const due = (amount ?? 0) + (tip ?? 0);
  const money = (value: number) => formatMoney(value, bill.currency);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!method) return;
    if (!amount || amount > bill.balanceMinorUnits) return setError(`Tutar 0'dan büyük ve en çok ${money(bill.balanceMinorUnits)} olmalıdır.`);
    if (tip === null) return setError('Bahşiş tutarı geçersiz.');
    if (tip > amount) return setError(`Bahşiş en çok ödenen tutar kadar (${money(amount)}) olabilir.`);
    if (tenderedAmount === null || (tenderedAmount !== undefined && tenderedAmount < due)) {
      return setError(`Alınan nakit en az ${money(due)} olmalıdır.`);
    }

    setError(null);
    const saved = await onSubmit({
      method,
      amountMinorUnits: amount,
      tipMinorUnits: tip,
      tipDestination: tip > 0 ? tipDestination : null,
      cashTenderedMinorUnits: tenderedAmount ?? null,
      reference: method === 'ExternalPos' && reference.trim() ? reference.trim() : null,
      items: mode === 'items' ? items.map((i) => ({ orderItemId: i.line.orderItemId, quantity: i.quantity })) : [],
    });
    if (!saved) return;
    if (mode === 'equal') setPeople((p) => Math.max(1, p - 1));
    setQuantities({});
    setCustomAmount('');
    setTipPercent(0);
    setCustomTip('');
    setTendered('');
    setReference('');
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} aria-label="Ödeme al" className="ops-stack">
      <h4 className="ops-section__title" style={{ fontSize: 'var(--ro-font-size-md)' }}>Ödeme al</h4>
      <div role="group" aria-label="Ödeme yöntemi" className="ops-actions ops-actions--fill">
        {methods.map((m) => (
          <Button key={m} type="button" variant={m === method ? 'primary' : 'outline'} aria-pressed={m === method} onClick={() => setMethod(m)} style={{ minHeight: '48px' }}>
            <Icon name={m === 'Cash' ? 'cash' : 'card'} size={18} />
            {m === 'Cash' ? 'Nakit' : 'Kart (POS cihazı)'}
          </Button>
        ))}
      </div>

      {bill.splitEnabled && (
        <FormField id="payment-mode" label="Ödenecek kısım">
          <Select
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
            options={[
              { value: 'full', label: 'Kalanın tamamı' },
              { value: 'equal', label: 'Eşit böl' },
              { value: 'items', label: 'Ürüne göre', disabled: unpaidLines.length === 0 },
              { value: 'custom', label: 'Özel tutar' },
            ]}
          />
        </FormField>
      )}
      {mode === 'equal' && (
        <FormField id="payment-people" label="Kalan borcu ödeyecek kişi sayısı">
          <Input type="number" min={1} max={50} value={people} onChange={(e) => setPeople(Math.min(50, Math.max(1, parseInt(e.target.value, 10) || 1)))} />
        </FormField>
      )}
      {mode === 'custom' && (
        <FormField id="payment-amount" label="Tutar">
          <Input inputMode="decimal" placeholder="0,00" value={customAmount} onChange={(e) => setCustomAmount(e.target.value)} />
        </FormField>
      )}
      {mode === 'items' && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Ödenecek ürünler">
          {unpaidLines.map((line) => {
            const quantity = Math.min(quantities[line.orderItemId] ?? 0, line.remainingUnitAmounts.length);
            const change = (delta: number) => setQuantities((q) => ({ ...q, [line.orderItemId]: quantity + delta }));
            return (
              <li key={line.orderItemId} className="ops-split-line">
                <span>{line.itemName}</span>
                <Button type="button" variant="outline" size="sm" aria-label={`${line.itemName} azalt`} disabled={quantity === 0} onClick={() => change(-1)} style={{ minHeight: '44px', minWidth: '44px' }}><Icon name="minus" size={18} /></Button>
                <span aria-live="polite" className="ro-figure" style={{ minWidth: '3.5em', textAlign: 'center', fontSize: 'var(--ro-font-size-lg)' }}>{quantity} / {line.remainingUnitAmounts.length}</span>
                <Button type="button" variant="outline" size="sm" aria-label={`${line.itemName} artır`} disabled={quantity >= line.remainingUnitAmounts.length} onClick={() => change(1)} style={{ minHeight: '44px', minWidth: '44px' }}><Icon name="plus" size={18} /></Button>
              </li>
            );
          })}
        </ul>
      )}

      {bill.tipsEnabled && (
        <fieldset className="ops-fieldset">
          <legend>Bahşiş</legend>
          <div className="ops-actions">
            {[0, ...TIP_PERCENTAGES].map((p) => {
              const isSelected = !customTip.trim() && tipPercent === p;
              return (
                <Button
                  key={p} type="button" size="sm" variant={isSelected ? 'primary' : 'outline'} aria-pressed={isSelected} style={{ minHeight: '44px' }}
                  onClick={() => {
                    setTipPercent(p);
                    setCustomTip('');
                  }}
                >
                  {p === 0 ? 'Yok' : `%${p}`}
                </Button>
              );
            })}
          </div>
          <FormField id="payment-tip" label="Özel bahşiş">
            <Input inputMode="decimal" placeholder="0,00" value={customTip} onChange={(e) => setCustomTip(e.target.value)} />
          </FormField>
          {bill.assignedWaiterId ? (
            <FormField id="payment-tip-destination" label="Bahşişin gideceği yer">
              <Select
                value={tipDestination}
                onChange={(e) => setTipTo(e.target.value as TipDestination)}
                options={[{ value: 'Waiter', label: 'Masanın garsonu' }, { value: 'Pool', label: 'Ortak havuz' }]}
              />
            </FormField>
          ) : (
            <p className="ops-muted" style={{ margin: 0 }}>Masaya garson atanmadığı için bahşiş ortak havuza gider.</p>
          )}
        </fieldset>
      )}

      {method === 'Cash' ? (
        <FormField id="payment-tendered" label="Alınan nakit (isteğe bağlı)">
          <Input inputMode="decimal" placeholder="0,00" value={tendered} onChange={(e) => setTendered(e.target.value)} />
        </FormField>
      ) : (
        <FormField id="payment-reference" label="Slip / onay numarası (kart numarası yazmayın)">
          <Input maxLength={50} value={reference} onChange={(e) => setReference(e.target.value)} />
        </FormField>
      )}
      {tenderedAmount != null && tenderedAmount >= due && (
        <p className="ops-change">Para üstü: <strong className="ro-figure">{money(tenderedAmount - due)}</strong></p>
      )}

      {error && <p role="alert" className="ops-message ops-message--error">{error}</p>}
      <Button type="submit" variant="primary" size="lg" loading={isBusy} disabled={isBusy || !method} style={{ minHeight: '56px' }}>
        {money(due)} tahsil edildi olarak kaydet
      </Button>
    </form>
  );
};
