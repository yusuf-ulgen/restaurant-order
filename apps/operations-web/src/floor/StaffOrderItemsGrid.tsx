import React, { useState, useMemo } from 'react';
import { RuntimeMenuItem, RuntimeMenuCategory } from '@restaurant-order/contracts';
import { Button, Icon, Spinner, getMenuVisual } from '@restaurant-order/ui';

/** Fotoğrafsız ürün için baş harfler: "Adana Kebap" → "AK", "Ayran" → "Ay". */
function menuInitials(name: string): string {
  const [first = '', second = ''] = name.trim().split(/\s+/);
  if (!first) return '?';
  if (!second) return first.charAt(0).toLocaleUpperCase('tr-TR') + first.slice(1, 2).toLocaleLowerCase('tr-TR');
  return (first.charAt(0) + second.charAt(0)).toLocaleUpperCase('tr-TR');
}

export interface StaffOrderItemsGridProps {
  categories: RuntimeMenuCategory[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectItem: (item: RuntimeMenuItem) => void;
}

export const StaffOrderItemsGrid: React.FC<StaffOrderItemsGridProps> = ({
  categories,
  loading,
  error,
  onRetry,
  onSelectItem,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const displayedItems = useMemo(() => {
    let items: RuntimeMenuItem[] = [];
    if (selectedCategoryId) {
      const cat = categories.find((c) => c.id === selectedCategoryId);
      if (cat) items = cat.items;
    } else {
      items = categories.flatMap((c) => c.items);
    }

    if (!searchQuery.trim()) return items;

    const query = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return items.filter((item) => {
      const nameMatch = item.name.toLocaleLowerCase('tr-TR').includes(query);
      const descMatch = (item.shortDescription || '').toLocaleLowerCase('tr-TR').includes(query);
      return nameMatch || descMatch;
    });
  }, [categories, selectedCategoryId, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="ops-menu-bar">
        <div className="ops-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            className="ops-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Ürün adı veya açıklama ile ara..."
            aria-label="Menüde ara"
          />
        </div>

        <div className="ro-scroll-strip" role="group" aria-label="Kategoriler">
          <button
            type="button"
            className="ops-chip"
            aria-pressed={selectedCategoryId === null}
            onClick={() => setSelectedCategoryId(null)}
          >
            Tüm Ürünler
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className="ops-chip"
              aria-pressed={selectedCategoryId === cat.id}
              onClick={() => setSelectedCategoryId(cat.id)}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <div className="ops-menu-scroll">
        {loading && (
          <div className="ops-loading" style={{ minHeight: '160px' }}>
            <Spinner size="md" />
            <p>Menü yükleniyor…</p>
          </div>
        )}
        {error && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{error}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Tekrar Dene
            </Button>
          </div>
        )}

        {!loading && !error && displayedItems.length === 0 && (
          <p className="ops-empty-line">Aramaya uyan ürün yok. Başka bir ad deneyin ya da kategoriyi değiştirin.</p>
        )}

        {!loading && !error && displayedItems.length > 0 && (
          <div className="ops-menu-grid">
            {displayedItems.map((item) => {
              const isAvailable = item.isAvailable;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="ops-menu-tile ro-lift"
                  disabled={!isAvailable}
                  onClick={() => onSelectItem(item)}
                >
                  <span
                    className="ops-menu-tile__mark ro-figure"
                    aria-hidden="true"
                    style={{ backgroundColor: getMenuVisual(item.name).background }}
                  >
                    {menuInitials(item.name)}
                  </span>
                  <span className="ops-menu-tile__body">
                    <span className="ops-menu-tile__name">{item.name}</span>
                    {item.shortDescription && <span className="ops-menu-tile__desc">{item.shortDescription}</span>}
                    <span className="ops-menu-tile__foot">
                      <span className="ops-menu-tile__price ro-figure">₺{(item.basePriceMinorUnits / 100).toFixed(2)}</span>
                      {!isAvailable && <span className="ops-sold-out">Tükendi</span>}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
