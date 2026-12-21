export type KdsTimerLevel = 'fresh' | 'warning' | 'late';

const MINUTE = 60_000;

export interface KdsTimer {
  minutes: number;
  level: KdsTimerLevel;
  /** Rengin yanında gösterilen metin; aciliyet yalnızca renge bırakılmaz. */
  label: string;
}

/** Fişin istasyona düşmesinden beri geçen süre: <10 dk taze, 10–20 dk bekliyor (safran), >20 dk gecikti (kırmızı). */
export function getKdsTimer(createdAtUtc: string, nowMs: number): KdsTimer {
  const elapsed = Math.max(0, nowMs - new Date(createdAtUtc).getTime());
  const minutes = Math.floor(elapsed / MINUTE);
  if (elapsed > 20 * MINUTE) return { minutes, level: 'late', label: 'Gecikti' };
  if (elapsed >= 10 * MINUTE) return { minutes, level: 'warning', label: 'Bekliyor' };
  return { minutes, level: 'fresh', label: 'Yeni' };
}

// Renkler styles/kds.css içinde `data-timer-level` özniteliğine bağlıdır: taze renksiz, bekleyen safran, geciken kırmızı.
