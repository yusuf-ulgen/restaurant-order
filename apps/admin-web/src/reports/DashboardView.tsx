import React, { useCallback, useEffect, useState } from 'react';
import { Button, Icon, Spinner } from '@restaurant-order/ui';
import { Kpi, Note, PageHead } from '../layout/AdminPage';
import { DashboardDto } from '@restaurant-order/contracts';
import { apiRequest } from '../apiRequest';
import { useAdminConfig } from '../config/AdminConfigContext';
import { formatCurrency } from '../catalog/currencyUtils';
import { HourlyChart, TopItemsTable } from './SalesPanels';

const REFRESH_MS = 30_000;

/** ADM-01: bugünün satışı ile salon ve mutfağın anlık durumu. */
export const DashboardView: React.FC = () => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  const [data, setData] = useState<DashboardDto | null>(null);
  const [isStale, setIsStale] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!selectedBranchId) return;
    try {
      const next = await apiRequest<DashboardDto>(`/api/v1/reports/branches/${selectedBranchId}/dashboard`, { signal });
      if (signal?.aborted) return;
      setData(next);
      setIsStale(false);
    } catch {
      if (!signal?.aborted) setIsStale(true);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    setData(null);
    const controller = new AbortController();
    void load(controller.signal);
    const timer = setInterval(() => void load(controller.signal), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load]);

  const updatedAt = data ? new Date(data.generatedAtUtc).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <div className="adm-page">
      <PageHead
        title="Genel Bakış"
        description={
          <>
            {selectedBranch?.name && <strong style={{ fontWeight: 600, color: 'var(--ro-color-text-primary)' }}>{selectedBranch.name}</strong>}
            {updatedAt && <span style={{ marginLeft: 'var(--ro-space-3)' }}>Son güncelleme {updatedAt}, 30 saniyede bir yenilenir.</span>}
          </>
        }
      />
      {isStale && (
        <Note
          tone={data ? 'warning' : 'error'}
          role="alert"
          icon={data ? 'wifiOff' : 'alert'}
          action={<Button variant="outline" size="sm" onClick={() => void load()} style={{ minHeight: '44px' }}><Icon name="refresh" size={16} /> Tekrar Dene</Button>}
        >
          {data ? 'Bağlantı kurulamadı; gösterilen bilgiler güncel olmayabilir.' : 'Kontrol paneli yüklenemedi.'}
        </Note>
      )}
      {!data && !isStale && selectedBranchId && <Spinner size="md" label="Kontrol paneli yükleniyor..." />}
      {data?.today && (
        <>
          <div className="adm-kpis" aria-label="Bugünün göstergeleri" role="group">
            <Kpi lead label="Bugünkü satış" value={formatCurrency(data.today.totalSalesMinorUnits, data.today.currency)} note={`${data.today.billCount} kapanan hesap`} />
            <Kpi label="Ortalama hesap" value={formatCurrency(data.today.averageBillMinorUnits, data.today.currency)} tone="var(--ro-color-secondary)" />
            <Kpi
              label="Açık masa" value={`${data.openTableCount} / ${data.tableCount}`}
              tone={data.billRequestedTableCount > 0 ? 'var(--ro-color-accent)' : 'var(--ro-color-secondary)'}
              note={data.billRequestedTableCount > 0 ? `${data.billRequestedTableCount} masa hesap bekliyor` : undefined}
            />
            {data.queues.map((q) => (
              <Kpi
                key={q.queue}
                label={q.queue === 'Kitchen' ? 'Mutfakta bekleyen fiş' : 'Barda bekleyen fiş'}
                value={String(q.waitingTicketCount)}
                tone={q.waitingTicketCount > 0 && q.oldestWaitMinutes >= 15 ? 'var(--ro-color-warning)' : 'var(--ro-color-info)'}
                note={(q.waitingTicketCount > 0 || q.averagePreparationMinutes != null) ? (
                  <>
                    {q.waitingTicketCount > 0 && <span style={{ display: 'block' }}>En eskisi {q.oldestWaitMinutes} dk</span>}
                    {q.averagePreparationMinutes != null && <span style={{ display: 'block' }}>Ortalama hazırlık {q.averagePreparationMinutes} dk</span>}
                  </>
                ) : undefined}
              />
            ))}
            <Kpi label="Tükenen ürün" value={String(data.outOfStockItemCount)} tone={data.outOfStockItemCount > 0 ? 'var(--ro-color-danger)' : 'var(--ro-color-success)'} />
          </div>
          <div className="adm-dash-panels">
            <div className="adm-panel"><HourlyChart report={data.today} /></div>
            <div className="adm-panel"><TopItemsTable report={data.today} /></div>
          </div>
        </>
      )}
    </div>
  );
};
