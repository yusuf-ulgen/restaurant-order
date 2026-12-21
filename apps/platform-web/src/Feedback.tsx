import React from 'react';
import { Button, Icon, Spinner } from '@restaurant-order/ui';
import { errorText } from './api';

export const PageTitle: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({ title, description, action }) => (
  <header className="pc-head">
    <div>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
    {action}
  </header>
);

export const ErrorText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="alert" style={{ color: 'var(--ro-color-error-text)', margin: 'var(--ro-space-2) 0', fontSize: 'var(--ro-font-size-sm)' }}>{children}</p>
);

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/** Durum: renkli nokta ve metin. Renk tek başına anlam taşımaz; metin her zaman yazılır. */
export const Status: React.FC<{ tone: Tone; children: React.ReactNode }> = ({ tone, children }) => (
  <span className="pc-status" data-tone={tone}>{children}</span>
);

/** Başarılı işlemden sonra listenin üstünde kalan kısa bildirim. */
export const Notice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="status" className="pc-notice"><Icon name="check" size={18} />{children}</p>
);

/** Tek sayılık gösterge: etiket, dar kesimli büyük rakam, kısa açıklama. */
export const Metric: React.FC<{ label: string; value: string; note?: string; status?: React.ReactNode }> = ({ label, value, note, status }) => (
  <div className="pc-metric">
    <div className="pc-metric-label"><span>{label}</span>{status}</div>
    <div className="pc-metric-value ro-figure">{value}</div>
    {note && <div className="pc-metric-note">{note}</div>}
  </div>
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
        <div className="pc-problem">
          <ErrorText>{errorText(remote.error)}</ErrorText>
          <Button variant="outline" size="sm" onClick={remote.reload}><Icon name="refresh" size={16} />Tekrar dene</Button>
        </div>
      )}
      {remote.data !== undefined
        ? children(remote.data)
        : remote.error === undefined && <div className="pc-loading"><Spinner label="Yükleniyor..." /></div>}
    </>
  );
}
