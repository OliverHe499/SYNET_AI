import type { Skill } from './types.js';
import { lockAndStore, styleTableText } from './film-experts.js';

function clip(s: string, n = 2000): string {
  return s && s.length > n ? s.slice(0, n) + '\n…(略)' : s || '';
}
function extractJson<T = any>(text: string): T | null {
  if (!text) return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.search(/[[{]/);
  if (first < 0) return null;
  const last = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  try {
    return JSON.parse(t.slice(first, last + 1)) as T;
  } catch {
    return null;
  }
}

interface Preset {
  name: string;
  type_tone: string;
  rhythm: string;
  color: string;
  lighting: string;
  composition: string;
  camera: string;
  cut: string;
}

// 风格定调（子-LLM 专家）。preset 模式：给几套预设，每套**完整列出七要素**，确定性渲染 + 选项按钮。
export const styleDirection: Skill = {
  name: 'style_direction',
  kind: 'llm',
  description:
    '影视前期"导演风格定调"。给定剧本与风格词，产出《风格定调表》：类型与基调/叙事节奏/色调/光影/构图/统一运镜/切镜风格/画质。整片统一基准。当需要定调/选风格/给风格预设时调用。',
  parameters: {
    type: 'object',
    properties: {
      script: { type: 'string', description: '剧本正文或剧情梗概' },
      style_words: { type: 'string', description: '用户给的风格词/参考方向（可空）' },
      mood: { type: 'string', description: '逐人情绪目标或整体基调（可空）' },
      mode: {
        type: 'string',
        enum: ['preset', 'per-item', 'lock'],
        description: 'preset=给几套自洽预设供选；per-item=逐维度给选项；lock=据已选预设锁定完整《风格定调表》并请用户确认（确认闸门）',
      },
      adjustment: { type: 'string', description: 'lock 模式下用户的微调要求（可空）' },
    },
    required: ['script'],
  },
  async run(args, ctx) {
    // lock 模式：据所选预设锁定完整《风格定调表》，展示并请用户确认（铁律1：风格未经用户确认不开拍）
    if (args?.mode === 'lock') {
      const style = await lockAndStore(ctx, String(args?.script ?? ''), String(args?.style_words ?? ''), args?.adjustment || args?.mood);
      const table = styleTableText(style);
      const confirm =
        '```film-options\n' +
        JSON.stringify({
          question: '这套《风格定调表》就此锁定开拍？',
          dimension: '风格确认',
          options: [
            { key: 'A', label: '确认，开始出资产+分镜', recommended: true },
            { key: 'B', label: '我要微调' },
          ],
          exits: [],
          allowDescribe: true,
        }) +
        '\n```';
      const result = `已据你选定锁定整片《风格定调表》👇（整片统一基准，统领每镜运镜/切镜/色调光影）\n\n${table}\n\n确认后我先出资产参考图、再开拍。\n\n${confirm}`;
      return { result, summary: '风格定调表已锁定，待用户确认', final: true };
    }

    const doc = ctx.loadSkillDoc('style-direction');
    const userCtx =
      `【剧本】\n${clip(args?.script ?? '', 3500)}\n\n` +
      (args?.style_words ? `【风格词/参考】\n${args.style_words}\n\n` : '') +
      (args?.mood ? `【情绪目标/基调】\n${args.mood}\n\n` : '');

    if (args?.mode === 'preset') {
      const sys =
        clip(doc) +
        '\n\n你是导演风格定调专家。给 3 套各自自洽、彼此差异明显的【整套导演风格预设】。' +
        '只输出 JSON：{"presets":[{"name":"方案名(4-8字)","type_tone":"类型与基调","rhythm":"叙事节奏","color":"色调/调色","lighting":"光影","composition":"构图","camera":"统一运镜","cut":"切镜风格"}],"recommend":"A"}。' +
        '每个维度写一句具体、可执行的取值（不要空泛）。七个维度都必须有。';
      const out = await ctx.runLLM(
        [
          { role: 'system', content: sys },
          { role: 'user', content: userCtx + '产出 3 套预设 JSON。' },
        ],
        { temperature: 0.85 }
      );
      const j = extractJson<{ presets: Preset[]; recommend?: string }>(out);
      if (j && Array.isArray(j.presets) && j.presets.length) {
        const K = ['A', 'B', 'C', 'D', 'E'];
        const presets = j.presets.slice(0, 5);
        ctx.setArtifact('style_presets', { presets });
        const blocks = presets
          .map(
            (p, i) =>
              `### ${K[i]} · ${p.name || '方案' + K[i]}${K[i] === j.recommend ? '　⭐推荐' : ''}\n` +
              `- **类型与基调**：${p.type_tone || '—'}\n` +
              `- **叙事节奏**：${p.rhythm || '—'}\n` +
              `- **色调**：${p.color || '—'}\n` +
              `- **光影**：${p.lighting || '—'}\n` +
              `- **构图**：${p.composition || '—'}\n` +
              `- **统一运镜**：${p.camera || '—'}\n` +
              `- **切镜风格**：${p.cut || '—'}`
          )
          .join('\n\n');
        const opts = {
          question: '选哪一套风格？（点"你来定"用推荐套）',
          dimension: '风格预设',
          options: presets.map((p, i) => ({
            key: K[i],
            label: p.name || '方案' + K[i],
            recommended: K[i] === j.recommend,
            consequence: p.type_tone,
          })),
          exits: ['你来定'],
          allowDescribe: true,
        };
        const result =
          `为你定了 ${presets.length} 套导演风格预设，每套的七个要素如下 👇\n\n${blocks}\n\n选定后我据此锁定《风格定调表》并开拍。\n\n` +
          '```film-options\n' +
          JSON.stringify(opts) +
          '\n```';
        return { result, summary: `已出 ${presets.length} 套风格预设（含七要素）`, final: true };
      }
      // JSON 解析失败兜底：直接呈现文本
      ctx.setArtifact('style_lock', { text: out });
      return { result: out, summary: '已出风格预设', final: true };
    }

    // 单一/逐项：产出一张完整《风格定调表》，逐条列出七要素
    const sys =
      clip(doc) +
      '\n\n你是导演风格定调专家。产出**一套锁定的《风格定调表》**，必须逐条列出：' +
      '类型与基调 / 叙事节奏 / 色调 / 光影 / 构图 / 统一运镜 / 切镜风格 / 画质。每条"取值 + 一句理由"，具体可执行。';
    const out = await ctx.runLLM(
      [
        { role: 'system', content: sys },
        { role: 'user', content: userCtx + '产出锁定的《风格定调表》。' },
      ],
      { temperature: 0.7 }
    );
    ctx.setArtifact('style_lock', { text: out, mode: args?.mode ?? 'item' });
    return { result: out, summary: '已产出《风格定调表》（含七要素，待确认）' };
  },
};
