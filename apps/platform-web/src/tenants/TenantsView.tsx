import React, { useState } from 'react';
import { CreateTenantRequest, PlatformTenantDto, PlatformTenantPageDto, SubscriptionPlanDto, TenantStatus } from '@restaurant-order/contracts';
import { Button, FormField, Icon, Input, Modal, Select } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { ErrorText, Notice, PageTitle, Remote, Status, Tone } from '../Feedback';
import { date } from '../format';
import { AdminInviteForm, PlanPicker, StatusForm } from './TenantActions';
import { TenantForm } from './TenantForm';

const STATUS: Record<TenantStatus, { label: string; tone: Tone }> = {
  Active: { label: 'Etkin', tone: 'success' },
  Suspended: { label: 'Askıda', tone: 'warning' },
  Closed: { label: 'Kapalı', tone: 'neutral' },
};

type ActionKind = 'suspend' | 'activate' | 'plan' | 'invite';
const ACTION_TITLES: Record<ActionKind, string> = { suspend: 'İşletmeyi askıya al', activate: 'İşletmeyi yeniden aç', plan: 'Planı değiştir', invite: 'Yönetici davet et' };

const TenantRow: React.FC<{ tenant: PlatformTenantDto; onAction: (kind: ActionKind) => void }> = ({ tenant, onAction }) => (
  <tr aria-label={tenant.name}>
    <th scope="row">
      <span className="pc-name">{tenant.name}</span>
      <span className="pc-sub"><span className="pc-code">{tenant.slug}</span>, {date(tenant.createdAtUtc)} açıldı</span>
    </th>
    <td data-label="Durum"><Status tone={STATUS[tenant.status].tone}>{STATUS[tenant.status].label}</Status></td>
    <td data-label="Plan">{tenant.planName ?? <span className="pc-muted">Plan seçilmedi</span>}</td>
    <td className="pc-num" data-label="Şube">{tenant.activeBranches}</td>
    <td className="pc-num" data-label="Açık masa"><span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-lg)' }}>{tenant.openTables}</span></td>
    <td className="pc-cell-actions">
      {tenant.status !== 'Closed' && (
        <div className="pc-actions">
          <Button variant="ghost" size="sm" onClick={() => onAction('invite')}>Yönetici davet et</Button>
          <Button variant="ghost" size="sm" onClick={() => onAction('plan')}>Planı değiştir</Button>
          {tenant.status === 'Active'
            ? <Button variant="outline" size="sm" onClick={() => onAction('suspend')} style={{ color: 'var(--ro-color-error-text)' }}>Askıya al</Button>
            : <Button variant="outline" size="sm" onClick={() => onAction('activate')}>Yeniden aç</Button>}
        </div>
      )}
    </td>
  </tr>
);

const TenantTable: React.FC<{ items: PlatformTenantDto[]; onAction: (kind: ActionKind, tenant: PlatformTenantDto) => void }> = ({ items, onAction }) => (
  <div className="pc-scroll">
    <table className="pc-table pc-stack">
      <caption className="pc-sr">İşletmeler</caption>
      <thead>
        <tr>
          <th scope="col">İşletme</th>
          <th scope="col">Durum</th>
          <th scope="col">Plan</th>
          <th scope="col" className="pc-num">Şube</th>
          <th scope="col" className="pc-num">Açık masa</th>
          <th scope="col"><span className="pc-sr">İşlemler</span></th>
        </tr>
      </thead>
      <tbody>
        {items.map((t) => <TenantRow key={t.id} tenant={t} onAction={(kind) => onAction(kind, t)} />)}
      </tbody>
    </table>
  </div>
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

  const newTenant = (
    <Button variant="primary" onClick={() => { clearMessages(); setIsCreating(true); }}><Icon name="plus" size={18} />Yeni işletme</Button>
  );

  return (
    <section className="pc-page">
      <PageTitle title="İşletmeler" description="Platformdaki restoranlar. Askıya alma, plan ve yönetici daveti buradan yapılır." action={newTenant} />
      {notice && <Notice>{notice}</Notice>}
      <div className="pc-panel">
        <form onSubmit={handleSearch} className="pc-toolbar" role="search" aria-label="İşletme süzgeci">
          <FormField id="tenant-search" label="Ad veya kod" className="pc-grow"><Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></FormField>
          <FormField id="tenant-status" label="Durum">
            <Select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })} options={[{ value: '', label: 'Tümü' }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
          </FormField>
          <Button type="submit" variant="outline"><Icon name="search" size={18} />Ara</Button>
        </form>
        <Remote remote={tenants}>
          {({ items, totalCount, page, pageSize }) => (
            <>
              {totalCount === 0
                ? <p className="pc-empty">Bu koşullara uyan işletme yok. Aramayı değiştirin veya yeni bir işletme açın.</p>
                : <TenantTable items={items} onAction={(kind, t) => { clearMessages(); setAction({ kind, tenant: t }); }} />}
              <div className="pc-panel-foot">
                <span>{totalCount === 0 ? 'Sonuç yok' : `${totalCount} işletme`}</span>
                {totalCount > pageSize && (
                  <nav aria-label="Sayfalar" style={{ display: 'flex', gap: 'var(--ro-space-2)', alignItems: 'center' }}>
                    <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setFilter({ ...filter, page: page - 1 })}><Icon name="chevronLeft" size={16} />Önceki</Button>
                    <span className="ro-figure" style={{ minWidth: '4ch', textAlign: 'center' }}>{page} / {Math.ceil(totalCount / pageSize)}</span>
                    <Button variant="outline" size="sm" disabled={page * pageSize >= totalCount} onClick={() => setFilter({ ...filter, page: page + 1 })}>Sonraki<Icon name="chevronRight" size={16} /></Button>
                  </nav>
                )}
              </div>
            </>
          )}
        </Remote>
      </div>
      <Modal isOpen={isCreating} onClose={close} title="Yeni işletme" size="lg">
        <TenantForm plans={plans.data ?? []} isBusy={isBusy} error={error} onSubmit={(body) => void create(body)} />
      </Modal>
      {action && target && (
        <Modal isOpen onClose={close} title={<>{ACTION_TITLES[action.kind]}<span className="pc-dialog-sub">{target.name}</span></>}>
          {renderAction(action.kind, target)}
          {error && <ErrorText>{error}</ErrorText>}
        </Modal>
      )}
    </section>
  );
};
