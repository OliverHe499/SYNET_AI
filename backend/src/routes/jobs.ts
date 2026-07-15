import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { cancelFilmJob, getFilmJob, listFilmJobs, type FilmJobStatus, type FilmJobType } from '../services/film-jobs.js';

export const jobsRouter = Router();

jobsRouter.get('/', requireAuth, (req, res) => {
  const types = String(req.query.types || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean) as FilmJobType[];
  const statuses = String(req.query.statuses || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean) as FilmJobStatus[];
  const operationKey = String(req.query.operationKey || '').trim();
  const limit = Number(req.query.limit || 20);
  const jobs = listFilmJobs(req.user!.id, {
    types: types.length ? types : undefined,
    statuses: statuses.length ? statuses : undefined,
    operationKey: operationKey || undefined,
    limit: Number.isFinite(limit) ? limit : 20,
  });
  res.json({ jobs });
});

jobsRouter.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: '任务 ID 无效' });
  const job = getFilmJob(req.user!.id, id);
  if (!job) return res.status(404).json({ error: '任务不存在' });
  res.json({ job });
});

jobsRouter.post('/:id/cancel', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: '任务 ID 无效' });
  const job = cancelFilmJob(req.user!.id, id);
  if (!job) return res.status(404).json({ error: '任务不存在' });
  res.json({ job });
});
