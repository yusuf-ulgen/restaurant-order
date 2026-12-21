import React from 'react';
import { Button, Icon, type IconName } from '@restaurant-order/ui';

type HeadingLevel = 1 | 2 | 3;

export interface PageHeadProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Kabuk zaten bir h1 taşıdığı için sayfa başlığı varsayılan olarak h2'dir. */
  level?: HeadingLevel;
}

/** Sayfa başlığı: büyük, dar kesim; araç çubuğu sağda. */
export const PageHead: React.FC<PageHeadProps> = ({ title, description, actions, level = 2 }) => {
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3';
  return (
    <div className="adm-head">
      <div className="adm-head__text">
        <Tag className="adm-head__title">{title}</Tag>
        {description && <p className="adm-head__desc">{description}</p>}
      </div>
      {actions && <div className="adm-head__actions">{actions}</div>}
    </div>
  );
};

export interface SectionProps {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  level?: HeadingLevel;
  className?: string;
  'aria-label'?: string;
}

/** Sayfa içi bölüm: kutu yok; komşu bölümden ince bir çizgiyle ayrılır. */
export const Section: React.FC<SectionProps> = ({ title, description, actions, children, level = 3, className, ...rest }) => {
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3';
  return (
    <section className={`adm-section${className ? ` ${className}` : ''}`} aria-label={rest['aria-label']}>
      {(title || actions) && (
        <div className="adm-section__head">
          <div>
            {title && <Tag className="adm-section__title">{title}</Tag>}
            {description && <p className="adm-section__desc">{description}</p>}
          </div>
          {actions && <div className="adm-toolbar">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
};

export interface KpiProps {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** Anlam taşıyan renk belirteci (ör. var(--ro-color-warning)). */
  tone?: string;
  lead?: boolean;
}

/** Gösterge: beyaz yüzey, sol kenarda ince renkli çizgi ve büyük dar kesimli rakam. */
export const Kpi: React.FC<KpiProps> = ({ label, value, note, tone, lead }) => (
  <div
    className={`ro-stat adm-kpi${lead ? ' adm-kpi--lead' : ''}`}
    style={tone ? ({ '--ro-stat-color': tone } as React.CSSProperties) : undefined}
  >
    <p className="adm-kpi__label">{label}</p>
    <span className="ro-figure adm-kpi__value">{value}</span>
    {note && <p className="adm-kpi__note">{note}</p>}
  </div>
);

export interface NoteProps {
  tone?: 'error' | 'success' | 'warning' | 'info';
  icon?: IconName;
  children: React.ReactNode;
  role?: 'alert' | 'status';
  action?: React.ReactNode;
  'data-testid'?: string;
}

/** Tek satırlık bildirim: anlamı renk ve simge birlikte taşır. */
export const Note: React.FC<NoteProps> = ({ tone = 'info', icon, children, role, action, ...rest }) => {
  const fallback: Record<NonNullable<NoteProps['tone']>, IconName> = { error: 'alert', warning: 'alert', success: 'check', info: 'info' };
  return (
    <div className={`adm-note adm-note--${tone}`} role={role} data-testid={rest['data-testid']}>
      <Icon name={icon ?? fallback[tone]} size={18} />
      <span>{children}</span>
      {action}
    </div>
  );
};

export interface EmptyBlockProps {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}

/** Boş durum: ne yapılacağını söyler, eyleme davet eder. */
export const EmptyBlock: React.FC<EmptyBlockProps> = ({ title, description, action }) => (
  <div className="adm-empty" role="status" aria-label={title}>
    <p className="adm-empty__title">{title}</p>
    {description && <p className="adm-empty__desc">{description}</p>}
    {action}
  </div>
);

export interface ToggleRowProps {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}

/** Açma/kapama satırı: açıklama solda, anahtar sağda, üstte ince çizgi. */
export const ToggleRow: React.FC<ToggleRowProps> = ({ title, description, children }) => (
  <div className="adm-toggle-row">
    <div style={{ minWidth: 0 }}>
      <p className="adm-toggle-row__title">{title}</p>
      {description && <p className="adm-toggle-row__desc">{description}</p>}
    </div>
    {children}
  </div>
);

export interface ReorderButtonsProps {
  isFirst: boolean;
  isLast: boolean;
  onUp: () => void;
  onDown: () => void;
  disabled?: boolean;
}

/** Sıra değiştirme: iki küçük simgeli düğme, ekran okuyucuya "Yukarı/Aşağı taşı". */
export const ReorderButtons: React.FC<ReorderButtonsProps> = ({ isFirst, isLast, onUp, onDown, disabled }) => (
  <div className="adm-reorder">
    <Button type="button" variant="ghost" size="sm" aria-label="Yukarı taşı" disabled={disabled || isFirst} onClick={onUp}>
      <Icon name="chevronDown" size={16} style={{ transform: 'rotate(180deg)' }} />
    </Button>
    <Button type="button" variant="ghost" size="sm" aria-label="Aşağı taşı" disabled={disabled || isLast} onClick={onDown}>
      <Icon name="chevronDown" size={16} />
    </Button>
  </div>
);
