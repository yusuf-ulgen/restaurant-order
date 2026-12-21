import React, { useEffect, useState } from 'react';
import { Button, FormField, Icon, Input, Spinner, DataTable } from '@restaurant-order/ui';
import { EmptyBlock, Kpi, Note, PageHead, Section } from '../layout/AdminPage';
import { BranchSalesDto, DayClosingDto, SalesReportDto, StaffMemberDto, PAYMENT_METHOD_LABELS } from '@restaurant-order/contracts';
import { apiRequest } from '../apiRequest';
import { useAuth } from '../auth/AuthContext';
import { formatCurrency } from '../catalog/currencyUtils';
import { useAdminConfig } from '../config/AdminConfigContext';
import { DateRange, PRESETS, rangeError, toCsv } from './reportData';
import { DailyChart, HourlyChart, TopItemsTable } from './SalesPanels';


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
      <div className="adm-kpis" role="group" aria-label="Dönem özeti">
        <Kpi lead label="Toplam satış" value={money(report.totalSalesMinorUnits)} note={`${report.billCount} kapanan hesap`} />
        <Kpi label="Ortalama hesap" value={money(report.averageBillMinorUnits)} tone="var(--ro-color-secondary)" />
        <Kpi label="İndirimler" value={money(report.discountsMinorUnits)} tone="var(--ro-color-warning)" />
      </div>
      {report.otherCurrencyBillCount > 0 && <Note tone="info" role="status">{report.otherCurrencyBillCount} hesap farklı para biriminde olduğu için toplamlara katılmadı.</Note>}
      {report.days.length > 1 && <div className="adm-panel"><DailyChart report={report} /></div>}
      <div className="adm-panel"><HourlyChart report={report} /></div>
      <div className="adm-dash-panels">
        <div className="adm-panel adm-panel--flush adm-datatable">
          <DataTable
            caption="Vergi dökümü"
            rows={[
              ['Vergisiz satış', money(report.netSalesMinorUnits)],
              ...report.taxBreakdown.filter((t) => t.taxMinorUnits > 0).map((t) => [`KDV %${t.taxRateBasisPoints / 100}`, money(t.taxMinorUnits)]),
              ['Servis ücreti', money(report.serviceChargeMinorUnits)],
              ['Toplam', money(report.totalSalesMinorUnits)],
            ]}
          />
        </div>
        <div className="adm-panel adm-panel--flush adm-datatable"><TopItemsTable report={report} /></div>
      </div>
      <div className="adm-panel adm-panel--flush adm-datatable">
        <DataTable
          caption="Tahsilat" head={['Yöntem', 'Adet', 'Tahsilat', 'Bahşiş', 'İade']}
          rows={report.payments.map((p) => [PAYMENT_METHOD_LABELS[p.method], String(p.paymentCount), money(p.collectedMinorUnits), money(p.tipsMinorUnits), money(p.refundedMinorUnits + p.refundedTipsMinorUnits)])}
        />
        <p className="adm-muted" style={{ marginTop: 'var(--ro-space-3)' }}>Satış masanın kapandığı, tahsilat ödemenin alındığı güne yazılır; gün dönümünde ikisi farklı olabilir.</p>
      </div>
      <div><Button variant="outline" onClick={handleExport} style={{ minHeight: '44px' }}><Icon name="download" size={18} /> CSV olarak indir</Button></div>
    </>
  );
};

