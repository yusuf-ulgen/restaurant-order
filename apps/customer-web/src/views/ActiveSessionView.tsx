import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { CustomerSessionDto, RuntimeMenuReadModel, CustomerOrderResponseDto } from '@restaurant-order/contracts';
import {
  Button,
  Icon,
  type IconName,
  RealtimeStatusBadge,
  PushNotificationBanner,
  registerPushDevice,
} from '@restaurant-order/ui';
import { DigitalMenuView } from '../components/menu/DigitalMenuView';
import { CartProvider, useCart } from '../cart/CartContext';
import { CartSheet } from '../components/cart/CartSheet';
import { ServiceRequestSheet } from '../components/service/ServiceRequestSheet';
import { CustomerBillSheet } from '../components/service/CustomerBillSheet';
import { OrderConfirmationSheet } from '../components/cart/OrderConfirmationSheet';
import { OrderSuccessSheet } from '../components/cart/OrderSuccessSheet';
import { OrderHistorySheet } from '../components/cart/OrderHistorySheet';
import { ActiveOrderStatusCard } from '../components/cart/ActiveOrderStatusCard';
import { runtimeMenuApi } from '../api/runtimeMenuApi';
import { customerOrderApi } from '../api/customerOrderApi';
import { takeReturnedPaymentId } from '../api/onlinePaymentApi';
import { useCustomerSessionRealtime } from '../realtime/useCustomerSessionRealtime';

export interface ActiveSessionViewProps {
  session: CustomerSessionDto;
  onLeaveSession: () => void;
  initialMenuData?: RuntimeMenuReadModel | null;
  initialTab?: 'menu' | 'table';
}

const HOME_ROWS: { label: string; icon: IconName; testId: string; action: 'history' | 'bill' | 'service' }[] = [
  { label: 'Masa Siparişlerim', icon: 'list', testId: 'view-orders-tab-btn', action: 'history' },
  { label: 'Hesabım', icon: 'receipt', testId: 'view-bill-btn', action: 'bill' },
  { label: 'Garson Çağır', icon: 'serviceBell', testId: 'request-service-btn', action: 'service' },
];

