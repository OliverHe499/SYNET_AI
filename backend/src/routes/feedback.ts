import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const feedbackRouter = Router();
feedbackRouter.use(requireAuth);

// 提交反馈 → 生成工单
feedbackRouter.post('/', (req, res) => {
  const content = (req.body?.content ?? '').toString().trim();
  if (!content) return res.status(400).json({ error: '请输入反馈内容' });
  if (content.length > 2000) return res.status(400).json({ error: '内容过长（不超过 2000 字）' });
  const info = db
    .prepare('INSERT INTO tickets (user_id, content) VALUES (?, ?)')
    .run(req.user!.id, content);
  res.json({ ticket: db.prepare('SELECT id, content, status, reply, created_at, replied_at FROM tickets WHERE id = ?').get(info.lastInsertRowid) });
});

// 我的工单列表（含管理员回复）
feedbackRouter.get('/', (req, res) => {
  const tickets = db
    .prepare(
      'SELECT id, content, status, reply, created_at, replied_at FROM tickets WHERE user_id = ? ORDER BY id DESC LIMIT 50'
    )
    .all(req.user!.id);
  res.json({ tickets });
});
