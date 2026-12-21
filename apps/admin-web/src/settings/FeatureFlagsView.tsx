import React, { useState, useEffect, useCallback } from 'react';
import { Button, Icon, Spinner, Badge, BottomSheet } from '@restaurant-order/ui';
import { Note, PageHead, Section } from '../layout/AdminPage';
import {
  fetchWithCsrf,
  EffectiveFeatureFlagsContract,
  TenantFeatureFlagsContract,
  BranchFeatureFlagsContract,
  UpdateFeatureFlagsRequest,
} from '@restaurant-order/contracts';
import { useAdminConfig } from '../config/AdminConfigContext';
import { useAuth } from '../auth/AuthContext';

export interface FeatureFlagsViewProps {
  onCancel?: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  CatalogDefault: 'Sistem varsayılanı',
  TenantDefault: 'İşletme varsayılanı',
  BranchOverride: 'Şube istisnası',
};

const FEATURE_CATALOG: { key: string; label: string; description: string; phase: string }[] = [
  { key: 'CustomerQrOrdering', label: 'QR Menü & Sipariş', description: 'Müşterilerin masadaki QR kodu okutarak sipariş vermesine izin verir.', phase: 'Aktif' },
  { key: 'CustomerServiceRequests', label: 'Garson Çağırma & Hizmet Talebi', description: 'Müşterilerin garson veya hesap çağırma talepleri gönderebilmesi.', phase: 'Aktif' },
  { key: 'Tips', label: 'Bahşiş Modülü', description: 'Personelin tahsilat sırasında bahşiş kaydetmesi ve gün sonunda dağıtım.', phase: 'Aktif (Varsayılan Kapalı)' },
  { key: 'SplitBilling', label: 'Hesap Bölme', description: 'Masada veya kasada hesabı eşit, ürüne göre veya özel tutarla bölerek ödeme.', phase: 'Aktif (Varsayılan Kapalı)' },
  { key: 'OnlinePayments', label: 'Online / Sanal POS Ödemeleri', description: 'Müşterinin hesabı telefondan kartla ödemesi. Önce Çevrim İçi Ödeme ekranından iyzico hesabınızı bağlayın.', phase: 'Aktif (Varsayılan Kapalı)' },
  { key: 'KitchenDisplay', label: 'Mutfak KDS Ekranı', description: 'Mutfak ekranı kullanılıyorsa açık kalmalıdır. Kapalıyken garson, mutfak ürünlerini hazır işaretlenmesini beklemeden servis edebilir.', phase: 'Aktif' },
  { key: 'BarDisplay', label: 'Bar KDS Ekranı', description: 'Bar ekranı kullanılıyorsa açık kalmalıdır. Kapalıyken garson, bar ürünlerini hazır işaretlenmesini beklemeden servis edebilir.', phase: 'Aktif' },
  { key: 'Reservations', label: 'Masa Rezervasyonu', description: 'Müşteri veya personel tarafından masa ayırtma özellikleri (Faz 14).', phase: 'Gelecek Faz (Varsayılan Kapalı)' },
  { key: 'KioskMode', label: 'Kiosk Modu', description: 'Restoran içi self-servis sipariş terminalleri (Faz 14).', phase: 'Gelecek Faz (Varsayılan Kapalı)' },
];

