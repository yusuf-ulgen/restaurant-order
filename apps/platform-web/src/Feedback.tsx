import React from 'react';
import { Button, Card, Spinner } from '@restaurant-order/ui';
import { errorText } from './api';

export const PageTitle: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({ title, description, action }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--ro-space-3)', marginBottom: 'var(--ro-space-4)' }}>
    <div>
      <h2 style={{ margin: 0 }}>{title}</h2>
      <p style={{ margin: '4px 0 0', color: 'var(--ro-color-text-secondary)' }}>{description}</p>
    </div>
    {action}
  </div>
);

export const ErrorText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="alert" style={{ color: 'var(--ro-color-error-text)', margin: 'var(--ro-space-2) 0' }}>{children}</p>
);

interface RemoteProps<T> {
  remote: { data?: T; error?: unknown; reload: () => void };
  children: (data: T) => React.ReactNode;
}

/** Yükleniyor, hata ve veri durumlarını ayırır. Yenileme hatasında eski veri uyarıyla birlikte kalır. */
export function Remote<T>({ remote, children }: RemoteProps<T>) {
  return (
    <>
      {remote.error !== undefined && (
        <Card padding="md" style={{ marginBottom: 'var(--ro-space-3)' }}>
          <ErrorText>{errorText(remote.error)}</ErrorText>
          <Button variant="outline" onClick={remote.reload}>Tekrar Dene</Button>
        </Card>
      )}
      {remote.data !== undefined ? children(remote.data) : remote.error === undefined && <Spinner label="Yükleniyor..." />}
    </>
  );
}

export const cellStyle: React.CSSProperties = { textAlign: 'left', padding: '10px 12px 10px 0', verticalAlign: 'top' };
