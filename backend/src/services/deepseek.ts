import OpenAI from 'openai';
import { config, hasRealModel } from '../config.js';
import type { TokenUsage } from './billing.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamChunk {
  type: 'reasoning' | 'content';
  text: string;
}

export interface StreamOptions {
  messages: ChatMessage[];
  thinking: boolean;
  effort: 'high' | 'max';
  temperature?: number;
  maxTokens?: number;
  model?: string;
}

export interface StreamHandlers {
  onChunk: (c: StreamChunk) => void;
  signal?: AbortSignal;
}

/** 粗略估算 token 数（mock 计费用）：约 4 字符/token，中文按字 1.5 计。 */
function estimateTokens(text: string): number {
  const cjk = (text.match(/[一-鿿]/g) || []).length;
  const rest = text.length - cjk;
  return Math.ceil(cjk * 1.5 + rest / 4);
}

/**
 * 兜底防漏算：真实模型若**没返回 usage**（个别代理/中断会丢最后的 usage 块），
 * 但确实产生了内容，就按输入/输出文本估算 token，避免该次调用被白嫖（计 0）。
 */
function ensureUsage(usage: TokenUsage, inputMsgs: { content?: string }[], outText: string): TokenUsage {
  if (usage.inputCachedTokens || usage.inputUncachedTokens || usage.outputTokens) return usage;
  if (!outText) return usage; // 无输入无输出（如确定性闸门空调用）→ 保持 0
  const inText = (inputMsgs || []).map((m) => m?.content || '').join('\n');
  return { inputCachedTokens: 0, inputUncachedTokens: estimateTokens(inText), outputTokens: estimateTokens(outText) };
}

/**
 * 统一的流式对话入口。
 * - 配置了 DEEPSEEK_API_KEY → 走真实模型（OpenAI 兼容接口，服务端代理）
 * - 否则 → mock 流式输出，保证本地无 Key 也能完整演示
 * 返回真实/估算的 token usage，供服务端计费。
 */
export async function streamChat(
  opts: StreamOptions,
  handlers: StreamHandlers
): Promise<TokenUsage> {
  return hasRealModel() ? realStream(opts, handlers) : mockStream(opts, handlers);
}

