import React, { useState } from 'react';
import { CreateTenantRequest, PlatformTenantDto, PlatformTenantPageDto, SubscriptionPlanDto, TenantStatus } from '@restaurant-order/contracts';
import { Badge, Button, Card, FormField, Input, Modal, Select } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { ErrorText, PageTitle, Remote } from '../Feedback';
import { date } from '../format';
import { AdminInviteForm, PlanPicker, StatusForm } from './TenantActions';
import { TenantForm } from './TenantForm';

const STATUS: Record<TenantStatus, { label: string; variant: 'success' | 'warning' | 'neutral' }> = {
  Active: { label: 'Etkin', variant: 'success' },
  Suspended: { label: 'Askıda', variant: 'warning' },
  Closed: { label: 'Kapalı', variant: 'neutral' },
};

type ActionKind = 'suspend' | 'activate' | 'plan' | 'invite';
const ACTION_TITLES: Record<ActionKind, string> = { suspend: 'askıya al', activate: 'yeniden aç', plan: 'plan', invite: 'yönetici davet et' };

const TenantCard: React.FC<{ tenant: PlatformTenantDto; onAction: (kind: ActionKind) => void }> = ({ tenant, onAction }) => (
  <Card padding="md">
    <article aria-label={tenant.name} style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--ro-space-3)', justifyContent: 'space-between', alignItems: 'center' }}>
      <div style={{ minWidth: 0 }}>
        <strong style={{ overflowWrap: 'anywhere' }}>{tenant.name}</strong> <Badge variant={STATUS[tenant.status].variant}>{STATUS[tenant.status].label}</Badge>
        <div style={{ color: 'var(--ro-color-text-secondary)', overflowWrap: 'anywhere' }}>
          {tenant.slug} · {tenant.activeBranches} şube · {tenant.openTables} açık masa · {tenant.planName ?? 'Plan seçilmedi'} · {date(tenant.createdAtUtc)}
        </div>
      </div>
      {tenant.status !== 'Closed' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--ro-space-2)' }}>
          <Button variant="outline" onClick={() => onAction('invite')}>Yönetici Davet Et</Button>
          <Button variant="outline" onClick={() => onAction('plan')}>Plan</Button>
          {tenant.status === 'Active'
            ? <Button variant="danger" onClick={() => onAction('suspend')}>Askıya Al</Button>
            : <Button variant="primary" onClick={() => onAction('activate')}>Yeniden Aç</Button>}
        </div>
      )}
    </article>
  </Card>
);

