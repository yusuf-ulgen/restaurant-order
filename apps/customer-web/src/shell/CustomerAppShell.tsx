import React, { useState, useCallback } from 'react';
import {
  Card,
  Badge,
  EmptyState,
  AppShell,
  Storefront,
} from '@restaurant-order/ui';
import type { QrExchangeResponse, RuntimeMenuReadModel } from '@restaurant-order/contracts';
import { useCustomerSession } from '../session/CustomerSessionContext';
import { ActiveSessionView } from '../views/ActiveSessionView';
import { ExpiredSessionView } from '../views/ExpiredSessionView';
import { SessionLoadingView } from '../views/SessionLoadingView';
import { SessionErrorView } from '../views/SessionErrorView';
import { TableWelcomeView } from '../TableWelcomeView';
import { UnauthenticatedQrView } from '../views/UnauthenticatedQrView';

export interface CustomerAppShellProps {
  hasActiveSession?: boolean;
  initialError?: boolean;
  token?: string;
  isQrLanding?: boolean;
  children?: React.ReactNode;
  initialTab?: 'menu' | 'table';
  initialMenuData?: RuntimeMenuReadModel | null;
}

export const CustomerAppShell: React.FC<CustomerAppShellProps> = ({
  hasActiveSession = true,
  initialError = false,
  token,
  isQrLanding,
  children,
  initialTab,
  initialMenuData,
}) => {
  const {
    status,
    session,
    error,
    clearSession,
    resetToUnauthenticated,
    refreshSession,
    retry,
  } = useCustomerSession();

  const [welcomeSession] = useState<QrExchangeResponse | null>(null);
  const [isResolvingSession, setIsResolvingSession] = useState(false);
  const [exchangeError, setExchangeError] = useState<{ message: string; retryAfterSeconds?: number } | null>(null);

  if (initialError) {
    throw new Error('Aktif oturum yüklenemedi.');
  }

  // Detect QR landing route from URL or props
  const hasQrInUrl = useCallback(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.location.pathname.includes('/q/') ||
      window.location.hash.includes('/q/') ||
      new URLSearchParams(window.location.search).has('token')
    );
  }, []);

  // Okutulan kod her zaman önceliklidir: telefonda önceki masanın oturumu açık olsa da yeni masa sorulur. Aksi hâlde
  // masa değiştiren müşterinin siparişi eski masaya giderdi.
  const [isArrivingByQr, setIsArrivingByQr] = useState(hasQrInUrl);
  const isQrRoute = isArrivingByQr || (Boolean(isQrLanding || token) && !session);

  const handleSessionReady = async (_qrSession: QrExchangeResponse) => {
    setIsResolvingSession(true);
    setExchangeError(null);
    try {
      const realSession = await refreshSession();
      setIsArrivingByQr(false);
      if (!realSession) {
        setExchangeError({ message: 'Oturum bilgileri doğrulanamadı. Lütfen QR kodunu yeniden tarayın.' });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Oturum alınırken bir hata oluştu.';
      setExchangeError({ message: msg });
    } finally {
      setIsResolvingSession(false);
    }
  };

  const visibleSession = isArrivingByQr ? null : session;
  const currentDisplaySession = visibleSession || (welcomeSession ? {
    tableNumber: welcomeSession.tableNumber,
    tableName: welcomeSession.tableName,
  } : null);

  const headerSubtitle = currentDisplaySession
    ? `Masa ${currentDisplaySession.tableNumber} • ${currentDisplaySession.tableName}`
    : 'Masa seçilmedi';

  const isSessionActive = !isArrivingByQr && (status === 'active' || Boolean(welcomeSession));

  const content = isResolvingSession ? (
    <SessionLoadingView message="Masa oturumu hazırlanıyor..." />
  ) : exchangeError ? (
    <SessionErrorView
      message={exchangeError.message}
      retryAfterSeconds={exchangeError.retryAfterSeconds}
      onRetry={() => {
        setExchangeError(null);
        refreshSession();
      }}
    />
  ) : isQrRoute ? (
    <TableWelcomeView
      initialToken={token}
      onSessionReady={handleSessionReady}
    />
  ) : status === 'bootstrapping' ? (
    <SessionLoadingView message="Mevcut oturum doğrulanıyor..." />
  ) : status === 'loading' ? (
    <SessionLoadingView message="Yükleniyor..." />
  ) : status === 'error' ? (
    <SessionErrorView
      message={error?.message}
      retryAfterSeconds={error?.retryAfterSeconds}
      onRetry={retry}
    />
  ) : status === 'expired' ? (
    <ExpiredSessionView onScanNewQr={resetToUnauthenticated} />
  ) : status === 'unauthenticated' ? (
    !hasActiveSession ? (
      <Card padding="md">
        <EmptyState
          title="Aktif Sipariş Bulunmuyor"
          description="Masada henüz aktif bir siparişiniz bulunmamaktadır. Menü ve sipariş özellikleri Faz 7 ve Faz 8 kapsamında etkinleşecektir."
        />
      </Card>
    ) : (
      <UnauthenticatedQrView />
    )
  ) : status === 'active' && session ? (
    <ActiveSessionView
      session={session}
      onLeaveSession={clearSession}
      initialTab={initialTab}
      initialMenuData={initialMenuData}
    />
  ) : (
    <UnauthenticatedQrView />
  );

  return (
    <AppShell
      variant="customer"
      maxWidth={isSessionActive ? 'md' : 'full'}
      contentPadding={isSessionActive ? 'md' : 'none'}
      header={{
        title: <h1 className="title">Restoran Sipariş</h1>,
        subtitle: <p className="subtitle">{headerSubtitle}</p>,
        actions: (
          <Badge variant={isSessionActive ? 'success' : 'neutral'}>
            {isSessionActive ? 'Oturum Açık' : 'Oturum Yok'}
          </Badge>
        ),
      }}
      footer={{
        copyright: '© 2026 Restaurant Order',
        businessText: currentDisplaySession?.tableName,
      }}
    >
      {children}
      {isSessionActive ? content : <Storefront isFullScreen={false}>{content}</Storefront>}
    </AppShell>
  );
};