async function realStream(opts: StreamOptions, handlers: StreamHandlers): Promise<TokenUsage> {
  const client = new OpenAI({
    apiKey: config.deepseek.apiKey,
    baseURL: config.deepseek.baseUrl,
  });

  // 思考模式 / 强度按 DeepSeek 官方写法透传（OpenAI 兼容接口的扩展字段）
  const extra: Record<string, unknown> = {
    thinking: { type: opts.thinking ? 'enabled' : 'disabled' },
  };
  if (opts.thinking) extra.reasoning_effort = opts.effort;

  const stream = await client.chat.completions.create(
    {
      model: opts.model || config.deepseek.model,
      messages: opts.messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: opts.temperature ?? 1,
      max_tokens: opts.maxTokens,
      ...extra,
    } as any,
    { signal: handlers.signal }
  );

  const usage: TokenUsage = {
    inputCachedTokens: 0,
    inputUncachedTokens: 0,
    outputTokens: 0,
  };
  let outText = '';
  let contentText = '';
  let reasoningText = '';
  let finishReason = '';

  for await (const part of stream as any) {
    const choice = part.choices?.[0];
    const delta = choice?.delta as
      | { content?: string; text?: string; reasoning_content?: string; reasoning?: string }
      | undefined;
    finishReason = choice?.finish_reason || finishReason;
    const reasoningChunk = delta?.reasoning_content || delta?.reasoning || '';
    const contentChunk =
      delta?.content ||
      delta?.text ||
      choice?.message?.content ||
      part.output_text ||
      '';
    if (reasoningChunk) {
      reasoningText += reasoningChunk;
      outText += reasoningChunk;
      handlers.onChunk({ type: 'reasoning', text: reasoningChunk });
    }
    if (contentChunk) {
      contentText += contentChunk;
      outText += contentChunk;
      handlers.onChunk({ type: 'content', text: contentChunk });
    }
    if (part.usage) {
      const u = part.usage;
      const cached =
        u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
      const prompt = u.prompt_tokens ?? 0;
      usage.inputCachedTokens = cached;
      usage.inputUncachedTokens = Math.max(prompt - cached, 0);
      usage.outputTokens = u.completion_tokens ?? 0;
    }
  }
  if (!contentText.trim()) {
    if (reasoningText.trim() || finishReason === 'length') {
      const retryStream = await client.chat.completions.create(
        {
          model: opts.model || config.deepseek.model,
          messages: [
            ...opts.messages,
            {
              role: 'user',
              content: [
                finishReason === 'length'
                  ? '上一轮模型把输出额度耗尽在深度思考阶段，没有返回可展示正文。'
                  : '上一轮模型只返回了思考内容，没有返回可展示正文。',
                '现在请基于同一任务，立即输出最终正文。',
                '不要解释失败原因，不要输出思考过程，不要输出“已接收”。',
                '不要重新展开长篇分析，直接给出可展示结果。',
                '如果任务要求 JSON，就只输出合法 JSON；如果任务要求剧本，就只输出剧本正文。',
              ].join('\n'),
            },
          ],
          stream: true,
          stream_options: { include_usage: true },
          temperature: Math.min(opts.temperature ?? 0.25, 0.35),
          max_tokens: opts.maxTokens,
          thinking: { type: 'disabled' },
        } as any,
        { signal: handlers.signal }
      );
      for await (const part of retryStream as any) {
        const choice = part.choices?.[0];
        const delta = choice?.delta as
          | { content?: string; text?: string; reasoning_content?: string; reasoning?: string }
          | undefined;
        const contentChunk =
          delta?.content ||
          delta?.text ||
          choice?.message?.content ||
          part.output_text ||
          '';
        if (contentChunk) {
          contentText += contentChunk;
          outText += contentChunk;
          handlers.onChunk({ type: 'content', text: contentChunk });
        }
        if (part.usage) {
          const u = part.usage;
          const cached =
            u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
          const prompt = u.prompt_tokens ?? 0;
          usage.inputCachedTokens += cached;
          usage.inputUncachedTokens += Math.max(prompt - cached, 0);
          usage.outputTokens += u.completion_tokens ?? 0;
        }
      }
      if (contentText.trim()) return ensureUsage(usage, opts.messages, outText);
      throw new Error('模型本轮只返回了思考内容，没有返回可展示的剧本正文。系统已尝试正文补交但仍未成功，请重新生成或切换 DeepSeek Pro。');
    }
    throw new Error('模型没有返回任何可用内容，请检查模型服务或稍后重试。');
  }
  return ensureUsage(usage, opts.messages, outText);
}

async function mockStream(opts: StreamOptions, handlers: StreamHandlers): Promise<TokenUsage> {
  const lastUser = [...opts.messages].reverse().find((m) => m.role === 'user');
  const systemPrompt = opts.messages.find((m) => m.role === 'system')?.content;
  const userText = lastUser?.content ?? '';

  const reasoning = opts.thinking
    ? `（演示思考·effort=${opts.effort}）我先理解用户意图：「${userText.slice(0, 40)}」。` +
      `${systemPrompt ? '当前以指定 Agent 的角色作答。' : '使用默认对话模式。'}` +
      '然后组织一个清晰、有条理的回答。'
    : '';

  const reply =
    `【本地演示回复】当前后端未配置 DEEPSEEK_API_KEY，正使用 mock 流式输出。\n\n` +
    `你说：${userText || '(空)'}\n\n` +
    `配置真实 Key 后，这里会替换为 deepseek-v4-flash 的真实回答，并按真实 usage 计费。`;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  if (reasoning) {
    for (const ch of chunkText(reasoning)) {
      if (handlers.signal?.aborted) break;
      handlers.onChunk({ type: 'reasoning', text: ch });
      await sleep(12);
    }
  }
  for (const ch of chunkText(reply)) {
    if (handlers.signal?.aborted) break;
    handlers.onChunk({ type: 'content', text: ch });
    await sleep(16);
  }

  const promptText = opts.messages.map((m) => m.content).join('\n');
  return {
    inputCachedTokens: 0,
    inputUncachedTokens: estimateTokens(promptText),
    outputTokens: estimateTokens(reasoning + reply),
  };
}

function chunkText(text: string, size = 3): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

// ============ Agent 编排：工具调用支持 ============

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}
export interface ToolCall { id: string; name: string; args: string }

// 编排循环用的消息（支持 assistant.tool_calls 与 tool 角色）
export type LoopMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string;
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
    }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface ToolStreamResult {
  content: string;
  toolCalls: ToolCall[];
  usage: TokenUsage;
}

