import React, { useState } from 'react';
import { CreateTenantRequest, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { Button, FormField, Input, Select } from '@restaurant-order/ui';
import { ErrorText } from '../Feedback';
import { isEmail, isSlug, toSlug } from '../format';

const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'].map((c) => ({ value: c, label: c }));
const TIMEZONES = [
  { value: 'Europe/Istanbul', label: 'İstanbul' },
  { value: 'Europe/Berlin', label: 'Berlin' },
  { value: 'Europe/London', label: 'Londra' },
  { value: 'Asia/Dubai', label: 'Dubai' },
  { value: 'America/New_York', label: 'New York' },
];
const EMPTY = { name: '', slug: '', brandName: '', branchName: 'Merkez', timezone: 'Europe/Istanbul', currency: 'TRY', adminEmail: '', adminName: '', planId: '' };

type Errors = Partial<Record<keyof CreateTenantRequest, string>>;

interface TenantFormProps {
  plans: SubscriptionPlanDto[];
  isBusy: boolean;
  error: string | null;
  onSubmit: (request: CreateTenantRequest) => void;
}

export const TenantForm: React.FC<TenantFormProps> = ({ plans, isBusy, error, onSubmit }) => {
  const [values, setValues] = useState(EMPTY);
  const [isSlugEdited, setIsSlugEdited] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const field = (key: keyof typeof EMPTY) => ({
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues({ ...values, [key]: e.target.value }),
  });
  const slug = isSlugEdited ? values.slug : toSlug(values.name);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const name = values.name.trim();
    const branchSlug = toSlug(values.branchName);
    const adminEmail = values.adminEmail.trim();
    const next: Errors = {};
    if (!name) next.name = 'İşletme adını yazın.';
    if (!isSlug(slug)) next.slug = 'Küçük harf, rakam ve tire kullanın; en az 2 karakter.';
    if (!isSlug(branchSlug)) next.branchName = 'Şube adı en az iki harf veya rakam içermelidir.';
    if (!isEmail(adminEmail)) next.adminEmail = 'Geçerli bir e-posta adresi yazın.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSubmit({
      name, slug, brandName: values.brandName.trim() || name, branchName: values.branchName.trim(), branchSlug, timezone: values.timezone,
      currency: values.currency, adminEmail, adminName: values.adminName.trim() || null, planId: values.planId || null,
    });
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Yeni işletme" noValidate>
      <fieldset className="pc-form-group">
        <legend>İşletme bilgileri</legend>
        <FormField id="tenant-name" label="İşletme adı" required error={errors.name}><Input maxLength={200} {...field('name')} /></FormField>
        <div className="pc-form-row">
          <FormField id="tenant-slug" label="İşletme kodu" required error={errors.slug} description="Personel girişte bu kodu yazar. Sonradan değiştirilemez.">
            <Input
              maxLength={64} value={slug} style={{ fontFamily: 'var(--ro-font-mono)' }}
              onChange={(e) => {
                setIsSlugEdited(true);
                setValues({ ...values, slug: e.target.value });
              }}
            />
          </FormField>
          <FormField id="tenant-brand" label="Marka adı" description="Boş bırakılırsa işletme adı kullanılır"><Input maxLength={200} {...field('brandName')} /></FormField>
        </div>
      </fieldset>
      <fieldset className="pc-form-group">
        <legend>Şube ve bölge</legend>
        <FormField id="tenant-branch" label="İlk şube" required error={errors.branchName}><Input maxLength={200} {...field('branchName')} /></FormField>
        <div className="pc-form-row">
          <FormField id="tenant-timezone" label="Saat dilimi"><Select options={TIMEZONES} {...field('timezone')} /></FormField>
          <FormField id="tenant-currency" label="Para birimi"><Select options={CURRENCIES} {...field('currency')} /></FormField>
        </div>
      </fieldset>
      <fieldset className="pc-form-group">
        <legend>Plan ve yönetici</legend>
        <FormField id="tenant-plan" label="Plan">
          <Select options={[{ value: '', label: 'Sonra seçilecek' }, ...plans.filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.name }))]} {...field('planId')} />
        </FormField>
        <div className="pc-form-row">
          <FormField id="tenant-admin-email" label="Yönetici e-postası" required error={errors.adminEmail} description="Hesap kurulum bağlantısı bu adrese gönderilir">
            <Input type="email" {...field('adminEmail')} />
          </FormField>
          <FormField id="tenant-admin-name" label="Yönetici adı"><Input maxLength={80} {...field('adminName')} /></FormField>
        </div>
      </fieldset>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="pc-form-actions">
        <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy}>İşletmeyi aç</Button>
      </div>
    </form>
  );
};