const DayClosings: React.FC<{ closings: DayClosingDto[]; staff: StaffMemberDto[] }> = ({ closings, staff }) => {
  const name = (id: string) => staff.find((s) => s.userId === id)?.displayName || staff.find((s) => s.userId === id)?.email || `Personel ${id.slice(0, 8)}`;
  return (
    <Section aria-label="Z raporları" title="Z raporları" description="Her gün sonunda alınan kapanış dökümleri; son 30 kayıt.">
      {closings.length === 0 ? (
        <EmptyBlock title="Henüz gün sonu alınmadı" description="Gün sonu, operasyon uygulamasındaki “Gün Sonu” ekranından alınır; alınan her rapor burada listelenir." />
      ) : (
        <div className="adm-panel adm-panel--flush">
          {closings.map((c) => {
            const money = (v: number) => formatCurrency(v, c.report.currency);
            return (
              <details key={c.id} className="adm-details">
                <summary>
                  <span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-xl)', minWidth: '64px' }}>Z-{c.sequenceNumber}</span>
                  <span style={{ color: 'var(--ro-color-text-secondary)', flex: '1 1 160px' }}>{new Date(c.closedAtUtc).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  <span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-xl)' }}>{money(c.report.totalSalesMinorUnits)}</span>
                  <Icon name="chevronDown" size={18} style={{ color: 'var(--ro-color-text-tertiary)' }} />
                </summary>
                <div className="adm-datatable" style={{ padding: 'var(--ro-space-3) var(--ro-space-5) var(--ro-space-4)' }}>
                  <DataTable
                    caption={`Z-${c.sequenceNumber} dökümü, kapatan: ${name(c.closedByUserId)}`}
                    rows={[
                      ['Kapanan hesap', String(c.report.closedBillCount)],
                      ['İndirimler', money(c.report.discountsMinorUnits)],
                      ['Vergisiz satış', money(c.report.netSalesMinorUnits)],
                      ['Vergi', money(c.report.taxMinorUnits)],
                      ['Servis ücreti', money(c.report.serviceChargeMinorUnits)],
                      ['Toplam satış', money(c.report.totalSalesMinorUnits)],
                      ...c.report.payments.map((p) => [`${PAYMENT_METHOD_LABELS[p.method]} net tahsilat`, money(p.netMinorUnits)]),
                      ...c.report.waiterTips.map((t) => [`Bahşiş, ${name(t.staffUserId)}`, money(t.tipsMinorUnits)]),
                      ...c.report.tipPoolShares.map((s) => [`Havuz payı, ${name(s.staffUserId)}`, money(s.amountMinorUnits)]),
                      ...(c.report.cash ? [['Kasa farkı', money(c.report.cash.differenceMinorUnits)]] : []),
                    ]}
                  />
                </div>
              </details>
            );
          })}
        </div>
      )}
    </Section>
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
    <div className="adm-page">
      <PageHead
        title="Raporlar"
        description={`Satış, vergi ve tahsilat dökümü; seçilen dönem en çok 92 gün olabilir.${selectedBranch ? ` Şube: ${selectedBranch.name}.` : ''}`}
      />
      <div role="group" aria-label="Dönem" className="adm-report-range">
        <div className="adm-segmented">
          {PRESETS.map((p) => {
            const r = p.range(new Date());
            const isActive = r.from === range.from && r.to === range.to;
            return <button type="button" key={p.label} aria-pressed={isActive} onClick={() => setRange(r)}>{p.label}</button>;
          })}
        </div>
        <div style={{ display: 'flex', gap: 'var(--ro-space-2)', flexWrap: 'wrap' }}>
          <FormField id="report-from" label="Başlangıç" style={{ marginBottom: 0 }}><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></FormField>
          <FormField id="report-to" label="Bitiş" style={{ marginBottom: 0 }}><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></FormField>
        </div>
      </div>
      {(invalid ?? error) && (
        <Note
          tone="error" role="alert"
          action={!invalid && <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)} style={{ minHeight: '44px' }}>Tekrar Dene</Button>}
        >
          {invalid ?? error}
        </Note>
      )}
      {!invalid && !error && !report && <Spinner size="md" label="Rapor hazırlanıyor..." />}
      {!invalid && report && (
        <Section title="Satış" aria-label="Satış">
          <SalesSection report={report} branchName={selectedBranch?.name ?? ''} />
        </Section>
      )}
      {!invalid && branches.length > 1 && (
        <Section title="Şubeler" aria-label="Şubeler">
          <div className="adm-panel adm-panel--flush adm-datatable">
            <DataTable
              caption="Şube karşılaştırması" head={['Şube', 'Hesap', 'Satış', 'Ortalama hesap']}
              rows={branches.map((b) => [b.branchName, String(b.billCount), formatCurrency(b.totalSalesMinorUnits, b.currency), formatCurrency(b.averageBillMinorUnits, b.currency)])}
            />
          </div>
        </Section>
      )}
      <DayClosings closings={closings} staff={staff} />
    </div>
  );
};
