import React, { useState } from 'react';
import { allergenTagLabel, dietaryTagLabel, type RuntimeMenuItem } from '@restaurant-order/contracts';
import { Icon, getMenuVisual } from '@restaurant-order/ui';
import { formatCurrency, sanitizeImageUrl } from '../../utils/menuUtils';
import { getMenuInitials } from '../../utils/menuTile';

export interface MenuItemCardProps {
  item: RuntimeMenuItem;
  currency: string;
  avoidedAllergens: string[];
  onSelect: (item: RuntimeMenuItem) => void;
}

function formatRestockTime(item: RuntimeMenuItem): string | null {
  if (item.isAvailable || !item.expectedAvailableAtUtc) return null;
  try {
    return new Date(item.expectedAvailableAtUtc).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}

/**
 * Menü satırı: solda küçük görsel veya baş harf kutusu, ortada ad ve kısa açıklama,
 * sağda dar kesimli fiyat. Satırın tamamı tek bir düğmedir.
 */
export const MenuItemCard: React.FC<MenuItemCardProps> = ({
  item,
  currency,
  avoidedAllergens,
  onSelect,
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const safeImageUrl = sanitizeImageUrl(item.imageUrl);

  // Başlangıç fiyatı yalnızca satıştaki porsiyonlardan hesaplanır.
  const variantPrices = (item.variants || []).filter((v) => v.isAvailable).map((v) => v.absolutePriceMinorUnits);
  const minPrice = variantPrices.length > 0 ? Math.min(...variantPrices) : item.basePriceMinorUnits;
  const hasMultiplePrices = variantPrices.length > 1 && Math.max(...variantPrices) > minPrice;

  const conflictingAllergens = (item.allergenTags || []).filter((a) =>
    avoidedAllergens.some((avoided) => avoided.toLowerCase() === a.toLowerCase())
  );
  const hasAllergenWarning = conflictingAllergens.length > 0;
  const restockTime = formatRestockTime(item);
  const spicy = Math.min(item.spicyLevel, 3);

  return (
    <div
      className="cw-item"
      data-testid={`menu-item-card-${item.id}`}
      data-available={item.isAvailable}
      data-warn={hasAllergenWarning}
      onClick={() => onSelect(item)}
      role="button"
      tabIndex={0}
      aria-label={`${item.name} ürün detayını incele`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item);
        }
      }}
    >
      <div className="cw-tile" style={{ backgroundColor: getMenuVisual(item.name).background }}>
        {safeImageUrl && !imageFailed ? (
          <img
            src={safeImageUrl}
            alt={item.name}
            onError={() => setImageFailed(true)}
            data-testid={`item-image-${item.id}`}
          />
        ) : (
          <span data-testid={`item-image-fallback-${item.id}`} aria-hidden="true">
            {getMenuInitials(item.name)}
          </span>
        )}
      </div>

      <div className="cw-item__body">
        <h3 className="cw-item__name">{item.name}</h3>
        {item.shortDescription && <p className="cw-item__desc">{item.shortDescription}</p>}

        <div className="cw-item__tags">
          {!item.isAvailable && (
            <span className="cw-tag cw-tag--sold">
              {restockTime ? `Tükendi, tahmini ${restockTime}` : 'Tükendi'}
            </span>
          )}
          {spicy > 0 && (
            <span
              className="cw-spicy"
              title={`Acı Seviyesi: ${item.spicyLevel}`}
              aria-label={`Acı seviyesi ${item.spicyLevel}`}
              role="img"
              data-testid={`spicy-badge-${item.id}`}
            >
              {Array.from({ length: spicy }, (_, i) => (
                <Icon key={i} name="flame" size={14} />
              ))}
            </span>
          )}
          {(item.dietaryTags || []).map((tag) => (
            <span key={tag} className="cw-tag">
              {dietaryTagLabel(tag)}
            </span>
          ))}
          {hasAllergenWarning && (
            <span className="cw-tag cw-tag--warn" data-testid={`allergen-warning-${item.id}`}>
              <Icon name="alert" size={12} />
              {conflictingAllergens.map(allergenTagLabel).join(', ')} içerir
            </span>
          )}
        </div>
      </div>

      <div className="cw-item__aside">
        <span className="ro-figure cw-item__price" data-testid={`item-price-${item.id}`}>
          {formatCurrency(minPrice, currency)}
        </span>
        {hasMultiplePrices && <span className="cw-item__from">başlangıç fiyatı</span>}
        <span
          className={item.isAvailable ? 'cw-item__add' : undefined}
          aria-hidden="true"
          data-testid={`inspect-item-btn-${item.id}`}
        >
          {item.isAvailable && <Icon name="plus" size={16} />}
        </span>
      </div>
    </div>
  );
};
