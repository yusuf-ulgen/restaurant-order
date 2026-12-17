import React, { useState } from 'react';
import { AppShell, Button, ErrorBoundary, Spinner } from '@restaurant-order/ui';
import { AuditView } from './audit/AuditView';
import { HealthView } from './health/HealthView';
import { PlansView } from './plans/PlansView';
import { SignInForm, useSession } from './session';
import { TenantsView } from './tenants/TenantsView';

const VIEWS = {
  tenants: { label: 'İşletmeler', icon: '🏪', View: TenantsView },
  plans: { label: 'Planlar ve Gelir', icon: '💳', View: PlansView },
  audit: { label: 'Denetim Günlüğü', icon: '📜', View: AuditView },
  health: { label: 'Sistem Sağlığı', icon: '🩺', View: HealthView },
};
type ViewId = keyof typeof VIEWS;

export const App: React.FC = () => {
  const { user, signIn, signOut } = useSession();
  const [viewId, setViewId] = useState<ViewId>('tenants');
  if (user === undefined) return <Spinner size="lg" label="Oturum denetleniyor..." />;
  if (user === null) return <SignInForm onSignIn={signIn} />;

  const { View } = VIEWS[viewId];
  return (
    <AppShell
      variant="admin"
      sidebar={{
        title: 'Platform', ariaLabel: 'Platform Menüsü', navAriaLabel: 'Ana Gezinti',
        sections: [{ id: 'main', items: (Object.keys(VIEWS) as ViewId[]).map((id) => ({ id, label: VIEWS[id].label, icon: VIEWS[id].icon, isActive: id === viewId, onClick: () => setViewId(id) })) }],
      }}
      header={{
        title: <h1 style={{ fontSize: 'var(--ro-font-size-md)', margin: 0 }}>Platform Yönetimi</h1>,
        subtitle: user.email ? <span style={{ fontSize: 'var(--ro-font-size-xs)', overflowWrap: 'anywhere' }}>{user.email}</span> : undefined,
        actions: <Button variant="outline" size="sm" onClick={() => void signOut()}>Çıkış</Button>,
      }}
    >
      <ErrorBoundary key={viewId}><View /></ErrorBoundary>
    </AppShell>
  );
};

export default App;
