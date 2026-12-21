import React, { useState } from 'react';
import { AppShell, Button, ErrorBoundary, Icon, type IconName, Spinner } from '@restaurant-order/ui';
import { AuditView } from './audit/AuditView';
import { HealthView } from './health/HealthView';
import { PlansView } from './plans/PlansView';
import { SignInForm, useSession } from './session';
import { TenantsView } from './tenants/TenantsView';

const VIEWS: Record<string, { label: string; icon: IconName; View: React.FC }> = {
  tenants: { label: 'İşletmeler', icon: 'store', View: TenantsView },
  plans: { label: 'Planlar ve gelir', icon: 'chart', View: PlansView },
  audit: { label: 'Denetim günlüğü', icon: 'list', View: AuditView },
  health: { label: 'Sistem sağlığı', icon: 'pulse', View: HealthView },
};

export const App: React.FC = () => {
  const { user, signIn, signOut } = useSession();
  const [viewId, setViewId] = useState('tenants');
  if (user === undefined) return <div className="pc-loading" style={{ minHeight: '100dvh', alignItems: 'center' }}><Spinner size="lg" label="Oturum denetleniyor..." /></div>;
  if (user === null) return <SignInForm onSignIn={signIn} />;

  const { View } = VIEWS[viewId]!;
  return (
    <AppShell
      variant="admin"
      maxWidth="full"
      sidebar={{
        title: 'Platform', ariaLabel: 'Platform Menüsü', navAriaLabel: 'Ana Gezinti',
        sections: [{
          id: 'main',
          items: Object.entries(VIEWS).map(([id, v]) => ({ id, label: v.label, icon: <Icon name={v.icon} size={20} />, isActive: id === viewId, onClick: () => setViewId(id) })),
        }],
      }}
      header={{
        title: <h1 className="pc-brand">Platform yönetimi</h1>,
        subtitle: user.email ? <span style={{ fontSize: 'var(--ro-font-size-xs)', overflowWrap: 'anywhere' }}>{user.email}</span> : undefined,
        actions: <Button variant="outline" size="sm" onClick={() => void signOut()}><Icon name="logout" size={16} /><span className="pc-label-wide">Çıkış yap</span></Button>,
      }}
    >
      <ErrorBoundary key={viewId}><View /></ErrorBoundary>
    </AppShell>
  );
};

export default App;
