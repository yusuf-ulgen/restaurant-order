import React from 'react';
import { Icon, type IconName } from '@restaurant-order/ui';

export type AlertTone = 'danger' | 'warning' | 'success' | 'info';

const ICONS: Record<AlertTone, IconName> = { danger: 'alert', warning: 'alert', success: 'check', info: 'info' };

export interface AlertProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
}

/** Simgeli uyarı satırı. Rol ve odak davranışı çağıran tarafından verilir. */
export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(({ tone, title, children, className, ...props }, ref) => (
  <div ref={ref} className={`cw-alert ${className ?? ''}`} data-tone={tone} {...props}>
    <Icon name={ICONS[tone]} size={18} />
    <div className="cw-alert__body">
      {title && <div className="cw-alert__title">{title}</div>}
      {children}
    </div>
  </div>
));
Alert.displayName = 'Alert';