const ActiveSessionContent: React.FC<ActiveSessionViewProps> = ({
  session,
  onLeaveSession,
  initialMenuData = null,
  initialTab = 'table',
}) => {
  const [currentSession, setCurrentSession] = useState<CustomerSessionDto>(session);
  const [activeTab, setActiveTab] = useState<'menu' | 'table'>(initialTab);
  const [isServiceSheetOpen, setIsServiceSheetOpen] = useState(false);
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);
  const [isSuccessOpen, setIsSuccessOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [returnedPaymentId] = useState(takeReturnedPaymentId);
  const [isBillOpen, setIsBillOpen] = useState(returnedPaymentId !== null);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<CustomerOrderResponseDto | null>(null);
  const [activeOrders, setActiveOrders] = useState<CustomerOrderResponseDto[]>([]);
  const [orderRefreshKey, setOrderRefreshKey] = useState(0);
  const [runtimeMenuData, setRuntimeMenuData] = useState<RuntimeMenuReadModel | null>(initialMenuData);
  const [isMenuLoading, setIsMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const menuRequestIdRef = useRef(0);
  const orderRequestIdRef = useRef(0);
  const scopeKey = `${session.tenantId}:${session.branchId}:${session.sessionId}`;
  const activeScope = useRef(scopeKey);
  activeScope.current = scopeKey;


  const cart = useCart();

  const refreshOrders = useCallback(async () => {
    const requestId = ++orderRequestIdRef.current;
    const requestedScope = activeScope.current;
    try {
      const data = await customerOrderApi.getOrders();
      if (requestedScope !== activeScope.current || requestId !== orderRequestIdRef.current) return;
      setActiveOrders([...data].sort((a, b) => b.roundNumber - a.roundNumber));
      setOrderRefreshKey((prev) => prev + 1);
    } catch {
      // Ignore or log error
    }
  }, []);

  useEffect(() => {
    if (session?.sessionId) {
      refreshOrders();
    }
  }, [session?.sessionId, refreshOrders]);


  const refreshRuntimeMenu = useCallback(async () => {
    if (!session.branchId) return;
    const reqId = ++menuRequestIdRef.current;
    setIsMenuLoading(true);
    setMenuError(null);
    try {
      const freshMenu = await runtimeMenuApi.getRuntimeMenu(session.branchId);
      if (reqId === menuRequestIdRef.current && activeScope.current === scopeKey) {
        setRuntimeMenuData(freshMenu);
        setIsMenuLoading(false);
      }
    } catch {
      if (reqId === menuRequestIdRef.current && activeScope.current === scopeKey) {
        setIsMenuLoading(false);
        setMenuError('Güncel menü bilgisine ulaşılamadı. Lütfen tekrar deneyiniz.');
      }
    }
  }, [session.branchId, scopeKey]);

  const { status: realtimeStatus } = useCustomerSessionRealtime({
    session, onLeaveSession, refreshMenu: refreshRuntimeMenu, refreshOrders,
    onSnapshot: (menu, orders) => {
      menuRequestIdRef.current++;
      orderRequestIdRef.current++;
      setRuntimeMenuData(menu);
      setActiveOrders([...orders].sort((a, b) => b.roundNumber - a.roundNumber));
      setOrderRefreshKey(prev => prev + 1);
    },
  });

  useEffect(() => {
    if (cart.isCartOpen && session.branchId) {
      refreshRuntimeMenu();
    }
  }, [cart.isCartOpen, session.branchId, refreshRuntimeMenu]);

  const handleResolvePriceConflict = useCallback(() => {
    cart.requireReconfirmation();
    setIsConfirmationOpen(false);
    cart.openCart();
    refreshRuntimeMenu();
  }, [cart, refreshRuntimeMenu]);

  return (
    <div className="cw-session" data-testid="customer-active-session">
      {activeTab === 'menu' ? (
        <DigitalMenuView
          branchId={session.branchId}
          tableInfo={{
            tableNumber: session.tableNumber,
            tableName: session.tableName,
          }}
          onSessionExpired={onLeaveSession}
          onCallWaiter={() => setIsServiceSheetOpen(true)}
          initialMenuData={runtimeMenuData}
          onAddToCart={(line, policyFingerprint) => cart.addLine(line, policyFingerprint)}
          onMenuLoaded={setRuntimeMenuData}
        />
      ) : (
        <div className="cw-home cw-column" data-testid="table-overview-tab">
          <div className="cw-home__lead">
            <div data-testid="session-welcome-view" className="cw-home__intro">
              <PushNotificationBanner
                onPermissionGranted={async (installationId) => {
                  return registerPushDevice('', undefined, installationId);
                }}
              />
              <div className="cw-home__title-row">
                <h2>Hoş Geldiniz</h2>
                <RealtimeStatusBadge status={realtimeStatus} data-testid="customer-realtime-badge" />
              </div>
              <p className="cw-muted">
                <strong>Masa {session.tableNumber} ({session.tableName})</strong> için oturumunuz açık. Menüden seçin,
                siparişiniz doğrudan mutfağa ve bu masaya gelsin.
              </p>
            </div>

            <Button
              variant="primary"
              size="lg"
              className="cw-home__cta"
              onClick={() => setActiveTab('menu')}
              data-testid="goto-menu-btn"
            >
              Menüyü İncele
            </Button>
          </div>

          <div className="cw-home__side">
            <ul className="cw-rows" aria-label="Masa işlemleri">
              {HOME_ROWS.map((row) => (
                <li key={row.testId}>
                  <button
                    type="button"
                    className="cw-row"
                    onClick={() => {
                      if (row.action === 'history') setIsHistoryOpen(true);
                      else if (row.action === 'bill') setIsBillOpen(true);
                      else setIsServiceSheetOpen(true);
                    }}
                    data-testid={row.testId}
                  >
                    <span className="cw-row__icon" aria-hidden="true">
                      <Icon name={row.icon} size={20} />
                    </span>
                    <span className="cw-row__label">{row.label}</span>
                    <Icon name="chevronRight" size={18} className="cw-row__chevron" />
                  </button>
                </li>
              ))}
            </ul>

            <ActiveOrderStatusCard orders={activeOrders} />
          </div>
        </div>
      )}

      {/* Cart Bottom Sheet (CUST-04) */}
      <CartSheet
        isOpen={cart.isCartOpen}
        onClose={cart.closeCart}
        runtimeMenu={runtimeMenuData || initialMenuData}
        isLoadingMenu={isMenuLoading}
        menuError={menuError}
        onRetryMenu={refreshRuntimeMenu}
        tableInfo={{
          tableNumber: session.tableNumber,
          tableName: session.tableName,
        }}
        onNavigateToMenu={() => setActiveTab('menu')}
        onProceedToConfirmation={() => {
          cart.closeCart();
          setIsConfirmationOpen(true);
        }}
      />

      {/* Order Confirmation Bottom Sheet (Phase 8.4) */}
      <OrderConfirmationSheet
        isOpen={isConfirmationOpen}
        onClose={() => setIsConfirmationOpen(false)}
        tableInfo={{
          tableNumber: session.tableNumber,
          tableName: session.tableName,
        }}
        runtimeMenu={runtimeMenuData || initialMenuData}
        onOrderSuccess={(order) => {
          setLastPlacedOrder(order);
          setIsSuccessOpen(true);
          refreshOrders();
        }}
        onSessionExpired={onLeaveSession}
        onResolvePriceConflict={handleResolvePriceConflict}
      />

      {/* Order Success Bottom Sheet (Phase 8.4) */}
      <OrderSuccessSheet
        isOpen={isSuccessOpen}
        onClose={() => setIsSuccessOpen(false)}
        order={lastPlacedOrder}
        onViewOrders={() => setIsHistoryOpen(true)}
        onBrowseMenu={() => setActiveTab('menu')}
      />

      <CustomerBillSheet isOpen={isBillOpen} onClose={() => setIsBillOpen(false)} onSessionExpired={onLeaveSession} revision={orderRefreshKey} returnedPaymentId={returnedPaymentId} />

      {/* Order History Bottom Sheet (Phase 8.4) */}
      <OrderHistorySheet
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        tableInfo={{
          tableNumber: session.tableNumber,
          tableName: session.tableName,
        }}
        onSessionExpired={onLeaveSession}
        refreshKey={orderRefreshKey}
      />

      {/* Service Request Bottom Sheet (CUST-06) */}
      <ServiceRequestSheet
        isOpen={isServiceSheetOpen}
        onClose={() => setIsServiceSheetOpen(false)}
        session={currentSession}
        onSessionUpdated={setCurrentSession}
      />

      {/* Alt gezinti: dört hedef, 60px yükseklik */}
      <nav aria-label="Müşteri Alt Gezinme Çubuğu" className="cw-nav" data-testid="customer-bottom-nav">
        <button
          type="button"
          className="cw-nav__btn"
          onClick={() => setActiveTab('menu')}
          aria-label="Dijital Menü"
          aria-current={activeTab === 'menu' ? 'page' : undefined}
          data-testid="bottom-nav-menu-btn"
        >
          <Icon name="utensils" size={22} />
          <span>Menü</span>
        </button>

        <button
          type="button"
          className="cw-nav__btn"
          onClick={cart.openCart}
          aria-label={`Sepetim, ${cart.totalItemsCount} ürün`}
          data-testid="bottom-nav-cart-btn"
        >
          <span className="cw-nav__icon">
            <Icon name="cart" size={22} />
            {cart.totalItemsCount > 0 && (
              <span className="cw-nav__badge ro-figure" data-testid="cart-badge-count">
                {cart.totalItemsCount}
              </span>
            )}
          </span>
          <span>Sepet</span>
        </button>

        <button
          type="button"
          className="cw-nav__btn"
          onClick={() => setIsServiceSheetOpen(true)}
          aria-label="Garson servisi"
          data-testid="bottom-nav-waiter-btn"
        >
          <Icon name="serviceBell" size={22} />
          <span>Garson</span>
        </button>

        <button
          type="button"
          className="cw-nav__btn"
          onClick={() => setActiveTab('table')}
          aria-label="Masa Bilgisi"
          aria-current={activeTab === 'table' ? 'page' : undefined}
          data-testid="bottom-nav-table-btn"
        >
          <Icon name="table" size={22} />
          <span>Masa</span>
        </button>
      </nav>
    </div>
  );
};

export const ActiveSessionView: React.FC<ActiveSessionViewProps> = (props) => {
  return (
    <CartProvider sessionId={props.session.sessionId} currency="TRY">
      <ActiveSessionContent {...props} />
    </CartProvider>
  );
};
