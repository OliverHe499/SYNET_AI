import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const agentsRouter = Router();

// 用户端只返回安全展示字段：绝不下发 system_prompt 等源配置（PRD 4.4）
agentsRouter.get('/', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, name, description, icon FROM agents WHERE enabled = 1 ORDER BY id ASC'
    )
    .all();
  res.json({ agents: rows });
});
