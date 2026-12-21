import React from 'react';
import { Button, Icon } from '@restaurant-order/ui';

export interface ExpiredSessionViewProps {
  onScanNewQr?: () => void;
}

export const ExpiredSessionView: React.FC<ExpiredSessionViewProps> = ({
  onScanNewQr,
}) => {
  return (
    <div className="cw-state" data-testid="expired-session-view">
      <span className="cw-state__icon" aria-hidden="true">
        <Icon name="clock" size={24} />
      </span>
      <h2>Oturum Sona Erdi</h2>
      <p className="cw-muted">
        Bu masanın oturumu kapatıldı veya süresi doldu. Yeniden sipariş vermek için masadaki QR kodu okutun.
      </p>
      {onScanNewQr && (
        <Button variant="primary" size="lg" className="cw-block" onClick={onScanNewQr}>
          Yeni QR Kod Okut
        </Button>
      )}
    </div>
  );
};
