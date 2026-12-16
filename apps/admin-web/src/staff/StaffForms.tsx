import React, { useState } from 'react';
import { Button, FormField, Input, Select } from '@restaurant-order/ui';
import { StaffMemberDto, StaffRole } from '@restaurant-order/contracts';

export const ROLE_LABELS: Record<StaffRole, string> = {
  RestaurantAdmin: 'Restoran Yöneticisi',
  BranchManager: 'Şube Müdürü',
  Cashier: 'Kasa',
  Waiter: 'Garson',
  Kitchen: 'Mutfak',
  Bar: 'Bar',
};

/** Sunucudaki kuralın karşılığı: kimse kendi düzeyindeki veya üstündeki personeli yönetemez. */
export function manageableRoles(actorRole?: string): StaffRole[] {
  const floor: StaffRole[] = ['Waiter', 'Cashier', 'Kitchen', 'Bar'];
  if (actorRole === 'RestaurantAdmin') return ['BranchManager', ...floor];
  return actorRole === 'BranchManager' ? floor : [];
}

export interface StaffFormValues {
  email: string;
  displayName: string;
  role: StaffRole;
}

export const StaffForm: React.FC<{ staff?: StaffMemberDto; roles: StaffRole[]; isBusy: boolean; onSubmit: (values: StaffFormValues) => void }> = ({ staff, roles, isBusy, onSubmit }) => {
  const [values, setValues] = useState<StaffFormValues>({ email: staff?.email ?? '', displayName: staff?.displayName ?? '', role: staff?.role ?? 'Waiter' });
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!staff && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) return setError('Geçerli bir e-posta adresi yazın.');
    setError(null);
    onSubmit({ ...values, email: values.email.trim(), displayName: values.displayName.trim() });
  };

  return (
    <form onSubmit={handleSubmit} aria-label={staff ? 'Personeli düzenle' : 'Personel davet et'} noValidate>
      {!staff && (
        <FormField id="staff-email" label="E-posta" description="Hesap kurulum bağlantısı bu adrese gönderilir">
          <Input type="email" value={values.email} onChange={(e) => setValues({ ...values, email: e.target.value })} />
        </FormField>
      )}
      <FormField id="staff-name" label="Görünen ad" description="Mutfak ekranında ve fişlerde görünür">
        <Input maxLength={80} value={values.displayName} onChange={(e) => setValues({ ...values, displayName: e.target.value })} />
      </FormField>
      <FormField id="staff-role" label="Rol" description={staff ? 'Rol değişirse kişinin açık oturumları kapanır' : undefined}>
        <Select value={values.role} onChange={(e) => setValues({ ...values, role: e.target.value as StaffRole })} options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
      </FormField>
      {error && <p role="alert" style={{ color: 'var(--ro-color-error)' }}>{error}</p>}
      <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ width: '100%', minHeight: '44px' }}>{staff ? 'Kaydet' : 'Davet Gönder'}</Button>
    </form>
  );
};

export const PinForm: React.FC<{ isBusy: boolean; onSubmit: (pin: string) => void }> = ({ isBusy, onSubmit }) => {
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 4);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (pin.length !== 4) return setError('PIN 4 rakam olmalıdır.');
    if (pin !== repeat) return setError("PIN'ler aynı değil.");
    setError(null);
    onSubmit(pin);
  };

  return (
    <form onSubmit={handleSubmit} aria-label="PIN belirle" noValidate>
      <FormField id="staff-pin" label="Yeni PIN"><Input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} /></FormField>
      <FormField id="staff-pin-repeat" label="Yeni PIN (tekrar)"><Input type="password" inputMode="numeric" autoComplete="off" value={repeat} onChange={(e) => setRepeat(digits(e.target.value))} /></FormField>
      {error && <p role="alert" style={{ color: 'var(--ro-color-error)' }}>{error}</p>}
      <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ width: '100%', minHeight: '44px' }}>PIN'i Kaydet</Button>
    </form>
  );
};
