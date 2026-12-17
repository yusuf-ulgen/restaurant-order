import type { CategoryContract, ItemModifierGroupContract, MenuContract, MenuItemContract, ModifierGroupContract } from '@restaurant-order/contracts';
import { newId } from './state';

interface SeedItem {
  name: string; price: number; text: string; bar?: boolean; spicy?: number; diet?: string[]; allergens?: string[];
  variants?: [name: string, price: number][]; groups?: string[];
}

const GROUPS: { name: string; min: number; max: number; options: [name: string, delta: number][] }[] = [
  { name: 'Pişirme Derecesi', min: 1, max: 1, options: [['Orta', 0], ['İyi Pişmiş', 0], ['Az Pişmiş', 0]] },
  { name: 'Ekstra Malzeme', min: 0, max: 3, options: [['Kaşar Peyniri', 2500], ['Mantar', 2000], ['Közlenmiş Biber', 1500]] },
  { name: 'Şeker', min: 1, max: 1, options: [['Orta', 0], ['Sade', 0], ['Şekerli', 0]] },
];

const MENU: { name: string; items: SeedItem[] }[] = [
  { name: 'Başlangıçlar', items: [
    { name: 'Mercimek Çorbası', price: 9500, text: 'Tereyağlı, limon ile', diet: ['Vegetarian'] },
    { name: 'Humus', price: 14000, text: 'Nohut ezmesi, zeytinyağı ve kırmızı biber', diet: ['Vegan'], allergens: ['Sesame'] },
    { name: 'Paçanga Böreği', price: 16500, text: 'Pastırma ve kaşar peynirli çıtır börek', allergens: ['Gluten', 'Milk'] },
  ] },
  { name: 'Ana Yemekler', items: [
    { name: 'Izgara Köfte', price: 32000, text: 'Pilav ve közlenmiş sebze ile', variants: [['Tek Porsiyon', 32000], ['Bir Buçuk Porsiyon', 45000]], groups: ['Pişirme Derecesi', 'Ekstra Malzeme'] },
    { name: 'Adana Kebap', price: 38000, text: 'El kıyması, lavaş ve sumaklı soğan', spicy: 2, allergens: ['Gluten'], groups: ['Ekstra Malzeme'] },
    { name: 'Tavuk Şiş', price: 29000, text: 'Marine edilmiş tavuk, bulgur pilavı' },
    { name: 'Mantarlı Risotto', price: 31000, text: 'Parmesanlı İtalyan pirinci', diet: ['Vegetarian'], allergens: ['Milk'] },
    { name: 'Levrek Izgara', price: 46000, text: 'Roka ve limon ile', allergens: ['Fish'] },
  ] },
  { name: 'Tatlılar', items: [
    { name: 'Künefe', price: 21000, text: 'Antep fıstıklı, sıcak servis', allergens: ['Gluten', 'Milk', 'TreeNuts'] },
    { name: 'Fırın Sütlaç', price: 13500, text: 'Güveçte', diet: ['Vegetarian'], allergens: ['Milk'] },
  ] },
  { name: 'İçecekler', items: [
    { name: 'Ayran', price: 5000, text: 'Yayık ayranı, 300 ml', bar: true, allergens: ['Milk'] },
    { name: 'Ev Yapımı Limonata', price: 9000, text: 'Taze nane ile', bar: true, variants: [['Bardak', 9000], ['Sürahi', 26000]] },
    { name: 'Türk Kahvesi', price: 8500, text: 'Lokum ile', bar: true, groups: ['Şeker'] },
    { name: 'Su', price: 2500, text: '500 ml', bar: true },
  ] },
];

const LETTERS: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
export const slugify = (text: string): string =>
  text.toLocaleLowerCase('tr-TR').replace(/[çğıöşü]/g, (c) => LETTERS[c] ?? c).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const assigned = (group: ModifierGroupContract, sortOrder: number): ItemModifierGroupContract => ({
  modifierGroupId: group.id, name: group.name, minSelections: group.minSelections, maxSelections: group.maxSelections, sortOrder, isActive: true, options: group.options,
});

export function seedMenu(tenantId: string, branchId: string, kitchenId: string, barId: string) {
  const menu: MenuContract = { id: newId(), tenantId, branchId, name: 'Ana Menü', slug: 'ana-menu', description: 'Tüm gün servis', status: 'Active', sortOrder: 0, concurrencyToken: newId() };
  const groups = GROUPS.map((g, sortOrder): ModifierGroupContract => {
    const id = newId();
    return {
      id, branchId, name: g.name, minSelections: g.min, maxSelections: g.max, sortOrder, isActive: true, concurrencyToken: newId(),
      options: g.options.map(([name, priceDeltaMinorUnits], i) => ({ id: newId(), modifierGroupId: id, name, priceDeltaMinorUnits, sortOrder: i, isDefault: false, isActive: true, concurrencyToken: newId() })),
    };
  });
  const categories: CategoryContract[] = [];
  const items: MenuItemContract[] = [];
  MENU.forEach((c, sortOrder) => {
    const category: CategoryContract = { id: newId(), tenantId, branchId, menuId: menu.id, name: c.name, slug: slugify(c.name), description: null, sortOrder, isActive: true, concurrencyToken: newId() };
    categories.push(category);
    c.items.forEach((item, index) => items.push({
      id: newId(), tenantId, branchId, menuId: menu.id, categoryId: category.id, name: item.name, slug: slugify(item.name),
      shortDescription: item.text, fullDescription: null, imageUrl: null, basePriceMinorUnits: item.price, sortOrder: index, isActive: true,
      spicyLevel: item.spicy ?? 0, dietaryTags: item.diet ?? [], allergenTags: item.allergens ?? [], concurrencyToken: newId(),
      preparationStationId: item.bar ? barId : kitchenId,
      variants: (item.variants ?? []).map(([name, absolutePriceMinorUnits], i) => ({
        id: newId(), name, code: slugify(name).toUpperCase(), absolutePriceMinorUnits, sortOrder: i, isDefault: i === 0, isActive: true, concurrencyToken: newId(),
      })),
      modifierGroups: (item.groups ?? []).flatMap((name, i) => groups.filter((g) => g.name === name).map((g) => assigned(g, i))),
    }));
  });
  return { menu, groups, categories, items };
}
