import { Router } from 'express';
import { db, getSetting, getEnabledModels } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { streamChat, type ChatMessage, type LoopMessage } from '../services/deepseek.js';
import { runAgent } from '../services/agent-loop.js';
import { filmSetupGate } from '../services/film-setup.js';
import { knownSkillNames } from '../skills/registry.js';
import { computeBilling, type TokenUsage } from '../services/billing.js';

export const chatRouter = Router();

const HISTORY_LIMIT = 20; // 携带最近 N 轮历史

chatRouter.post('/', requireAuth, async (req, res) => {
  const uid = req.user!.id;
  const { sessionId, message, agentId, attachmentIds, thinking, effort, temperature, maxTokens, model } =
    req.body ?? {};

  const session = db
    .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, uid) as any;
  if (!session) return res.status(404).json({ error: '会话不存在' });

  if (!message || !message.toString().trim())
    return res.status(400).json({ error: '消息内容不能为空' });

  // 余额检查（PRD 4.6：积分不足限制发送）
  const user = db.prepare('SELECT credits FROM users WHERE id = ?').get(uid) as { credits: number };
  if (user.credits <= 0)
    return res.status(402).json({ error: '积分余额不足，请充值或联系管理员分配积分' });

  // 选中的 Agent：源提示词只从服务端 DB 读取，绝不信任前端传入
  const effectiveAgentId = agentId ?? session.agent_id ?? null;
  let systemPrompt = '';
  let agentEffort: string | null = null;
  let orchestratorPrompt = '';
  let skillNames: string[] = [];
  if (effectiveAgentId != null) {
    const agent = db
      .prepare(
        'SELECT system_prompt, reasoning_effort, enabled, skills, orchestrator_prompt FROM agents WHERE id = ?'
      )
      .get(effectiveAgentId) as any;
    if (agent && agent.enabled) {
      systemPrompt = agent.system_prompt;
      agentEffort = agent.reasoning_effort;
      orchestratorPrompt = agent.orchestrator_prompt || '';
      try {
        const arr = JSON.parse(agent.skills || '[]');
        if (Array.isArray(arr)) skillNames = arr.filter((x: unknown) => typeof x === 'string');
      } catch {
        /* ignore */
      }
    }
  }

  // 附件上下文（服务端读取已解析文本）
  let attachmentContext = '';
  const attachmentsMeta: { id: number; name: string }[] = [];
  if (Array.isArray(attachmentIds) && attachmentIds.length) {
    const rows = db
      .prepare(
        `SELECT id, original_name, extracted_text FROM uploads WHERE user_id = ? AND id IN (${attachmentIds
          .map(() => '?')
          .join(',')})`
      )
      .all(uid, ...attachmentIds) as any[];
    for (const r of rows) {
      attachmentsMeta.push({ id: r.id, name: r.original_name });
      if (r.extracted_text)
        attachmentContext += `\n\n[附件: ${r.original_name}]\n${r.extracted_text}`;
    }
  }

  // 组装发送给模型的消息
  const history = db
    .prepare(
      'SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?'
    )
    .all(sessionId, HISTORY_LIMIT)
    .reverse() as { role: 'user' | 'assistant'; content: string }[];

  const userContent = attachmentContext
    ? `${message}\n\n以下是用户上传的参考资料：${attachmentContext}`
    : message;

  const llmMessages: ChatMessage[] = [];
  if (systemPrompt) llmMessages.push({ role: 'system', content: systemPrompt });
  for (const h of history) llmMessages.push({ role: h.role, content: h.content });
  llmMessages.push({ role: 'user', content: userContent });

  // 编排路径：配了 orchestrator_prompt + 已注册技能 → 走 agent loop；否则走旧单次调用
  const known = new Set(knownSkillNames());
  const activeSkills = skillNames.filter((n) => known.has(n));
  const useAgentLoop = orchestratorPrompt.trim() !== '' && activeSkills.length > 0;
  const loopMessages: LoopMessage[] = [];
  if (useAgentLoop) {
    loopMessages.push({ role: 'system', content: orchestratorPrompt });
    for (const h of history) loopMessages.push({ role: h.role, content: h.content });
    loopMessages.push({ role: 'user', content: userContent });
  }

  // 保存用户消息
  const userInsert = db
    .prepare(
      'INSERT INTO messages (session_id, role, content, agent_id, attachments) VALUES (?, ?, ?, ?, ?)'
    )
    .run(sessionId, 'user', message, effectiveAgentId, JSON.stringify(attachmentsMeta));
  const userMessageId = Number(userInsert.lastInsertRowid);

  // 思考开关与强度：默认取平台设置，可被请求覆盖
  const thinkingEnabled =
    typeof thinking === 'boolean' ? thinking : getSetting('thinking_default') === 'enabled';
  const effectiveEffort = (effort || agentEffort || getSetting('effort_default') || 'high') as
    | 'high'
    | 'max';

  // 解析所用模型：仅允许已启用模型，否则回退默认
  const enabledModels = getEnabledModels();
  const modelId =
    (model && enabledModels.some((m) => m.id === model) && model) ||
    getSetting('default_model') ||
    enabledModels[0]?.id ||
    'deepseek-v4-flash';

  // ---- SSE ----
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  const ac = new AbortController();
  // 仅在客户端真正断开（响应尚未结束）时中止生成。
  // 注意：不能监听 req 的 'close'——POST body 被读完后它会立即触发，导致误中止。
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  let content = '';
  let reasoning = '';
  // 用量累加器：runAgent 直接写进它，失败也能拿到已消耗的部分用于计费
  const usage: TokenUsage = { inputCachedTokens: 0, inputUncachedTokens: 0, outputTokens: 0 };
  let failed = false;
  let errMsg: string | null = null;

  try {
    // 影视 Agent 开场闸门：确定性渲染"时长/定调方式"按钮，不依赖 LLM（0 token）
    const gate =
      useAgentLoop && activeSkills.includes('storyboard_pipeline')
        ? filmSetupGate(sessionId, message)
        : null;
    if (gate) {
      content = gate.content;
      send({ type: 'content', text: content });
    } else if (useAgentLoop) {
      const r = await runAgent({
        messages: loopMessages,
        skillNames: activeSkills,
        sessionId,
        model: modelId,
        signal: ac.signal,
        send,
        usage,
      });
      content = r.content;
    } else {
      const u = await streamChat(
        {
          messages: llmMessages,
          thinking: thinkingEnabled,
          effort: effectiveEffort,
          temperature,
          maxTokens,
          model: modelId,
        },
        {
          signal: ac.signal,
          onChunk: (c) => {
            if (c.type === 'reasoning') reasoning += c.text;
            else content += c.text;
            send(c);
          },
        }
      );
      usage.inputCachedTokens = u.inputCachedTokens;
      usage.inputUncachedTokens = u.inputUncachedTokens;
      usage.outputTokens = u.outputTokens;
    }
  } catch (e: any) {
    failed = true;
    errMsg = e?.message || '生成失败';
  }

  // ---- 计费 + 入库：成功/失败都记录已消耗的 token（失败的也记一条）----
  const billing = computeBilling(usage, modelId);
  const saveContent = failed ? `${content}${content ? '\n\n' : ''}⚠ 本次生成中断：${errMsg}` : content;
  let assistantId = 0;
  try {
    db.prepare('BEGIN').run();
    const info = db
      .prepare(
        'INSERT INTO messages (session_id, role, content, reasoning, agent_id, credits_cost, model) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(sessionId, 'assistant', saveContent, reasoning || null, effectiveAgentId, billing.credits, modelId);
    assistantId = Number(info.lastInsertRowid);
    db.prepare(
      'INSERT INTO usage_records (user_id, session_id, message_id, input_cached_tokens, input_uncached_tokens, output_tokens, cost_yuan, credits, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uid,
      sessionId,
      assistantId,
      usage.inputCachedTokens,
      usage.inputUncachedTokens,
      usage.outputTokens,
      billing.costYuan,
      billing.credits,
      modelId
    );
    if (billing.credits > 0)
      db.prepare('UPDATE users SET credits = credits - ? WHERE id = ?').run(billing.credits, uid);
    db.prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?").run(sessionId);
    db.prepare('COMMIT').run();
  } catch (e) {
    try {
      db.prepare('ROLLBACK').run();
    } catch {
      /* ignore */
    }
  }

  const balance = (db.prepare('SELECT credits FROM users WHERE id = ?').get(uid) as any).credits;
  const payload = {
    messageId: assistantId,
    userMessageId,
    usage,
    cost: { yuan: billing.costYuan, credits: billing.credits },
    balance,
  };
  send(failed ? { type: 'error', error: errMsg, ...payload } : { type: 'done', ...payload });
  res.end();
});
