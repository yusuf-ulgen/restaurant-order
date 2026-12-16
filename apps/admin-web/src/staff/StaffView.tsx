import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BottomSheet, Button, Card, EmptyState, Spinner } from '@restaurant-order/ui';
import { StaffMemberDto, StaffStatus } from '@restaurant-order/contracts';
import { apiRequest, ApiRequestError } from '../apiRequest';
import { useAuth } from '../auth/AuthContext';
import { useAdminConfig } from '../config/AdminConfigContext';
import { manageableRoles, PinForm, ROLE_LABELS, StaffForm, StaffFormValues } from './StaffForms';

type Sheet = { kind: 'invite' } | { kind: 'edit' | 'pin' | 'status'; staff: StaffMemberDto };

const STATUS_LABELS: Record<StaffStatus, string> = { Active: 'Etkin', Suspended: 'Askıda', Disabled: 'Kapalı' };
const touch: React.CSSProperties = { minHeight: '44px' };

/** ADM-06: personel daveti, adı, rolü, durumu ve PIN'i. */
export const StaffView: React.FC = () => {
  const { user } = useAuth();
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  const [staff, setStaff] = useState<StaffMemberDto[] | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const roles = manageableRoles(user?.role);

  const load = useCallback(async () => {
    if (!selectedBranchId) return;
    try {
      setStaff(await apiRequest<StaffMemberDto[]>(`/api/v1/staff?branchId=${selectedBranchId}`));
    } catch {
      setStaff((current) => current ?? []);
      setMessage({ text: 'Personel listesi yüklenemedi.', isError: true });
    }
  }, [selectedBranchId]);

  useEffect(() => {
    setStaff(null);
    setMessage(null);
    void load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    setIsBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ text: success, isError: false });
      setSheet(null);
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setMessage({
        text: status === 409 ? 'Kayıt başka bir kullanıcı tarafından değiştirilmiş. Güncel bilgiler yüklendi.' : status === 403 ? 'Bu personeli yönetme yetkiniz yok.' : failure,
        isError: true,
      });
      setSheet(null);
    }
    await load();
    setIsBusy(false);
  };

  const invite = (v: StaffFormValues) => run(
    () => apiRequest('/api/v1/staff/invite', { method: 'POST', body: { email: v.email, role: v.role, branchId: selectedBranchId, displayName: v.displayName || null } }),
    `${v.email} adresine davet gönderildi. Bağlantı 2 gün geçerlidir.`, 'Davet gönderilemedi. Kişi bu şubede zaten kayıtlı olabilir.');
  const update = (s: StaffMemberDto, v: StaffFormValues) => run(
    () => apiRequest(`/api/v1/staff/${s.userId}`, {
      method: 'PUT', headers: { 'If-Match': `"${s.concurrencyToken}"` }, body: { role: v.role, displayName: v.displayName || null, branchId: s.branchId },
    }), 'Personel bilgileri kaydedildi.', 'Personel bilgileri kaydedilemedi.');
  const setStatus = (s: StaffMemberDto, status: StaffStatus) => run(
    () => apiRequest(`/api/v1/staff/${s.userId}/status`, { method: 'POST', body: { status, branchId: s.branchId } }),
    status === 'Active' ? 'Personel yeniden etkinleştirildi.' : 'Personelin erişimi kapatıldı.', 'Durum değiştirilemedi.');
  const setPin = (s: StaffMemberDto, pin: string) => run(
    () => apiRequest('/api/v1/auth/pin/set', { method: 'POST', body: { userId: s.userId, branchId: s.branchId, pin } }), 'PIN kaydedildi.', 'PIN kaydedilemedi.');
  const resend = (s: StaffMemberDto) => run(
    () => apiRequest(`/api/v1/staff/${s.userId}/resend-invitation`, { method: 'POST', body: { branchId: s.branchId } }),
    'Yeni davet gönderildi. Önceki bağlantı artık çalışmaz.', 'Davet gönderilemedi.');

  const title = !sheet ? '' : sheet.kind === 'invite' ? 'Personel Davet Et' : `${sheet.staff.displayName || sheet.staff.email}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--ro-space-3)' }}>
        <div>
          <h2 style={{ margin: 0 }}>Personel</h2>
          <p style={{ margin: 0, color: 'var(--ro-color-text-secondary)' }}>{selectedBranch?.name}</p>
        </div>
        {roles.length > 0 && <Button variant="primary" onClick={() => setSheet({ kind: 'invite' })} style={touch}>Personel Davet Et</Button>}
      </div>
      {message && <p role={message.isError ? 'alert' : 'status'} style={{ margin: 0, color: message.isError ? 'var(--ro-color-error)' : undefined }}>{message.text}</p>}

      {staff === null ? <Spinner size="md" /> : staff.length === 0 ? (
        <Card padding="md"><EmptyState title="Personel yok" description="Garson, kasa ve mutfak personelinizi e-postayla davet edin." /></Card>
      ) : staff.map((s) => {
        const isSelf = s.userId === user?.userId;
        const canManage = !isSelf && roles.includes(s.role);
        return (
          <Card key={`${s.userId}-${s.createdAtUtc}`} padding="md">
            <article aria-label={s.displayName || s.email} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--ro-space-3)' }}>
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{s.displayName || s.email}</strong>{' '}
                <Badge variant={s.status === 'Active' ? 'success' : 'neutral'}>{STATUS_LABELS[s.status]}</Badge>{' '}
                {s.isInvitationPending && <Badge variant="warning">Davet bekliyor</Badge>}
                <div>{ROLE_LABELS[s.role]}{s.displayName ? ` · ${s.email}` : ''} · {s.hasPin ? 'PIN tanımlı' : 'PIN yok'}</div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {canManage && s.isInvitationPending && s.status === 'Active' && <Button variant="outline" disabled={isBusy} onClick={() => void resend(s)} style={touch}>Yeniden Davet Et</Button>}
                {(canManage || isSelf) && s.status === 'Active' && <Button variant="outline" disabled={isBusy} onClick={() => setSheet({ kind: 'pin', staff: s })} style={touch}>PIN Belirle</Button>}
                {canManage && <Button variant="outline" disabled={isBusy} onClick={() => setSheet({ kind: 'edit', staff: s })} style={touch}>Düzenle</Button>}
                {canManage && (s.status === 'Active'
                  ? <Button variant="danger" disabled={isBusy} onClick={() => setSheet({ kind: 'status', staff: s })} style={touch}>Erişimi Kapat</Button>
                  : <Button variant="outline" disabled={isBusy} onClick={() => void setStatus(s, 'Active')} style={touch}>Yeniden Etkinleştir</Button>)}
              </div>
            </article>
          </Card>
        );
      })}

      <BottomSheet isOpen={sheet !== null} onClose={() => setSheet(null)} title={title}>
        {sheet?.kind === 'invite' && <StaffForm roles={roles} isBusy={isBusy} onSubmit={(v) => void invite(v)} />}
        {sheet?.kind === 'edit' && <StaffForm staff={sheet.staff} roles={roles} isBusy={isBusy} onSubmit={(v) => void update(sheet.staff, v)} />}
        {sheet?.kind === 'pin' && <PinForm isBusy={isBusy} onSubmit={(pin) => void setPin(sheet.staff, pin)} />}
        {sheet?.kind === 'status' && (
          <div>
            <p>Personelin açık oturumları hemen kapanır ve yeniden giriş yapamaz. Geçmiş kayıtları silinmez.</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <Button variant="outline" onClick={() => setSheet(null)} style={touch}>Vazgeç</Button>
              <Button variant="outline" disabled={isBusy} onClick={() => void setStatus(sheet.staff, 'Suspended')} style={touch}>Geçici olarak askıya al</Button>
              <Button variant="danger" disabled={isBusy} onClick={() => void setStatus(sheet.staff, 'Disabled')} style={touch}>İşten ayrıldı, kapat</Button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
