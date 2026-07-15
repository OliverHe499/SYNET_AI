import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { enqueueFilmJob } from '../services/film-jobs.js';

export const shuluFilmRouter = Router();

function ownedProjectId(userId: number, projectId: unknown): number | null {
  const id = Number(projectId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const project = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(id, userId) as { id: number } | undefined;
  return project?.id ?? null;
}

shuluFilmRouter.post('/script/outline', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const idea = String(body.idea || '').trim();
  if (!idea) return res.status(400).json({ error: '请输入剧本创意或修改要求' });
  const job = enqueueFilmJob(
    req.user!.id,
    'script_outline',
    {
      idea,
      scriptFormat: body.scriptFormat,
      model: body.model,
      projectTitle: body.projectTitle,
      episodeCount: body.episodeCount,
      episodeDuration: body.episodeDuration,
      styleName: body.styleName,
      styleTable: body.styleTable,
      ratio: body.ratio,
      reasoningEffort: body.reasoningEffort,
      foundation: body.foundation,
    },
    ownedProjectId(req.user!.id, body.projectId)
  );
  res.json({ job });
});

shuluFilmRouter.post('/script/generate', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const idea = String(body.idea || '').trim();
  const outline = String(body.outline || '').trim();
  if (!idea) return res.status(400).json({ error: '请输入剧本创意' });
  if (!outline) return res.status(400).json({ error: '请先生成或填写大纲' });
  const job = enqueueFilmJob(
    req.user!.id,
    'script_generate',
    {
      idea,
      outline,
      totalEpisodes: body.totalEpisodes,
      startEpisode: body.startEpisode,
      generateEpisodeCount: body.generateEpisodeCount,
      existingScript: body.existingScript,
      episodeSettings: body.episodeSettings,
      harnessRunKey: body.harnessRunKey,
      scriptFormat: body.scriptFormat,
      model: body.model,
      projectTitle: body.projectTitle,
      episodeCount: body.episodeCount,
      episodeDuration: body.episodeDuration,
      styleName: body.styleName,
      styleTable: body.styleTable,
      ratio: body.ratio,
      reasoningEffort: body.reasoningEffort,
      foundation: body.foundation,
    },
    ownedProjectId(req.user!.id, body.projectId)
  );
  res.json({ job });
});

const V2_WORKFLOWS = new Set(['creative', 'rewrite', 'analysis']);

shuluFilmRouter.post('/script/v2/:workflow', requireAuth, (req, res) => {
  const workflow = String(req.params.workflow || '').trim();
  if (!V2_WORKFLOWS.has(workflow)) return res.status(404).json({ error: '未知的第二版剧本流程' });
  const body = req.body ?? {};
  const idea = String(body.idea || '').trim();
  const script = String(body.script || body.scriptContent || '').trim();
  if (workflow === 'creative' && !idea) return res.status(400).json({ error: '请输入创意或故事要求' });
  if ((workflow === 'rewrite' || workflow === 'analysis') && !script) {
    return res.status(400).json({ error: workflow === 'rewrite' ? '请先提供待改编剧本' : '请先提供待分析剧本' });
  }
  const type = `script_v2_${workflow}` as 'script_v2_creative' | 'script_v2_rewrite' | 'script_v2_analysis';
  const job = enqueueFilmJob(
    req.user!.id,
    type,
    {
      ...body,
      idea,
      script,
      workflowVersion: 2,
      operationKey: String(body.operationKey || '').trim() || undefined,
    },
    ownedProjectId(req.user!.id, body.projectId)
  );
  res.json({ job });
});
