import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
  children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  children,
  style,
  ...props
}) => {
  const baseStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '3px 9px',
    borderRadius: 'var(--ro-radius-full)',
    fontSize: 'var(--ro-font-size-xs)',
    fontWeight: 'var(--ro-font-weight-semibold)',
    lineHeight: 1.4,
    whiteSpace: 'nowrap',
    fontFamily: 'var(--ro-font-sans)',
  };

  const variantStyles: Record<'primary' | 'success' | 'warning' | 'danger' | 'neutral', React.CSSProperties> = {
    primary: {
      backgroundColor: 'var(--ro-color-primary-subtle)',
      color: 'var(--ro-color-primary)',
    },
    success: {
      backgroundColor: 'var(--ro-color-success-subtle)',
      color: 'var(--ro-color-success-text)',
    },
    warning: {
      backgroundColor: 'var(--ro-color-warning-subtle)',
      color: 'var(--ro-color-warning-text)',
    },
    danger: {
      backgroundColor: 'var(--ro-color-error-subtle)',
      color: 'var(--ro-color-error-text)',
    },
    neutral: {
      backgroundColor: 'var(--ro-color-surface-hover)',
      color: 'var(--ro-color-text-secondary)',
      boxShadow: 'inset 0 0 0 1px var(--ro-color-border-subtle)',
    },
  };

  return (
    <span style={{ ...baseStyle, ...variantStyles[variant], ...style }} {...props}>
      {children}
    </span>
  );
};
