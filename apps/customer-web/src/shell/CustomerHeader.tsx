import React from 'react';

export interface CustomerHeaderProps {
  tableNumber?: string;
  tableName?: string;
  isSessionActive: boolean;
}

/**
 * Koyu patlıcan üst bilgi. Sağdaki büyük masa numarası uygulamanın imzasıdır:
 * müşteri hangi masaya sipariş verdiğini her ekranda görür.
 */
export const CustomerHeader: React.FC<CustomerHeaderProps> = ({ tableNumber, tableName, isSessionActive }) => (
  <header role="banner" data-testid="app-header" className="ro-on-chrome ro-app-header cw-header">
    <div className="cw-header__brand">
      <h1 data-testid="header-title">Restoran Sipariş</h1>
      <div className="cw-header__meta" data-testid="header-subtitle">
        {tableName && <span className="cw-header__place">{tableName}</span>}
        <span className="cw-session-state" data-active={isSessionActive}>
          {isSessionActive ? 'Oturum açık' : 'Oturum yok'}
        </span>
      </div>
    </div>

    {tableNumber ? (
      <div className="cw-header__table" data-testid="header-table">
        <span className="cw-header__table-label">Masa</span>
        <span className="ro-figure cw-header__table-number">
          {tableNumber}
        </span>
      </div>
    ) : (
      <span className="cw-header__no-table">Masa seçilmedi</span>
    )}
  </header>
);
