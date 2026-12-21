import React, { useState, useMemo } from 'react';
import {
  Modal,
  Button,
  Select,
  Spinner,
  Icon,
} from '@restaurant-order/ui';
import { TableFloorStatusDto } from '@restaurant-order/contracts';
import { resolveTableOperationalStatus } from './types';
import { transferSession, mergeSession, ApiError } from './api';

export interface SessionMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  branchId: string;
  sourceTable: TableFloorStatusDto | null;
  allTables: TableFloorStatusDto[];
  onSuccess: () => Promise<void>;
}

export const SessionMovementModal: React.FC<SessionMovementModalProps> = ({
  isOpen,
  onClose,
  branchId,
  sourceTable,
  allTables,
  onSuccess,
}) => {
  const [movementType, setMovementType] = useState<'transfer' | 'merge'>('transfer');
  const [selectedTargetTableId, setSelectedTargetTableId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMergeConfirmed, setIsMergeConfirmed] = useState<boolean>(false);

  // Transfer için boş ve aktif hedef masalar
  const availableTargetTables = useMemo(() => {
    return allTables.filter((t) => {
      if (t.table.id === sourceTable?.table.id) return false;
      const status = resolveTableOperationalStatus(t);
      return status === 'Available' && t.table.isActive;
    });
  }, [allTables, sourceTable?.table.id]);

  // Birleştirme için aktif oturumu olan hedef masalar
  const mergeableTargetTables = useMemo(() => {
    return allTables.filter((t) => {
      if (t.table.id === sourceTable?.table.id) return false;
      const status = resolveTableOperationalStatus(t);
      return (
        t.table.isActive &&
        t.activeSession &&
        status !== 'Available' &&
        status !== 'Inactive' &&
        status !== 'BillRequested'
      );
    });
  }, [allTables, sourceTable?.table.id]);

  const targetTableOptions = useMemo(() => {
    const list = movementType === 'transfer' ? availableTargetTables : mergeableTargetTables;
    return [
      { value: '', label: '-- Hedef Masa Seçiniz --' },
      ...list.map((t) => ({
        value: t.table.id,
        label: `${t.table.tableNumber} - ${t.table.name} (Kapasite: ${t.table.capacity})`,
      })),
    ];
  }, [movementType, availableTargetTables, mergeableTargetTables]);

  if (!sourceTable || !sourceTable.activeSession) return null;

  const sourceSession = sourceTable.activeSession;

  const handleSubmit = async () => {
    if (!selectedTargetTableId) {
      setErrorMessage('Lütfen bir hedef masa seçiniz.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      if (movementType === 'transfer') {
        await transferSession(
          branchId,
          sourceSession.id,
          selectedTargetTableId,
          sourceSession.concurrencyToken
        );
      } else {
        const targetTable = allTables.find((t) => t.table.id === selectedTargetTableId);
        if (!targetTable || !targetTable.activeSession) {
          throw new ApiError('Hedef masada geçerli bir aktif oturum bulunamadı.', 400);
        }

        await mergeSession(
          branchId,
          sourceSession.id,
          targetTable.activeSession.id,
          sourceSession.concurrencyToken,
          targetTable.activeSession.concurrencyToken
        );
      }

      await onSuccess();
      onClose();
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setErrorMessage(
            'Eşzamanlı işlem çakışması tespit edildi. Masanın durumu başka bir işlem tarafından güncellenmiş olabilir. Lütfen güncel durumu kontrol ediniz.'
          );
        } else {
          setErrorMessage(err.message || 'Masa taşıma veya birleştirme işlemi gerçekleştirilemedi.');
        }
      } else {
        setErrorMessage('Beklenmeyen bir hata oluştu.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Masa Taşıma / Birleştirme"
      description={`Kaynak Masa: ${sourceTable.table.tableNumber} - ${sourceTable.table.name}`}
      size="sm"
      className="ops-sheet-modal"
    >
      <div className="ops-stack">
        {/* Hata Alanı */}
        {errorMessage && (
          <div role="alert" className="ops-note ops-note--danger">
            <Icon name="alert" size={18} />
            <p className="ops-note__text">{errorMessage}</p>
          </div>
        )}

        {/* İşlem Türü Seçimi */}
        <div className="ops-segmented" role="group" aria-label="İşlem türü" style={{ display: 'flex' }}>
          <button
            type="button"
            aria-pressed={movementType === 'transfer'}
            onClick={() => {
              setMovementType('transfer');
              setSelectedTargetTableId('');
              setErrorMessage(null);
            }}
            style={{ flex: 1, justifyContent: 'center', minHeight: '44px' }}
          >
            <Icon name="move" size={18} />
            Masayı Taşı
          </button>
          <button
            type="button"
            aria-pressed={movementType === 'merge'}
            onClick={() => {
              setMovementType('merge');
              setSelectedTargetTableId('');
              setErrorMessage(null);
              setIsMergeConfirmed(false);
            }}
            style={{ flex: 1, justifyContent: 'center', minHeight: '44px' }}
          >
            <Icon name="merge" size={18} />
            Masaları Birleştir
          </button>
        </div>

        {/* Açıklama */}
        <p className="ops-muted" style={{ margin: 0 }}>
          {movementType === 'transfer'
            ? 'Açık oturum ve tüm siparişler seçtiğiniz boş masaya geçer; bu masa boşalır.'
            : 'Bu masanın siparişleri seçtiğiniz masanın oturumuna eklenir; bu masanın oturumu kapanır.'}
        </p>

        {/* Hedef Masa Seçimi */}
        <div className="ops-field">
          <label htmlFor="target-table-select" className="ops-label">
            {movementType === 'transfer' ? 'Hedef Boş Masa:' : 'Birleştirilecek Hedef Masa:'}
          </label>
          <Select
            id="target-table-select"
            value={selectedTargetTableId}
            onChange={(e) => {
              setSelectedTargetTableId(e.target.value);
              setErrorMessage(null);
            }}
            options={targetTableOptions}
            style={{ minHeight: '44px', width: '100%' }}
          />
          {targetTableOptions.length <= 1 && (
            <span className="ops-field-error">
              {movementType === 'transfer'
                ? 'Şubede transfer edilebilecek boş masa bulunmuyor.'
                : 'Şubede birleştirilebilecek aktif oturumlu masa bulunmuyor.'}
            </span>
          )}
        </div>

        {/* Birleştirme Onay Kutusu */}
        {movementType === 'merge' && selectedTargetTableId && (
          <div className="ops-note ops-note--warning">
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--ro-space-3)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isMergeConfirmed}
                onChange={(e) => setIsMergeConfirmed(e.target.checked)}
                style={{ width: '20px', height: '20px', marginTop: '1px', flexShrink: 0, accentColor: 'var(--ro-color-warning)' }}
              />
              <span>
                Kaynak masadaki tüm siparişlerin hedef masaya aktarılacağını ve bu işlemin geri alınamayacağını onaylıyorum.
              </span>
            </label>
          </div>
        )}

        {/* Aksiyon Butonları */}
        <div className="ops-actions ops-actions--end">
          <Button variant="outline" size="md" onClick={onClose} disabled={isSubmitting} >
            İptal
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleSubmit}
            disabled={
              isSubmitting ||
              !selectedTargetTableId ||
              (movementType === 'merge' && !isMergeConfirmed)
            }
            style={{ minHeight: '44px' }}
          >
            {isSubmitting ? <Spinner size="sm" /> : movementType === 'transfer' ? 'Taşımayı Tamamla' : 'Birleştirmeyi Onayla'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
