import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { ALLERGEN_TAGS, DIETARY_TAGS, allergenTagLabel, dietaryTagLabel } from '@restaurant-order/contracts';

/** C# enum üyelerini kaynak dosyadan okur; böylece alan modeli değişince bu test kırılır. */
function readEnumMembers(name: string): string[] {
  const source = readFileSync(resolve(process.cwd(), `../../packages/domain/Catalog/${name}.cs`), 'utf8');
  const body = source
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    .match(new RegExp(`enum\\s+${name}\\b[^{]*\\{([^}]*)\\}`))?.[1];
  if (!body) throw new Error(`${name} enum gövdesi bulunamadı.`);
  return body.split(',').map((member) => member.split('=')[0]!.trim()).filter(Boolean);
}

describe('Food tag contract drift (allergen warnings depend on exact names)', () => {
  it('lists exactly the allergens of the domain AllergenTag enum', () => {
    expect([...ALLERGEN_TAGS].sort()).toEqual(readEnumMembers('AllergenTag').sort());
  });

  it('lists exactly the dietary tags of the domain DietaryTag enum', () => {
    expect([...DIETARY_TAGS].sort()).toEqual(readEnumMembers('DietaryTag').sort());
  });

  it('gives every tag a distinct label', () => {
    expect(new Set(ALLERGEN_TAGS.map(allergenTagLabel)).size).toBe(ALLERGEN_TAGS.length);
    expect(new Set(DIETARY_TAGS.map(dietaryTagLabel)).size).toBe(DIETARY_TAGS.length);
    expect(allergenTagLabel('Milk')).toBe('Süt / Laktoz');
    expect(dietaryTagLabel('Vegetarian')).toBe('Vejetaryen');
  });

  it('shows an unknown tag as is instead of hiding it', () => {
    expect(allergenTagLabel('FutureAllergen')).toBe('FutureAllergen');
    expect(dietaryTagLabel('FutureDiet')).toBe('FutureDiet');
  });
});
