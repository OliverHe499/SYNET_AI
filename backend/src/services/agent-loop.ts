import { streamWithTools, completeLLM, type LoopMessage, type ChatMessage } from './deepseek.js';
import type { TokenUsage } from './billing.js';
import { getSkill, toolSpecsFor } from '../skills/registry.js';
import { loadSkillDoc, loadReference } from '../skills/refs.js';
import { getArtifact, setArtifact, artifactKinds } from './artifacts.js';
import type { SkillContext, ArtifactKind } from '../skills/types.js';

const DEFAULT_MAX_STEPS = 12;

const ARTIFACT_LABEL: Record<string, string> = {
  style_lock: '风格定调表',
  asset_list: '资产清单',
  character_bible: '人物圣经',
  continuity: '连续性账本',
  shot_table: '分镜表',
};

export interface RunAgentOpts {
  messages: LoopMessage[]; // system(编排器) + history + user
  skillNames: string[];
  sessionId: number;
  model: string;
  maxSteps?: number;
  signal?: AbortSignal;
  send: (data: unknown) => void; // SSE：转发 content/reasoning/tool_call 给前端
  usage?: TokenUsage; // 用量累加器（外部传入，失败时也能拿到已消耗的部分用于计费）
}

/**
 * Agent 编排循环：调模型 → 若有 tool_calls 则执行技能并回灌 → 循环，直至产出最终文本或达上限。
 * 流式把 content 发给前端；多次 LLM 调用的 usage 累加返回，由上层统一计费。
 */
export async function runAgent(
  opts: RunAgentOpts
): Promise<{ content: string; usage: TokenUsage }> {
  const tools = toolSpecsFor(opts.skillNames);
  const maxSteps = opts.maxSteps ?? DEFAULT_MAX_STEPS;
  const messages: LoopMessage[] = [...opts.messages];

  const total: TokenUsage = opts.usage ?? { inputCachedTokens: 0, inputUncachedTokens: 0, outputTokens: 0 };
  const addUsage = (u: TokenUsage) => {
    total.inputCachedTokens += u.inputCachedTokens;
    total.inputUncachedTokens += u.inputUncachedTokens;
    total.outputTokens += u.outputTokens;
  };

  // 技能上下文：子-LLM 调用累加用量；参考懒加载；工件读写；进度上报
  const ctx: SkillContext = {
    sessionId: opts.sessionId,
    model: opts.model,
    signal: opts.signal,
    loadSkillDoc,
    loadReference,
    getArtifact: (kind) => getArtifact(opts.sessionId, kind),
    setArtifact: (kind, data) => {
      setArtifact(opts.sessionId, kind, data);
      opts.send({ type: 'artifact_update', kind });
    },
    progress: (ev) => opts.send(ev),
    async runLLM(msgs: ChatMessage[], o) {
      const r = await completeLLM(
        { messages: msgs, model: opts.model, temperature: o?.temperature, maxTokens: o?.maxTokens },
        opts.signal
      );
      addUsage(r.usage);
      return r.content;
    },
  };

  // 给编排器注入"当前工件进度"，让它知道哪步已完成
  const kinds = artifactKinds(opts.sessionId).filter((k) => k !== 'setup' && k !== 'style_presets');
  if (kinds.length) {
    const note = '【当前已完成工件】' + kinds.map((k) => ARTIFACT_LABEL[k] || k).join('、') + '。据此决定下一步，不要重复已完成的环节。';
    messages.splice(1, 0, { role: 'system', content: note });
  }

  let finalContent = '';

  for (let step = 0; step < maxSteps; step++) {
    if (opts.signal?.aborted) break;

    const r = await streamWithTools(
      { messages, tools, model: opts.model },
      { onChunk: (c) => opts.send(c), signal: opts.signal }
    );
    addUsage(r.usage);
    finalContent += r.content;

    if (!r.toolCalls.length) break; // 没有工具调用 → 本轮终稿

    // 回灌 assistant.tool_calls
    messages.push({
      role: 'assistant',
      content: r.content,
      tool_calls: r.toolCalls.map((tc) => ({
        id: tc.id || tc.name,
        type: 'function',
        function: { name: tc.name, arguments: tc.args || '{}' },
      })),
    });

    let finalReached = false;
    for (const tc of r.toolCalls) {
      const skill = getSkill(tc.name);
      opts.send({ type: 'tool_call', name: tc.name, phase: 'start' });
      let resultText = '';
      try {
        if (!skill) throw new Error(`未注册技能：${tc.name}`);
        let args: any = {};
        try {
          args = tc.args ? JSON.parse(tc.args) : {};
        } catch {
          args = {};
        }
        const out = await skill.run(args, ctx);
        resultText = out.result;
        opts.send({ type: 'tool_call', name: tc.name, phase: 'done', summary: out.summary });
        if (out.final) {
          // 终稿：直接呈现，不再回灌编排器二次生成（省 token、保持原样）
          opts.send({ type: 'content', text: (finalContent ? '\n\n' : '') + out.result });
          finalContent += (finalContent ? '\n\n' : '') + out.result;
          finalReached = true;
        }
      } catch (e: any) {
        resultText = `技能执行失败：${e?.message || e}`;
        opts.send({ type: 'tool_call', name: tc.name, phase: 'error', summary: resultText });
      }
      messages.push({ role: 'tool', tool_call_id: tc.id || tc.name, content: resultText });
    }
    if (finalReached) break; // 已出终稿，结束本轮，省掉一次编排器收口调用

    if (step === maxSteps - 1) {
      // 达上限：再要一次收口的纯文本回答（不再给工具）
      const fin = await streamWithTools(
        { messages, model: opts.model },
        { onChunk: (c) => opts.send(c), signal: opts.signal }
      );
      addUsage(fin.usage);
      finalContent += fin.content;
    }
  }

  return { content: finalContent, usage: total };
}
