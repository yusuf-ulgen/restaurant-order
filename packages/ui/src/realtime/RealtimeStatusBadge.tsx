import React from 'react';
import type { RealtimeConnectionStatus } from './types.js';

export interface RealtimeStatusBadgeProps {
  status: RealtimeConnectionStatus;
  className?: string;
  'data-testid'?: string;
}

const statusConfig: Record<
  RealtimeConnectionStatus,
  { label: string; dotColor: string; bg: string; text: string }
> = {
  connected: {
    label: 'Canlı',
    dotColor: '#10B981', // green-500
    bg: 'var(--ro-color-success-subtle)',
    text: 'var(--ro-color-success-text)',
  },
  connecting: {
    label: 'Bağlanıyor...',
    dotColor: '#F59E0B', // amber-500
    bg: 'var(--ro-color-warning-subtle)',
    text: 'var(--ro-color-warning-text)',
  },
  reconnecting: {
    label: 'Yeniden bağlanıyor...',
    dotColor: '#F59E0B',
    bg: 'var(--ro-color-warning-subtle)',
    text: 'var(--ro-color-warning-text)',
  },
  disconnected: {
    label: 'Çevrimdışı',
    dotColor: '#9CA3AF', // gray-400
    bg: '#f4f4f5',
    text: '#52525b',
  },
  session_closed: {
    label: 'Oturum Sona Erdi',
    dotColor: '#EF4444', // red-500
    bg: 'var(--ro-color-error-subtle)',
    text: 'var(--ro-color-error-text)',
  },
};

export const RealtimeStatusBadge: React.FC<RealtimeStatusBadgeProps> = ({
  status,
  className,
  'data-testid': testId,
}) => {
  const config = statusConfig[status] ?? statusConfig.disconnected;

  return (
    <div
      role="status"
      aria-live="polite"
      className={className}
      data-testid={testId}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '3px 8px',
        borderRadius: '9999px',
        backgroundColor: config.bg,
        color: config.text,
        fontSize: '12px',
        fontWeight: 500,
        fontFamily: 'inherit',
        lineHeight: 1,
      }}
    >
      <span
        style={{
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          backgroundColor: config.dotColor,
          display: 'inline-block',
        }}
      />
      <span>{config.label}</span>
    </div>
  );
};
