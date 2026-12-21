import React, { useState } from 'react';
import { PlatformRevenueDto, SavePlanRequest, SubscriptionPlanDto } from '@restaurant-order/contracts';
import { Button, FormField, Icon, Input, Modal } from '@restaurant-order/ui';
import { api, errorText, useRemote } from '../api';
import { Metric, PageTitle, Remote, Status } from '../Feedback';
import { currentMonth, money, percent } from '../format';
import { PlanForm } from './PlanForm';

const AmountTable: React.FC<{ caption: string; head: string[]; rows: { key: string; cells: string[] }[] }> = ({ caption, head, rows }) => (
  <div className="pc-scroll">
    <table className="pc-table pc-stack">
      <caption className="pc-caption">{caption}</caption>
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i === 0 ? undefined : 'pc-num'}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ key, cells: [name, ...amounts] }) => (
          <tr key={key}>
            <th scope="row"><span className="pc-name" style={{ fontWeight: 'var(--ro-font-weight-medium)' }}>{name}</span></th>
            {amounts.map((a, i) => <td key={i} className="pc-num" data-label={head[i + 1]}>{a}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Aynı para birimindeki satırları toplar. */
function totals<T extends { currency: string }>(rows: T[], amount: (row: T) => number, count: (row: T) => number) {
  const byCurrency = new Map<string, { amount: number; count: number }>();
  for (const row of rows) {
    const sum = byCurrency.get(row.currency) ?? { amount: 0, count: 0 };
    byCurrency.set(row.currency, { amount: sum.amount + amount(row), count: sum.count + count(row) });
  }
  return [...byCurrency.entries()];
}

const Revenue: React.FC<{ revenue: PlatformRevenueDto }> = ({ revenue }) => {
  const volume = totals(revenue.volumes, (v) => v.volumeMinorUnits, (v) => v.billCount);
  const commission = totals(revenue.commissions, (c) => c.commissionMinorUnits, (c) => c.paymentCount);
  return (
    <>
      <div className="pc-metrics">
        {revenue.monthlyPlanFees.map((f) => (
          <Metric key={`fee-${f.currency}`} label={`Aylık plan ücretleri (${f.currency})`} value={money(f.amountMinorUnits, f.currency)} note="Etkin işletmelerin bugünkü planlarına göre" />
        ))}
        {volume.map(([currency, sum]) => (
          <Metric key={`volume-${currency}`} label={`Kapanan hesap hacmi (${currency})`} value={money(sum.amount, currency)} note={`Toplam ${sum.count} hesap`} />
        ))}
        {commission.map(([currency, sum]) => (
          <Metric key={`commission-${currency}`} label={`Komisyon (${currency})`} value={money(sum.amount, currency)} note={`Toplam ${sum.count} çevrim içi ödeme`} />
        ))}
      </div>
      {revenue.volumes.length === 0 ? <p className="pc-empty">Bu ay kapanan hesap yok.</p> : (
        <AmountTable
          caption="İşletmelerin kapanan hesapları" head={['İşletme', 'Hesap', 'Tutar']}
          rows={revenue.volumes.map((v) => ({ key: `${v.tenantId}-${v.currency}`, cells: [v.tenantName, String(v.billCount), money(v.volumeMinorUnits, v.currency)] }))}
        />
      )}
      {revenue.commissions.length > 0 && (
        <AmountTable
          caption="Çevrim içi ödeme komisyonları" head={['İşletme', 'Ödeme', 'Tutar', 'Komisyon']}
          rows={revenue.commissions.map((c) => ({ key: `${c.tenantId}-${c.currency}`, cells: [c.tenantName, String(c.paymentCount), money(c.volumeMinorUnits, c.currency), money(c.commissionMinorUnits, c.currency)] }))}
        />
      )}
    </>
  );
};

const PlanTable: React.FC<{ plans: SubscriptionPlanDto[]; onEdit: (plan: SubscriptionPlanDto) => void }> = ({ plans, onEdit }) => (
  <div className="pc-scroll">
    <table className="pc-table pc-stack">
      <caption className="pc-sr">Abonelik planları</caption>
      <thead>
        <tr>
          <th scope="col">Plan</th>
          <th scope="col">Durum</th>
          <th scope="col" className="pc-num">Aylık ücret</th>
          <th scope="col" className="pc-num">Komisyon</th>
          <th scope="col" className="pc-num">Ödeme başına</th>
          <th scope="col" className="pc-num">Etkin işletme</th>
          <th scope="col"><span className="pc-sr">İşlemler</span></th>
        </tr>
      </thead>
      <tbody>
        {plans.map((plan) => (
          <tr key={plan.id} aria-label={plan.name}>
            <th scope="row"><span className="pc-name">{plan.name}</span></th>
            <td data-label="Durum">{plan.isActive ? <Status tone="success">Yeni işletmelere açık</Status> : <Status tone="neutral">Kapalı</Status>}</td>
            <td className="pc-num" data-label="Aylık ücret"><span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-xl)' }}>{money(plan.monthlyFeeMinorUnits, plan.currency)}</span></td>
            <td className="pc-num" data-label="Komisyon">{percent(plan.commissionBasisPoints)}</td>
            <td className="pc-num" data-label="Ödeme başına">{plan.fixedFeeMinorUnits > 0 ? money(plan.fixedFeeMinorUnits, plan.currency) : <span className="pc-muted">Yok</span>}</td>
            <td className="pc-num" data-label="Etkin işletme"><span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-lg)' }}>{plan.activeTenants}</span></td>
            <td className="pc-cell-actions"><div className="pc-actions"><Button variant="ghost" size="sm" onClick={() => onEdit(plan)}><Icon name="pen" size={16} />Düzenle</Button></div></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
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
    <section className="pc-page">
      <PageTitle
        title="Planlar ve gelir" description="Abonelik planları, komisyon oranları ve aylık hacim."
        action={<Button variant="primary" onClick={() => open('new')}><Icon name="plus" size={18} />Yeni plan</Button>}
      />
      <div className="pc-panel">
        <div className="pc-panel-head"><h3>Abonelik planları</h3></div>
        <Remote remote={plans}>
          {(list) => list.length === 0
            ? <p className="pc-empty">Henüz plan yok. İşletmelere atamak için “Yeni plan” ile bir plan ekleyin.</p>
            : <PlanTable plans={list} onEdit={open} />}
        </Remote>
      </div>
      <div className="pc-panel">
        <div className="pc-toolbar">
          <h3 style={{ margin: 0, alignSelf: 'center', marginRight: 'auto', fontSize: 'var(--ro-font-size-lg)' }}>Aylık gelir</h3>
          <FormField id="revenue-month" label="Ay">
            <Input type="month" min="2020-01" max={currentMonth()} value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />
          </FormField>
        </div>
        <Remote remote={revenue}>{(data) => <Revenue revenue={data} />}</Remote>
        <div className="pc-panel-foot">
          <p className="pc-footnote">Komisyon yalnızca çevrim içi ödemeden, bahşiş hariç tutar üzerinden hesaplanır. Para restoranın kendi iyzico hesabına geçtiği için komisyonu siz faturalarsınız.</p>
        </div>
      </div>
      <Modal isOpen={editing !== null} onClose={() => setEditing(null)} title={plan ? <>Planı düzenle<span className="pc-dialog-sub">{plan.name}</span></> : 'Yeni plan'}>
        <PlanForm key={plan?.id ?? 'new'} plan={plan} isBusy={isBusy} error={error} onSubmit={(body) => void save(body)} />
      </Modal>
    </section>
  );
};
