import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { enqueueFilmJob } from '../services/film-jobs.js';

export const storyboardRouter = Router();

storyboardRouter.post('/generate-all', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const script = String(body.script || '').trim();
  if (!script) return res.status(400).json({ error: '请先提供分集剧本正文' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_generate', body, null);
  res.json({ job });
});

storyboardRouter.post('/segment-agent', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const script = String(body.script || body.script_content || '').trim();
  if (!script) return res.status(400).json({ error: '请先提供分集剧本正文' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_segment_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/segment-review-agent', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const hasSegments = Array.isArray(body.segments) || Array.isArray(body.storyboard_content_table) || Array.isArray(body.storyboardContentTable);
  if (!hasSegments) return res.status(400).json({ error: '请先提供分镜内容表' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_segment_review_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/dynamic-agent', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const script = String(body.script || body.script_content || '').trim();
  const hasStructuredInput = Array.isArray(body.segments)
    || Array.isArray(body.shots)
    || Boolean(body.storyboard)
    || Boolean(body.currentDraft);
  if (!script && !hasStructuredInput) return res.status(400).json({ error: '请先提供剧本或拆境分镜智能体输出' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_dynamic_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/dynamic-review-agent', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const hasDynamic = Array.isArray(body.dynamic_shots) || Array.isArray(body.dynamicShots);
  const hasPrompts = Array.isArray(body.prompt_segments) || Array.isArray(body.promptSegments);
  if (!hasDynamic || !hasPrompts) return res.status(400).json({ error: '请先提供分段提示词表' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_dynamic_review_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/asset-prompt-agent', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const hasPrompts = Array.isArray(body.prompt_segments) || Array.isArray(body.promptSegments);
  if (!hasPrompts) return res.status(400).json({ error: '请先提供当前分集的分段提示词表' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_asset_prompt_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/rewrite-shot', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const instruction = String(body.instruction || '').trim();
  if (!instruction) return res.status(400).json({ error: '请先输入这一镜的修改要求' });
  if (!body.row && !body.shot) return res.status(400).json({ error: '请先提供要修改的镜头' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_shot_rewrite_agent', body, null);
  res.json({ job });
});

storyboardRouter.post('/step/:step', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const script = String(body.script || '').trim();
  if (!script) return res.status(400).json({ error: '请先提供分集剧本正文' });
  const step = Number(req.params.step);
  if (!Number.isFinite(step) || step < 1 || step > 6) return res.status(400).json({ error: '分镜步骤无效' });
  const job = enqueueFilmJob(req.user!.id, 'storyboard_generate', { ...body, requestedStep: step }, null);
  res.json({ job });
});
