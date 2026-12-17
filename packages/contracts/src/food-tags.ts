/**
 * Beslenme ve alerjen etiketlerinin istemcilerdeki tek kaynağı.
 * Değerler `packages/domain/Catalog/DietaryTag.cs` ve `AllergenTag.cs` enum adlarıyla birebir aynıdır;
 * alerjen uyarısı metin eşleşmesine dayandığı için sapma müşterinin uyarı görmemesine yol açar.
 */
export const DIETARY_TAGS = ['Vegetarian', 'Vegan', 'GlutenFree', 'Halal', 'Kosher', 'DairyFree'] as const;

export const ALLERGEN_TAGS = [
  'Gluten', 'Crustaceans', 'Eggs', 'Fish', 'Peanuts', 'Soy', 'Milk',
  'TreeNuts', 'Celery', 'Mustard', 'Sesame', 'Sulphites', 'Lupin', 'Molluscs',
] as const;

export type DietaryTag = (typeof DIETARY_TAGS)[number];
export type AllergenTag = (typeof ALLERGEN_TAGS)[number];

const DIETARY_LABELS: Record<DietaryTag, string> = {
  Vegetarian: 'Vejetaryen',
  Vegan: 'Vegan',
  GlutenFree: 'Glutensiz',
  Halal: 'Helal',
  Kosher: 'Koşer',
  DairyFree: 'Süt ürünsüz',
};

// Örnekler, günlük dilde karışan grupları ayırır (ör. midye kabuklu değil, yumuşakçadır).
const ALLERGEN_LABELS: Record<AllergenTag, string> = {
  Gluten: 'Gluten',
  Crustaceans: 'Kabuklular (karides, yengeç)',
  Eggs: 'Yumurta',
  Fish: 'Balık',
  Peanuts: 'Yer fıstığı',
  Soy: 'Soya',
  Milk: 'Süt / Laktoz',
  TreeNuts: 'Kuruyemiş (fındık, ceviz)',
  Celery: 'Kereviz',
  Mustard: 'Hardal',
  Sesame: 'Susam',
  Sulphites: 'Sülfitler',
  Lupin: 'Acı bakla',
  Molluscs: 'Yumuşakçalar (midye, kalamar)',
};

/** Türkçe etiketi döndürür; bilinmeyen değer gizlenmez, olduğu gibi gösterilir. */
export function dietaryTagLabel(tag: string): string {
  return DIETARY_LABELS[tag as DietaryTag] ?? tag;
}

/** Türkçe etiketi döndürür; bilinmeyen değer gizlenmez, olduğu gibi gösterilir. */
export function allergenTagLabel(tag: string): string {
  return ALLERGEN_LABELS[tag as AllergenTag] ?? tag;
}
