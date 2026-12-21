/** Fotoğrafsız ürün kutusu için adın ilk iki kelimesinin baş harfleri (ör. "Mercimek Çorbası" → "MÇ"). */
export function getMenuInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
  const letters = words.slice(0, 2).map((w) => (w.match(/\p{L}/u)?.[0] ?? ''));
  return letters.join('').toLocaleUpperCase('tr-TR') || '·';
}
