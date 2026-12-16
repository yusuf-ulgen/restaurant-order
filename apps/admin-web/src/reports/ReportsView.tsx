import React, { useEffect, useState } from 'react';
import { Button, Card, FormField, Input, Spinner } from '@restaurant-order/ui';
import { BranchSalesDto, DayClosingDto, SalesReportDto, StaffMemberDto } from '@restaurant-order/contracts';
import { apiRequest } from '../apiRequest';
import { useAuth } from '../auth/AuthContext';
import { formatCurrency } from '../catalog/currencyUtils';
import { useAdminConfig } from '../config/AdminConfigContext';
import { DateRange, PRESETS, rangeError, toCsv } from './reportData';
import { DailyChart, DataTable, HourlyChart, StatTile, tileGrid, TopItemsTable } from './SalesPanels';

const methodName = (method: string) => (method === 'Cash' ? 'Nakit' : 'Kart (POS)');

const SalesSection: React.FC<{ report: SalesReportDto; branchName: string }> = ({ report, branchName }) => {
  const money = (v: number) => formatCurrency(v, report.currency);
  const handleExport = () => {
    const url = URL.createObjectURL(new Blob([toCsv(report, branchName)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `satis-raporu-${report.from}_${report.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div style={tileGrid}>
        <StatTile label="Toplam satış" value={money(report.totalSalesMinorUnits)} note={`${report.billCount} kapanan hesap`} />
        <StatTile label="Ortalama hesap" value={money(report.averageBillMinorUnits)} />
        <StatTile label="İndirimler" value={money(report.discountsMinorUnits)} />
      </div>
      {report.otherCurrencyBillCount > 0 && <p role="status" style={{ margin: 0 }}>{report.otherCurrencyBillCount} hesap farklı para biriminde olduğu için toplamlara katılmadı.</p>}
      {report.days.length > 1 && <Card padding="md"><DailyChart report={report} /></Card>}
      <Card padding="md"><HourlyChart report={report} /></Card>
      <Card padding="md">
        <DataTable
          caption="Vergi dökümü"
          rows={[
            ['Vergisiz satış', money(report.netSalesMinorUnits)],
            ...report.taxBreakdown.filter((t) => t.taxMinorUnits > 0).map((t) => [`KDV %${t.taxRateBasisPoints / 100}`, money(t.taxMinorUnits)]),
            ['Servis ücreti', money(report.serviceChargeMinorUnits)],
            ['Toplam', money(report.totalSalesMinorUnits)],
          ]}
        />
      </Card>
      <Card padding="md">
        <DataTable
          caption="Tahsilat" head={['Yöntem', 'Adet', 'Tahsilat', 'Bahşiş', 'İade']}
          rows={report.payments.map((p) => [methodName(p.method), String(p.paymentCount), money(p.collectedMinorUnits), money(p.tipsMinorUnits), money(p.refundedMinorUnits + p.refundedTipsMinorUnits)])}
        />
        <p style={{ marginBottom: 0, fontSize: 'var(--ro-font-size-sm)', color: 'var(--ro-color-text-secondary)' }}>Satış masanın kapandığı, tahsilat ödemenin alındığı güne yazılır; gün dönümünde ikisi farklı olabilir.</p>
      </Card>
      <Card padding="md"><TopItemsTable report={report} /></Card>
      <div><Button variant="outline" onClick={handleExport} style={{ minHeight: '44px' }}>CSV olarak indir</Button></div>
    </>
  );
};

const DayClosings: React.FC<{ closings: DayClosingDto[]; staff: StaffMemberDto[] }> = ({ closings, staff }) => {
  const name = (id: string) => staff.find((s) => s.userId === id)?.displayName || staff.find((s) => s.userId === id)?.email || `Personel ${id.slice(0, 8)}`;
  return (
    <Card padding="md">
      <section aria-label="Z raporları">
        <h3 style={{ marginTop: 0 }}>Z raporları</h3>
        {closings.length === 0 && <p>Henüz gün sonu alınmadı. Gün sonu, operasyon uygulamasındaki “Gün Sonu” ekranından alınır.</p>}
        {closings.map((c) => {
          const money = (v: number) => formatCurrency(v, c.report.currency);
          return (
            <details key={c.id} style={{ borderTop: '1px solid var(--ro-color-border)', padding: 'var(--ro-space-2) 0' }}>
              <summary style={{ cursor: 'pointer', minHeight: '32px' }}>Z-{c.sequenceNumber} · {new Date(c.closedAtUtc).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} · {money(c.report.totalSalesMinorUnits)}</summary>
              <DataTable
                caption={`Z-${c.sequenceNumber} · kapatan: ${name(c.closedByUserId)}`}
                rows={[
                  ['Kapanan hesap', String(c.report.closedBillCount)],
                  ['İndirimler', money(c.report.discountsMinorUnits)],
                  ['Vergisiz satış', money(c.report.netSalesMinorUnits)],
                  ['Vergi', money(c.report.taxMinorUnits)],
                  ['Servis ücreti', money(c.report.serviceChargeMinorUnits)],
                  ['Toplam satış', money(c.report.totalSalesMinorUnits)],
                  ...c.report.payments.map((p) => [`${methodName(p.method)} net tahsilat`, money(p.netMinorUnits)]),
                  ...c.report.waiterTips.map((t) => [`Bahşiş · ${name(t.staffUserId)}`, money(t.tipsMinorUnits)]),
                  ...c.report.tipPoolShares.map((s) => [`Havuz payı · ${name(s.staffUserId)}`, money(s.amountMinorUnits)]),
                  ...(c.report.cash ? [['Kasa farkı', money(c.report.cash.differenceMinorUnits)]] : []),
                ]}
              />
            </details>
          );
        })}
      </section>
    </Card>
  );
};

/** ADM-08: satış raporu, CSV, Z raporları ve (işletme yöneticisine) şube karşılaştırması. */
export const ReportsView: React.FC = () => {
  const { user } = useAuth();
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  const [range, setRange] = useState<DateRange>(() => PRESETS[2]!.range(new Date()));
  const [report, setReport] = useState<SalesReportDto | null>(null);
  const [branches, setBranches] = useState<BranchSalesDto[]>([]);
  const [closings, setClosings] = useState<DayClosingDto[]>([]);
  const [staff, setStaff] = useState<StaffMemberDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const invalid = rangeError(range);
  const canCompare = user?.role === 'RestaurantAdmin';

  useEffect(() => {
    if (!selectedBranchId || invalid) return;
    const controller = new AbortController();
    const query = `from=${range.from}&to=${range.to}`;
    setError(null);
    setReport(null);
    Promise.all([
      apiRequest<SalesReportDto>(`/api/v1/reports/branches/${selectedBranchId}/sales?${query}`, { signal: controller.signal }),
      canCompare ? apiRequest<BranchSalesDto[]>(`/api/v1/reports/branches?${query}`, { signal: controller.signal }) : Promise.resolve([]),
    ]).then(
      ([nextReport, nextBranches]) => {
        if (controller.signal.aborted) return;
        setReport(nextReport);
        setBranches(nextBranches);
      },
      () => {
        if (!controller.signal.aborted) setError('Rapor yüklenemedi.');
      }
    );
    return () => controller.abort();
  }, [selectedBranchId, range, invalid, canCompare, attempt]);

  useEffect(() => {
    if (!selectedBranchId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setClosings([]);
    apiRequest<DayClosingDto[]>(`/api/v1/billing/branches/${selectedBranchId}/day-closings?limit=30`, { signal }).then((c) => setClosings(c), () => {
      if (!signal.aborted) setError('Z raporları yüklenemedi.');
    });
    // Adlar yalnızca gösterim içindir; alınamazsa kısa kimlik gösterilir.
    apiRequest<StaffMemberDto[]>(`/api/v1/staff?branchId=${selectedBranchId}`, { signal }).then((s) => setStaff(s), () => {});
    return () => controller.abort();
  }, [selectedBranchId, attempt]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-4)' }}>
      <div>
        <h2 style={{ margin: 0 }}>Raporlar</h2>
        <p style={{ margin: 0, color: 'var(--ro-color-text-secondary)' }}>{selectedBranch?.name}</p>
      </div>
      <div role="group" aria-label="Dönem" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '8px' }}>
        {PRESETS.map((p) => {
          const r = p.range(new Date());
          const isActive = r.from === range.from && r.to === range.to;
          return <Button key={p.label} variant={isActive ? 'primary' : 'outline'} aria-pressed={isActive} onClick={() => setRange(r)} style={{ minHeight: '44px' }}>{p.label}</Button>;
        })}
        <FormField id="report-from" label="Başlangıç" style={{ marginBottom: 0 }}><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></FormField>
        <FormField id="report-to" label="Bitiş" style={{ marginBottom: 0 }}><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></FormField>
      </div>
      {(invalid ?? error) && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ro-color-error)' }}>
          <span>{invalid ?? error}</span>
          {!invalid && <Button variant="outline" onClick={() => setAttempt((a) => a + 1)} style={{ minHeight: '44px' }}>Tekrar Dene</Button>}
        </div>
      )}
      {!invalid && !error && !report && <Spinner size="md" />}
      {!invalid && report && <SalesSection report={report} branchName={selectedBranch?.name ?? ''} />}
      {!invalid && branches.length > 1 && (
        <Card padding="md">
          <DataTable
            caption="Şube karşılaştırması" head={['Şube', 'Hesap', 'Satış', 'Ortalama hesap']}
            rows={branches.map((b) => [b.branchName, String(b.billCount), formatCurrency(b.totalSalesMinorUnits, b.currency), formatCurrency(b.averageBillMinorUnits, b.currency)])}
          />
        </Card>
      )}
      <DayClosings closings={closings} staff={staff} />
    </div>
  );
};
