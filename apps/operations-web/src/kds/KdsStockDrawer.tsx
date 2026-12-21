import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Drawer, EmptyState, Icon, Input } from '@restaurant-order/ui';
import { KdsQueue, KdsStockItemDto } from '@restaurant-order/contracts';
import { ApiError } from '../floor/api';
import { fetchStockItems, toggleStock } from './api';

export interface KdsStockDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  branchId: string;
  queue: KdsQueue;
  revision: number;
  canUpdate: boolean;
}

const normalize = (value: string) => value.toLocaleLowerCase('tr-TR');

/** KDS-04: istasyon ürünlerini tek dokunuşla tükendi (86) veya satışta olarak işaretleme. */
export const KdsStockDrawer: React.FC<KdsStockDrawerProps> = ({ isOpen, onClose, branchId, queue, revision, canUpdate }) => {
  const [items, setItems] = useState<KdsStockItemDto[] | null>(null);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const list = await fetchStockItems(branchId, queue, signal);
        if (!signal?.aborted) setItems(list);
      } catch {
        if (!signal?.aborted) setError('Ürün listesi alınamadı.');
      }
    },
    [branchId, queue]
  );

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [isOpen, load, revision]);

  const handleToggle = async (item: KdsStockItemDto) => {
    setBusyId(item.menuItemId);
    setError(null);
    try {
      await toggleStock(branchId, item);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status !== 409
          ? err.message
          : 'Stok durumu değiştirilemedi; liste yenilendi, lütfen kontrol edin.'
      );
    }
    await load();
    setBusyId(null);
  };

  const visible = items?.filter((i) => normalize(i.itemName).includes(normalize(search.trim())));

  return (
    <Drawer isOpen={isOpen} onClose={onClose} title="Stok Durumu (86)" className="ops-drawer">
      <div className="ops-stack">
        <div className="ops-search">
          <Icon name="search" size={18} />
          <Input type="search" aria-label="Ürün ara" placeholder="Ürün adı" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {error && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{error}</p>
          </div>
        )}
        {visible?.length === 0 && (
          <EmptyState title="Ürün Bulunamadı" description="Bu istasyona atanmış ve aramaya uyan ürün yok. Aramayı kısaltmayı deneyin." />
        )}
        <ul className="kds-list">
          {visible?.map((item) => (
            <li key={item.menuItemId} className="kds-stock-row" data-available={item.isAvailable}>
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <span className="kds-stock-row__name">{item.itemName}</span>
                <span className="kds-stock-row__cat">{item.categoryName}</span>
                <Badge variant={item.isAvailable ? 'success' : 'danger'}>{item.isAvailable ? 'Satışta' : 'Tükendi'}</Badge>
              </div>
              {canUpdate && (
                <Button
                  variant={item.isAvailable ? 'outline' : 'primary'}
                  loading={busyId === item.menuItemId}
                  disabled={busyId !== null}
                  aria-label={`${item.itemName}: ${item.isAvailable ? 'Tükendi işaretle' : 'Satışa aç'}`}
                  onClick={() => void handleToggle(item)}
                  style={{ minHeight: '48px', flexShrink: 0 }}
                >
                  {item.isAvailable ? 'Tükendi' : 'Satışa Aç'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Drawer>
  );
};
