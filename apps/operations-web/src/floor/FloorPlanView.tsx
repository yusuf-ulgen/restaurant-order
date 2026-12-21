import React, { useState, useMemo } from 'react';
import { Icon, Input, VisuallyHidden } from '@restaurant-order/ui';
import { TableFloorStatusDto, DiningAreaContract } from '@restaurant-order/contracts';
import {
  resolveTableOperationalStatus,
  TABLE_STATUS_VISUALS,
  TableOperationalStatus,
} from './types';

export interface FloorPlanViewProps {
  tables: TableFloorStatusDto[];
  diningAreas: DiningAreaContract[];
  selectedTableId?: string | null;
  onSelectTable: (table: TableFloorStatusDto) => void;
  isLoading?: boolean;
}

/** Masadaki çağrı ve hazır ürün işaretleri: renk yanında simge ve sayı. */
const TableFlags: React.FC<{ dto: TableFloorStatusDto }> = ({ dto }) => {
  const calls = dto.activeServiceRequestsCount ?? 0;
  const ready = dto.readyItemsCount ?? 0;
  if (calls === 0 && ready === 0) return null;
  return (
    <span className="ops-flags">
      {calls > 0 && (
        <span className="ops-flag ops-flag--call" title={`${calls} bekleyen servis çağrısı`}>
          <Icon name="serviceBell" size={14} strokeWidth={2.2} />
          {calls}
          <VisuallyHidden> çağrı</VisuallyHidden>
        </span>
      )}
      {ready > 0 && (
        <span className="ops-flag ops-flag--ready" title={`${ready} servise hazır ürün`}>
          <Icon name="utensils" size={14} strokeWidth={2.2} />
          {ready}
          <VisuallyHidden> hazır</VisuallyHidden>
        </span>
      )}
    </span>
  );
};

