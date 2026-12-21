import React, { useState, useEffect, useCallback } from 'react';
import { Button, Icon, Spinner, Badge, BottomSheet } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead, ReorderButtons } from '../layout/AdminPage';
import {
  fetchWithCsrf,
  PreparationStationContract,
  PreparationStationType,
  CreatePreparationStationRequest,
  UpdatePreparationStationRequest,
} from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';

export interface PreparationStationsViewProps {
  onSaved?: () => void;
  onCancel?: () => void;
}

const STATION_TYPES: { value: PreparationStationType; label: string }[] = [
  { value: 'Kitchen', label: 'Mutfak (Kitchen)' },
  { value: 'Bar', label: 'Bar / İçecek (Bar)' },
  { value: 'Other', label: 'Diğer (Other)' },
];

export const PreparationStationsView: React.FC<PreparationStationsViewProps> = ({ onCancel }) => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();

  const [stations, setStations] = useState<PreparationStationContract[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form modal/drawer state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingStation, setEditingStation] = useState<PreparationStationContract | null>(null);
  const [formDisplayName, setFormDisplayName] = useState<string>('');
  const [formCode, setFormCode] = useState<string>('');
  const [formType, setFormType] = useState<PreparationStationType>('Kitchen');

  const loadStations = useCallback(async () => {
    if (!selectedBranchId) return;

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/stations`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || 'Hazırlık istasyonları listelenemedi.');
      }
      const data: PreparationStationContract[] = await res.json();
      setStations(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'İstasyonlar yüklenirken bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    loadStations();
  }, [loadStations]);

  const handleOpenCreate = () => {
    setEditingStation(null);
    setFormDisplayName('');
    setFormCode('');
    setFormType('Kitchen');
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (station: PreparationStationContract) => {
    setEditingStation(station);
    setFormDisplayName(station.displayName);
    setFormCode(station.code);
    setFormType(station.stationType);
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingStation(null);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranchId) return;

    if (!formDisplayName.trim()) {
      setErrorMessage('İstasyon görünen adı boş bırakılamaz.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (editingStation) {
        const payload: UpdatePreparationStationRequest = {
          displayName: formDisplayName.trim(),
          stationType: formType,
          concurrencyToken: editingStation.concurrencyToken,
        };
        const res = await fetchWithCsrf(
          `/api/v1/restaurant-config/branches/${selectedBranchId}/stations/${editingStation.id}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.detail || 'İstasyon güncellenemedi.');
        }
        setSuccessMessage('İstasyon başarıyla güncellendi.');
      } else {
        if (!formCode.trim()) {
          setErrorMessage('İstasyon kodu boş bırakılamaz.');
          setIsSubmitting(false);
          return;
        }
        const payload: CreatePreparationStationRequest = {
          code: formCode.trim().toUpperCase(),
          displayName: formDisplayName.trim(),
          stationType: formType,
          sortOrder: stations.length,
        };
        const res = await fetchWithCsrf(
          `/api/v1/restaurant-config/branches/${selectedBranchId}/stations`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.detail || 'İstasyon oluşturulamadı.');
        }
        setSuccessMessage('Yeni istasyon başarıyla eklendi.');
      }

      handleCloseForm();
      await loadStations();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kaydetme sırasında bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (station: PreparationStationContract) => {
    if (!selectedBranchId) return;

    const action = station.isActive ? 'deactivate' : 'activate';
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/stations/${station.id}/${action}`,
        {
          method: 'POST',
          headers: {
            'If-Match': `"${station.concurrencyToken}"`,
          },
          body: JSON.stringify({ concurrencyToken: station.concurrencyToken }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || `İstasyon ${station.isActive ? 'pasife' : 'aktife'} alınamadı.`);
      }
      setSuccessMessage(`İstasyon başarıyla ${station.isActive ? 'pasife' : 'aktife'} alındı.`);
      await loadStations();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Durum güncellenirken bir hata oluştu.';
      setErrorMessage(msg);
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    if (!selectedBranchId) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= stations.length) return;

    const reordered = [...stations];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIndex, 0, moved);

    setStations(reordered);
    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/stations/reorder`,
        {
          method: 'POST',
          body: JSON.stringify({
            items: reordered.map((s) => ({ id: s.id, concurrencyToken: s.concurrencyToken })),
            orderedStationIds: reordered.map((s) => s.id),
          }),
        }
      );
      if (!res.ok) {
        await loadStations();
      }
    } catch {
      await loadStations();
    }
  };

  return (
    <div className="preparation-stations-view adm-page">
      <PageHead
        title="Hazırlık İstasyonları"
        description={`${selectedBranch?.name || 'Seçili şube'} içindeki mutfak ve bar noktaları. Her ürün bir istasyona bağlanır; fişler ve ekranlar buna göre ayrılır.`}
        actions={
          <>
            {onCancel && (
              <Button variant="ghost" size="md" onClick={onCancel}>
                Kapat
              </Button>
            )}
            <Button variant="primary" size="md" onClick={handleOpenCreate} data-testid="add-station-button">
              <Icon name="plus" size={18} /> İstasyon ekle
            </Button>
          </>
        }
      />

      {errorMessage && <Note tone="error" data-testid="station-error">{errorMessage}</Note>}
      {successMessage && <Note tone="success" role="status" data-testid="station-success">{successMessage}</Note>}

      {isLoading ? (
        <div data-testid="stations-loading" style={{ display: 'flex', justifyContent: 'center', padding: 'var(--ro-space-6)' }}>
          <Spinner size="lg" label="İstasyonlar yükleniyor..." />
        </div>
      ) : stations.length === 0 ? (
        <EmptyBlock
          title="Henüz Tanımlı İstasyon Yok"
          description="Siparişleri hazırlandığı yere göre ayırmak için ana mutfak, ızgara veya bar gibi istasyonlar oluşturun."
          action={<Button variant="outline" onClick={handleOpenCreate}>İlk istasyonu oluştur</Button>}
        />
      ) : (
        <ol className="adm-list stations-list">
          {stations.map((station, idx) => (
            <li key={station.id} className="adm-row">
              <div className="adm-row__main" style={{ display: 'flex', alignItems: 'center', gap: 'var(--ro-space-4)' }}>
                <ReorderButtons
                  isFirst={idx === 0}
                  isLast={idx === stations.length - 1}
                  onUp={() => handleMove(idx, 'up')}
                  onDown={() => handleMove(idx, 'down')}
                />
                <span aria-hidden="true" style={{ color: 'var(--ro-color-text-tertiary)' }}>
                  <Icon name={station.stationType === 'Bar' ? 'cup' : station.stationType === 'Kitchen' ? 'flame' : 'station'} size={20} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="adm-row__title" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--ro-space-2)' }}>
                    <span>{station.displayName}</span>
                    <Badge variant={station.isActive ? 'success' : 'warning'}>{station.isActive ? 'Aktif' : 'Pasif'}</Badge>
                  </p>
                  <p className="adm-row__meta" style={{ display: 'flex', flexWrap: 'wrap', gap: '0 var(--ro-space-4)' }}>
                    <code className="adm-code">{station.code}</code>
                    <span>{STATION_TYPES.find((t) => t.value === station.stationType)?.label || station.stationType}</span>
                  </p>
                </div>
              </div>

              <div className="adm-row__actions">
                <Button variant="outline" size="sm" onClick={() => handleOpenEdit(station)} data-testid={`edit-station-${station.id}`}>
                  <Icon name="pen" size={16} /> Düzenle
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleToggleActive(station)}
                  data-testid={`toggle-station-${station.id}`}
                >
                  {station.isActive ? 'Pasife Al' : 'Aktifleştir'}
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* Form BottomSheet / Dialog */}
      <BottomSheet
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        title={editingStation ? 'İstasyonu Düzenle' : 'Yeni Hazırlık İstasyonu Oluştur'}
      >
        <form onSubmit={handleSubmitForm} className="adm-plain-form">
          <div>
            <label htmlFor="station-display-name-input">
              Görünen Ad *
            </label>
            <input
              id="station-display-name-input"
              data-testid="station-display-name-input"
              type="text"
              required
              value={formDisplayName}
              onChange={(e) => setFormDisplayName(e.target.value)}
              placeholder="Örn: Ana Mutfak, Sıcak İstasyon, Bar"
            />
          </div>

          <div>
            <label htmlFor="station-code-input">
              İstasyon Kodu * {editingStation && <span className="adm-muted" style={{ display: 'inline' }}>(Değiştirilemez)</span>}
            </label>
            <input
              id="station-code-input"
              data-testid="station-code-input"
              type="text"
              required
              disabled={!!editingStation}
              value={formCode}
              onChange={(e) => setFormCode(e.target.value)}
              placeholder="Örn: KITCHEN-MAIN, BAR-01"
            />
          </div>

          <div>
            <label htmlFor="station-type-select">
              İstasyon Türü
            </label>
            <select
              id="station-type-select"
              data-testid="station-type-select"
              value={formType}
              onChange={(e) => setFormType(e.target.value as PreparationStationType)}
            >
              {STATION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="adm-plain-form__actions">
            <Button variant="ghost" size="md" onClick={handleCloseForm} type="button">
              İptal
            </Button>
            <Button variant="primary" size="md" type="submit" disabled={isSubmitting} data-testid="save-station-button">
              {isSubmitting ? 'Kaydediliyor...' : editingStation ? 'Güncelle' : 'Oluştur'}
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
