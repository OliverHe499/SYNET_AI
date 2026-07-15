// 单色线性 Agent 图标（COSMOQ 风格）——按 Agent 名匹配，颜色继承 currentColor
type IconKey = 'film' | 'code' | 'copy' | 'translate' | 'data' | 'chat';

const MATCH: { test: RegExp; key: IconKey }[] = [
  { test: /影视|电影|分镜|storyboard|film/i, key: 'film' },
  { test: /代码|程序|工程|code|dev/i, key: 'code' },
  { test: /文案|润色|写作|copy|编辑/i, key: 'copy' },
  { test: /翻译|translat/i, key: 'translate' },
  { test: /数据|分析|data/i, key: 'data' },
];

function keyFor(name?: string | null): IconKey {
  const n = name || '';
  for (const m of MATCH) if (m.test.test(n)) return m.key;
  return 'chat';
}

// Feather/Lucide 风格的线性路径（24x24，stroke = currentColor）
const PATHS: Record<IconKey, JSX.Element> = {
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
  code: (
    <>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </>
  ),
  copy: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  translate: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="2.5" y1="12" x2="21.5" y2="12" />
      <path d="M12 2.5a14.5 14.5 0 0 1 3.8 9.5 14.5 14.5 0 0 1-3.8 9.5 14.5 14.5 0 0 1-3.8-9.5A14.5 14.5 0 0 1 12 2.5Z" />
    </>
  ),
  data: (
    <>
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </>
  ),
  chat: (
    <>
      <path d="M21 11.5a8.38 8.38 0 0 1-9 8.5 9.4 9.4 0 0 1-4-1L3 20l1.3-3.9A8.5 8.5 0 0 1 12 3a8.38 8.38 0 0 1 9 8.5Z" />
    </>
  ),
};

export default function AgentIcon({
  agent,
  size = 18,
  strokeWidth = 1.7,
}: {
  agent: { name?: string } | null;
  size?: number;
  strokeWidth?: number;
}) {
  const key = keyFor(agent?.name);
  return (
    <svg
      className="agent-svg"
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
      {PATHS[key]}
    </svg>
  );
}
