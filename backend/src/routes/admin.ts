import { Router } from 'express';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { db, getAllSettings, setSetting, getAllModels, getModel } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { config, DATA_DIR } from '../config.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

function audit(adminId: number, action: string, detail: unknown) {
  db.prepare('INSERT INTO audit_logs (admin_id, action, detail) VALUES (?, ?, ?)').run(
    adminId,
    action,
    JSON.stringify(detail)
  );
}

// ---- Agent 管理（含源配置；仅管理员可见）----
adminRouter.get('/agents', (_req, res) => {
  const rows = db.prepare('SELECT * FROM agents ORDER BY id ASC').all();
  res.json({ agents: rows });
});

adminRouter.post('/agents', (req, res) => {
  const { name, description, icon, system_prompt, reasoning_effort, enabled } = req.body ?? {};
  if (!name) return res.status(400).json({ error: 'Agent 名称必填' });
  const info = db
    .prepare(
      'INSERT INTO agents (name, description, icon, system_prompt, reasoning_effort, enabled) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      name,
      description ?? '',
      icon ?? '🤖',
      system_prompt ?? '',
      reasoning_effort === 'max' ? 'max' : 'high',
      enabled === false ? 0 : 1
    );
  audit(req.user!.id, 'agent.create', { id: Number(info.lastInsertRowid), name });
  res.json({ agent: db.prepare('SELECT * FROM agents WHERE id = ?').get(info.lastInsertRowid) });
});

adminRouter.patch('/agents/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM agents WHERE id = ?').get(req.params.id) as any;
  if (!cur) return res.status(404).json({ error: 'Agent 不存在' });
  const b = req.body ?? {};
  db.prepare(
    "UPDATE agents SET name=?, description=?, icon=?, system_prompt=?, reasoning_effort=?, enabled=?, updated_at=datetime('now') WHERE id=?"
  ).run(
    b.name ?? cur.name,
    b.description ?? cur.description,
    b.icon ?? cur.icon,
    b.system_prompt ?? cur.system_prompt,
    b.reasoning_effort === 'max' ? 'max' : b.reasoning_effort === 'high' ? 'high' : cur.reasoning_effort,
    b.enabled === undefined ? cur.enabled : b.enabled ? 1 : 0,
    cur.id
  );
  audit(req.user!.id, 'agent.update', { id: cur.id });
  res.json({ agent: db.prepare('SELECT * FROM agents WHERE id = ?').get(cur.id) });
});

adminRouter.delete('/agents/:id', (req, res) => {
  const r = db.prepare('DELETE FROM agents WHERE id = ?').run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Agent 不存在' });
  audit(req.user!.id, 'agent.delete', { id: req.params.id });
  res.json({ ok: true });
});

