import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { getPricingSnapshot } from '../services/billing.js';

export const creditsRouter = Router();
creditsRouter.use(requireAuth);

// 余额
creditsRouter.get('/balance', (req, res) => {
  const u = db.prepare('SELECT credits FROM users WHERE id = ?').get(req.user!.id) as any;
  res.json({ credits: u.credits });
});

// 计算方式（对用户透明，PRD 4.6）：单价表 + 换算规则
creditsRouter.get('/pricing', (_req, res) => {
  res.json(getPricingSnapshot());
});

// 消耗明细
creditsRouter.get('/usage', (req, res) => {
  const rows = db
    .prepare(
      'SELECT id, session_id, model, input_cached_tokens, input_uncached_tokens, output_tokens, cost_yuan, credits, created_at FROM usage_records WHERE user_id = ? ORDER BY id DESC LIMIT 100'
    )
    .all(req.user!.id);
  res.json({ usage: rows });
});

// 充值窗口（占位，PRD 4.6）：仅创建 pending 订单，第三方支付后续接入
creditsRouter.post('/recharge', (req, res) => {
  const amount = Number(req.body?.amount);
  if (!(amount > 0)) return res.status(400).json({ error: '请输入有效金额' });
  const creditsPerYuan = Number(
    (db.prepare("SELECT value FROM settings WHERE key='credits_per_yuan'").get() as any)?.value ?? 10
  );
  const info = db
    .prepare(
      "INSERT INTO recharge_records (user_id, amount_yuan, credits, status, source) VALUES (?, ?, ?, 'pending', 'recharge')"
    )
    .run(req.user!.id, amount, amount * creditsPerYuan);
  res.json({
    order: { id: Number(info.lastInsertRowid), amount, credits: amount * creditsPerYuan, status: 'pending' },
    message: '充值窗口为占位流程，第三方支付通道后续接入；当前请联系管理员分配积分。',
  });
});

// 充值流水
creditsRouter.get('/recharges', (req, res) => {
  const rows = db
    .prepare(
      'SELECT id, amount_yuan, credits, status, source, created_at FROM recharge_records WHERE user_id = ? ORDER BY id DESC LIMIT 100'
    )
    .all(req.user!.id);
  res.json({ recharges: rows });
});
