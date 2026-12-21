import React, { useEffect, useState } from 'react';
import { Badge, Button, Spinner, ErrorBoundary, AppShell, Icon } from '@restaurant-order/ui';
import { EmptyBlock } from './layout/AdminPage';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { AdminConfigProvider, useAdminConfig } from './config/AdminConfigContext';
import {
  resolveAdminNavigation,
  NavigationRegistryId,
  NAVIGATION_REGISTRY,
} from './navigation/navigationRegistry';
import { BrandingSettingsView } from './settings/BrandingSettingsView';
import { BranchSettingsView } from './settings/BranchSettingsView';
import { DiningAreasView } from './settings/DiningAreasView';
import { PreparationStationsView } from './settings/PreparationStationsView';
import { OnlinePaymentsView } from './payments/OnlinePaymentsView';
import { PrintersView } from './printing/PrintersView';
import { StaffView } from './staff/StaffView';
import { DashboardView } from './reports/DashboardView';
import { ReportsView } from './reports/ReportsView';
import { AccountLink, AccountLinkView, readAccountLink } from './auth/AccountLinkView';
import { FeatureFlagsView } from './settings/FeatureFlagsView';
import { MenuCatalogView } from './catalog/MenuCatalogView';
import { FloorLayoutAndQrView } from './floor/FloorLayoutAndQrView';

export interface AdminAppProps {
  initialError?: boolean;
  initialView?: NavigationRegistryId;
}

function formatRole(role?: string): string {
  switch (role) {
    case 'SuperAdmin':
      return 'Super Admin';
    case 'RestaurantAdmin':
      return 'Restoran Admini';
    case 'BranchManager':
      return 'Şube Müdürü';
    case 'Cashier':
      return 'Kasa / Operasyon';
    case 'Waiter':
      return 'Garson';
    default:
      return role || 'Kullanıcı';
  }
}

export const AdminContent: React.FC<AdminAppProps> = ({
  initialError = false,
  initialView = 'dashboard',
}) => {
  if (initialError) {
    throw new Error('Yönetim verileri yüklenemedi.');
  }

  let user = null;
  try {
    const auth = useAuth();
    user = auth.user;
  } catch {
    user = {
      userId: 'user-admin-1',
      email: 'admin@restoran.com',
      role: 'RestaurantAdmin',
      tenantId: 'tenant-1',
      securityVersion: 1,
    };
  }
  const {
    theme,
    branches,
    selectedBranchId,
    selectedBranch,
    selectBranch,
    isLoading,
    error,
    retry,
  } = useAdminConfig();

  const [currentView, setCurrentView] = useState<NavigationRegistryId>(initialView);

  // Resolve dynamic sidebar navigation from registry, db overrides, and user RBAC
  const sidebarSections = resolveAdminNavigation(
    theme?.navigationOverrides,
    user?.role,
    [],
    currentView,
    (viewId) => setCurrentView(viewId)
  );

  const activeItem = NAVIGATION_REGISTRY[currentView];

  return (
    <AppShell
      variant="admin"
      maxWidth="full"
      contentPadding="none"
      sidebar={{
        title: theme?.brandDisplayName || 'Restoran Yönetim',
        ariaLabel: 'Yönetim Menüsü',
        navAriaLabel: 'Ana Gezinti',
        sections: sidebarSections,
      }}
      header={{
        logoUrl: theme?.logoUrl || undefined,
        title: <h1 className="title adm-shell-title">{theme?.shellTitle || 'Yönetim Paneli'}</h1>,
        subtitle: (
          <div className="subtitle adm-shell-subtitle">
            <span data-testid="header-branch-name">
              {selectedBranch?.name || theme?.branchDisplayName || 'Merkez Şube'}
            </span>
            {theme?.shellSubtitle && <span data-testid="header-shell-subtitle">{theme.shellSubtitle}</span>}
          </div>
        ),
        actions: (
          <div className="adm-shell-actions">
            {branches.length > 1 && (
              <select
                data-testid="branch-switcher"
                aria-label="Şube Seçici"
                className="adm-branch-switch"
                value={selectedBranchId || ''}
                onChange={(e) => selectBranch(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            <Badge variant="primary" className="adm-shell-role">{formatRole(user?.role)}</Badge>
          </div>
        ),
      }}
      footer={{
        copyright: '© 2026 Restaurant Order Platform',
        businessText:
          theme?.footerBranchInfo || theme?.footerText || 'Admin Kontrol Paneli',
        links: [
          { id: 'privacy', label: 'Gizlilik', href: '#/privacy' },
          { id: 'support', label: 'Destek', href: '#/support' },
        ],
        visible: true,
      }}
    >
      <div className="adm-main">
      {/* API Error Notification with Retry */}
      {error && (
        <div className="adm-note adm-note--error" style={{ marginBottom: 'var(--ro-space-6)' }}>
          <Icon name="alert" size={18} />
          <p data-testid="config-error-message">{error}</p>
          <Button variant="outline" size="sm" onClick={retry}>
            Tekrar Dene
          </Button>
        </div>
      )}

      {/* Loading state indicator */}
      {isLoading ? (
        <div
          data-testid="admin-loading"
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '260px',
          }}
        >
          <Spinner size="lg" label="Yönetim ayarları yükleniyor..." />
        </div>
      ) : currentView === 'brand-settings' ? (
        <BrandingSettingsView
          onSaved={() => setCurrentView('dashboard')}
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'branch-settings' ? (
        <BranchSettingsView
          initialTab="financial"
          onSaved={() => {}}
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'operating-hours' ? (
        <BranchSettingsView
          initialTab="hours"
          onSaved={() => {}}
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'dining-areas' ? (
        <DiningAreasView
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'preparation-stations' ? (
        <PreparationStationsView
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'feature-settings' ? (
        <FeatureFlagsView
          onCancel={() => setCurrentView('dashboard')}
        />
      ) : currentView === 'menu' ? (
        <MenuCatalogView />
      ) : currentView === 'staff' ? (
        <StaffView />
      ) : currentView === 'reports' ? (
        <ReportsView />
      ) : currentView === 'online-payments' ? (
        <OnlinePaymentsView />
      ) : currentView === 'printers' ? (
        <PrintersView />
      ) : currentView === 'tables' ? (
        <FloorLayoutAndQrView />
      ) : currentView === 'dashboard' ? (
        <DashboardView />
      ) : (
        <EmptyBlock
          title={activeItem?.defaultLabel || 'Modül'}
          description="Bu modül yol haritasında; açıldığında burada görünecek."
        />
      )}
      </div>
    </AppShell>
  );
};

export const App: React.FC<AdminAppProps> = (props) => {
  const [accountLink, setAccountLink] = useState<AccountLink | null>(() => readAccountLink(window.location.hash));

  useEffect(() => {
    const handleHashChange = () => setAccountLink(readAccountLink(window.location.hash));
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  if (accountLink) {
    // Kullanılan anahtar adres çubuğunda ve geçmişte bırakılmaz.
    const handleDone = () => {
      window.history.replaceState(null, '', window.location.pathname);
      setAccountLink(null);
    };
    return <ErrorBoundary><AccountLinkView link={accountLink} onDone={handleDone} /></ErrorBoundary>;
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <AdminConfigProvider>
          <ProtectedRoute allowedRoles={['SuperAdmin', 'RestaurantAdmin', 'BranchManager']}>
            <AdminContent {...props} />
          </ProtectedRoute>
        </AdminConfigProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
