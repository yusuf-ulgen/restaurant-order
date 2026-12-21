import React from 'react';
import type { StatusTone } from '../../utils/orderStatus';

export interface StatusLabelProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone: StatusTone;
  children: React.ReactNode;
}

/** Sipariş ve talep durumları için küçük etiket; renk yalnızca durumu anlatır. */
export const StatusLabel: React.FC<StatusLabelProps> = ({ tone, children, className, ...props }) => (
  <span className={`cw-status ${className ?? ''}`} data-tone={tone} {...props}>
    {children}
  </span>
);
