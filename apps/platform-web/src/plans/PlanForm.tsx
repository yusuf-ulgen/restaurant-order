import React, { useState } from 'react';
import { SavePlanRequest, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { Button, Checkbox, FormField, Input, Select } from '@restaurant-order/ui';
import { ErrorText } from '../Feedback';
import { hundredths, parseHundredths } from '../format';

const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'].map((c) => ({ value: c, label: c }));
const AMOUNT_HINT = 'Tutarı 1500 veya 1500,50 biçiminde yazın.';

interface PlanFormProps {
  plan?: SubscriptionPlanDto;
  isBusy: boolean;
  error: string | null;
  onSubmit: (request: SavePlanRequest) => void;
}

export const PlanForm: React.FC<PlanFormProps> = ({ plan, isBusy, error, onSubmit }) => {
  const [values, setValues] = useState({
    name: plan?.name ?? '', fee: hundredths(plan?.monthlyFeeMinorUnits ?? 0), currency: plan?.currency ?? 'TRY',
    commission: hundredths(plan?.commissionBasisPoints ?? 0), fixedFee: hundredths(plan?.fixedFeeMinorUnits ?? 0),
  });
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof values, string>>>({});
  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues({ ...values, [key]: e.target.value }),
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const fee = parseHundredths(values.fee);
    const commission = parseHundredths(values.commission);
    const fixedFee = parseHundredths(values.fixedFee);
    const next: typeof errors = {};
    if (!values.name.trim()) next.name = 'Plan adını yazın.';
    if (fee === null) next.fee = AMOUNT_HINT;
    if (commission === null || commission > 10_000) next.commission = '0 ile 100 arasında bir oran yazın.';
    if (fixedFee === null) next.fixedFee = AMOUNT_HINT;
    setErrors(next);
    if (fee === null || commission === null || fixedFee === null || Object.keys(next).length > 0) return;
    onSubmit({ name: values.name.trim(), monthlyFeeMinorUnits: fee, currency: values.currency, commissionBasisPoints: commission, fixedFeeMinorUnits: fixedFee, isActive });
  };

  return (
    <form onSubmit={handleSubmit} aria-label={plan ? 'Planı düzenle' : 'Yeni plan'} noValidate>
      <FormField id="plan-name" label="Plan adı" required error={errors.name}><Input maxLength={80} {...field('name')} /></FormField>
      <div className="pc-form-row">
        <FormField id="plan-fee" label="Aylık ücret" error={errors.fee}><Input inputMode="decimal" {...field('fee')} /></FormField>
        <FormField id="plan-currency" label="Para birimi"><Select options={CURRENCIES} {...field('currency')} /></FormField>
      </div>
      <div className="pc-form-row">
        <FormField id="plan-commission" label="Çevrim içi ödeme komisyonu (%)" error={errors.commission}><Input inputMode="decimal" {...field('commission')} /></FormField>
        <FormField id="plan-fixed" label="Ödeme başına sabit ücret" error={errors.fixedFee}><Input inputMode="decimal" {...field('fixedFee')} /></FormField>
      </div>
      <Checkbox id="plan-active" label="Yeni işletmelere açık" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
      {error && <ErrorText>{error}</ErrorText>}
      <div className="pc-form-actions" style={{ marginTop: 'var(--ro-space-4)' }}>
        <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy}>Planı kaydet</Button>
      </div>
    </form>
  );
};
