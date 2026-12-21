import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { RuntimeMenuReadModel, RuntimeMenuItem, DraftCartLine } from '@restaurant-order/contracts';
import { Button, Icon, Spinner } from '@restaurant-order/ui';
import { runtimeMenuApi, RuntimeMenuApiError } from '../../api/runtimeMenuApi';
import { normalizeTurkishText } from '../../utils/menuUtils';
import { MenuCategoryBar, CategoryItem } from './MenuCategoryBar';
import { MenuSearchAndFilterBar } from './MenuSearchAndFilterBar';
import { MenuFilterBottomSheet } from './MenuFilterBottomSheet';
import { MenuItemCard } from './MenuItemCard';
import { MenuItemDetailSheet } from './MenuItemDetailSheet';

export interface DigitalMenuViewProps {
  branchId: string;
  tableInfo?: { tableNumber: string; tableName: string };
  onSessionExpired?: () => void;
  onCallWaiter?: () => void;
  initialMenuData?: RuntimeMenuReadModel | null;
  onAddToCart?: (cartLine: DraftCartLine, policyFingerprint?: string) => void;
  onMenuLoaded?: (menu: RuntimeMenuReadModel) => void;
}

export const DigitalMenuView: React.FC<DigitalMenuViewProps> = ({
  branchId,
  tableInfo,
  onSessionExpired,
  onCallWaiter,
  initialMenuData = null,
  onAddToCart,
  onMenuLoaded,
}) => {
  const [menuData, setMenuData] = useState<RuntimeMenuReadModel | null>(initialMenuData);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    initialMenuData ? 'success' : 'loading'
  );
  const [error, setError] = useState<RuntimeMenuApiError | null>(null);

  // Filters & State
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [selectedDietaryTags, setSelectedDietaryTags] = useState<string[]>([]);
  const [avoidedAllergens, setAvoidedAllergens] = useState<string[]>([]);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [selectedDetailItem, setSelectedDetailItem] = useState<RuntimeMenuItem | null>(null);

  const fetchMenu = useCallback(async (signal?: AbortSignal) => {
    setStatus('loading');
    setError(null);
    try {
      const data = await runtimeMenuApi.getRuntimeMenu(branchId, signal);
      if (signal?.aborted) return;
      setMenuData(data);
      onMenuLoaded?.(data);
      setStatus('success');
    } catch (err: unknown) {
      if (signal?.aborted) return;
      if (err instanceof RuntimeMenuApiError) {
        if (err.errorType === 'session_expired') {
          onSessionExpired?.();
          return;
        }
        setError(err);
      } else {
        setError(new RuntimeMenuApiError(0, 'generic', 'Menü yüklenirken bir hata oluştu.'));
      }
      setStatus('error');
    }
  }, [branchId, onSessionExpired, onMenuLoaded]);

  useEffect(() => {
    if (initialMenuData) {
      setMenuData(initialMenuData);
      setStatus('success');
      onMenuLoaded?.(initialMenuData);
      return;
    }
    const controller = new AbortController();
    fetchMenu(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchMenu, initialMenuData, onMenuLoaded]);

  // Aggregate categories and items
  const allCategories: CategoryItem[] = useMemo(() => {
    if (!menuData?.menus) return [];
    const list: CategoryItem[] = [];
    const seen = new Set<string>();

    menuData.menus.forEach((menu) => {
      (menu.categories || []).forEach((cat) => {
        if (!seen.has(cat.id)) {
          seen.add(cat.id);
          list.push({
            id: cat.id,
            name: cat.name,
            itemCount: (cat.items || []).length,
          });
        }
      });
    });

    return list;
  }, [menuData]);

  const allItemsWithCategory = useMemo(() => {
    if (!menuData?.menus) return [];
    const itemsList: { item: RuntimeMenuItem; categoryId: string }[] = [];
    menuData.menus.forEach((menu) => {
      (menu.categories || []).forEach((cat) => {
        (cat.items || []).forEach((item) => {
          itemsList.push({ item, categoryId: cat.id });
        });
      });
    });
    return itemsList;
  }, [menuData]);

  // Filtered items
  const filteredItems = useMemo(() => {
    const normalizedQuery = normalizeTurkishText(searchQuery);

    return allItemsWithCategory.filter(({ item, categoryId }) => {
      // Category filter
      if (activeCategoryId !== null && categoryId !== activeCategoryId) {
        return false;
      }

      // Search query filter (matches name, shortDescription, or fullDescription)
      if (normalizedQuery) {
        const normalizedName = normalizeTurkishText(item.name);
        const normalizedShort = normalizeTurkishText(item.shortDescription || '');
        const normalizedFull = normalizeTurkishText(item.fullDescription || '');

        const matches =
          normalizedName.includes(normalizedQuery) ||
          normalizedShort.includes(normalizedQuery) ||
          normalizedFull.includes(normalizedQuery);

        if (!matches) return false;
      }

      // Dietary tags filter (all selected dietary tags must be met)
      if (selectedDietaryTags.length > 0) {
        const itemTags = (item.dietaryTags || []).map((t) => t.toLowerCase());
        const hasAllTags = selectedDietaryTags.every((req) =>
          itemTags.includes(req.toLowerCase())
        );
        if (!hasAllTags) return false;
      }

      return true;
    }).map(({ item }) => item);
  }, [allItemsWithCategory, activeCategoryId, searchQuery, selectedDietaryTags]);

  const activeFilterCount = selectedDietaryTags.length + avoidedAllergens.length;
  const hasActiveFilters = Boolean(searchQuery || activeFilterCount > 0 || activeCategoryId !== null);

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setActiveCategoryId(null);
    setSelectedDietaryTags([]);
    setAvoidedAllergens([]);
  };

  const handleToggleDietaryTag = (tag: string) => {
    setSelectedDietaryTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleToggleAllergen = (allergen: string) => {
    setAvoidedAllergens((prev) =>
      prev.includes(allergen) ? prev.filter((a) => a !== allergen) : [...prev, allergen]
    );
  };

  const currency = menuData?.currency || 'TRY';

  return (
    <div className="cw-menu cw-column" data-testid="digital-menu-view">
      {tableInfo && (
        <div className="cw-menu__table" data-testid="menu-table-banner">
          <span>
            <strong>Masa {tableInfo.tableNumber}</strong> {tableInfo.tableName}
          </span>
          {onCallWaiter && (
            <button
              type="button"
              className="cw-text-btn"
              onClick={onCallWaiter}
              data-testid="menu-call-waiter-btn"
            >
              <Icon name="serviceBell" size={18} />
              Garson Çağır
            </button>
          )}
        </div>
      )}

      <MenuSearchAndFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilterCount={activeFilterCount}
        onOpenFilters={() => setIsFilterSheetOpen(true)}
        onClearFilters={handleClearAllFilters}
        hasActiveFilters={hasActiveFilters}
      />

      {allCategories.length > 0 && (
        <MenuCategoryBar
          categories={allCategories}
          activeCategoryId={activeCategoryId}
          onSelectCategory={setActiveCategoryId}
          totalItemCount={allItemsWithCategory.length}
        />
      )}

      {status === 'loading' ? (
        <div className="cw-menu-state cw-menu-state--bare" data-testid="menu-loading-state">
          <Spinner size="lg" />
          <p className="cw-muted">Menü yükleniyor...</p>
        </div>
      ) : status === 'error' ? (
        <div className="cw-menu-state" data-testid="menu-error-state">
          <span className="cw-state__icon" data-tone="danger" aria-hidden="true">
            <Icon name="wifiOff" size={24} />
          </span>
          <h3>Menü Yüklenemedi</h3>
          <p className="cw-muted">{error?.message || 'Menü bilgileri alınamadı. Bağlantınızı kontrol edip yeniden deneyin.'}</p>
          {error?.retryAfterSeconds && (
            <p className="cw-muted" style={{ color: 'var(--ro-color-warning-text)' }}>
              Lütfen {error.retryAfterSeconds} saniye sonra tekrar deneyin.
            </p>
          )}
          <Button type="button" variant="primary" size="lg" onClick={() => fetchMenu()} data-testid="retry-menu-btn">
            Yeniden Dene
          </Button>
        </div>
      ) : allItemsWithCategory.length === 0 ? (
        <div className="cw-menu-state" data-testid="menu-empty-state">
          <span className="cw-state__icon" aria-hidden="true">
            <Icon name="utensils" size={24} />
          </span>
          <h3>Menü Henüz Hazırlanmadı</h3>
          <p className="cw-muted">Bu şubede yayında bir menü yok. Sipariş için garsonunuza seslenebilirsiniz.</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="cw-menu-state" data-testid="menu-no-results-state">
          <span className="cw-state__icon" aria-hidden="true">
            <Icon name="search" size={24} />
          </span>
          <h3>Sonuç Bulunamadı</h3>
          <p className="cw-muted">Aramanıza veya filtrelerinize uyan ürün yok. Filtreleri temizleyip tüm menüyü görün.</p>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleClearAllFilters}
            data-testid="empty-clear-filters-btn"
          >
            Filtreleri Temizle
          </Button>
        </div>
      ) : (
        <>
          {filteredItems.every((item) => !item.isAvailable) && (
            <div role="alert" className="cw-alert" data-tone="warning" data-testid="all-items-out-of-stock-alert">
              <Icon name="alert" size={18} />
              <div className="cw-alert__body">Bu kategorideki ürünlerin hepsi şu an tükendi.</div>
            </div>
          )}

          <div className="cw-menu-list" data-testid="menu-products-grid">
            {filteredItems.map((item) => (
              <MenuItemCard
                key={item.id}
                item={item}
                currency={currency}
                avoidedAllergens={avoidedAllergens}
                onSelect={setSelectedDetailItem}
              />
            ))}
          </div>
        </>
      )}

      {/* Filter Bottom Sheet */}
      <MenuFilterBottomSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        selectedDietaryTags={selectedDietaryTags}
        onToggleDietaryTag={handleToggleDietaryTag}
        avoidedAllergens={avoidedAllergens}
        onToggleAllergen={handleToggleAllergen}
        onResetFilters={() => {
          setSelectedDietaryTags([]);
          setAvoidedAllergens([]);
        }}
      />

      {/* Item Detail Sheet */}
      <MenuItemDetailSheet
        item={selectedDetailItem}
        currency={currency}
        isOpen={selectedDetailItem !== null}
        onClose={() => setSelectedDetailItem(null)}
        avoidedAllergens={avoidedAllergens}
        onAddToCart={(line) => onAddToCart?.(line, menuData?.pricingPolicyFingerprint)}
      />
    </div>
  );
};
