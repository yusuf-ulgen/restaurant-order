import React, { useState } from 'react';
import { PlatformRevenueDto, SavePlanRequest, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { Badge, Button, Card, FormField, Input, Modal, StatTile, tileGrid } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { cellStyle, PageTitle, Remote } from '../Feedback';
import { currentMonth, money, percent } from '../format';
import { PlanForm } from './PlanForm';

const numberCell: React.CSSProperties = { ...cellStyle, textAlign: 'right', whiteSpace: 'nowrap' };

const AmountTable: React.FC<{ caption: string; head: string[]; rows: { key: string; cells: string[] }[] }> = ({ caption, head, rows }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <caption style={{ textAlign: 'left', fontWeight: 600 }}>{caption}</caption>
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" style={i === 0 ? cellStyle : numberCell}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ key, cells: [name, ...amounts] }) => (
          <tr key={key} style={{ borderTop: '1px solid var(--ro-color-border)' }}>
            <th scope="row" style={{ ...cellStyle, fontWeight: 400, overflowWrap: 'anywhere' }}>{name}</th>
            {amounts.map((a, i) => <td key={i} style={numberCell}>{a}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const Revenue: React.FC<{ revenue: PlatformRevenueDto }> = ({ revenue }) => (
  <>
    <div style={tileGrid}>
      {revenue.monthlyPlanFees.map((f) => (
        <StatTile key={f.currency} label={`Aylık plan ücretleri (${f.currency})`} value={money(f.amountMinorUnits, f.currency)} note="Etkin işletmelerin bugünkü planlarına göre" />
      ))}
    </div>
    {revenue.volumes.length === 0 ? <p>Bu ay kapanan hesap yok.</p> : (
      <div style={{ marginTop: 'var(--ro-space-4)' }}>
        <AmountTable
          caption="İşletmelerin kapanan hesapları" head={['İşletme', 'Hesap', 'Tutar']}
          rows={revenue.volumes.map((v) => ({ key: `${v.tenantId}-${v.currency}`, cells: [v.tenantName, String(v.billCount), money(v.volumeMinorUnits, v.currency)] }))}
        />
      </div>
    )}
    {revenue.commissions.length > 0 && (
      <div style={{ marginTop: 'var(--ro-space-4)' }}>
        <AmountTable
          caption="Çevrim içi ödeme komisyonları" head={['İşletme', 'Ödeme', 'Tutar', 'Komisyon']}
          rows={revenue.commissions.map((c) => ({ key: `${c.tenantId}-${c.currency}`, cells: [c.tenantName, String(c.paymentCount), money(c.volumeMinorUnits, c.currency), money(c.commissionMinorUnits, c.currency)] }))}
        />
      </div>
    )}
    <p style={{ color: 'var(--ro-color-text-secondary)' }}>Komisyon yalnızca çevrim içi ödemeden, bahşiş hariç tutar üzerinden hesaplanır. Para restoranın kendi iyzico hesabına geçtiği için komisyonu siz faturalarsınız.</p>
  </>
);

const PlanCard: React.FC<{ plan: SubscriptionPlanDto; onEdit: () => void }> = ({ plan, onEdit }) => (
  <Card padding="md">
    <article aria-label={plan.name}>
      <strong style={{ overflowWrap: 'anywhere' }}>{plan.name}</strong> {!plan.isActive && <Badge variant="neutral">Kapalı</Badge>}
      <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{money(plan.monthlyFeeMinorUnits, plan.currency)} <span style={{ fontSize: '0.9rem', fontWeight: 400 }}>/ ay</span></div>
      <div>Komisyon {percent(plan.commissionBasisPoints)}{plan.fixedFeeMinorUnits > 0 && ` + ${money(plan.fixedFeeMinorUnits, plan.currency)}`}</div>
      <div style={{ marginBottom: 'var(--ro-space-3)' }}>{plan.activeTenants} etkin işletme</div>
      <Button variant="outline" onClick={onEdit}>Düzenle</Button>
    </article>
  </Card>
);

export const PlansView: React.FC = () => {
  const [month, setMonth] = useState(() => currentMonth());
  const [editing, setEditing] = useState<SubscriptionPlanDto | 'new' | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [year, monthNumber] = month.split('-').map(Number);
  const plans = useRemote<SubscriptionPlanDto[]>('/platform/plans');
  const revenue = useRemote<PlatformRevenueDto>(`/platform/revenue?year=${year}&month=${monthNumber}`);
  const plan = editing === null || editing === 'new' ? undefined : plans.data?.find((p) => p.id === editing.id) ?? editing;

  const open = (next: SubscriptionPlanDto | 'new') => {
    setError(null);
    setEditing(next);
  };

  const save = async (body: SavePlanRequest) => {
    setIsBusy(true);
    setError(null);
    try {
      await (plan ? api(`/platform/plans/${plan.id}`, { method: 'PUT', body, ifMatch: plan.concurrencyToken }) : api('/platform/plans', { method: 'POST', body }));
      setEditing(null);
      revenue.reload();
    } catch (e) {
      setError(errorText(e, { 409: 'Bu adda bir plan var veya plan bu sırada değişti. Kontrol edip tekrar kaydedin.' }));
    } finally {
      setIsBusy(false);
      plans.reload();
    }
  };

  return (
    <section>
      <PageTitle title="Planlar ve Gelir" description="Abonelik planları, komisyon oranları ve aylık hacim" action={<Button variant="primary" onClick={() => open('new')}>Yeni Plan</Button>} />
      <Remote remote={plans}>
        {(list) => list.length === 0 ? <Card padding="md">Henüz plan yok. İşletmelere atamak için bir plan ekleyin.</Card> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--ro-space-3)' }}>
            {list.map((p) => <PlanCard key={p.id} plan={p} onEdit={() => open(p)} />)}
          </div>
        )}
      </Remote>
      <Card padding="md" style={{ marginTop: 'var(--ro-space-4)' }}>
        <FormField id="revenue-month" label="Ay" style={{ maxWidth: '220px' }}>
          <Input type="month" min="2020-01" max={currentMonth()} value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />
        </FormField>
        <Remote remote={revenue}>{(data) => <Revenue revenue={data} />}</Remote>
      </Card>
      <Modal isOpen={editing !== null} onClose={() => setEditing(null)} title={plan ? `${plan.name}: düzenle` : 'Yeni plan'}>
        <PlanForm key={plan?.id ?? 'new'} plan={plan} isBusy={isBusy} error={error} onSubmit={(body) => void save(body)} />
      </Modal>
    </section>
  );
};