/** 流式编排器调用（可带 tools）：流式吐 content、累计 tool_calls，返回结果。无 Key 时退 mock（不产生工具调用）。 */
export async function streamWithTools(
  opts: {
    messages: LoopMessage[];
    tools?: ToolSpec[];
    model?: string;
    temperature?: number;
    maxTokens?: number;
  },
  handlers: StreamHandlers
): Promise<ToolStreamResult> {
  if (!hasRealModel()) {
    const u = await mockStream(
      {
        messages: opts.messages.filter((m) => m.role === 'system' || m.role === 'user') as ChatMessage[],
        thinking: false,
        effort: 'high',
      },
      handlers
    );
    return { content: '', toolCalls: [], usage: u };
  }

  const client = new OpenAI({ apiKey: config.deepseek.apiKey, baseURL: config.deepseek.baseUrl });
  const stream = await client.chat.completions.create(
    {
      model: opts.model || config.deepseek.model,
      messages: opts.messages as any,
      stream: true,
      stream_options: { include_usage: true },
      temperature: opts.temperature ?? 1,
      max_tokens: opts.maxTokens,
      ...(opts.tools && opts.tools.length ? { tools: opts.tools, tool_choice: 'auto' } : {}),
      thinking: { type: 'disabled' },
    } as any,
    { signal: handlers.signal }
  );

  const usage: TokenUsage = { inputCachedTokens: 0, inputUncachedTokens: 0, outputTokens: 0 };
  let content = '';
  const acc: Record<number, { id: string; name: string; args: string }> = {};

  for await (const part of stream as any) {
    const delta = part.choices?.[0]?.delta as any;
    if (delta?.content) {
      content += delta.content;
      handlers.onChunk({ type: 'content', text: delta.content });
    }
    if (Array.isArray(delta?.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const i = tc.index ?? 0;
        if (!acc[i]) acc[i] = { id: '', name: '', args: '' };
        if (tc.id) acc[i].id = tc.id;
        if (tc.function?.name) acc[i].name = tc.function.name;
        if (tc.function?.arguments) acc[i].args += tc.function.arguments;
      }
    }
    if (part.usage) {
      const u = part.usage;
      const cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
      const prompt = u.prompt_tokens ?? 0;
      usage.inputCachedTokens += cached;
      usage.inputUncachedTokens += Math.max(prompt - cached, 0);
      usage.outputTokens += u.completion_tokens ?? 0;
    }
  }
  const toolCalls = Object.values(acc).filter((t) => t.name);
  // 兜底：内容(含工具参数)非空但没拿到 usage → 估算，避免漏算
  const outText = content + toolCalls.map((t) => t.name + (t.args || '')).join('');
  return { content, toolCalls, usage: ensureUsage(usage, opts.messages, outText) };
}

/** 非流式单次调用（子技能用）：返回完整 content + usage。无 Key 时退 mock 文本。 */
export async function completeLLM(
  opts: { messages: ChatMessage[]; temperature?: number; maxTokens?: number; model?: string },
  signal?: AbortSignal
): Promise<{ content: string; usage: TokenUsage }> {
  if (!hasRealModel()) {
    let content = '';
    const u = await mockStream(
      { messages: opts.messages, thinking: false, effort: 'high' },
      { onChunk: (c) => { if (c.type === 'content') content += c.text; }, signal }
    );
    return { content, usage: u };
  }
  const client = new OpenAI({ apiKey: config.deepseek.apiKey, baseURL: config.deepseek.baseUrl });
  const resp = await client.chat.completions.create(
    {
      model: opts.model || config.deepseek.model,
      messages: opts.messages as any,
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxTokens,
      thinking: { type: 'disabled' },
    } as any,
    { signal }
  );
  const choice = (resp as any).choices?.[0];
  const u = (resp as any).usage ?? {};
  const cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  const prompt = u.prompt_tokens ?? 0;
  const content = choice?.message?.content ?? '';
  const usage: TokenUsage = {
    inputCachedTokens: cached,
    inputUncachedTokens: Math.max(prompt - cached, 0),
    outputTokens: u.completion_tokens ?? 0,
  };
  // 兜底：拿到内容却没拿到 usage（个别代理会缺）→ 估算，避免该次子调用漏算
  return { content, usage: ensureUsage(usage, opts.messages, content) };
}
