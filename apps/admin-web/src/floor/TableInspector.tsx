import React from 'react';
import { Button, Icon } from '@restaurant-order/ui';
import type { RestaurantTableDto, TableShape } from '@restaurant-order/contracts';
import { TABLE_LAYOUT_LIMITS } from '@restaurant-order/contracts';

export interface LocalTableLayout {
  positionX: number;
  positionY: number;
  width: number;
  height: number;
  rotationDegrees: number;
  shape: TableShape;
}

export interface TableInspectorProps {
  table: RestaurantTableDto;
  layout: LocalTableLayout;
  onUpdateLayout: (updates: Partial<LocalTableLayout>) => void;
  onEditDetails: (table: RestaurantTableDto) => void;
  onClose: () => void;
}

const SHAPE_LABELS: Record<string, string> = { Square: 'Kare', Rectangle: 'Dikdörtgen', Round: 'Yuvarlak' };

export const TableInspector: React.FC<TableInspectorProps> = ({
  table,
  layout,
  onUpdateLayout,
  onEditDetails,
  onClose,
}) => {
  return (
    <section className="floor-inspector-panel" data-testid="table-inspector" aria-label={`Masa ${table.tableNumber} yerleşimi`}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--ro-space-2)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--ro-space-4)', minWidth: 0 }}>
            <span className="ro-figure floor-inspector-number" aria-hidden="true">{table.tableNumber}</span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: 'var(--ro-font-size-lg)' }}>
                Masa {table.tableNumber}: {table.name}
              </h3>
              <p className="floor-inspector-facts">
                <span>Kapasite: {table.capacity} kişi</span>
                <span>Şekil: {SHAPE_LABELS[layout.shape] ?? layout.shape}</span>
                <span>QR sürümü {table.qrVersion}</span>
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 'var(--ro-space-2)' }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onEditDetails(table)}
              data-testid="edit-table-details-btn"
            >
              <Icon name="pen" size={16} /> Masa Bilgilerini Düzenle
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              aria-label="Seçimi kaldır"
            >
              Kapat
            </Button>
          </div>
        </div>

        {/* Numeric and Accessible Position Controls */}
        <div className="floor-coords-grid">
          <label>
            <span className="floor-input-label">X Koordinatı</span>
            <input
              type="number"
              className="floor-input-control"
              aria-label="Masa X Koordinatı"
              value={layout.positionX}
              min={TABLE_LAYOUT_LIMITS.minCoordinate}
              max={TABLE_LAYOUT_LIMITS.maxCoordinate}
              onChange={(e) =>
                onUpdateLayout({
                  positionX: Math.min(
                    TABLE_LAYOUT_LIMITS.maxCoordinate,
                    Math.max(TABLE_LAYOUT_LIMITS.minCoordinate, parseInt(e.target.value, 10) || 0)
                  ),
                })
              }
            />
          </label>

          <label>
            <span className="floor-input-label">Y Koordinatı</span>
            <input
              type="number"
              className="floor-input-control"
              aria-label="Masa Y Koordinatı"
              value={layout.positionY}
              min={TABLE_LAYOUT_LIMITS.minCoordinate}
              max={TABLE_LAYOUT_LIMITS.maxCoordinate}
              onChange={(e) =>
                onUpdateLayout({
                  positionY: Math.min(
                    TABLE_LAYOUT_LIMITS.maxCoordinate,
                    Math.max(TABLE_LAYOUT_LIMITS.minCoordinate, parseInt(e.target.value, 10) || 0)
                  ),
                })
              }
            />
          </label>

          <label>
            <span className="floor-input-label">Genişlik (px)</span>
            <input
              type="number"
              className="floor-input-control"
              aria-label="Masa Genişliği"
              value={layout.width}
              min={TABLE_LAYOUT_LIMITS.minDimension}
              max={TABLE_LAYOUT_LIMITS.maxDimension}
              onChange={(e) =>
                onUpdateLayout({
                  width: Math.min(
                    TABLE_LAYOUT_LIMITS.maxDimension,
                    Math.max(TABLE_LAYOUT_LIMITS.minDimension, parseInt(e.target.value, 10) || TABLE_LAYOUT_LIMITS.minDimension)
                  ),
                })
              }
            />
          </label>

          <label>
            <span className="floor-input-label">Yükseklik (px)</span>
            <input
              type="number"
              className="floor-input-control"
              aria-label="Masa Yüksekliği"
              value={layout.height}
              min={TABLE_LAYOUT_LIMITS.minDimension}
              max={TABLE_LAYOUT_LIMITS.maxDimension}
              onChange={(e) =>
                onUpdateLayout({
                  height: Math.min(
                    TABLE_LAYOUT_LIMITS.maxDimension,
                    Math.max(TABLE_LAYOUT_LIMITS.minDimension, parseInt(e.target.value, 10) || TABLE_LAYOUT_LIMITS.minDimension)
                  ),
                })
              }
            />
          </label>

          <label>
            <span className="floor-input-label">Döndürme (Derece)</span>
            <select
              className="floor-input-control"
              aria-label="Masa Döndürme Derecesi"
              value={layout.rotationDegrees}
              onChange={(e) =>
                onUpdateLayout({
                  rotationDegrees: parseInt(e.target.value, 10) || 0,
                })
              }
            >
              <option value={0}>0°</option>
              <option value={45}>45°</option>
              <option value={90}>90°</option>
              <option value={180}>180°</option>
              <option value={270}>270°</option>
            </select>
          </label>

          <label>
            <span className="floor-input-label">Şekil</span>
            <select
              className="floor-input-control"
              aria-label="Masa Şekli"
              value={layout.shape}
              onChange={(e) =>
                onUpdateLayout({
                  shape: e.target.value as TableShape,
                })
              }
            >
              <option value="Square">Kare</option>
              <option value="Rectangle">Dikdörtgen</option>
              <option value="Round">Yuvarlak</option>
            </select>
          </label>
        </div>
    </section>
  );
};
