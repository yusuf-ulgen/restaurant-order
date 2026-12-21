import React, { useState, useEffect, useCallback } from 'react';
import { Button, Icon, Spinner, BottomSheet } from '@restaurant-order/ui';
import { EmptyBlock, Note, PageHead } from '../layout/AdminPage';
import {
  fetchWithCsrf,
  EffectiveBranchSettingsContract,
  UpdateBranchSettingsRequest,
  BranchOperatingHoursContract,
  UpdateBranchOperatingHoursRequest,
} from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';
import { BranchFinancialSettingsForm } from './BranchFinancialSettingsForm';
import { BranchOperatingHoursForm } from './BranchOperatingHoursForm';

export interface BranchSettingsViewProps {
  initialTab?: 'financial' | 'hours';
  onSaved?: () => void;
  onCancel?: () => void;
}

export const BranchSettingsView: React.FC<BranchSettingsViewProps> = ({
  initialTab = 'financial',
  onSaved,
}) => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();

  const [activeTab, setActiveTab] = useState<'financial' | 'hours'>(initialTab);
  const [settings, setSettings] = useState<EffectiveBranchSettingsContract | null>(null);
  const [operatingHours, setOperatingHours] = useState<BranchOperatingHoursContract | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConflict, setIsConflict] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [isMobileSummaryOpen, setIsMobileSummaryOpen] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    if (!selectedBranchId) return;

    setIsLoading(true);
    setErrorMessage(null);
    setIsConflict(false);
    setSuccessMessage(null);

    try {
      const [settingsRes, hoursRes] = await Promise.all([
        fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/settings`),
        fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/operating-hours`),
      ]);

      if (!settingsRes.ok) {
        const err = await settingsRes.json().catch(() => null);
        throw new Error(err?.detail || 'Şube finansal ayarları alınamadı.');
      }
      if (!hoursRes.ok) {
        const err = await hoursRes.json().catch(() => null);
        throw new Error(err?.detail || 'Şube çalışma saatleri alınamadı.');
      }

      const settingsData: EffectiveBranchSettingsContract = await settingsRes.json();
      const hoursData: BranchOperatingHoursContract = await hoursRes.json();

      setSettings(settingsData);
      setOperatingHours(hoursData);
      setHasUnsavedChanges(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Veriler yüklenirken bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTabSwitch = (newTab: 'financial' | 'hours') => {
    if (newTab === activeTab) return;
    if (hasUnsavedChanges) {
      const proceed = window.confirm(
        'Kaydedilmemiş değişiklikleriniz var. Sekmeyi değiştirmek istediğinizden emin misiniz?'
      );
      if (!proceed) return;
    }
    setActiveTab(newTab);
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsConflict(false);
  };

  const handleSaveFinancial = async (payload: UpdateBranchSettingsRequest) => {
    if (!selectedBranchId) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    setIsConflict(false);
    setSuccessMessage(null);

    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/settings`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      if (res.ok) {
        setSuccessMessage('Şube finansal ve operasyonel ayarları başarıyla güncellendi.');
        await loadData();
        onSaved?.();
      } else if (res.status === 409) {
        setIsConflict(true);
        setErrorMessage(
          'Bu ayarlar başka bir oturum tarafından güncellenmiş (Çakışma / 409). Lütfen son verileri yeniden yükleyin.'
        );
      } else {
        const errData = await res.json().catch(() => null);
        setErrorMessage(errData?.detail || 'Ayarlar kaydedilemedi.');
      }
    } catch {
      setErrorMessage('Ağ bağlantı hatası oluştu. Lütfen tekrar deneyin.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveHours = async (payload: UpdateBranchOperatingHoursRequest) => {
    if (!selectedBranchId) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    setIsConflict(false);
    setSuccessMessage(null);

    try {
      const res = await fetchWithCsrf(
        `/api/v1/restaurant-config/branches/${selectedBranchId}/operating-hours`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      if (res.ok) {
        setSuccessMessage('Şube haftalık çalışma saatleri başarıyla kaydedildi.');
        await loadData();
        onSaved?.();
      } else if (res.status === 409) {
        setIsConflict(true);
        setErrorMessage(
          'Çalışma saatleri başka bir oturum tarafından güncellenmiş (Çakışma / 409). Lütfen son verileri yeniden yükleyin.'
        );
      } else {
        const errData = await res.json().catch(() => null);
        setErrorMessage(errData?.detail || 'Çalışma saatleri kaydedilemedi.');
      }
    } catch {
      setErrorMessage('Ağ bağlantı hatası oluştu. Lütfen tekrar deneyin.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!selectedBranchId) {
    return (
      <EmptyBlock
        title="Şube Seçilmedi"
        description="Üst bilgideki şube seçiciden işlem yapmak istediğiniz şubeyi belirleyin."
      />
    );
  }

  return (
    <div data-testid="branch-settings-view" className="adm-page adm-page--narrow">
      <PageHead
        title={activeTab === 'hours' ? 'Çalışma saatleri' : 'Şube ayarları'}
        description={`${selectedBranch?.name || 'Şube'} için vergi, servis ücreti, sipariş kabulü ve haftalık çalışma takvimi.`}
        actions={
          <Button
            variant="outline"
            size="md"
            onClick={() => setIsMobileSummaryOpen(true)}
            data-testid="btn-open-summary"
          >
            <Icon name="info" size={18} /> Şube özeti
          </Button>
        }
      />

      <div className="adm-tabs" role="tablist" aria-label="Şube ayar bölümleri">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'financial'}
          data-testid="tab-financial"
          onClick={() => handleTabSwitch('financial')}
        >
          Finansal & Operasyonel Ayarlar
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'hours'}
          data-testid="tab-hours"
          onClick={() => handleTabSwitch('hours')}
        >
          Haftalık Çalışma Saatleri
        </button>
      </div>

      {isConflict && (
        <Note
          tone="warning"
          action={
            <Button variant="primary" size="sm" data-testid="btn-reload-conflict" onClick={loadData}>
              <Icon name="refresh" size={16} /> Yeniden Yükle
            </Button>
          }
        >
          <span data-testid="conflict-message">Bu ayarlar başka bir kullanıcı veya sekmede güncellendi.</span>
        </Note>
      )}

      {errorMessage && !isConflict && (
        <Note
          tone="error"
          action={<Button variant="outline" size="sm" onClick={loadData}>Tekrar Dene</Button>}
        >
          <span data-testid="error-message">{errorMessage}</span>
        </Note>
      )}

      {successMessage && (
        <Note tone="success" role="status">
          <span data-testid="success-message">{successMessage}</span>
        </Note>
      )}

      {/* Loading or Forms */}
      {isLoading ? (
        <div
          data-testid="branch-settings-loading"
          style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '260px' }}
        >
          <Spinner size="lg" label="Şube ayarları yükleniyor..." />
        </div>
      ) : activeTab === 'financial' && settings ? (
        <BranchFinancialSettingsForm
          settings={settings}
          isSubmitting={isSubmitting}
          onSave={handleSaveFinancial}
          onReset={loadData}
          onHasUnsavedChanges={setHasUnsavedChanges}
        />
      ) : activeTab === 'hours' && operatingHours ? (
        <BranchOperatingHoursForm
          operatingHours={operatingHours}
          isSubmitting={isSubmitting}
          onSave={handleSaveHours}
          onReset={loadData}
          onHasUnsavedChanges={setHasUnsavedChanges}
        />
      ) : (
        <EmptyBlock
          title="Ayar Bulunamadı"
          description="Bu şube için kayıtlı ayar verisi yüklenemedi. Sayfayı yenileyin veya biraz sonra yeniden deneyin."
        />
      )}

      {/* Mobile BottomSheet for Branch Summary */}
      <BottomSheet
        isOpen={isMobileSummaryOpen}
        onClose={() => setIsMobileSummaryOpen(false)}
        title="Şube özeti"
      >
        <div style={{ padding: 'var(--ro-space-2) 0' }} data-testid="mobile-summary-sheet">
          {settings && (
            <dl className="adm-summary">
              <div><dt>Şube</dt><dd>{settings.displayName || settings.branchName}</dd></div>
              <div><dt>Saat dilimi</dt><dd>{settings.timezone}</dd></div>
              <div><dt>Para birimi</dt><dd>{settings.currency}</dd></div>
              <div>
                <dt>Vergi oranı</dt>
                <dd>%{(settings.defaultTaxRateBps / 100).toFixed(2)} {settings.pricesIncludeTax ? '(Dahil)' : '(Hariç)'}</dd>
              </div>
              <div>
                <dt>Servis ücreti</dt>
                <dd>{settings.isServiceChargeEnabled ? `%${(settings.serviceChargeRateBps / 100).toFixed(2)}` : 'Pasif'}</dd>
              </div>
              <div><dt>Sipariş kabulü</dt><dd>{settings.isOrderTakingEnabled ? 'Açık' : 'Kapalı'}</dd></div>
            </dl>
          )}
          <div style={{ marginTop: 'var(--ro-space-4)', display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="primary" size="sm" onClick={() => setIsMobileSummaryOpen(false)}>
              Kapat
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
