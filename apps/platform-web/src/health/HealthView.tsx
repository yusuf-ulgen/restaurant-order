import React from 'react';
import { PlatformHealthDto, QueueHealthDto } from '@restaurant-order/contracts';
import { BarChart } from '@restaurant-order/ui';
import { useRemote } from '../api';
import { Metric, PageTitle, Remote, Status, Tone } from '../Feedback';
import { dateTime, elapsed } from '../format';

const QUEUES: Record<QueueHealthDto['queue'], string> = {
  Events: 'Anlık olaylar',
  Push: 'Telefon bildirimleri',
  Identity: 'Davet ve parola e-postaları',
  Printing: 'Yazdırma',
};
const LATE_MS = 5 * 60_000;
const SLOW_DATABASE_MS = 250;

/** Beş dakikayı aşan bekleme gecikme sayılır. */
export function queueState(queue: QueueHealthDto, checkedAt: string): { label: string; variant: 'success' | 'warning' | 'danger' } {
  if (queue.failed > 0) return { label: 'Başarısız kayıt var', variant: 'danger' };
  const isLate = queue.oldestPendingAtUtc && Date.parse(checkedAt) - Date.parse(queue.oldestPendingAtUtc) > LATE_MS;
  return isLate ? { label: 'Gecikiyor', variant: 'warning' } : { label: 'Normal', variant: 'success' };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/** Genel durum: çalışmayan bileşen "Sorun var", gecikme "Gecikme var", aksi halde her şey çalışıyor. */
export function overallState(health: PlatformHealthDto): { label: string; tone: Tone; detail: string } {
  const states = health.queues.map((q) => queueState(q, health.checkedAtUtc).variant);
  const failed = states.filter((v) => v === 'danger').length;
  const late = states.filter((v) => v === 'warning').length;
  const issues = [
    !health.isRedisHealthy && 'Redis yanıt vermiyor',
    failed > 0 && `${failed} kuyrukta başarısız kayıt var`,
    late > 0 && `${late} kuyruk gecikiyor`,
  ].filter((x): x is string => Boolean(x));
  if (!health.isRedisHealthy || failed > 0) return { label: 'Sorun var', tone: 'danger', detail: issues.join(', ') + '.' };
  if (late > 0) return { label: 'Gecikme var', tone: 'warning', detail: issues.join(', ') + '.' };
  return { label: 'Tüm sistemler çalışıyor', tone: 'success', detail: 'Veritabanı, Redis ve kuyruklar normal.' };
}

const QueueTable: React.FC<{ queues: QueueHealthDto[]; checkedAt: string }> = ({ queues, checkedAt }) => (
  <div className="pc-scroll">
    <table className="pc-table pc-stack">
      <caption className="pc-sr">Kuyruklar</caption>
      <thead>
        <tr>
          <th scope="col">Kuyruk</th>
          <th scope="col">Durum</th>
          <th scope="col" className="pc-num">Bekleyen</th>
          <th scope="col" className="pc-num">En eski</th>
          <th scope="col" className="pc-num">Başarısız (24 sa)</th>
        </tr>
      </thead>
      <tbody>
        {queues.map((q) => {
          const state = queueState(q, checkedAt);
          return (
            <tr key={q.queue}>
              <th scope="row"><span className="pc-name" style={{ fontWeight: 'var(--ro-font-weight-medium)' }}>{QUEUES[q.queue]}</span></th>
              <td data-label="Durum"><Status tone={state.variant}>{state.label}</Status></td>
              <td className="pc-num" data-label="Bekleyen"><span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-lg)' }}>{q.pending}</span></td>
              <td className="pc-num" data-label="En eski">{q.oldestPendingAtUtc ? elapsed(q.oldestPendingAtUtc, checkedAt) : '—'}</td>
              <td className="pc-num" data-label="Başarısız (24 sa)" style={q.failed > 0 ? { color: 'var(--ro-color-error-text)', fontWeight: 'var(--ro-font-weight-semibold)' } : undefined}>{q.failed}</td>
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
  const overall = overallState(health);
  const isDatabaseSlow = health.databaseMilliseconds > SLOW_DATABASE_MS;
  return (
    <>
      <div className="pc-panel">
        <div className="pc-verdict">
          <Status tone={overall.tone}>{overall.label}</Status>
          <p>{overall.detail}</p>
        </div>
        <div className="pc-metrics">
          <Metric
            label="Veritabanı" value={`${health.databaseMilliseconds} ms`} note="Bu denetimdeki yanıt süresi"
            status={isDatabaseSlow ? <Status tone="warning">Yavaş</Status> : <Status tone="success">Çalışıyor</Status>}
          />
          <Metric
            label="Redis" value={health.isRedisHealthy ? `${health.redisMilliseconds} ms` : 'Yanıt yok'}
            note={health.isRedisHealthy ? 'Bu denetimdeki yanıt süresi' : 'Giriş ve anlık olaylar durur'}
            status={health.isRedisHealthy ? <Status tone="success">Çalışıyor</Status> : <Status tone="danger">Çalışmıyor</Status>}
          />
          <Metric label="Canlı bağlantı" value={String(instance.staffConnections + instance.customerConnections)} note={`${instance.staffConnections} personel, ${instance.customerConnections} müşteri`} />
          <Metric
            label="Sunucu hatası (son 1 saat)" value={String(errors)} note={`${requests} istekte`}
            status={errors > 0 ? <Status tone="warning">Hata var</Status> : <Status tone="success">Hata yok</Status>}
          />
        </div>
      </div>
      <div className="pc-panel">
        <div className="pc-panel-head"><h3>Kuyruklar</h3><p>Beş dakikadan uzun bekleyen kayıt gecikme sayılır.</p></div>
        <QueueTable queues={health.queues} checkedAt={health.checkedAtUtc} />
      </div>
      <div className="pc-panel">
        <div className="pc-panel-body">
          <BarChart
            title="Dakikalara göre sunucu hatası" valueHeader="Hata" formatTick={(v) => (Number.isInteger(v) ? String(v) : '')} formatValue={(v) => `${v} hata`}
            points={instance.minutes.map((m) => ({ key: m.minuteUtc, label: clock(m.minuteUtc), title: clock(m.minuteUtc), value: m.serverErrors, detail: `${m.requests} istek` }))}
          />
        </div>
      </div>
      <p className="pc-footnote">
        Bağlantı ve hata sayıları yalnızca bu isteği yanıtlayan sunucuya aittir ({instance.slot}, başlangıç {dateTime(instance.startedAtUtc)}). Son denetim {dateTime(health.checkedAtUtc)}.
      </p>
    </>
  );
};

export const HealthView: React.FC = () => {
  const health = useRemote<PlatformHealthDto>('/platform/health', 30_000);
  return (
    <section className="pc-page">
      <PageTitle title="Sistem sağlığı" description="Veritabanı, Redis, kuyruklar ve sunucu hataları. Ekran 30 saniyede bir yenilenir." />
      <Remote remote={health}>{(data) => <Health health={data} />}</Remote>
    </section>
  );
};
