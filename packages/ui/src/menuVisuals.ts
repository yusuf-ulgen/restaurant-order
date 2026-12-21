export interface MenuVisual {
  emoji: string;
  /** Fotoğrafsız ürün kartının zemini. */
  background: string;
}

/** Fotoğrafsız ürün kartının zemini: soluk, yazıyla çakışmayan tonlar. */
const TONES = {
  tomato: '#f4ddd5',
  saffron: '#f6e8c4',
  herb: '#dfe8d0',
  sea: '#d6e4ea',
  berry: '#eddbe6',
  cocoa: '#e9ded2',
};

/** Sıra önemlidir: "balık çorbası" çorba, "ayva tatlısı" tatlı sayılır. */
const RULES: [pattern: RegExp, emoji: string, background: string][] = [
  [/çorba/, '🥣', TONES.saffron],
  [/künefe|baklava|tatlı|kadayıf/, '🍯', TONES.saffron],
  [/sütlaç|puding|muhallebi|kazandibi/, '🍮', TONES.cocoa],
  [/dondurma/, '🍨', TONES.berry],
  [/kek|pasta|cheesecake|brownie/, '🍰', TONES.berry],
  [/kahve|espresso|latte|cappuccino/, '☕', TONES.cocoa],
  [/çay/, '🍵', TONES.tomato],
  [/limonata|limon suyu/, '🍋', TONES.saffron],
  [/ayran|süt(?!l)|milkshake/, '🥛', TONES.sea],
  [/kola|gazoz|meşrubat|soda|suyu/, '🥤', TONES.sea],
  [/şarap/, '🍷', TONES.berry],
  [/bira/, '🍺', TONES.saffron],
  [/(^|\s)su(\s|$)|içecek/, '💧', TONES.sea],
  [/salata/, '🥗', TONES.herb],
  [/humus|meze|ezme|zeytin|başlangıç/, '🫒', TONES.herb],
  [/böre[kğ]|poğaça|ekme[kğ]|lavaş/, '🥐', TONES.saffron],
  [/pizza|pide|lahmacun/, '🍕', TONES.tomato],
  [/burger/, '🍔', TONES.saffron],
  [/makarna|spagetti|penne/, '🍝', TONES.tomato],
  [/levre[kğ]|balık|somon|çipura|hamsi/, '🐟', TONES.sea],
  [/karides|kalamar|ahtapot/, '🦐', TONES.tomato],
  [/tavuk|piliç|kanat/, '🍗', TONES.saffron],
  [/keba[pb]|şiş|döner/, '🍢', TONES.tomato],
  [/köfte|biftek|bonfile|antrikot|pirzola|(^|\s)et(\s|$)/, '🥩', TONES.berry],
  [/risotto|pilav|mantar/, '🍚', TONES.herb],
  [/yumurta|omlet|menemen|kahvaltı/, '🍳', TONES.saffron],
];

const FALLBACK_TONES = [TONES.tomato, TONES.herb, TONES.saffron, TONES.sea];

/** Ürün veya kategori adına uyan yiyecek simgesini ve rengi seçer. Aynı ad her zaman aynı rengi alır. */
export function getMenuVisual(name: string): MenuVisual {
  const text = name.toLocaleLowerCase('tr-TR');
  const rule = RULES.find(([pattern]) => pattern.test(text));
  if (rule) return { emoji: rule[1], background: rule[2] };
  const hash = [...text].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return { emoji: '🍽️', background: FALLBACK_TONES[hash % FALLBACK_TONES.length]! };
}
