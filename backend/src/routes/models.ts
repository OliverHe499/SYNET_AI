import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getEnabledModels, getSetting } from '../db.js';

export const modelsRouter = Router();

// 用户端可选模型（含单价，供"计算方式"展示）
modelsRouter.get('/', requireAuth, (_req, res) => {
  res.json({
    models: getEnabledModels().map((m) => ({
      id: m.id,
      name: m.name,
      priceInputCached: m.price_input_cached,
      priceInputUncached: m.price_input_uncached,
      priceOutput: m.price_output,
    })),
    default: getSetting('default_model'),
    allowSwitch: getSetting('allow_model_switch') === '1',
  });
});
