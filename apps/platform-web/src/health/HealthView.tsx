import React from 'react';
import { PlatformHealthDto, QueueHealthDto } from '@restaurant-order/contracts';
import { Badge, BarChart, Card, StatTile, tileGrid } from '@restaurant-order/ui';
import { useRemote } from '../api';
import { cellStyle, PageTitle, Remote } from '../Feedback';
import { dateTime, elapsed } from '../format';

const QUEUES: Record<QueueHealthDto['queue'], string> = {
  Events: 'Anlık olaylar',
  Push: 'Telefon bildirimleri',
  Identity: 'Davet ve parola e-postaları',
  Printing: 'Yazdırma',
};
const LATE_MS = 5 * 60_000;

/** Beş dakikayı aşan bekleme gecikme sayılır. */
export function queueState(queue: QueueHealthDto, checkedAt: string): { label: string; variant: 'success' | 'warning' | 'danger' } {
  if (queue.failed > 0) return { label: 'Başarısız kayıt var', variant: 'danger' };
  const isLate = queue.oldestPendingAtUtc && Date.parse(checkedAt) - Date.parse(queue.oldestPendingAtUtc) > LATE_MS;
  return isLate ? { label: 'Gecikiyor', variant: 'warning' } : { label: 'Normal', variant: 'success' };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

const QueueTable: React.FC<{ queues: QueueHealthDto[]; checkedAt: string }> = ({ queues, checkedAt }) => (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <caption style={{ textAlign: 'left', fontWeight: 600 }}>Kuyruklar</caption>
      <thead><tr>{['Kuyruk', 'Durum', 'Bekleyen', 'En eski', 'Başarısız (24 sa)'].map((h) => <th key={h} scope="col" style={cellStyle}>{h}</th>)}</tr></thead>
      <tbody>
        {queues.map((q) => {
          const state = queueState(q, checkedAt);
          return (
            <tr key={q.queue} style={{ borderTop: '1px solid var(--ro-color-border)' }}>
              <th scope="row" style={{ ...cellStyle, fontWeight: 400 }}>{QUEUES[q.queue]}</th>
              <td style={cellStyle}><Badge variant={state.variant}>{state.label}</Badge></td>
              <td style={cellStyle}>{q.pending}</td>
              <td style={cellStyle}>{q.oldestPendingAtUtc ? elapsed(q.oldestPendingAtUtc, checkedAt) : '—'}</td>
              <td style={cellStyle}>{q.failed}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

const Health: React.FC<{ health: PlatformHealthDto }> = ({ health }) => {
  const { instance } = health;
  const requests = instance.minutes.reduce((sum, m) => sum + m.requests, 0);
  const errors = instance.minutes.reduce((sum, m) => sum + m.serverErrors, 0);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--ro-space-4)' }}>
      <div style={tileGrid}>
        <StatTile label="Veritabanı" value={`${health.databaseMilliseconds} ms`} note="Çalışıyor" />
        <StatTile label="Redis" value={health.isRedisHealthy ? `${health.redisMilliseconds} ms` : 'Yanıt yok'} note={health.isRedisHealthy ? 'Çalışıyor' : 'Giriş ve anlık olaylar durur'} />
        <StatTile label="Canlı bağlantı" value={String(instance.staffConnections + instance.customerConnections)} note={`${instance.staffConnections} personel, ${instance.customerConnections} müşteri`} />
        <StatTile label="Sunucu hatası (son 1 saat)" value={String(errors)} note={`${requests} istekte`} />
      </div>
      <Card padding="md"><QueueTable queues={health.queues} checkedAt={health.checkedAtUtc} /></Card>
      <Card padding="md">
        <BarChart
          title="Dakikalara göre sunucu hatası" valueHeader="Hata" formatTick={(v) => (Number.isInteger(v) ? String(v) : '')} formatValue={(v) => `${v} hata`}
          points={instance.minutes.map((m) => ({ key: m.minuteUtc, label: clock(m.minuteUtc), title: clock(m.minuteUtc), value: m.serverErrors, detail: `${m.requests} istek` }))}
        />
      </Card>
      <p style={{ margin: 0, color: 'var(--ro-color-text-secondary)' }}>
        Bağlantı ve hata sayıları yalnızca bu isteği yanıtlayan sunucuya aittir ({instance.slot}, başlangıç {dateTime(instance.startedAtUtc)}). Son denetim {dateTime(health.checkedAtUtc)}.
      </p>
    </div>
  );
};

export const HealthView: React.FC = () => {
  const health = useRemote<PlatformHealthDto>('/platform/health', 30_000);
  return (
    <section>
      <PageTitle title="Sistem Sağlığı" description="30 saniyede bir yenilenir" />
      <Remote remote={health}>{(data) => <Health health={data} />}</Remote>
    </section>
  );
};
