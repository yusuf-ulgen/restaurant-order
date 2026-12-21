import React, { useState, useEffect, useCallback } from 'react';
import { Button, Icon, Spinner, Badge, BottomSheet } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead, ReorderButtons } from '../layout/AdminPage';
import {
  fetchWithCsrf,
  DiningAreaContract,
  DiningAreaType,
  CreateDiningAreaRequest,
  UpdateDiningAreaRequest,
} from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';

export interface DiningAreasViewProps {
  onSaved?: () => void;
  onCancel?: () => void;
}

const AREA_TYPES: { value: DiningAreaType; label: string }[] = [
  { value: 'Indoor', label: 'İç Mekan (Indoor)' },
  { value: 'Terrace', label: 'Teras (Terrace)' },
  { value: 'Garden', label: 'Bahçe (Garden)' },
  { value: 'BarArea', label: 'Bar Bölümü (BarArea)' },
  { value: 'Other', label: 'Diğer (Other)' },
];

export const DiningAreasView: React.FC<DiningAreasViewProps> = ({ onCancel }) => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();

  const [areas, setAreas] = useState<DiningAreaContract[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form modal/drawer state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingArea, setEditingArea] = useState<DiningAreaContract | null>(null);
  const [formName, setFormName] = useState<string>('');
  const [formCode, setFormCode] = useState<string>('');
  const [formType, setFormType] = useState<DiningAreaType>('Indoor');

  const loadAreas = useCallback(async () => {
    if (!selectedBranchId) return;

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/dining-areas`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || 'Masa alanları listelenemedi.');
      }
      const data: DiningAreaContract[] = await res.json();
      setAreas(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Alanlar yüklenirken bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    loadAreas();
  }, [loadAreas]);

  const handleOpenCreate = () => {
    setEditingArea(null);
    setFormName('');
    setFormCode('');
    setFormType('Indoor');
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (area: DiningAreaContract) => {
    setEditingArea(area);
    setFormName(area.name);
    setFormCode(area.code);
    setFormType(area.areaType);
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingArea(null);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranchId) return;

    if (!formName.trim()) {
      setErrorMessage('Alan adı boş bırakılamaz.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (editingArea) {
        const payload: UpdateDiningAreaRequest = {
          name: formName.trim(),
          areaType: formType,
          concurrencyToken: editingArea.concurrencyToken,
        };
        const res = await fetchWithCsrf(
          `/api/v1/restaurant-config/branches/${selectedBranchId}/dining-areas/${editingArea.id}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.detail || 'Alan güncellenemedi.');
        }
        setSuccessMessage('Alan başarıyla güncellendi.');
      } else {
        if (!formCode.trim()) {
          setErrorMessage('Alan kodu/slug boş bırakılamaz.');
          setIsSubmitting(false);
          return;
        }
        const payload: CreateDiningAreaRequest = {
          name: formName.trim(),
          code: formCode.trim().toLowerCase(),
          areaType: formType,
          sortOrder: areas.length,
        };
        const res = await fetchWithCsrf(
          `/api/v1/restaurant-config/branches/${selectedBranchId}/dining-areas`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.detail || 'Alan oluşturulamadı.');
        }
        setSuccessMessage('Yeni alan başarıyla eklendi.');
      }

      handleCloseForm();
      await loadAreas();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kaydetme sırasında bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (area: DiningAreaContract) => {
    if (!selectedBranchId) return;

    const action = area.isActive ? 'deactivate' : 'activate';
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/dining-areas/${area.id}/${action}`,
        {
          method: 'POST',
          headers: {
            'If-Match': `"${area.concurrencyToken}"`,
          },
          body: JSON.stringify({ concurrencyToken: area.concurrencyToken }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || `Alan ${area.isActive ? 'pasife' : 'aktife'} alınamadı.`);
      }
      setSuccessMessage(`Alan başarıyla ${area.isActive ? 'pasife' : 'aktife'} alındı.`);
      await loadAreas();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Durum güncellenirken bir hata oluştu.';
      setErrorMessage(msg);
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    if (!selectedBranchId) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= areas.length) return;

    const reordered = [...areas];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIndex, 0, moved);

    setAreas(reordered);
    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/dining-areas/reorder`,
        {
          method: 'POST',
          body: JSON.stringify({
            items: reordered.map((a) => ({ id: a.id, concurrencyToken: a.concurrencyToken })),
            orderedAreaIds: reordered.map((a) => a.id),
          }),
        }
      );
      if (!res.ok) {
        await loadAreas();
      }
    } catch {
      await loadAreas();
    }
  };

  return (
    <div className="dining-areas-view adm-page">
      <PageHead
        title="Masa Alanları"
        description={`${selectedBranch?.name || 'Seçili şube'} içindeki salon, bahçe ve teras gibi oturma alanları. Masalar bu alanlara yerleştirilir; sıra, garson ekranındaki sekme sırasıdır.`}
        actions={
          <>
            {onCancel && (
              <Button variant="ghost" size="md" onClick={onCancel}>
                Kapat
              </Button>
            )}
            <Button variant="primary" size="md" onClick={handleOpenCreate} data-testid="add-dining-area-button">
              <Icon name="plus" size={18} /> Alan ekle
            </Button>
          </>
        }
      />

      {errorMessage && <Note tone="error" data-testid="dining-area-error">{errorMessage}</Note>}
      {successMessage && <Note tone="success" role="status" data-testid="dining-area-success">{successMessage}</Note>}

      {isLoading ? (
        <div data-testid="dining-areas-loading" style={{ display: 'flex', justifyContent: 'center', padding: 'var(--ro-space-6)' }}>
          <Spinner size="lg" label="Alanlar yükleniyor..." />
        </div>
      ) : areas.length === 0 ? (
        <EmptyBlock
          title="Henüz Tanımlı Alan Yok"
          description="Masaları gruplamak için iç salon, bahçe veya teras gibi alanlar oluşturun."
          action={<Button variant="outline" onClick={handleOpenCreate}>İlk alanı oluştur</Button>}
        />
      ) : (
        <ol className="adm-list dining-areas-list">
          {areas.map((area, idx) => (
            <li key={area.id} className="adm-row">
              <div className="adm-row__main" style={{ display: 'flex', alignItems: 'center', gap: 'var(--ro-space-4)' }}>
                <ReorderButtons
                  isFirst={idx === 0}
                  isLast={idx === areas.length - 1}
                  onUp={() => handleMove(idx, 'up')}
                  onDown={() => handleMove(idx, 'down')}
                />
                <div style={{ minWidth: 0 }}>
                  <p className="adm-row__title" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--ro-space-2)' }}>
                    <span>{area.name}</span>
                    <Badge variant={area.isActive ? 'success' : 'warning'}>{area.isActive ? 'Aktif' : 'Pasif'}</Badge>
                  </p>
                  <p className="adm-row__meta" style={{ display: 'flex', flexWrap: 'wrap', gap: '0 var(--ro-space-4)' }}>
                    <code className="adm-code">{area.code}</code>
                    <span>{AREA_TYPES.find((t) => t.value === area.areaType)?.label || area.areaType}</span>
                  </p>
                </div>
              </div>

              <div className="adm-row__actions">
                <Button variant="outline" size="sm" onClick={() => handleOpenEdit(area)} data-testid={`edit-area-${area.id}`}>
                  <Icon name="pen" size={16} /> Düzenle
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleToggleActive(area)}
                  data-testid={`toggle-area-${area.id}`}
                >
                  {area.isActive ? 'Pasife Al' : 'Aktifleştir'}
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
        title={editingArea ? 'Alanı Düzenle' : 'Yeni Masa Alanı Oluştur'}
      >
        <form onSubmit={handleSubmitForm} className="adm-plain-form">
          <div>
            <label htmlFor="area-name-input">
              Alan Adı *
            </label>
            <input
              id="area-name-input"
              data-testid="area-name-input"
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Örn: Ön Bahçe, Teras Bölümü"
            />
          </div>

          <div>
            <label htmlFor="area-code-input">
              Alan Kodu / Slug * {editingArea && <span className="adm-muted" style={{ display: 'inline' }}>(Değiştirilemez)</span>}
            </label>
            <input
              id="area-code-input"
              data-testid="area-code-input"
              type="text"
              required
              disabled={!!editingArea}
              value={formCode}
              onChange={(e) => setFormCode(e.target.value)}
              placeholder="Örn: on-bahce, teras-1"
            />
          </div>

          <div>
            <label htmlFor="area-type-select">
              Alan Türü
            </label>
            <select
              id="area-type-select"
              data-testid="area-type-select"
              value={formType}
              onChange={(e) => setFormType(e.target.value as DiningAreaType)}
            >
              {AREA_TYPES.map((t) => (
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
            <Button variant="primary" size="md" type="submit" disabled={isSubmitting} data-testid="save-area-button">
              {isSubmitting ? 'Kaydediliyor...' : editingArea ? 'Güncelle' : 'Oluştur'}
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
