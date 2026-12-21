import React from 'react';
import { Icon, ShopCard, Spinner, Storefront } from '@restaurant-order/ui';
import { useAuth } from './AuthContext';
import { LoginForm } from './LoginForm';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: 'var(--ro-color-bg)' }}>
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <LoginForm />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return (
      <Storefront mark="Yönetim">
        <ShopCard>
          <div role="alert">
            <span className="adm-login-icon" style={{ color: 'var(--ro-color-error)', background: 'var(--ro-color-error-subtle)' }}>
              <Icon name="lock" size={22} />
            </span>
            <h2 className="adm-login-title">Yetkisiz Erişim</h2>
            <p className="adm-login-lede" style={{ marginBottom: 'var(--ro-space-2)' }}>Bu sayfayı görüntülemek için gerekli yetkilere sahip değilsiniz.</p>
            <p className="adm-login-lede" style={{ marginBottom: 0 }}>Bu panel restoran yöneticileri ve şube müdürleri içindir; yetki için restoran yöneticinizle görüşün.</p>
          </div>
        </ShopCard>
      </Storefront>
    );
  }

  return <>{children}</>;
};
