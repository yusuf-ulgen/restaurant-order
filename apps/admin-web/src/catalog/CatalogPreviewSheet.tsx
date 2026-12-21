import React from 'react';
import { Badge } from '@restaurant-order/ui';
import { allergenTagLabel, dietaryTagLabel, type CategoryContract, type MenuContract, type MenuItemContract } from '@restaurant-order/contracts';
import { CatalogSheet } from './CatalogSheet';
import { isSafeCatalogImageUrl } from './catalogValidation';
import { formatCurrency } from './currencyUtils';

interface Props {
  isOpen: boolean;
  menu: MenuContract | null;
  categories: CategoryContract[];
  items: MenuItemContract[];
  currency?: string;
  onClose: () => void;
}

export const CatalogPreviewSheet: React.FC<Props> = ({ isOpen, menu, categories, items, currency = 'TRY', onClose }) => (
  <CatalogSheet isOpen={isOpen} title="Katalog önizlemesi" onClose={onClose}>
    {!menu ? <p>Önizlenecek bir menü seçin.</p> : <div className="catalog-list">
      <header className="catalog-preview-head"><h2>{menu.name}</h2>{menu.description && <p className="catalog-help" style={{ margin: '0 0 var(--ro-space-2)' }}>{menu.description}</p>}<Badge variant="neutral">Yönetim önizlemesi, müşteriler görmez</Badge></header>
      {categories.filter((category) => category.isActive).map((category) => <section className="catalog-preview-section" key={category.id}>
        <h3>{category.name}</h3><p>{category.description}</p>
        {items.filter((item) => item.categoryId === category.id && item.isActive).map((item) => <article className="catalog-row" key={item.id}>
          <div className="catalog-wrap"><strong>{item.name}</strong><p>{item.shortDescription}</p><p>{item.fullDescription}</p>
            {item.imageUrl && isSafeCatalogImageUrl(item.imageUrl) && <img src={item.imageUrl} alt="" loading="lazy" style={{ maxWidth: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 'var(--ro-radius-md)' }} />}
            <div className="catalog-tag-list">{item.dietaryTags.map((tag) => <Badge key={tag} variant="neutral">{dietaryTagLabel(tag)}</Badge>)}{item.allergenTags.map((tag) => <Badge key={tag} variant="warning">Alerjen: {allergenTagLabel(tag)}</Badge>)}</div>
            <span className="ro-figure" style={{ fontSize: 'var(--ro-font-size-xl)' }}>{formatCurrency(item.basePriceMinorUnits, currency)}</span>
            {(item.variants ?? []).filter((variant) => variant.isActive).map((variant) => <p key={variant.id}>{variant.name}: {formatCurrency(variant.absolutePriceMinorUnits, currency)}</p>)}
          </div>
        </article>)}
      </section>)}
      {categories.length === 0 && <p role="status">Önizlemede gösterilecek aktif kategori yok.</p>}
    </div>}
  </CatalogSheet>
);