// ---- 用户管理 ----
adminRouter.get('/users', (req, res) => {
  const q = (req.query.q ?? '').toString().trim();
  const page = Math.max(1, parseInt(String(req.query.page)) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(String(req.query.pageSize)) || 10));
  const where = q ? 'WHERE email LIKE ?' : '';
  const likeArgs = q ? [`%${q}%`] : [];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM users ${where}`).get(...likeArgs) as any).c;
  const users = db
    .prepare(
      `SELECT id, email, role, status, credits, created_at FROM users ${where} ORDER BY id ASC LIMIT ? OFFSET ?`
    )
    .all(...likeArgs, pageSize, (page - 1) * pageSize);
  res.json({ users, total, page, pageSize });
});

adminRouter.patch('/users/:id/status', (req, res) => {
  const status = req.body?.status === 'disabled' ? 'disabled' : 'active';
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, req.params.id);
  audit(req.user!.id, 'user.status', { id: req.params.id, status });
  res.json({ ok: true });
});

// 分配 / 调整用户积分（充值通道接入前的主要发放方式，PRD 7.5）
adminRouter.post('/users/:id/credits', (req, res) => {
  const delta = Number(req.body?.delta);
  if (!Number.isFinite(delta)) return res.status(400).json({ error: '请输入有效的积分调整值' });
  const u = db.prepare('SELECT id, credits FROM users WHERE id = ?').get(req.params.id) as any;
  if (!u) return res.status(404).json({ error: '用户不存在' });
  db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(delta, u.id);
  db.prepare(
    "INSERT INTO recharge_records (user_id, amount_yuan, credits, status, source) VALUES (?, 0, ?, 'paid', 'admin_grant')"
  ).run(u.id, delta);
  audit(req.user!.id, 'user.credits', { id: u.id, delta });
  const credits = (db.prepare('SELECT credits FROM users WHERE id = ?').get(u.id) as any).credits;
  res.json({ credits });
});

adminRouter.get('/users/:id/usage', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM usage_records WHERE user_id = ? ORDER BY id DESC LIMIT 200')
    .all(req.params.id);
  res.json({ usage: rows });
});

// ---- 模型管理（可选模型 + 各自单价）----
adminRouter.get('/models', (_req, res) => {
  res.json({ models: getAllModels() });
});

adminRouter.patch('/models/:id', (req, res) => {
  const cur = getModel(req.params.id);
  if (!cur) return res.status(404).json({ error: '模型不存在' });
  const b = req.body ?? {};
  const num = (v: any, d: number) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? d : Number(v));
  db.prepare(
    'UPDATE models SET name=?, price_input_cached=?, price_input_uncached=?, price_output=?, enabled=?, sort=? WHERE id=?'
  ).run(
    b.name ?? cur.name,
    num(b.price_input_cached, cur.price_input_cached),
    num(b.price_input_uncached, cur.price_input_uncached),
    num(b.price_output, cur.price_output),
    b.enabled === undefined ? cur.enabled : b.enabled ? 1 : 0,
    num(b.sort, cur.sort),
    cur.id
  );
  audit(req.user!.id, 'model.update', { id: cur.id });
  res.json({ model: getModel(cur.id) });
});

// ---- 平台设置（换算、默认模型、默认参数）----
adminRouter.get('/settings', (_req, res) => {
  res.json({ settings: getAllSettings() });
});

adminRouter.put('/settings', (req, res) => {
  const allowed = new Set([
    'price_input_cached',
    'price_input_uncached',
    'price_output',
    'credits_per_yuan',
    'credit_precision',
    'initial_credits',
    'default_model',
    'allow_model_switch',
    'thinking_default',
    'effort_default',
  ]);
  const incoming = req.body?.settings ?? {};
  for (const [k, v] of Object.entries(incoming)) {
    if (allowed.has(k)) setSetting(k, String(v));
  }
  audit(req.user!.id, 'settings.update', incoming);
  res.json({ settings: getAllSettings() });
});

// 整体用量监控（含按模型分类）
adminRouter.get('/overview', (_req, res) => {
  const stat = db
    .prepare(
      'SELECT COUNT(*) AS requests, COALESCE(SUM(credits),0) AS credits, COALESCE(SUM(cost_yuan),0) AS yuan, COALESCE(SUM(input_cached_tokens+input_uncached_tokens),0) AS inTok, COALESCE(SUM(output_tokens),0) AS outTok FROM usage_records'
    )
    .get();
  // 按模型分类消耗（左连接模型表以补全显示名 + 列出未使用的模型为 0）
  const byModel = db
    .prepare(
      `SELECT m.id AS model, m.name AS name,
              COALESCE(COUNT(u.id),0) AS requests,
              COALESCE(SUM(u.credits),0) AS credits,
              COALESCE(SUM(u.cost_yuan),0) AS yuan,
              COALESCE(SUM(u.input_cached_tokens+u.input_uncached_tokens),0) AS inTok,
              COALESCE(SUM(u.output_tokens),0) AS outTok
       FROM models m
       LEFT JOIN usage_records u ON u.model = m.id
       GROUP BY m.id ORDER BY m.sort ASC, m.id ASC`
    )
    .all();
  const users = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c;
  const agents = (db.prepare('SELECT COUNT(*) AS c FROM agents').get() as any).c;
  res.json({ overview: { ...stat, users, agents, byModel } });
});

// 平台 API 配置可见性（仅暴露是否已配置 Key，绝不返回 Key 本身）+ 全部模型
adminRouter.get('/platform', (_req, res) => {
  res.json({
    model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash',
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    apiKeyConfigured: Boolean(process.env.DEEPSEEK_API_KEY),
    models: getAllModels().map((m) => ({
      id: m.id,
      name: m.name,
      enabled: !!m.enabled,
      priceInputCached: m.price_input_cached,
      priceInputUncached: m.price_input_uncached,
      priceOutput: m.price_output,
    })),
  });
});

// 查询平台 DeepSeek 账户余额（实时调用官方 /user/balance）
adminRouter.get('/platform/balance', async (req, res) => {
  if (!config.deepseek.apiKey)
    return res.status(400).json({ error: '平台未配置 API Key，无法查询余额' });
  try {
    const r = await fetch(`${config.deepseek.baseUrl}/user/balance`, {
      headers: { Authorization: `Bearer ${config.deepseek.apiKey}`, Accept: 'application/json' },
    });
    const data: any = await r.json().catch(() => ({}));
    if (!r.ok)
      return res
        .status(r.status)
        .json({ error: data?.error?.message || `查询失败 (${r.status})` });
    audit(req.user!.id, 'platform.balance.query', { isAvailable: data?.is_available });
    res.json({
      isAvailable: data?.is_available ?? null,
      balances: data?.balance_infos ?? [],
    });
  } catch (e: any) {
    res.status(502).json({ error: '无法连接 DeepSeek 服务：' + (e?.message || e) });
  }
});

// ---- 系统状态（轻量监控）----
adminRouter.get('/system', (_req, res) => {
  const mem = process.memoryUsage();
  let disk: { freeGB: number; totalGB: number } | null = null;
  try {
    const s: any = (fs as any).statfsSync(DATA_DIR);
    disk = {
      freeGB: +((s.bavail * s.bsize) / 1e9).toFixed(2),
      totalGB: +((s.blocks * s.bsize) / 1e9).toFixed(2),
    };
  } catch { /* statfs 不可用则忽略 */ }

  const today = db
    .prepare(
      "SELECT COUNT(*) AS requests, COALESCE(SUM(credits),0) AS credits, COALESCE(SUM(output_tokens),0) AS outTok FROM usage_records WHERE created_at >= date('now','start of day')"
    )
    .get();

  let errors: string[] = [];
  try {
    const log = fs.readFileSync(path.join(DATA_DIR, 'error.log'), 'utf-8');
    errors = log.trim().split('\n').filter(Boolean).slice(-25).reverse();
  } catch { /* 没有错误日志 */ }

  res.json({
    uptimeSec: Math.round(process.uptime()),
    node: process.version,
    realModel: Boolean(config.deepseek.apiKey),
    mem: { rssMB: +(mem.rss / 1048576).toFixed(1), heapUsedMB: +(mem.heapUsed / 1048576).toFixed(1) },
    osMem: { freeMB: Math.round(os.freemem() / 1048576), totalMB: Math.round(os.totalmem() / 1048576) },
    loadavg: os.loadavg().map((n) => +n.toFixed(2)),
    cpus: os.cpus().length,
    disk,
    today,
    errors,
  });
});

// ---- 意见反馈 / 工单 ----
adminRouter.get('/tickets', (req, res) => {
  const status = (req.query.status ?? '').toString();
  const where = status === 'open' || status === 'replied' || status === 'closed' ? 'WHERE t.status = ?' : '';
  const args = where ? [status] : [];
  const tickets = db
    .prepare(
      `SELECT t.id, t.content, t.status, t.reply, t.created_at, t.replied_at, u.email
       FROM tickets t JOIN users u ON u.id = t.user_id
       ${where}
       ORDER BY (t.status = 'open') DESC, t.id DESC LIMIT 300`
    )
    .all(...args);
  const open = (db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE status = 'open'").get() as any).c;
  res.json({ tickets, openCount: open });
});

adminRouter.post('/tickets/:id/reply', (req, res) => {
  const reply = (req.body?.reply ?? '').toString().trim();
  if (!reply) return res.status(400).json({ error: '回复内容不能为空' });
  const t = db.prepare('SELECT id FROM tickets WHERE id = ?').get(req.params.id);
  if (!t) return res.status(404).json({ error: '工单不存在' });
  db.prepare("UPDATE tickets SET reply = ?, status = 'replied', replied_at = datetime('now') WHERE id = ?")
    .run(reply, req.params.id);
  audit(req.user!.id, 'ticket.reply', { id: req.params.id });
  res.json({ ok: true });
});

adminRouter.post('/tickets/:id/close', (req, res) => {
  db.prepare("UPDATE tickets SET status = 'closed' WHERE id = ?").run(req.params.id);
  audit(req.user!.id, 'ticket.close', { id: req.params.id });
  res.json({ ok: true });
});
