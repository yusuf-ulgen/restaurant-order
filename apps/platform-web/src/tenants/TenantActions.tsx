import React, { useState } from 'react';
import { PlatformTenantDto, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { Button, FormField, Input, Select, Textarea } from '@restaurant-order/ui';
import { isEmail } from '../format';

interface StatusFormProps {
  tenant: PlatformTenantDto;
  isSuspend: boolean;
  isBusy: boolean;
  onSubmit: (reason: string) => void;
}

export const StatusForm: React.FC<StatusFormProps> = ({ tenant, isSuspend, isBusy, onSubmit }) => {
  const [reason, setReason] = useState('');
  const [isMissing, setIsMissing] = useState(false);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSuspend && !reason.trim()) return setIsMissing(true);
    onSubmit(reason.trim());
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {isSuspend ? (
        <p>
          Tüm personel oturumları hemen kapanır, giriş ve QR ile sipariş durur. Veriler silinmez.
          {tenant.openTables > 0 && <strong> Şu anda {tenant.openTables} açık masa var; yeniden açılana kadar hesapları kapatılamaz.</strong>}
        </p>
      ) : <p>Personel yeniden giriş yapabilir ve QR ile sipariş açılır.</p>}
      <FormField id="status-reason" label="Gerekçe" required={isSuspend} error={isMissing ? 'Gerekçe yazın.' : undefined} description="Denetim günlüğüne yazılır">
        <Textarea maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <Button type="submit" variant={isSuspend ? 'danger' : 'primary'} loading={isBusy} disabled={isBusy} style={{ minHeight: '44px' }}>{isSuspend ? 'Askıya Al' : 'Yeniden Aç'}</Button>
    </form>
  );
};

export const AdminInviteForm: React.FC<{ isBusy: boolean; onSubmit: (email: string, name: string) => void }> = ({ isBusy, onSubmit }) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const isValid = isEmail(email.trim());
    setIsInvalid(!isValid);
    if (isValid) onSubmit(email.trim(), name.trim());
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <p>Davet iki gün geçerlidir. Daveti bekleyen birinin adresini yazarsanız yeni bağlantı gönderilir, eskisi geçersiz olur.</p>
      <FormField id="invite-email" label="E-posta" required error={isInvalid ? 'Geçerli bir e-posta adresi yazın.' : undefined}><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></FormField>
      <FormField id="invite-name" label="Ad"><Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></FormField>
      <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ minHeight: '44px' }}>Davet Gönder</Button>
    </form>
  );
};

interface PlanPickerProps {
  tenant: PlatformTenantDto;
  plans: SubscriptionPlanDto[];
  isBusy: boolean;
  onSubmit: (planId: string) => void;
}

export const PlanPicker: React.FC<PlanPickerProps> = ({ tenant, plans, isBusy, onSubmit }) => {
  const open = plans.filter((p) => p.isActive);
  const [planId, setPlanId] = useState(open.find((p) => p.id === tenant.planId)?.id ?? open[0]?.id ?? '');
  if (open.length === 0) return <p>Açık plan yok. Önce “Planlar ve Gelir” ekranından plan ekleyin.</p>;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSubmit(planId);
  };

  return (
    <form onSubmit={handleSubmit}>
      <FormField id="tenant-plan-change" label="Plan"><Select value={planId} onChange={(e) => setPlanId(e.target.value)} options={open.map((p) => ({ value: p.id, label: p.name }))} /></FormField>
      <Button type="submit" variant="primary" loading={isBusy} disabled={isBusy} style={{ minHeight: '44px' }}>Planı Kaydet</Button>
    </form>
  );
};
