// 通用线性图标（COSMOQ 简约风，stroke = currentColor）
export type LineIconName =
  | 'users' | 'bolt' | 'file' | 'gem' | 'folder' | 'moon' | 'bulb' | 'film' | 'globe'
  | 'sun' | 'monitor' | 'message' | 'play' | 'arrow-right' | 'refresh' | 'table'
  | 'spark' | 'scissors' | 'eye' | 'mask' | 'stop' | 'edit' | 'download' | 'expand' | 'history';

const PATHS: Record<LineIconName, JSX.Element> = {
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  bolt: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="14" y2="17" />
    </>
  ),
  gem: (
    <>
      <path d="M6 3h12l4 6-10 13L2 9Z" />
      <path d="M11 3 8 9l4 13 4-13-3-6" />
      <path d="M2 9h20" />
    </>
  ),
  folder: <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />,
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,
  bulb: (
    <>
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.8 1.2 1.5 1.4 2.5" />
    </>
  ),
  film: (
    <>
      <rect x="2.5" y="3.5" width="19" height="17" rx="2.5" />
      <line x1="7.5" y1="3.5" x2="7.5" y2="20.5" />
      <line x1="16.5" y1="3.5" x2="16.5" y2="20.5" />
      <line x1="2.5" y1="12" x2="21.5" y2="12" />
      <line x1="2.5" y1="7.75" x2="7.5" y2="7.75" />
      <line x1="2.5" y1="16.25" x2="7.5" y2="16.25" />
      <line x1="16.5" y1="7.75" x2="21.5" y2="7.75" />
      <line x1="16.5" y1="16.25" x2="21.5" y2="16.25" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="2.5" y1="12" x2="21.5" y2="12" />
      <path d="M12 2.5a14.5 14.5 0 0 1 3.8 9.5 14.5 14.5 0 0 1-3.8 9.5 14.5 14.5 0 0 1-3.8-9.5A14.5 14.5 0 0 1 12 2.5Z" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <line x1="12" y1="1.5" x2="12" y2="3.6" />
      <line x1="12" y1="20.4" x2="12" y2="22.5" />
      <line x1="4" y1="4" x2="5.5" y2="5.5" />
      <line x1="18.5" y1="18.5" x2="20" y2="20" />
      <line x1="1.5" y1="12" x2="3.6" y2="12" />
      <line x1="20.4" y1="12" x2="22.5" y2="12" />
      <line x1="4" y1="20" x2="5.5" y2="18.5" />
      <line x1="18.5" y1="5.5" x2="20" y2="4" />
    </>
  ),
  monitor: (
    <>
      <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
    </>
  ),
  message: <path d="M21 11.5a8.38 8.38 0 0 1-9 8.5 9.4 9.4 0 0 1-4-1L3 20l1.3-3.9A8.5 8.5 0 0 1 12 3a8.38 8.38 0 0 1 9 8.5Z" />,
  play: <polygon points="8 5 19 12 8 19 8 5" />,
  'arrow-right': (
    <>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.2-4.9L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.2 4.9L20 16" />
      <path d="M20 20v-4h-4" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="9" y1="10" x2="9" y2="20" />
      <line x1="15" y1="10" x2="15" y2="20" />
    </>
  ),
  spark: (
    <>
      <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8Z" />
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="7" r="3" />
      <circle cx="6" cy="17" r="3" />
      <path d="M8.6 8.6 20 20" />
      <path d="M8.6 15.4 20 4" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  mask: (
    <>
      <path d="M4 6c3-2 13-2 16 0v5c0 4.5-3.6 8-8 8s-8-3.5-8-8Z" />
      <path d="M8 11h3" />
      <path d="M13 11h3" />
      <path d="M9 15c1.8 1.2 4.2 1.2 6 0" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12" />
      <polyline points="7 10 12 15 17 10" />
      <path d="M5 21h14" />
    </>
  ),
  expand: (
    <>
      <polyline points="15 3 21 3 21 9" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <polyline points="3 4 3 9 8 9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

export default function LineIcon({
  name,
  size = 22,
  strokeWidth = 1.7,
}: {
  name: LineIconName;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <svg
      className="line-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
