import React, { useState } from 'react';
import { Button, Icon, Spinner, type IconName } from '@restaurant-order/ui';
import type { ServiceRequestDto, ServiceRequestType } from '@restaurant-order/contracts';
import { StatusLabel } from '../common/StatusLabel';
import { Alert } from '../common/Alert';

export interface ServiceActionConfig {
  key: ServiceRequestType | 'Bill';
  title: string;
  icon: IconName;
  description: string;
  confirmationMessage: string;
  allowNote?: boolean;
}

export interface ServiceActionCardProps {
  config: ServiceActionConfig;
  openRequest?: ServiceRequestDto;
  isBillRequested?: boolean;
  isSubmitting: boolean;
  isCancelling: boolean;
  cooldownSeconds: number;
  errorMessage?: string | null;
  onConfirm: (key: ServiceRequestType | 'Bill', note?: string) => void;
  onCancelRequest?: (requestId: string) => void;
  onRetry?: () => void;
}

/**
 * Servis talebi satırı: simge, ad ve kısa açıklama tek büyük dokunma alanıdır.
 * Dokununca satırın altında onay ve isteğe bağlı not açılır.
 */
export const ServiceActionCard: React.FC<ServiceActionCardProps> = ({
  config,
  openRequest,
  isBillRequested = false,
  isSubmitting,
  isCancelling,
  cooldownSeconds,
  errorMessage,
  onConfirm,
  onCancelRequest,
  onRetry,
}) => {
  const [isConfirming, setIsConfirming] = useState(false);
  const [note, setNote] = useState('');

  const key = config.key.toLowerCase();
  const isOpen = Boolean(openRequest);
  const isTerminalBill = config.key === 'Bill' && isBillRequested;
  const isActionDisabled = isSubmitting || isCancelling || cooldownSeconds > 0;
  const isIdle = !isOpen && !isTerminalBill;

  const handleCancelConfirm = () => {
    setIsConfirming(false);
    setNote('');
  };

  const handleSubmit = () => {
    if (isActionDisabled) return;
    setIsConfirming(false);
    onConfirm(config.key, note.trim() || undefined);
    setNote('');
  };

  const summary = (
    <>
      <span className="cw-row__icon" aria-hidden="true">
        <Icon name={config.icon} size={22} />
      </span>
      <span className="cw-service__text">
        <span className="cw-service__title">{config.title}</span>
        <span className="cw-service__desc">{config.description}</span>
      </span>
    </>
  );

  return (
    <div className="cw-service" data-open={isOpen || isTerminalBill} data-testid={`service-card-${key}`}>
      {isIdle ? (
        <button
          type="button"
          className="cw-service__main"
          onClick={() => setIsConfirming(true)}
          disabled={isActionDisabled || isConfirming}
          aria-expanded={isConfirming}
          data-testid={`action-btn-${key}`}
        >
          {summary}
          {isSubmitting ? (
            <Spinner size="sm" label="Gönderiliyor..." />
          ) : (
            <Icon name="chevronRight" size={18} className="cw-row__chevron" />
          )}
        </button>
      ) : (
        <div className="cw-service__main">
          {summary}
          {isOpen && (
            <StatusLabel tone="warning" data-testid={`badge-open-${key}`}>
              Talebiniz Alındı
            </StatusLabel>
          )}
          {isTerminalBill && (
            <StatusLabel tone="info" data-testid="badge-bill-requested">
              Hesap İstendi
            </StatusLabel>
          )}
        </div>
      )}

      {(errorMessage || isConfirming || !isIdle || cooldownSeconds > 0) && (
        <div className="cw-service__panel">
          {errorMessage && (
            <Alert tone="danger" role="alert" data-testid={`error-banner-${key}`}>
              <span>{errorMessage}</span>
              {onRetry && (
                <div className="cw-alert__actions">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onRetry}
                    disabled={isSubmitting}
                    data-testid={`retry-btn-${key}`}
                    style={{ minHeight: '44px' }}
                  >
                    Tekrar Dene
                  </Button>
                </div>
              )}
            </Alert>
          )}

          {isConfirming && isIdle && (
            <div className="cw-stack" style={{ gap: 'var(--ro-space-3)' }} data-testid={`confirm-box-${key}`}>
              <p className="cw-muted" style={{ color: 'var(--ro-color-text-primary)' }}>
                {config.confirmationMessage}
              </p>
              {config.allowNote && (
                <div className="cw-field">
                  <label htmlFor={`note-${config.key}`} style={{ fontWeight: 500, fontSize: 'var(--ro-font-size-sm)' }}>
                    Not ekleyin (isteğe bağlı, en fazla 200 karakter)
                  </label>
                  <input
                    id={`note-${config.key}`}
                    type="text"
                    className="cw-input"
                    maxLength={200}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Örn: 2 bardak lütfen"
                    data-testid={`note-input-${key}`}
                  />
                </div>
              )}
              <div className="cw-actions">
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleSubmit}
                  disabled={isActionDisabled}
                  data-testid={`submit-confirm-btn-${key}`}
                  style={{ flex: 1 }}
                >
                  {isSubmitting ? 'Gönderiliyor...' : 'Talebi gönder'}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={handleCancelConfirm}
                  disabled={isSubmitting}
                  data-testid={`cancel-confirm-btn-${key}`}
                >
                  Vazgeç
                </Button>
              </div>
            </div>
          )}

          {isOpen && openRequest && (
            <div className="cw-toolbar">
              <span>{openRequest.note ? `Not: ${openRequest.note}` : 'Talebiniz personele iletildi.'}</span>
              {onCancelRequest && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onCancelRequest(openRequest.id)}
                  disabled={isCancelling}
                  data-testid={`cancel-request-btn-${key}`}
                  style={{ minHeight: '44px', minWidth: '96px' }}
                >
                  {isCancelling ? <Spinner size="sm" /> : 'İptal Et'}
                </Button>
              )}
            </div>
          )}

          {isTerminalBill && (
            <p className="cw-muted">Hesap talebiniz alındı. Garsonunuz hesabı masanıza getirecek.</p>
          )}

          {isIdle && cooldownSeconds > 0 && (
            <p className="cw-muted" data-testid={`cooldown-text-${key}`}>
              Yeni talep için {cooldownSeconds} sn bekleyin.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
