import React, { useState } from 'react';
import { AuditEventDto, AuditPageDto, PlatformTenantPageDto } from '@restaurant-order/contracts';
import { Button, FormField, Icon, Input, Select } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { ErrorText, PageTitle, Remote, Status } from '../Feedback';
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
    <tr>
      <td data-label="Zaman" style={{ whiteSpace: 'nowrap' }}><time dateTime={event.createdAtUtc} className="pc-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{dateTime(event.createdAtUtc)}</time></td>
      <th scope="row">
        <span className="pc-name">{EVENT_LABELS[event.eventType] ?? event.eventType}</span>
        {event.source === 'Platform' && <span className="pc-sub"><Status tone="info">Platform</Status></span>}
      </th>
      <td data-label="İşletme" style={{ overflowWrap: 'anywhere' }}>{event.tenantName ?? <span className="pc-muted">Tüm platform</span>}</td>
      <td data-label="Kişi" style={{ overflowWrap: 'anywhere' }}>{event.actorEmail ?? <span className="pc-muted">Kişi kaydı yok</span>}</td>
      <td className="pc-code" data-label="IP adresi" style={{ whiteSpace: 'nowrap' }}>{event.ipAddress}</td>
      <td className="pc-cell-wide" data-label="Ayrıntı" style={{ overflowWrap: 'anywhere', color: 'var(--ro-color-text-secondary)', minWidth: '16ch' }}>{details}</td>
    </tr>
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
        if (!last) return <p className="pc-empty">Bu koşullara uyan kayıt yok.</p>;
        const hasMore = (more[more.length - 1] ?? page).hasMore;
        return (
          <>
            <div className="pc-scroll">
              <table className="pc-table pc-stack" aria-label="Denetim kayıtları">
                <thead>
                  <tr>
                    <th scope="col">Zaman</th>
                    <th scope="col">Olay</th>
                    <th scope="col">İşletme</th>
                    <th scope="col">Kişi</th>
                    <th scope="col">IP adresi</th>
                    <th scope="col">Ayrıntı</th>
                  </tr>
                </thead>
                <tbody>{items.map((e) => <EventRow key={e.id} event={e} />)}</tbody>
              </table>
            </div>
            <div className="pc-panel-foot">
              <span>{items.length} kayıt gösteriliyor{hasMore ? '' : ', hepsi bu kadar'}</span>
              {error && <ErrorText>{error}</ErrorText>}
              {hasMore && <Button variant="outline" size="sm" loading={isBusy} disabled={isBusy} onClick={() => void loadMore(last)}>Daha eski kayıtları yükle</Button>}
            </div>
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
    <section className="pc-page">
      <PageTitle title="Denetim günlüğü" description="Tüm işletmelerin güvenlik ve yönetim kayıtları. Kayıtlar değiştirilemez." />
      <div className="pc-panel">
        <form onSubmit={handleSubmit} className="pc-toolbar" role="search" aria-label="Kayıt süzgeci">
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
          <FormField id="audit-actor" label="Kişinin e-postası" className="pc-grow"><Input type="search" value={actor} onChange={(e) => setActor(e.target.value)} /></FormField>
          <Button type="submit" variant="outline"><Icon name="search" size={18} />Ara</Button>
        </form>
        <EventList key={query} query={query} />
      </div>
    </section>
  );
};
