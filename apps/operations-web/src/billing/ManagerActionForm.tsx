import React, { useState } from 'react';
import { Button, FormField, Input, Select } from '@restaurant-order/ui';
import { ApplyDiscountRequest, BillPaymentDto, RefundPaymentRequest, SupervisorApproval } from '@restaurant-order/contracts';
import { SupervisorSelect } from '../auth/SupervisorSelect';
import { formatMoney, parseMoney, toMoneyInput } from './money';

interface CommonProps {
  /** Oturumdaki rol yetkili değilse şube müdürünün kimliği ve PIN'i istenir. */
  needsApproval: boolean;
  branchId: string;
  currency: string;
  isBusy: boolean;
  onCancel: () => void;
}

export type ManagerActionFormProps = CommonProps &
  (
    | { action: 'discount'; onSubmit: (request: ApplyDiscountRequest) => Promise<boolean> }
    | { action: 'refund'; payment: BillPaymentDto; onSubmit: (request: RefundPaymentRequest) => Promise<boolean> }
  );

/** İndirim ve iade: ikisi de gerekçe ve yönetici yetkisi ister. */
export const ManagerActionForm: React.FC<ManagerActionFormProps> = (props) => {
  const { needsApproval, branchId, currency, isBusy, onCancel } = props;
  const payment = props.action === 'refund' ? props.payment : null;
  const refundable = payment ? payment.amountMinorUnits - payment.refundedAmountMinorUnits : 0;
  const refundableTip = payment ? payment.tipMinorUnits - payment.refundedTipMinorUnits : 0;

  const [type, setType] = useState<'Percent' | 'Amount'>('Percent');
  const [value, setValue] = useState(payment ? toMoneyInput(refundable) : '');
  const [tip, setTip] = useState(payment ? toMoneyInput(refundableTip) : '');
  const [reason, setReason] = useState('');
  const [managerId, setManagerId] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    // Yüzde de iki ondalıklı okunur: %12,5 → 1250 baz puan.
    const amount = parseMoney(value);
    const tipAmount = refundableTip > 0 ? parseMoney(tip) : 0;
    if (!reason.trim()) return setError('Gerekçe yazın.');
    if (needsApproval && (!managerId.trim() || pin.length !== 4)) return setError('Onay verecek müdürü seçin ve 4 haneli PIN girin.');
    const approval: SupervisorApproval = needsApproval ? { supervisorUserId: managerId.trim(), supervisorPin: pin } : {};

    let saved: boolean;
    if (props.action === 'discount') {
      if (!amount || (type === 'Percent' && amount > 10000)) return setError('İndirim değeri geçersiz.');
      setError(null);
      saved = await props.onSubmit({ type, value: amount, reason: reason.trim(), ...approval });
    } else {
      if (amount === null || tipAmount === null || amount + tipAmount === 0 || amount > refundable || tipAmount > refundableTip) {
        return setError(`En çok ${formatMoney(refundable, currency)} ödeme ve ${formatMoney(refundableTip, currency)} bahşiş iade edilebilir.`);
      }
      setError(null);
      saved = await props.onSubmit({ amountMinorUnits: amount, tipMinorUnits: tipAmount, reason: reason.trim(), ...approval });
    }

    // PIN, sonuç ne olursa olsun ekranda ve bellekte tutulmaz.
    if (!saved) setPin('');
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label={payment ? 'İade' : 'İndirim'}
      style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', border: '1px solid var(--ro-color-warning-border)', backgroundColor: 'var(--ro-color-warning-subtle)', borderRadius: '8px' }}
    >
      <strong>{payment ? 'Ödemeyi İade Et' : 'İndirim Uygula'}</strong>
      {payment?.method === 'Online' && <span>Tutar müşterinin kartına iyzico üzerinden iade edilir. Yansıması birkaç gün sürebilir.</span>}
      {!payment && (
        <FormField id="discount-type" label="İndirim türü">
          <Select value={type} onChange={(e) => setType(e.target.value as 'Percent' | 'Amount')} options={[{ value: 'Percent', label: 'Yüzde' }, { value: 'Amount', label: 'Tutar' }]} />
        </FormField>
      )}
      <FormField id="manager-action-value" label={payment ? 'İade tutarı' : type === 'Percent' ? 'Yüzde' : 'İndirim tutarı'}>
        <Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      {refundableTip > 0 && (
        <FormField id="manager-action-tip" label="İade edilecek bahşiş">
          <Input inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} />
        </FormField>
      )}
      <FormField id="manager-action-reason" label="Gerekçe">
        <Input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {needsApproval && (
        <>
          <FormField id="manager-action-user" label="Onay verecek müdür">
            <SupervisorSelect branchId={branchId} value={managerId} onChange={setManagerId} />
          </FormField>
          <FormField id="manager-action-pin" label="Yönetici PIN'i">
            <Input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          </FormField>
        </>
      )}
      {error && <p role="alert" style={{ margin: 0, color: 'var(--ro-color-error-text)' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '8px' }}>
        <Button type="button" variant="outline" disabled={isBusy} onClick={onCancel} style={{ minHeight: '44px' }}>Vazgeç</Button>
        <Button type="submit" variant="danger" loading={isBusy} disabled={isBusy} style={{ minHeight: '44px', flex: 1 }}>
          {payment ? 'İadeyi Kaydet' : 'İndirimi Uygula'}
        </Button>
      </div>
    </form>
  );
};
