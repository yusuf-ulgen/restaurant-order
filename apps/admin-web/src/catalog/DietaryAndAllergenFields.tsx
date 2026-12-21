import React from 'react';
import { ALLERGEN_TAGS, DIETARY_TAGS, allergenTagLabel, dietaryTagLabel } from '@restaurant-order/contracts';

interface Props { dietaryTags: string[]; allergenTags: string[]; onDietaryChange: (tags: string[]) => void; onAllergenChange: (tags: string[]) => void; error?: string }

export const DietaryAndAllergenFields: React.FC<Props> = ({ dietaryTags, allergenTags, onDietaryChange, onAllergenChange, error }) => {
  const toggle = (items: string[], value: string, set: (next: string[]) => void) => set(items.includes(value) ? items.filter((item) => item !== value) : [...items, value]);
  return <div className="catalog-list">
    <fieldset className="catalog-fieldset"><legend>Beslenme etiketleri</legend><div className="catalog-tag-list">
      {DIETARY_TAGS.map((tag) => <label className="catalog-check" key={tag}><input type="checkbox" checked={dietaryTags.includes(tag)} onChange={() => toggle(dietaryTags, tag, onDietaryChange)} />{dietaryTagLabel(tag)}</label>)}
    </div></fieldset>
    <fieldset className="catalog-fieldset"><legend>Alerjenler</legend><div className="catalog-tag-list">
      {ALLERGEN_TAGS.map((tag) => <label className="catalog-check" key={tag}><input type="checkbox" checked={allergenTags.includes(tag)} onChange={() => toggle(allergenTags, tag, onAllergenChange)} />{allergenTagLabel(tag)}</label>)}
    </div></fieldset>
    {error && <p role="alert" className="catalog-message catalog-error">{error}</p>}
  </div>;
};
