import React, { useState, useEffect, useCallback } from 'react';
import { Button, Icon, Spinner } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead } from '../layout/AdminPage';
import type {
  RestaurantTableDto,
  TableFloorStatusDto,
  DiningAreaContract,
  CreateTableRequest,
  UpdateTableRequest,
  TableLayoutBatchItem,
} from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';
import { floorApi, FloorApiError } from './floorApi';
import { FloorCanvas } from './FloorCanvas';
import { TableEditorSheet } from './TableEditorSheet';
import { QrGeneratorView } from './QrGeneratorView';
import './floor.css';
import './floor-responsive.css';

export const FloorLayoutAndQrView: React.FC = () => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();

  // Mode: layout canvas vs QR generator
  const [activeTab, setActiveTab] = useState<'layout' | 'qr'>('layout');

  // Dining Areas and Tables state
  const [diningAreas, setDiningAreas] = useState<DiningAreaContract[]>([]);
  const [selectedAreaId, setSelectedAreaId] = useState<string>('');
  const [tables, setTables] = useState<RestaurantTableDto[]>([]);
  const [floorStatuses, setFloorStatuses] = useState<TableFloorStatusDto[]>([]);
  const [selectedTable, setSelectedTable] = useState<RestaurantTableDto | null>(null);

  // Loading & Error states
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);

  // Editor sheet modal/bottom-sheet state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [tableToEdit, setTableToEdit] = useState<RestaurantTableDto | null>(null);

  // Load dining areas
  const loadDiningAreas = useCallback(async (branchId: string) => {
    try {
      const areas = await floorApi.getDiningAreas(branchId);
      setDiningAreas(areas);
      if (areas.length > 0) {
        setSelectedAreaId((prev) => (areas.some((a) => a.id === prev) ? prev : areas[0]?.id || ''));
      } else {
        setSelectedAreaId('');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Masa alanları yüklenemedi.';
      setErrorMessage(msg);
    }
  }, []);

  // Load tables & floor status
  const loadFloorData = useCallback(async (branchId: string, areaId?: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setConflictError(null);

    try {
      const [tableList, statusData] = await Promise.all([
        floorApi.getTables(branchId, areaId || undefined),
        floorApi.getFloorStatus(branchId).catch(() => ({ branchId, tables: [] })),
      ]);

      setTables(tableList);
      setFloorStatuses(statusData.tables || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Masa yerleşim verileri yüklenemedi.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Reset state and reload on branch switch
  useEffect(() => {
    if (!selectedBranchId) {
      setDiningAreas([]);
      setTables([]);
      setFloorStatuses([]);
      setSelectedTable(null);
      return;
    }

    loadDiningAreas(selectedBranchId);
  }, [selectedBranchId, loadDiningAreas]);

  // Reload tables when selected area changes
  useEffect(() => {
    if (selectedBranchId) {
      loadFloorData(selectedBranchId, selectedAreaId);
    }
  }, [selectedBranchId, selectedAreaId, loadFloorData]);

  // Handle Create Table
  const handleCreate = async (req: CreateTableRequest) => {
    if (!selectedBranchId) return;
    setIsSaving(true);
    try {
      const created = await floorApi.createTable(selectedBranchId, req);
      setTables((prev) => [...prev, created]);
      setSelectedTable(created);
    } finally {
      setIsSaving(false);
    }
  };

  // Handle Update Table Details
  const handleUpdate = async (tableId: string, req: UpdateTableRequest, etag: string) => {
    if (!selectedBranchId) return;
    setIsSaving(true);
    try {
      const updated = await floorApi.updateTable(selectedBranchId, tableId, req, etag);
      setTables((prev) => prev.map((t) => (t.id === tableId ? updated : t)));
      setSelectedTable(updated);
    } catch (err: unknown) {
      if (err instanceof FloorApiError && (err.isConflict || err.isPreconditionFailed)) {
        setConflictError(err.message);
      }
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  // Handle Toggle Active/Inactive
  const handleToggleActive = async (table: RestaurantTableDto) => {
    if (!selectedBranchId) return;
    setIsSaving(true);
    try {
      const updated = table.isActive
        ? await floorApi.deactivateTable(selectedBranchId, table.id, table.concurrencyToken)
        : await floorApi.activateTable(selectedBranchId, table.id, table.concurrencyToken);

      setTables((prev) => prev.map((t) => (t.id === table.id ? updated : t)));
      setSelectedTable(updated);
      setTableToEdit(updated);
    } catch (err: unknown) {
      if (err instanceof FloorApiError && (err.isConflict || err.isPreconditionFailed)) {
        setConflictError(err.message);
      }
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  // Handle Atomic Batch Layout Save
  const handleSaveBatchLayout = async (items: TableLayoutBatchItem[]) => {
    if (!selectedBranchId || items.length === 0) return;
    setIsSaving(true);
    setConflictError(null);

    try {
      const updatedList = await floorApi.batchUpdateLayout(selectedBranchId, items);
      setTables((prev) =>
        prev.map((t) => {
          const match = updatedList.find((u) => u.id === t.id);
          return match || t;
        })
      );
    } catch (err: unknown) {
      if (err instanceof FloorApiError && (err.isConflict || err.isPreconditionFailed)) {
        setConflictError('Yerleşim kaydedilirken çakışma oluştu. Lütfen sayfayı yenileyip tekrar deneyin.');
      } else {
        const msg = err instanceof Error ? err.message : 'Yerleşim kaydedilemedi.';
        setErrorMessage(msg);
      }
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered tables for the current area
  const areaTables = selectedAreaId
    ? tables.filter((t) => t.diningAreaId === selectedAreaId)
    : tables;

  if (!selectedBranchId) {
    return (
      <EmptyBlock
        title="Şube Seçilmedi"
        description="Masa ve yerleşim planını görüntülemek için üst bilgideki şube seçiciden bir şube seçin."
      />
    );
  }

  return (
    <div className="floor-container adm-page" data-testid="floor-layout-view">
      <PageHead
        title="Masa düzeni ve QR kodları"
        description={`${selectedBranch?.name || 'Şube'} salonunun planı. Masaları sürükleyerek veya ok tuşlarıyla yerleştirin; her masanın QR kodunu buradan basın.`}
        actions={
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setTableToEdit(null);
              setIsEditorOpen(true);
            }}
            data-testid="create-table-btn"
          >
            <Icon name="plus" size={18} /> Masa ekle
          </Button>
        }
      />

      <div className="floor-header-controls">
        <div className="adm-tabs floor-mode-tabs" role="tablist" aria-label="Görünüm">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'layout'}
            className={activeTab === 'layout' ? 'active' : ''}
            onClick={() => setActiveTab('layout')}
            data-testid="tab-layout-btn"
          >
            <Icon name="layout" size={18} /> Yerleşim planı
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'qr'}
            className={activeTab === 'qr' ? 'active' : ''}
            onClick={() => setActiveTab('qr')}
            data-testid="tab-qr-btn"
          >
            <Icon name="qr" size={18} /> QR kodları ve baskı
          </button>
        </div>

        {activeTab === 'layout' && diningAreas.length > 0 && (
          <div className="ro-scroll-strip floor-area-strip" aria-label="Masa alanları">
            {diningAreas.map((area) => (
              <button
                key={area.id}
                type="button"
                aria-pressed={selectedAreaId === area.id}
                className={`floor-tab-btn ${selectedAreaId === area.id ? 'active' : ''}`}
                onClick={() => setSelectedAreaId(area.id)}
                data-testid={`area-tab-${area.id}`}
              >
                {area.name} <span className="floor-tab-count">{tables.filter((t) => t.diningAreaId === area.id).length}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {(conflictError || errorMessage) && (
        <Note
          tone="error"
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadFloorData(selectedBranchId, selectedAreaId)}
              data-testid="conflict-reload-btn"
            >
              <Icon name="refresh" size={16} /> Verileri Yenile
            </Button>
          }
        >
          {conflictError || errorMessage}
        </Note>
      )}

      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--ro-space-12)' }}>
          <Spinner size="lg" label="Masa yerleşim planı yükleniyor..." />
        </div>
      ) : activeTab === 'layout' ? (
        diningAreas.length === 0 ? (
          <EmptyBlock
            title="Tanımlı masa alanı yok"
            description="Masa ekleyebilmek için önce Masa Alanları ekranından bir salon, bahçe veya teras oluşturun."
          />
        ) : areaTables.length === 0 ? (
          <EmptyBlock
            title="Bu alanda masa yok"
            description="Bu alana henüz masa yerleştirilmedi. Sağ üstteki “Masa ekle” ile ilk masayı oluşturun."
          />
        ) : (
          <FloorCanvas
            tables={areaTables}
            statuses={floorStatuses}
            selectedTableId={selectedTable?.id || null}
            onSelectTable={(tbl) => setSelectedTable(tbl)}
            onSaveBatchLayout={handleSaveBatchLayout}
            isSaving={isSaving}
            onEditTableDetails={(tbl) => {
              setTableToEdit(tbl);
              setIsEditorOpen(true);
            }}
          />
        )
      ) : (
        <QrGeneratorView
          branchId={selectedBranchId}
          branchName={selectedBranch?.name || 'Şube'}
          tables={tables}
          statuses={floorStatuses}
          onTableRotated={(updated) => {
            setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
          }}
        />
      )}

      {/* Responsive Table Create/Edit Sheet */}
      <TableEditorSheet
        isOpen={isEditorOpen}
        onClose={() => {
          setIsEditorOpen(false);
          setTableToEdit(null);
        }}
        diningAreas={diningAreas}
        initialDiningAreaId={selectedAreaId || diningAreas[0]?.id || ''}
        tableToEdit={tableToEdit}
        onSaveCreate={handleCreate}
        onSaveUpdate={handleUpdate}
        onToggleActive={handleToggleActive}
        isSaving={isSaving}
      />
    </div>
  );
};
