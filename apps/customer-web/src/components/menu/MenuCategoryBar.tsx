import React from 'react';

export interface CategoryItem {
  id: string;
  name: string;
  itemCount: number;
}

export interface MenuCategoryBarProps {
  categories: CategoryItem[];
  activeCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
  totalItemCount: number;
}

/** Yatay kaydırılan kategori şeridi. Ürün sayısı dar kesimli rakamla gösterilir. */
export const MenuCategoryBar: React.FC<MenuCategoryBarProps> = ({
  categories,
  activeCategoryId,
  onSelectCategory,
  totalItemCount,
}) => {
  const chip = (id: string | null, name: string, count: number, testId: string) => (
    <button
      key={testId}
      type="button"
      role="tab"
      className="cw-chip"
      aria-selected={activeCategoryId === id}
      data-testid={testId}
      onClick={() => onSelectCategory(id)}
    >
      <span>{name}</span>
      <span className="cw-chip__count">{count}</span>
    </button>
  );

  return (
    <nav
      aria-label="Menü Kategorileri"
      role="tablist"
      className="ro-scroll-strip cw-chip-strip"
      data-testid="menu-category-bar"
    >
      {chip(null, 'Tümü', totalItemCount, 'category-pill-all')}
      {categories.map((cat) => chip(cat.id, cat.name, cat.itemCount, `category-pill-${cat.id}`))}
    </nav>
  );
};
