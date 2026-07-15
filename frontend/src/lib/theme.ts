// 主题（亮/暗，支持跟随系统）+ 每个 Agent 的主题色
export type ThemeMode = 'light' | 'dark' | 'auto';
// v2：随 COSMOQ 改版把默认切到深色——旧用户的历史浅色偏好不再沿用，可在顶栏手动切回
const KEY = 'agentweb_theme_v2';

export function getThemeMode(): ThemeMode {
  return (localStorage.getItem(KEY) as ThemeMode) || 'dark';
}

function resolve(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'auto') return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return mode;
}

export function applyTheme(mode: ThemeMode) {
  document.documentElement.setAttribute('data-theme', resolve(mode));
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem(KEY, mode);
  applyTheme(mode);
}

export function initTheme() {
  applyTheme(getThemeMode());
  // 跟随系统时，系统切换则实时更新
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getThemeMode() === 'auto') applyTheme('auto');
  });
}

// ---- 每个 Agent 的主题色 ----
const NAMED: { test: RegExp; accent: string }[] = [
  { test: /影视|电影|分镜|storyboard|film/i, accent: '#7da4ff' }, // 蓝紫 periwinkle（统一主色）
  { test: /代码|程序|工程|code|dev/i, accent: '#16a34a' },        // 终端绿
  { test: /文案|润色|写作|copy|编辑/i, accent: '#e26d5c' },        // 暖珊瑚
  { test: /翻译|translat/i, accent: '#0ea5e9' },                  // 天蓝
  { test: /数据|分析|data/i, accent: '#a855f7' },                 // 紫
];

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

/** 返回某 Agent 的主色（无 Agent 或默认对话 → 品牌靛蓝） */
export function agentAccent(agent: { id?: number | null; name?: string } | null): string {
  if (!agent || agent.id == null) return '#6366f1';
  const name = agent.name || '';
  for (const n of NAMED) if (n.test.test(name)) return n.accent;
  return `hsl(${hashHue(name)} 62% 55%)`;
}
