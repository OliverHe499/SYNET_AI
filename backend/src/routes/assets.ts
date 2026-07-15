import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { enqueueFilmJob } from '../services/film-jobs.js';

export const assetsRouter = Router();

function ownedProjectId(userId: number, projectId: unknown): number | null {
  const id = Number(projectId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const project = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(id, userId) as { id: number } | undefined;
  return project?.id ?? null;
}

assetsRouter.post('/generate', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const assets = Array.isArray(body.assets) ? body.assets : [];
  if (!assets.length) return res.status(400).json({ error: '请先选择需要生成的资产' });
  const job = enqueueFilmJob(
    req.user!.id,
    'asset_generate',
    {
      projectCode: body.projectCode,
      projectTitle: body.projectTitle,
      styleName: body.styleName,
      styleTable: body.styleTable,
      ratio: body.ratio,
      script: body.script,
      storyboard: body.storyboard,
      assets,
      allAssets: Array.isArray(body.allAssets) ? body.allAssets : assets,
      selectedAssetIds: body.selectedAssetIds,
      prompt: body.prompt,
      slotType: body.slotType,
      mode: body.mode,
      model: body.textModel,
      max_tokens: body.maxTokens || 4096,
    },
    ownedProjectId(req.user!.id, body.projectId)
  );
  res.json({ job });
});

assetsRouter.post('/extract', requireAuth, (req, res) => {
  const body = req.body ?? {};
  const script = String(body.script || body.script_content || '').trim();
  const sourcePrompt = String(body.sourcePrompt || body.prompt || '').trim();
  if (!script && !sourcePrompt && !body.storyboard) {
    return res.status(400).json({ error: '请先提供剧本、分镜或资产提示词' });
  }
  const job = enqueueFilmJob(
    req.user!.id,
    'asset_extract',
    {
      projectCode: body.projectCode,
      projectTitle: body.projectTitle,
      styleName: body.styleName,
      styleTable: body.styleTable,
      ratio: body.ratio,
      script,
      sourcePrompt,
      storyboard: body.storyboard,
      currentAssets: Array.isArray(body.currentAssets) ? body.currentAssets : [],
      allAssets: Array.isArray(body.allAssets) ? body.allAssets : [],
      model: body.textModel,
      max_tokens: body.maxTokens || 4096,
    },
    ownedProjectId(req.user!.id, body.projectId)
  );
  res.json({ job });
});
