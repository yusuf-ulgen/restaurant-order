import React from 'react';
import { Button, Icon } from '@restaurant-order/ui';

export interface SessionErrorViewProps {
  title?: string;
  message?: string;
  retryAfterSeconds?: number;
  onRetry?: () => void;
}

export const SessionErrorView: React.FC<SessionErrorViewProps> = ({
  title = 'Bağlantı kurulamadı',
  message = 'Oturum bilgileri alınamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.',
  retryAfterSeconds,
  onRetry,
}) => {
  return (
    <div className="cw-state" role="alert" data-testid="session-error-view">
      <span className="cw-state__icon" data-tone="danger" aria-hidden="true">
        <Icon name="wifiOff" size={24} />
      </span>
      <h2>{title}</h2>
      <p className="cw-muted">{message}</p>
      {retryAfterSeconds && (
        <p className="cw-muted">Lütfen {retryAfterSeconds} saniye bekleyin.</p>
      )}
      {onRetry && (
        <Button variant="primary" size="lg" className="cw-block" onClick={onRetry}>
          Yeniden Dene
        </Button>
      )}
    </div>
  );
};
