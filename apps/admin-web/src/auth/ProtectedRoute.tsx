import React from 'react';
import { ShopCard, Spinner, Storefront } from '@restaurant-order/ui';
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
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <LoginForm />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return (
      <Storefront>
        <ShopCard sign="⛔">
          <div role="alert" style={{ textAlign: 'center' }}>
            <h2 style={{ marginTop: 0 }}>Yetkisiz Erişim</h2>
            <p style={{ marginBottom: 0 }}>Bu sayfayı görüntülemek için gerekli yetkilere sahip değilsiniz.</p>
          </div>
        </ShopCard>
      </Storefront>
    );
  }

  return <>{children}</>;
};
