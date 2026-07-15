import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

// 单账号会话总数上限
const MAX_SESSIONS = 50;

function ownSession(id: number | string, uid: number) {
  return db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(id, uid) as any;
}

function sessionCount(uid: number): number {
  return (db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?').get(uid) as { c: number }).c;
}

sessionsRouter.post('/', (req, res) => {
  const uid = req.user!.id;
  if (sessionCount(uid) >= MAX_SESSIONS)
    return res.status(409).json({ error: `对话数量已达上限（${MAX_SESSIONS} 个），请先删除部分对话` });
  const { projectId, title, agentId } = req.body ?? {};
  let pid: number | null = null;
  if (projectId != null) {
    const p = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(projectId, uid);
    if (!p) return res.status(400).json({ error: '项目不存在' });
    pid = Number(projectId);
  }
  const info = db
    .prepare('INSERT INTO sessions (user_id, project_id, title, agent_id) VALUES (?, ?, ?, ?)')
    .run(uid, pid, (title || '新会话').toString().slice(0, 100), agentId ?? null);
  res.json({ session: db.prepare('SELECT * FROM sessions WHERE id = ?').get(info.lastInsertRowid) });
});

// 会话消息历史
sessionsRouter.get('/:id/messages', (req, res) => {
  if (!ownSession(req.params.id, req.user!.id))
    return res.status(404).json({ error: '会话不存在' });
  const messages = db
    .prepare(
      'SELECT id, role, content, reasoning, agent_id, credits_cost, attachments, created_at FROM messages WHERE session_id = ? ORDER BY id ASC'
    )
    .all(req.params.id)
    .map((m: any) => ({ ...m, attachments: m.attachments ? JSON.parse(m.attachments) : [] }));
  res.json({ messages });
});

// Agent 编排：会话工件（风格定调表/资产清单/分镜表等）。是用户的产出物，可下发。
sessionsRouter.get('/:id/artifacts', (req, res) => {
  if (!ownSession(req.params.id, req.user!.id))
    return res.status(404).json({ error: '会话不存在' });
  const rows = db
    .prepare("SELECT kind, data, updated_at FROM session_artifacts WHERE session_id = ? AND kind NOT IN ('setup','style_presets') ORDER BY id ASC")
    .all(req.params.id) as { kind: string; data: string; updated_at: string }[];
  const artifacts = rows.map((r) => {
    let data: any = r.data;
    try {
      data = JSON.parse(r.data);
    } catch {
      /* keep string */
    }
    return { kind: r.kind, data, updated_at: r.updated_at };
  });
  res.json({ artifacts });
});

sessionsRouter.patch('/:id', (req, res) => {
  const uid = req.user!.id;
  const s = ownSession(req.params.id, uid);
  if (!s) return res.status(404).json({ error: '会话不存在' });

  const { title, projectId, agentId } = req.body ?? {};
  const newTitle = title != null ? title.toString().slice(0, 100) : s.title;
  let newPid = s.project_id;
  if (projectId !== undefined) {
    if (projectId === null) newPid = null;
    else {
      const p = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(projectId, uid);
      if (!p) return res.status(400).json({ error: '项目不存在' });
      newPid = Number(projectId);
    }
  }
  const newAgent = agentId !== undefined ? agentId : s.agent_id;
  db.prepare(
    "UPDATE sessions SET title = ?, project_id = ?, agent_id = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(newTitle, newPid, newAgent, s.id);
  res.json({ session: db.prepare('SELECT * FROM sessions WHERE id = ?').get(s.id) });
});

sessionsRouter.delete('/:id', (req, res) => {
  const r = db
    .prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);
  if (r.changes === 0) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: true });
});

// 会话数量与上限（前端展示用）
sessionsRouter.get('/meta/count', (req, res) => {
  res.json({ count: sessionCount(req.user!.id), max: MAX_SESSIONS });
});

// 批量删除
sessionsRouter.post('/batch/delete', (req, res) => {
  const uid = req.user!.id;
  const ids = (req.body?.ids ?? []) as number[];
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: '未选择对话' });
  const placeholders = ids.map(() => '?').join(',');
  const r = db
    .prepare(`DELETE FROM sessions WHERE user_id = ? AND id IN (${placeholders})`)
    .run(uid, ...ids);
  res.json({ deleted: r.changes });
});

// 批量移动到项目（projectId=null 表示移出为独立会话）
sessionsRouter.post('/batch/move', (req, res) => {
  const uid = req.user!.id;
  const ids = (req.body?.ids ?? []) as number[];
  const projectId = req.body?.projectId ?? null;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: '未选择对话' });
  if (projectId !== null) {
    const p = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(projectId, uid);
    if (!p) return res.status(400).json({ error: '项目不存在' });
  }
  const placeholders = ids.map(() => '?').join(',');
  const r = db
    .prepare(
      `UPDATE sessions SET project_id = ?, updated_at = datetime('now') WHERE user_id = ? AND id IN (${placeholders})`
    )
    .run(projectId === null ? null : Number(projectId), uid, ...ids);
  res.json({ moved: r.changes });
});

// 从某条消息起截断（含该消息）——用于“编辑并重写”：删掉这条用户消息及其之后的全部记忆
sessionsRouter.post('/:id/truncate', (req, res) => {
  const uid = req.user!.id;
  const s = ownSession(req.params.id, uid);
  if (!s) return res.status(404).json({ error: '会话不存在' });
  const fromMessageId = Number(req.body?.fromMessageId);
  if (!Number.isFinite(fromMessageId)) return res.status(400).json({ error: '缺少消息 ID' });
  // 校验该消息属于本会话
  const m = db.prepare('SELECT id FROM messages WHERE id = ? AND session_id = ?').get(fromMessageId, s.id);
  if (!m) return res.status(404).json({ error: '消息不存在' });
  const r = db
    .prepare('DELETE FROM messages WHERE session_id = ? AND id >= ?')
    .run(s.id, fromMessageId);
  res.json({ deleted: r.changes });
});
