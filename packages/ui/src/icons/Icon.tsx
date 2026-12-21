import React from 'react';

/**
 * Tek çizgi kalınlığında, 24 birimlik ızgarada çizilmiş simge seti.
 * Emoji yerine kullanılır: her ekranda aynı ağırlıkta görünür ve metin rengini alır.
 */
const PATHS = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  chevronLeft: 'M15 5l-7 7 7 7',
  chevronRight: 'M9 5l7 7-7 7',
  chevronDown: 'M5 9l7 7 7-7',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8',
  alert: 'M12 3.5L2.8 19.5h18.4L12 3.5zM12 10v4.5M12 17.2v.1',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.8v.1',
  bell: 'M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15L6 16.5zM10 20.5a2.2 2.2 0 0 0 4 0',
  serviceBell: 'M3 18h18M5 18a7 7 0 0 1 14 0M12 8.5V6.5M10 6.5h4',
  utensils: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.2 1.2-3.5 3.6-3.5 7v3.5H17',
  receipt: 'M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4V3zM9 8h6M9 12h6M9 16h3',
  cart: 'M3 4h2.2l2.3 11h10.8L20.5 7.5H6.4M9.5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.2a6.5 6.5 0 0 1 3 5.8',
  user: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0',
  table: 'M3 9h18M5 9v11M19 9v11M7 9l1.5-4h7L17 9',
  chair: 'M7 3v18M7 12h10v9M7 12V3h8v9',
  flame: 'M12 21c3.9 0 6.5-2.6 6.5-6.3 0-4.4-3.6-6.4-4.8-10.7-2.3 1.6-3.4 3.9-3.2 6.6-1.2-.6-2-1.8-2.2-3.2C6.6 9.2 5.5 11.4 5.5 14.7 5.5 18.4 8.1 21 12 21z',
  cup: 'M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6V8zM17 9.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v1.5M12 3.5v1.5',
  droplet: 'M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z',
  card: 'M3 6.5h18v11H3zM3 10.5h18M6.5 14.5h4',
  cash: 'M2.5 6.5h19v11h-19zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM5.5 9.5v.01M18.5 14.5v.01',
  lock: 'M5.5 11h13v10h-13zM8 11V7.5a4 4 0 0 1 8 0V11',
  key: 'M8 15.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM11.2 11H21M18 11v3.5M15 11v2.5',
  store: 'M4 10v10h16V10M3 4h18l-1 6H4L3 4zM9.5 20v-5h5v5',
  refresh: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
  muted: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  volume: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  printer: 'M7 9V3.5h10V9M7 17.5H4.5V9h15v8.5H17M7 14h10v7H7z',
  chart: 'M4 20V4M4 20h16M8.5 16v-5M13 16V8M17.5 16v-3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.5 7.5 0 0 1-2.2 1.3l-.3 2h-4l-.3-2a7.5 7.5 0 0 1-2.2-1.3l-1.9.7-2-3.4 1.6-1.2a7.5 7.5 0 0 1 0-3L2.2 9.3l2-3.4 1.9.7a7.5 7.5 0 0 1 2.2-1.3l.3-2h4l.3 2a7.5 7.5 0 0 1 2.2 1.3l1.9-.7 2 3.4-1.6 1.2a7.5 7.5 0 0 1 0 3z',
  logout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  home: 'M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5',
  layout: 'M3.5 3.5h17v17h-17zM3.5 9.5h17M9.5 9.5v11',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM17.5 14H20M14 20h2',
  pen: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19 4 20zM13.5 7l3.5 3.5',
  trash: 'M4 7h16M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5',
  move: 'M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5',
  merge: 'M6 3v6a6 6 0 0 0 6 6h0a6 6 0 0 1 6 6M18 3v6a6 6 0 0 1-3 5.2',
  pulse: 'M3 12h4l2.5-6 5 12 2.5-6h4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z',
  database: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  palette: 'M12 21a9 9 0 1 1 9-9c0 2.2-1.6 3-3.2 3H15a1.8 1.8 0 0 0-1.3 3.1A1.7 1.7 0 0 1 12 21zM7.5 11.5v.01M10 7.5v.01M14.5 7.5v.01M17 11v.01',
  station: 'M4 20h16M6 20V10h12v10M9 10V6.5a3 3 0 0 1 6 0V10',
  tag: 'M3.5 12.5V4h8.5l8.5 8.5-8.5 8.5-8.5-8.5zM8 8.5v.01',
  wifiOff: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4.2-2.6M19 13a10 10 0 0 0-2.1-1.5M2 9.5a15 15 0 0 1 5-3M12 20.5v.01',
  calendar: 'M4 5.5h16V20H4zM4 10h16M8.5 3.5v4M15.5 3.5v4',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14',
  phone: 'M7 3.5h10V20.5H7zM11 17.5h2',
  napkin: 'M5 4h14v16H5zM5 9h14M12 9v11',
  spark: 'M12 4v4M12 16v4M4 12h4M16 12h4M6.5 6.5l2.5 2.5M15 15l2.5 2.5M6.5 17.5L9 15M15 9l2.5-2.5',
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps extends Omit<React.SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number | string;
  /** Verilirse ekran okuyucuya okunur; verilmezse simge süs sayılır. */
  label?: string;
  strokeWidth?: number;
}

export const Icon: React.FC<IconProps> = ({ name, size = 20, label, strokeWidth = 1.8, style, ...props }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    focusable="false"
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
    {...props}
  >
    <path d={PATHS[name]} />
  </svg>
);

export const ICON_NAMES = Object.keys(PATHS) as IconName[];