export const FloorPlanView: React.FC<FloorPlanViewProps> = ({
  tables,
  diningAreas,
  selectedTableId,
  onSelectTable,
  isLoading = false,
}) => {
  const [selectedAreaId, setSelectedAreaId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'canvas'>('grid');

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      if (selectedAreaId !== 'all' && t.table.diningAreaId !== selectedAreaId) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const matchesNumber = t.table.tableNumber.toLowerCase().includes(query);
        const matchesName = t.table.name.toLowerCase().includes(query);
        return matchesNumber || matchesName;
      }
      return true;
    });
  }, [tables, selectedAreaId, searchQuery]);

  const statusCounts = useMemo(() => {
    const counts: Record<TableOperationalStatus, number> = {
      Available: 0,
      Seated: 0,
      OrderPending: 0,
      ReadyToServe: 0,
      BillRequested: 0,
      Inactive: 0,
    };
    tables.forEach((t) => {
      const status = resolveTableOperationalStatus(t);
      counts[status] = (counts[status] || 0) + 1;
    });
    return counts;
  }, [tables]);

  const areaOptions = useMemo(() => {
    return [
      { value: 'all', label: 'Tüm alanlar', count: tables.length },
      ...diningAreas.map((a) => ({
        value: a.id,
        label: a.name,
        count: tables.filter((t) => t.table.diningAreaId === a.id).length,
      })),
    ];
  }, [diningAreas, tables]);

  return (
    <div className="ops-floor">
      <div className="ops-floor-toolbar">
        <div className="ops-floor-toolbar__row">
          <div className="ops-search">
            <Icon name="search" size={18} />
            <Input
              type="search"
              placeholder="Masa numarası veya adı"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Masa arama"
            />
          </div>

          <div className="ops-segmented" role="group" aria-label="Görünüm">
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              aria-label="Izgara Görünümü"
              title="Izgara Görünümü"
            >
              <Icon name="layout" size={18} />
              Izgara
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'canvas'}
              onClick={() => setViewMode('canvas')}
              aria-label="Kat Planı Görünümü"
              title="Kat Planı Görünümü"
            >
              <Icon name="table" size={18} />
              Kroki
            </button>
          </div>
        </div>

        {diningAreas.length > 0 && (
          <div className="ro-scroll-strip" role="radiogroup" aria-label="Yemek Alanı Filtresi">
            {areaOptions.map((area) => (
              <button
                key={area.value}
                type="button"
                role="radio"
                aria-checked={selectedAreaId === area.value}
                className="ops-chip"
                onClick={() => setSelectedAreaId(area.value)}
              >
                {area.label}
                <span className="ops-chip__count">{area.count}</span>
              </button>
            ))}
          </div>
        )}

        <ul className="ops-legend" aria-label="Masa durumları">
          {(Object.keys(TABLE_STATUS_VISUALS) as TableOperationalStatus[]).map((st) => {
            const count = statusCounts[st] || 0;
            if (count === 0 && st === 'Inactive') return null;
            return (
              <li key={st} data-table-status={st}>
                <span className="ops-legend__swatch" aria-hidden="true" />
                <strong className="ro-figure">{count}</strong>
                {TABLE_STATUS_VISUALS[st].label.toLocaleLowerCase('tr-TR')}
              </li>
            );
          })}
        </ul>
      </div>

      {filteredTables.length === 0 ? (
        <div className="ops-empty-filter">
          <p><strong>Eşleşen Masa Bulunamadı</strong></p>
          <p>Aramayı temizleyin ya da başka bir alan seçin.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div role="grid" aria-label="Masa Listesi" className="ops-table-grid">
          {filteredTables.map((tableDto) => {
            const status = resolveTableOperationalStatus(tableDto);
            const visual = TABLE_STATUS_VISUALS[status];
            const isSelected = selectedTableId === tableDto.table.id;

            return (
              <button
                key={tableDto.table.id}
                type="button"
                onClick={() => onSelectTable(tableDto)}
                disabled={isLoading}
                aria-label={`${tableDto.table.tableNumber} - ${tableDto.table.name}, Durum: ${visual.label}, Kapasite: ${tableDto.table.capacity} kişi`}
                aria-current={isSelected ? 'true' : undefined}
                data-table-status={status}
                className="ops-table-tile ro-lift"
              >
                <span className="ops-table-tile__head">
                  <span style={{ minWidth: 0 }}>
                    <span className="ops-table-tile__number ro-figure">{tableDto.table.tableNumber}</span>
                    <span className="ops-table-tile__name">{tableDto.table.name}</span>
                  </span>
                  <TableFlags dto={tableDto} />
                </span>

                <span className="ops-table-tile__foot">
                  <span className="ops-table-tile__status">{visual.label}</span>
                  <span className="ops-table-tile__seats">
                    <Icon name="chair" size={14} />
                    {tableDto.table.capacity}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div role="region" aria-label="Etkileşimli Kroki Kat Planı" className="ops-plan">
          {filteredTables.map((tableDto) => {
            const status = resolveTableOperationalStatus(tableDto);
            const visual = TABLE_STATUS_VISUALS[status];
            const isSelected = selectedTableId === tableDto.table.id;

            return (
              <button
                key={tableDto.table.id}
                type="button"
                onClick={() => onSelectTable(tableDto)}
                aria-label={`${tableDto.table.tableNumber} - ${visual.label}`}
                aria-current={isSelected ? 'true' : undefined}
                data-table-status={status}
                data-shape={tableDto.table.shape?.toLowerCase() === 'round' ? 'round' : 'rect'}
                className="ops-plan-table"
                style={{
                  left: `${Math.max(0, tableDto.table.positionX || 0)}px`,
                  top: `${Math.max(0, tableDto.table.positionY || 0)}px`,
                  width: `${Math.max(80, tableDto.table.width || 100)}px`,
                  height: `${Math.max(80, tableDto.table.height || 100)}px`,
                }}
              >
                <span className="ops-plan-table__number ro-figure">{tableDto.table.tableNumber}</span>
                <span className="ops-plan-table__status">{visual.label}</span>
                <TableFlags dto={tableDto} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
