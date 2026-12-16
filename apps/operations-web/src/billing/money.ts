/** Tutarlar tamsayı küçük birimdir (kuruş); bu dosya dışında ondalıklı hesap yapılmaz. */
export function formatMoney(minorUnits: number, currency = 'TRY'): string {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency }).format(minorUnits / 100);
}

/** Girdi alanı için sade biçim: 1234 → "12,34". */
export function toMoneyInput(minorUnits: number): string {
  return `${Math.floor(minorUnits / 100)},${String(minorUnits % 100).padStart(2, '0')}`;
}

/** "1.250,50", "1250,5" ve "12.50" yazımlarını kuruşa çevirir; belirsiz veya geçersiz girdide `null` döner. */
export function parseMoney(text: string): number | null {
  let value = text.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(value)) value = value.replace(/\./g, '');
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Kalan tutarı n kişiye bölünce sıradaki kişinin payı. Artan kuruşlar sonraki kişilere kalır. */
export function nextEqualShare(balanceMinorUnits: number, people: number): number {
  return Math.floor(balanceMinorUnits / people);
}

export function percentOf(minorUnits: number, percent: number): number {
  return Math.floor((minorUnits * percent + 50) / 100);
}
