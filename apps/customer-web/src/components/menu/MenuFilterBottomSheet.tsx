import React from 'react';
import { BottomSheet, Button, Icon } from '@restaurant-order/ui';
import { ALLERGEN_TAGS, DIETARY_TAGS, allergenTagLabel, dietaryTagLabel } from '@restaurant-order/contracts';

export interface MenuFilterBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDietaryTags: string[];
  onToggleDietaryTag: (tag: string) => void;
  avoidedAllergens: string[];
  onToggleAllergen: (allergen: string) => void;
  onResetFilters: () => void;
}

export const MenuFilterBottomSheet: React.FC<MenuFilterBottomSheetProps> = ({
  isOpen,
  onClose,
  selectedDietaryTags,
  onToggleDietaryTag,
  avoidedAllergens,
  onToggleAllergen,
  onResetFilters,
}) => {
  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Diyet ve Alerjen Tercihleri"
      description="Diyetinize uyan ürünleri gösterin, kaçındığınız alerjenleri işaretleyin."
    >
      <div className="cw-sheet" data-testid="menu-filter-bottom-sheet">
        <section className="cw-stack" style={{ gap: 'var(--ro-space-3)' }}>
          <h3 className="cw-section-title">Diyet Tercihleri</h3>
          <div className="cw-chip-wrap">
            {DIETARY_TAGS.map((tag) => {
              const isSelected = selectedDietaryTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className="cw-chip"
                  aria-pressed={isSelected}
                  onClick={() => onToggleDietaryTag(tag)}
                  data-testid={`dietary-filter-${tag}`}
                >
                  {isSelected && <Icon name="check" size={16} />}
                  <span>{dietaryTagLabel(tag)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="cw-stack" style={{ gap: 'var(--ro-space-3)' }}>
          <div>
            <h3 className="cw-section-title">Kaçınılacak Alerjenler</h3>
            <p className="cw-muted" style={{ marginTop: 'var(--ro-space-1)' }}>
              Seçtiğiniz alerjeni içeren ürünler listede uyarıyla işaretlenir.
            </p>
          </div>
          <div className="cw-chip-wrap">
            {ALLERGEN_TAGS.map((allergen) => {
              const isAvoided = avoidedAllergens.includes(allergen);
              return (
                <button
                  key={allergen}
                  type="button"
                  className="cw-chip cw-chip--warn"
                  aria-pressed={isAvoided}
                  onClick={() => onToggleAllergen(allergen)}
                  data-testid={`allergen-filter-${allergen}`}
                >
                  {isAvoided && <Icon name="alert" size={16} />}
                  <span>{allergenTagLabel(allergen)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div role="note" aria-label="Alerjen uyarısı ve bilgilendirme" className="cw-alert" data-tone="warning">
          <Icon name="info" size={18} />
          <div className="cw-alert__body">
            Mutfakta çapraz bulaşma olabilir. Ciddi bir alerjiniz varsa sipariş vermeden önce garsonunuza söyleyin.
          </div>
        </div>

        <div className="cw-actions">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onResetFilters}
            data-testid="reset-filter-sheet-btn"
          >
            Sıfırla
          </Button>
          <Button
            type="button"
            variant="primary"
            size="lg"
            onClick={onClose}
            data-testid="apply-filter-sheet-btn"
            style={{ flex: 1 }}
          >
            Ürünleri göster
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
};