export const TenantsView: React.FC = () => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ search: '', status: '', page: 1 });
  const [isCreating, setIsCreating] = useState(false);
  const [action, setAction] = useState<{ kind: ActionKind; tenant: PlatformTenantDto } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tenants = useRemote<PlatformTenantPageDto>(`/platform/tenants?${new URLSearchParams({ search: filter.search, status: filter.status, page: String(filter.page) })}`);
  const plans = useRemote<SubscriptionPlanDto[]>('/platform/plans');

  const clearMessages = () => {
    setError(null);
    setNotice(null);
  };
  const close = () => {
    setIsCreating(false);
    setAction(null);
  };
  const run = async (request: () => Promise<unknown>, done: string, messages?: Record<number, string>) => {
    setIsBusy(true);
    setError(null);
    try {
      await request();
      close();
      setNotice(done);
      plans.reload();
    } catch (e) {
      setError(errorText(e, messages));
    } finally {
      setIsBusy(false);
      tenants.reload();
    }
  };

  const create = (body: CreateTenantRequest) =>
    run(() => api('/platform/tenants', { method: 'POST', body }), `${body.name} açıldı. Yöneticiye davet gönderildi.`, { 409: 'Bu işletme kodu kullanılıyor. Başka bir kod yazın.' });
  const setStatus = (tenant: PlatformTenantDto, status: TenantStatus, reason: string) =>
    run(() => api(`/platform/tenants/${tenant.id}/status`, { method: 'PUT', ifMatch: tenant.concurrencyToken, body: { status, reason: reason || null } }),
      status === 'Suspended' ? `${tenant.name} askıya alındı.` : `${tenant.name} yeniden açıldı.`);
  const setPlan = (tenant: PlatformTenantDto, planId: string) =>
    run(() => api(`/platform/tenants/${tenant.id}/plan`, { method: 'PUT', body: { planId } }), `${tenant.name} planı kaydedildi.`);

  const invite = (tenant: PlatformTenantDto, email: string, name: string) =>
    run(() => api(`/platform/tenants/${tenant.id}/admin-invitation`, { method: 'POST', body: { email, name: name || null } }), `${email} adresine davet gönderildi.`,
      { 400: 'Bu kişi daveti zaten kabul etmiş. Parolasını giriş ekranındaki “Parolamı unuttum” ile yenileyebilir.' });

  const renderAction = (kind: ActionKind, t: PlatformTenantDto) => {
    if (kind === 'plan') return <PlanPicker tenant={t} plans={plans.data ?? []} isBusy={isBusy} onSubmit={(planId) => void setPlan(t, planId)} />;
    if (kind === 'invite') return <AdminInviteForm isBusy={isBusy} onSubmit={(email, name) => void invite(t, email, name)} />;
    return <StatusForm tenant={t} isSuspend={kind === 'suspend'} isBusy={isBusy} onSubmit={(reason) => void setStatus(t, kind === 'suspend' ? 'Suspended' : 'Active', reason)} />;
  };

  // Pencere açıkken liste yenilenirse en güncel kayıt kullanılır.
  const target = action && (tenants.data?.items.find((t) => t.id === action.tenant.id) ?? action.tenant);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setFilter({ ...filter, search: search.trim(), page: 1 });
  };

  return (
    <section>
      <PageTitle title="İşletmeler" description="Platformdaki restoranlar" action={<Button variant="primary" onClick={() => { clearMessages(); setIsCreating(true); }}>Yeni İşletme</Button>} />
      {notice && <p role="status" style={{ color: 'var(--ro-color-success-text)' }}>{notice}</p>}
      <form onSubmit={handleSearch} style={{ display: 'flex', flexWrap: 'wrap', gap: '0 var(--ro-space-3)', alignItems: 'flex-end' }}>
        <FormField id="tenant-search" label="Ad veya kod" style={{ flex: '1 1 220px' }}><Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></FormField>
        <FormField id="tenant-status" label="Durum">
          <Select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })} options={[{ value: '', label: 'Tümü' }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
        </FormField>
        <Button type="submit" variant="outline" style={{ minHeight: '44px', marginBottom: 'var(--ro-space-4)' }}>Ara</Button>
      </form>
      <Remote remote={tenants}>
        {({ items, totalCount, page, pageSize }) => (
          <>
            <p>{totalCount === 0 ? 'Bu koşullara uyan işletme yok.' : `${totalCount} işletme`}</p>
            <div style={{ display: 'grid', gap: 'var(--ro-space-3)' }}>
              {items.map((t) => <TenantCard key={t.id} tenant={t} onAction={(kind) => { clearMessages(); setAction({ kind, tenant: t }); }} />)}
            </div>
            {totalCount > pageSize && (
              <nav aria-label="Sayfalar" style={{ display: 'flex', gap: 'var(--ro-space-3)', alignItems: 'center', marginTop: 'var(--ro-space-4)' }}>
                <Button variant="outline" disabled={page === 1} onClick={() => setFilter({ ...filter, page: page - 1 })}>Önceki</Button>
                <span>{page} / {Math.ceil(totalCount / pageSize)}</span>
                <Button variant="outline" disabled={page * pageSize >= totalCount} onClick={() => setFilter({ ...filter, page: page + 1 })}>Sonraki</Button>
              </nav>
            )}
          </>
        )}
      </Remote>
      <Modal isOpen={isCreating} onClose={close} title="Yeni işletme">
        <TenantForm plans={plans.data ?? []} isBusy={isBusy} error={error} onSubmit={(body) => void create(body)} />
      </Modal>
      {action && target && (
        <Modal isOpen onClose={close} title={`${target.name}: ${ACTION_TITLES[action.kind]}`}>
          {renderAction(action.kind, target)}
          {error && <ErrorText>{error}</ErrorText>}
        </Modal>
      )}
    </section>
  );
};
