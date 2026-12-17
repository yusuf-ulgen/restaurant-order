import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Drawer, EmptyState, Input } from '@restaurant-order/ui';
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
    <Drawer isOpen={isOpen} onClose={onClose} title="Stok Durumu (86)">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Input type="search" aria-label="Ürün ara" placeholder="Ürün ara..." value={search} onChange={(e) => setSearch(e.target.value)} />
        {error && <p role="alert" style={{ margin: 0, color: 'var(--ro-color-error-text)' }}>{error}</p>}
        {visible?.length === 0 && (
          <EmptyState title="Ürün Bulunamadı" description="Bu istasyona atanmış ve aramaya uyan ürün yok." />
        )}
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {visible?.map((item) => (
            <li
              key={item.menuItemId}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 0', borderBottom: '1px solid var(--ro-color-border)' }}
            >
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{item.itemName}</strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--ro-color-text-muted)' }}>{item.categoryName}</div>
                <Badge variant={item.isAvailable ? 'success' : 'danger'}>{item.isAvailable ? 'Satışta' : 'Tükendi'}</Badge>
              </div>
              {canUpdate && (
                <Button
                  variant={item.isAvailable ? 'danger' : 'outline'}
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
