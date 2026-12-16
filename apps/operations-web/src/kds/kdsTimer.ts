export type KdsTimerLevel = 'fresh' | 'warning' | 'late';

const MINUTE = 60_000;

export interface KdsTimer {
  minutes: number;
  level: KdsTimerLevel;
  /** Rengin yanında gösterilen metin; aciliyet yalnızca renge bırakılmaz. */
  label: string;
}

/** Fişin istasyona düşmesinden beri geçen süre: <10 dk yeşil, 10–20 dk sarı, >20 dk kırmızı. */
export function getKdsTimer(createdAtUtc: string, nowMs: number): KdsTimer {
  const elapsed = Math.max(0, nowMs - new Date(createdAtUtc).getTime());
  const minutes = Math.floor(elapsed / MINUTE);
  if (elapsed > 20 * MINUTE) return { minutes, level: 'late', label: 'Gecikti' };
  if (elapsed >= 10 * MINUTE) return { minutes, level: 'warning', label: 'Bekliyor' };
  return { minutes, level: 'fresh', label: 'Yeni' };
}

export const KDS_TIMER_COLORS: Record<KdsTimerLevel, { border: string; background: string; text: string }> = {
  fresh: { border: '#16a34a', background: '#dcfce7', text: '#14532d' },
  warning: { border: '#d97706', background: '#fef3c7', text: '#78350f' },
  late: { border: '#dc2626', background: '#fee2e2', text: '#7f1d1d' },
};
