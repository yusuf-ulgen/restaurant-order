import React from 'react';
import { Input, Button, Icon } from '@restaurant-order/ui';

export interface MenuSearchAndFilterBarProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

export const MenuSearchAndFilterBar: React.FC<MenuSearchAndFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  activeFilterCount,
  onOpenFilters,
  onClearFilters,
  hasActiveFilters,
}) => {
  return (
    <div className="cw-stack cw-menu__search" style={{ gap: 'var(--ro-space-2)' }} data-testid="menu-search-and-filter-bar">
      <div className="cw-search">
        <div className="cw-search__field">
          <Icon name="search" size={18} className="cw-search__icon" />
          <Input
            id="menu-search-input"
            type="search"
            aria-label="Menüde veya lezzetlerde ara"
            placeholder="Yemek veya içecek ara"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="cw-search__clear"
              aria-label="Aramayı temizle"
              onClick={() => onSearchChange('')}
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="md"
          className="cw-search__filter cw-icon-btn"
          onClick={onOpenFilters}
          aria-label={
            activeFilterCount > 0
              ? `Filtreleri aç (${activeFilterCount} aktif)`
              : 'Filtreleri aç'
          }
          data-testid="open-filters-btn"
        >
          <Icon name="list" size={18} />
          <span>Filtre</span>
          {activeFilterCount > 0 && <span className="cw-search__count">{activeFilterCount}</span>}
        </Button>
      </div>

      {hasActiveFilters && (
        <div className="cw-filter-summary">
          <span>
            {activeFilterCount > 0
              ? `${activeFilterCount} filtre uygulandı`
              : 'Arama filtresi devrede'}
          </span>
          <button
            type="button"
            className="cw-text-btn"
            onClick={onClearFilters}
            data-testid="clear-all-filters-btn"
          >
            Filtreleri Temizle
          </button>
        </div>
      )}
    </div>
  );
};
