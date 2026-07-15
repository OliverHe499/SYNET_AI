import { getArtifact, setArtifact } from './artifacts.js';

// 开场固定选项确定性地由后端渲染成 film-options 按钮，不依赖 LLM 是否听话。
function optionsBlock(o: unknown): string {
  return '```film-options\n' + JSON.stringify(o) + '\n```';
}

const TIME_OPTS = {
  question: '单段提示词时长上限？',
  dimension: '时长',
  options: [
    { key: 'A', label: '≤15 秒', recommended: true },
    { key: 'B', label: '≤30 秒' },
  ],
  exits: ['你来定'],
  allowDescribe: false,
};
const METHOD_OPTS = {
  question: '风格定调方式？',
  dimension: '定调方式',
  options: [
    { key: 'A', label: '整套预设选一套', recommended: true },
    { key: 'B', label: '逐项选择' },
  ],
  exits: ['你来定'],
  allowDescribe: false,
};

/**
 * 影视 Agent 开场闸门：确定性收集"单段时长上限 + 风格定调方式"。
 * - 返回 { content }：本轮直接回这条（带 film-options 按钮），不跑 LLM。
 * - 返回 null：开场已齐，交给 agent loop（LLM 做定调/确认/分镜）。
 */
export function filmSetupGate(sessionId: number, message: string): { content: string } | null {
  const setup = (getArtifact(sessionId, 'setup') as any) || {};
  const msg = String(message || '');
  const letYou = /你来定|你定|你决定|随便|都行|都可以/.test(msg);
  const hadTime = !!setup.time_cap;

  // 捕获原始剧本：第一条够长、非按钮点击的消息，**原文保存**，供流水线使用（绝不让 LLM 简化）
  if (!setup.script && msg.length > 30 && !/^【选择/.test(msg.trim())) {
    setup.script = message; // 原文，不截断
  }

  if (!setup.time_cap) {
    if (/(?:≤|<=|上限|不超过|时长[^\d]{0,6})\s*30|30\s*秒/.test(msg)) setup.time_cap = 30;
    else if (/(?:≤|<=|上限|不超过|时长[^\d]{0,6})\s*15|15\s*秒/.test(msg) || letYou) setup.time_cap = 15;
  }
  if (!setup.style_method) {
    if (/整套|预设/.test(msg)) setup.style_method = 'preset';
    else if (/逐项/.test(msg)) setup.style_method = 'item';
    else if (hadTime && letYou) setup.style_method = 'preset';
  }
  setArtifact(sessionId, 'setup', setup);

  if (!setup.time_cap) {
    return { content: '好的，剧本收到 🎬 我们先按流程来，先定**单段时长上限**——\n\n' + optionsBlock(TIME_OPTS) };
  }
  if (!setup.style_method) {
    return {
      content: `时长上限：**≤${setup.time_cap} 秒** ✅ 接着选**风格定调方式**——\n\n` + optionsBlock(METHOD_OPTS),
    };
  }
  return null; // 开场齐了 → 交给 LLM 编排（定调→确认→分镜）
}