export const FeatureFlagsView: React.FC<FeatureFlagsViewProps> = ({ onCancel }) => {
  const { selectedBranchId, selectedBranch } = useAdminConfig();
  let userRole = 'RestaurantAdmin';
  try {
    const auth = useAuth();
    userRole = auth.user?.role || 'RestaurantAdmin';
  } catch {
    // default
  }

  const isTenantAdmin = userRole === 'RestaurantAdmin';

  const [activeTab, setActiveTab] = useState<'effective' | 'tenant' | 'branch'>('effective');
  const [effectiveData, setEffectiveData] = useState<EffectiveFeatureFlagsContract | null>(null);
  const [tenantData, setTenantData] = useState<TenantFeatureFlagsContract | null>(null);
  const [branchData, setBranchData] = useState<BranchFeatureFlagsContract | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Edit draft states
  const [tenantDraft, setTenantDraft] = useState<Record<string, boolean>>({});
  const [branchDraft, setBranchDraft] = useState<Record<string, boolean>>({});
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    if (!selectedBranchId) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const effPromise = fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/features/effective`);
      const brPromise = fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/features/override`);
      const tnPromise = isTenantAdmin ? fetchWithCsrf('/api/v1/restaurant-config/tenant/features') : Promise.resolve<Response | null>(null);

      const [effRes, brRes, tnRes] = await Promise.all([effPromise, brPromise, tnPromise]);

      if (!effRes.ok) {
        throw new Error('Efektif özellik ayarları yüklenemedi.');
      }
      const eff: EffectiveFeatureFlagsContract = await effRes.json();
      setEffectiveData(eff);

      if (brRes.ok) {
        const br: BranchFeatureFlagsContract = await brRes.json();
        setBranchData(br);
        const brMap: Record<string, boolean> = {};
        br.overrides.forEach((item) => {
          brMap[item.key] = item.isEnabled;
        });
        setBranchDraft(brMap);
      }

      if (tnRes && tnRes.ok) {
        const tn: TenantFeatureFlagsContract = await tnRes.json();
        setTenantData(tn);
        const tnMap: Record<string, boolean> = {};
        tn.flags.forEach((item) => {
          tnMap[item.key] = item.isEnabled;
        });
        setTenantDraft(tnMap);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Özellik bayrakları yüklenemedi.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBranchId, isTenantAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveTenantDefaults = async () => {
    if (!tenantData) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const payload: UpdateFeatureFlagsRequest = {
        flags: tenantDraft,
        concurrencyToken: tenantData.concurrencyToken,
      };
      const res = await fetchWithCsrf('/api/v1/restaurant-config/tenant/features', {
        method: 'PUT',
        headers: {
          'If-Match': `"${tenantData.concurrencyToken}"`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || 'Tenant varsayılanları güncellenemedi.');
      }
      setSuccessMessage('Tenant varsayılan özellikleri başarıyla güncellendi.');
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kaydetme sırasında bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveBranchOverride = async () => {
    if (!selectedBranchId) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const payload: UpdateFeatureFlagsRequest = {
        flags: branchDraft,
        concurrencyToken: branchData?.concurrencyToken || null,
      };
      const res = await fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/features/override`, {
        method: 'PUT',
        headers: branchData?.concurrencyToken ? { 'If-Match': `"${branchData.concurrencyToken}"` } : undefined,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || 'Şube override ayarları güncellenemedi.');
      }
      setSuccessMessage('Şube özellik ayarları başarıyla kaydedildi.');
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kaydetme sırasında bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClearBranchOverride = async () => {
    if (!selectedBranchId) return;
    const confirmClear = window.confirm('Bu şubeye özel tüm özellik istisnalarını temizleyip tenant varsayılanlarına dönmek istiyor musunuz?');
    if (!confirmClear) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const token = branchData?.concurrencyToken;
      const res = await fetchWithCsrf(`/api/v1/restaurant-config/branches/${selectedBranchId}/features/override`, {
        method: 'DELETE',
        headers: token ? { 'If-Match': `"${token}"` } : undefined,
        body: JSON.stringify({ concurrencyToken: token }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || 'Şube istisnaları temizlenemedi.');
      }
      setSuccessMessage('Şube istisnaları temizlendi. Tenant varsayılanları geçerli kılındı.');
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'İşlem sırasında bir hata oluştu.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const flagRow = (item: (typeof FEATURE_CATALOG)[number], checked: boolean, testId: string, onToggle: (next: boolean) => void) => (
    <li key={item.key} className="adm-row">
      <div className="adm-row__main">
        <p className="adm-row__title">{item.label}</p>
        <p className="adm-row__meta">{item.description}</p>
      </div>
      <label className="adm-flag-toggle">
        <input type="checkbox" data-testid={testId} checked={checked} onChange={(e) => onToggle(e.target.checked)} />
        <span>{checked ? 'Açık' : 'Kapalı'}</span>
      </label>
    </li>
  );

  return (
    <div className="feature-flags-view adm-page">
      <PageHead
        title="Özellik Yönetimi"
        description={`Hangi modüllerin açık olduğunu belirleyin: önce işletme geneli varsayılan, sonra gerekiyorsa ${selectedBranch?.name || 'şube'} için istisna.`}
        actions={
          <>
            <Button variant="outline" size="md" onClick={() => setIsMobileDrawerOpen(true)}>
              <Icon name="info" size={18} /> Güvenlik Bilgisi
            </Button>
            {onCancel && (
              <Button variant="ghost" size="md" onClick={onCancel}>
                Kapat
              </Button>
            )}
          </>
        }
      />

      <div className="adm-tabs" role="tablist" aria-label="Özellik görünümü">
        <button type="button" role="tab" aria-selected={activeTab === 'effective'} onClick={() => setActiveTab('effective')} data-testid="tab-effective-flags">
          Şu an geçerli
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'branch'} onClick={() => setActiveTab('branch')} data-testid="tab-branch-override">
          Şube istisnaları
        </button>
        {isTenantAdmin && (
          <button type="button" role="tab" aria-selected={activeTab === 'tenant'} onClick={() => setActiveTab('tenant')} data-testid="tab-tenant-defaults">
            İşletme varsayılanları
          </button>
        )}
      </div>

      {errorMessage && <Note tone="error" data-testid="feature-error">{errorMessage}</Note>}
      {successMessage && <Note tone="success" role="status" data-testid="feature-success">{successMessage}</Note>}

      {isLoading ? (
        <div data-testid="features-loading" style={{ display: 'flex', justifyContent: 'center', padding: 'var(--ro-space-6)' }}>
          <Spinner size="lg" label="Özellik bayrakları yükleniyor..." />
        </div>
      ) : activeTab === 'effective' ? (
        <Section description={`${selectedBranch?.name || 'Bu şube'} için işletme varsayılanı ve şube istisnası birlikte hesaplanınca ortaya çıkan sonuç.`}>
          <div className="adm-table-wrap">
            <table className="adm-table adm-table--stack">
              <thead>
                <tr>
                  <th scope="col">Özellik</th>
                  <th scope="col">Durum</th>
                  <th scope="col">Nereden geliyor</th>
                  <th scope="col">Aşama</th>
                </tr>
              </thead>
              <tbody>
                {FEATURE_CATALOG.map((item) => {
                  const isEnabled = effectiveData?.evaluatedFlags[item.key] ?? false;
                  const detailItem = effectiveData?.flags.find((f) => f.key === item.key);
                  const source = detailItem?.source || 'CatalogDefault';
                  return (
                    <tr key={item.key}>
                      <td className="adm-table__primary">
                        <strong style={{ fontWeight: 600 }}>{item.label}</strong>
                        <div className="adm-row__meta">{item.description}</div>
                      </td>
                      <td data-label="Durum"><Badge variant={isEnabled ? 'success' : 'neutral'}>{isEnabled ? 'Açık' : 'Kapalı'}</Badge></td>
                      <td data-label="Nereden geliyor" className="adm-nowrap">{SOURCE_LABELS[source] ?? source}</td>
                      <td data-label="Aşama" className="adm-row__meta adm-nowrap">{item.phase}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      ) : activeTab === 'branch' ? (
        <Section
          description="Bu şubeye özel istisna belirleyin. İstisnalar temizlendiğinde işletme varsayılanı geçerli olur."
          actions={branchData && branchData.overrides.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleClearBranchOverride} disabled={isSubmitting} data-testid="clear-branch-overrides">
              İstisnaları Temizle
            </Button>
          )}
        >
          <ul className="adm-list">
            {FEATURE_CATALOG.map((item) => flagRow(item, branchDraft[item.key] ?? false, `branch-flag-${item.key}`, (next) => setBranchDraft({ ...branchDraft, [item.key]: next })))}
          </ul>
          <div className="adm-form-actions" style={{ borderTop: 0, paddingTop: 0 }}>
            <Button variant="primary" size="md" onClick={handleSaveBranchOverride} disabled={isSubmitting} data-testid="save-branch-flags">
              {isSubmitting ? 'Kaydediliyor...' : 'Şube İstisnalarını Kaydet'}
            </Button>
          </div>
        </Section>
      ) : (
        <Section description="Tüm şubelerde geçerli olan varsayılanlar. Bir şube istisna tanımlarsa o şubede istisna kazanır.">
          <ul className="adm-list">
            {FEATURE_CATALOG.map((item) => flagRow(item, tenantDraft[item.key] ?? false, `tenant-flag-${item.key}`, (next) => setTenantDraft({ ...tenantDraft, [item.key]: next })))}
          </ul>
          <div className="adm-form-actions" style={{ borderTop: 0, paddingTop: 0 }}>
            <Button variant="primary" size="md" onClick={handleSaveTenantDefaults} disabled={isSubmitting} data-testid="save-tenant-flags">
              {isSubmitting ? 'Kaydediliyor...' : 'İşletme Varsayılanlarını Kaydet'}
            </Button>
          </div>
        </Section>
      )}

      {/* Security note BottomSheet */}
      <BottomSheet
        isOpen={isMobileDrawerOpen}
        onClose={() => setIsMobileDrawerOpen(false)}
        title="Özellik Bayrağı Güvenlik İlkeleri"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ro-space-4)', padding: 'var(--ro-space-2) 0' }}>
          <p style={{ margin: 0, fontSize: 'var(--ro-font-size-sm)' }}>
            <strong>1. RBAC Yerine Geçemez:</strong> Özellik bayrakları yalnızca kullanıcı arayüzü ve davranış uygunluğunu kontrol eder; backend yetki sınırlarını gevşetemez.
          </p>
          <p style={{ margin: 0, fontSize: 'var(--ro-font-size-sm)' }}>
            <strong>2. İzolasyon Korunur:</strong> Bir şubenin veya tenant&apos;ın bayrağı diğer tenant veya şubelerin verilerine erişim sağlayamaz.
          </p>
          <p style={{ margin: 0, fontSize: 'var(--ro-font-size-sm)' }}>
            <strong>3. Güvenli Varsayılanlar:</strong> Geliştirilmekte olan veya tamamlanmamış modüller varsayılan olarak kesinlikle kapalıdır.
          </p>
          <Button variant="primary" size="md" onClick={() => setIsMobileDrawerOpen(false)} style={{ alignSelf: 'flex-end' }}>
            Anladım
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
};
