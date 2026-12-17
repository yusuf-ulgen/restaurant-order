export const money = (minorUnits: number, currency: string) =>
  new Intl.NumberFormat('tr-TR', { style: 'currency', currency }).format(minorUnits / 100);

export const dateTime = (iso: string) => new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' });

export const date = (iso: string) => new Date(iso).toLocaleDateString('tr-TR');

export const percent = (basisPoints: number) => `%${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(basisPoints / 100)}`;

/** "1500", "1500,5" veya "1500.50" yazımını yüzde birlik tam sayıya çevirir. Binlik ayracı belirsiz olduğu için kabul edilmez. */
export function parseHundredths(text: string): number | null {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}

export const hundredths = (value: number) => (value / 100).toFixed(2).replace('.', ',');

const LETTERS: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** Addan adres kodu önerir: "Kadıköy Şube" → "kadikoy-sube". */
export const toSlug = (name: string) =>
  name.toLocaleLowerCase('tr-TR').replace(/[çğıöşü]/g, (c) => LETTERS[c] ?? c).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-+|-+$/g, '');

export const isSlug = (text: string) => text.length >= 2 && text.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text);

export const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

/** Platform takvimindeki (İstanbul) bulunduğumuz ay: "2026-12". */
export const currentMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).slice(0, 7);

/** Geçen süreyi kısa yazar: "45 sn", "12 dk", "3 sa", "2 gün". */
export function elapsed(fromIso: string, toIso: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000));
  if (seconds < 60) return `${seconds} sn`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} dk`;
  return seconds < 86_400 ? `${Math.floor(seconds / 3600)} sa` : `${Math.floor(seconds / 86_400)} gün`;
}
