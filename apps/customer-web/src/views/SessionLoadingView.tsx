import React from 'react';
import { Spinner } from '@restaurant-order/ui';

export interface SessionLoadingViewProps {
  message?: string;
}

export const SessionLoadingView: React.FC<SessionLoadingViewProps> = ({
  message = 'Oturum bilgileri doğrulanıyor...',
}) => {
  return (
    <div className="cw-state cw-state--center" data-testid="session-loading-view">
      <Spinner size="lg" label="Yükleniyor" />
      <p className="cw-muted">{message}</p>
    </div>
  );
};
