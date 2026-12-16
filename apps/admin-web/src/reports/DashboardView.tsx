import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, PageHeader, Spinner } from '@restaurant-order/ui';
import { DashboardDto } from '@restaurant-order/contracts';
import { apiRequest } from '../apiRequest';
import { useAdminConfig } from '../config/AdminConfigContext';
import { formatCurrency } from '../catalog/currencyUtils';
import { HourlyChart, StatTile, tileGrid, TopItemsTable } from './SalesPanels';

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-4)' }}>
      <PageHeader
        title="Genel Bakış" headingLevel={3}
        subtitle={data ? `${selectedBranch?.name ?? ''} · son güncelleme ${new Date(data.generatedAtUtc).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : selectedBranch?.name}
      />
      {isStale && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span>{data ? 'Bağlantı kurulamadı; gösterilen bilgiler güncel olmayabilir.' : 'Kontrol paneli yüklenemedi.'}</span>
          <Button variant="outline" onClick={() => void load()} style={{ minHeight: '44px' }}>Tekrar Dene</Button>
        </div>
      )}
      {!data && !isStale && selectedBranchId && <Spinner size="md" />}
      {data?.today && (
        <>
          <div style={tileGrid}>
            <StatTile label="Bugünkü satış" value={formatCurrency(data.today.totalSalesMinorUnits, data.today.currency)} note={`${data.today.billCount} kapanan hesap`} />
            <StatTile label="Ortalama hesap" value={formatCurrency(data.today.averageBillMinorUnits, data.today.currency)} />
            <StatTile label="Açık masa" value={`${data.openTableCount} / ${data.tableCount}`} note={data.billRequestedTableCount > 0 ? `${data.billRequestedTableCount} masa hesap bekliyor` : undefined} />
            {data.queues.map((q) => (
              <StatTile
                key={q.queue} label={q.queue === 'Kitchen' ? 'Mutfakta bekleyen fiş' : 'Barda bekleyen fiş'} value={String(q.waitingTicketCount)}
                note={[
                  q.waitingTicketCount > 0 ? `En eskisi ${q.oldestWaitMinutes} dk` : null,
                  q.averagePreparationMinutes != null ? `Ortalama hazırlık ${q.averagePreparationMinutes} dk` : null,
                ].filter(Boolean).join(' · ') || undefined}
              />
            ))}
            <StatTile label="Tükenen ürün" value={String(data.outOfStockItemCount)} />
          </div>
          <Card padding="md"><HourlyChart report={data.today} /></Card>
          <Card padding="md"><TopItemsTable report={data.today} /></Card>
        </>
      )}
    </div>
  );
};
