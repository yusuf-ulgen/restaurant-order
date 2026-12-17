import React, { useState } from 'react';
import { AuditEventDto, AuditPageDto, PlatformTenantPageDto } from '@restaurant-order/contracts';
import { Badge, Button, Card, FormField, Input, Select } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { ErrorText, PageTitle, Remote } from '../Feedback';
import { dateTime } from '../format';

/** Sık aranan olaylar. Diğerleri listede kendi koduyla görünür. */
const EVENT_LABELS: Record<string, string> = {
  tenant_created: 'İşletme açıldı',
  tenant_suspended: 'İşletme askıya alındı',
  tenant_activated: 'İşletme yeniden açıldı',
  tenant_plan_changed: 'İşletme planı değişti',
  tenant_admin_invited: 'İşletme yöneticisi davet edildi',
  plan_created: 'Plan eklendi',
  plan_updated: 'Plan değişti',
  super_admin_provisioned: 'Süper Admin hesabı ayarlandı',
  login_succeeded: 'Giriş yapıldı',
  account_locked: 'Erişim kapatıldı',
  account_unlocked: 'Erişim açıldı',
  role_assigned: 'Rol verildi',
  password_changed: 'Parola değişti',
  password_reset: 'Parola sıfırlama istendi',
  pin_changed: 'PIN değişti',
  bill_discount_changed: 'Hesap indirimi değişti',
  branch_settings_updated: 'Şube ayarları değişti',
  payment_account_updated: 'iyzico hesabı değişti',
};

/** Ayrıntı JSON'unu okunur tek satıra çevirir. */
export function describeDetails(json?: string | null): string {
  if (!json) return '';
  try {
    return Object.entries(JSON.parse(json) as Record<string, unknown>)
      .filter(([, value]) => value !== null)
      .map(([key, value]) => `${key === 'reason' ? 'Gerekçe' : key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
      .join(' · ');
  } catch {
    return json;
  }
}

const EventRow: React.FC<{ event: AuditEventDto }> = ({ event }) => {
  const details = describeDetails(event.detailsJson);
  return (
    <li style={{ borderTop: '1px solid var(--ro-color-border)', padding: 'var(--ro-space-3) 0', overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--ro-space-2)', alignItems: 'center' }}>
        <strong>{EVENT_LABELS[event.eventType] ?? event.eventType}</strong>
        {event.source === 'Platform' && <Badge variant="primary">Platform</Badge>}
        <time dateTime={event.createdAtUtc} style={{ color: 'var(--ro-color-text-secondary)' }}>{dateTime(event.createdAtUtc)}</time>
      </div>
      <div>{[event.tenantName, event.actorEmail ?? 'Kişi kaydı yok', event.ipAddress].filter(Boolean).join(' · ')}</div>
      {details && <div style={{ color: 'var(--ro-color-text-secondary)', fontSize: 'var(--ro-font-size-sm)' }}>{details}</div>}
    </li>
  );
};

const EventList: React.FC<{ query: string }> = ({ query }) => {
  const first = useRemote<AuditPageDto>(`/platform/audit?${query}`);
  const [more, setMore] = useState<AuditPageDto[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMore = async (last: AuditEventDto) => {
    setIsBusy(true);
    setError(null);
    try {
      const next = await api<AuditPageDto>(`/platform/audit?${query}&${new URLSearchParams({ before: last.createdAtUtc, beforeId: last.id })}`);
      setMore((pages) => [...pages, next]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Remote remote={first}>
      {(page) => {
        const items = [page, ...more].flatMap((p) => p.items);
        const last = items[items.length - 1];
        if (!last) return <p>Bu koşullara uyan kayıt yok.</p>;
        return (
          <>
            <ul aria-label="Denetim kayıtları" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{items.map((e) => <EventRow key={e.id} event={e} />)}</ul>
            {error && <ErrorText>{error}</ErrorText>}
            {(more[more.length - 1] ?? page).hasMore && <Button variant="outline" loading={isBusy} disabled={isBusy} onClick={() => void loadMore(last)}>Daha Eski Kayıtlar</Button>}
          </>
        );
      }}
    </Remote>
  );
};

export const AuditView: React.FC = () => {
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantQuery, setTenantQuery] = useState('');
  const [actor, setActor] = useState('');
  const [selected, setSelected] = useState<{ value: string; label: string } | null>(null);
  const [filter, setFilter] = useState({ tenantId: '', eventType: '', actor: '' });
  const tenants = useRemote<PlatformTenantPageDto>(`/platform/tenants?${new URLSearchParams({ search: tenantQuery })}`);
  // Seçili işletme yeni aramanın sonucunda yoksa da listede kalır; yoksa kutu "Tümü" gösterirken süzme sürerdi.
  const found = (tenants.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }));
  const tenantOptions = selected && !found.some((o) => o.value === selected.value) ? [selected, ...found] : found;
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value !== '')).toString();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setTenantQuery(tenantSearch.trim());
    setFilter({ ...filter, actor: actor.trim() });
  };

  return (
    <section>
      <PageTitle title="Denetim Günlüğü" description="Tüm işletmelerin güvenlik ve yönetim kayıtları. Kayıtlar değiştirilemez." />
      <Card padding="md">
        <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 var(--ro-space-3)', alignItems: 'end' }}>
          <FormField id="audit-tenant-search" label="İşletme ara"><Input type="search" value={tenantSearch} onChange={(e) => setTenantSearch(e.target.value)} /></FormField>
          <FormField id="audit-tenant" label="İşletme">
            <Select
              value={filter.tenantId} options={[{ value: '', label: 'Tümü' }, ...tenantOptions]}
              onChange={(e) => {
                setSelected(tenantOptions.find((o) => o.value === e.target.value) ?? null);
                setFilter({ ...filter, tenantId: e.target.value });
              }}
            />
          </FormField>
          <FormField id="audit-event" label="Olay">
            <Select value={filter.eventType} onChange={(e) => setFilter({ ...filter, eventType: e.target.value })} options={[{ value: '', label: 'Tümü' }, ...Object.entries(EVENT_LABELS).map(([value, label]) => ({ value, label }))]} />
          </FormField>
          <FormField id="audit-actor" label="Kişinin e-postası"><Input type="search" value={actor} onChange={(e) => setActor(e.target.value)} /></FormField>
          <Button type="submit" variant="outline" style={{ minHeight: '44px', marginBottom: 'var(--ro-space-4)' }}>Ara</Button>
        </form>
        <EventList key={query} query={query} />
      </Card>
    </section>
  );
};
