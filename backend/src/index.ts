import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config, hasRealModel, DATA_DIR } from './config.js';
import './db.js'; // 触发建表与种子
import { authRouter } from './routes/auth.js';
import { agentsRouter } from './routes/agents.js';
import { modelsRouter } from './routes/models.js';
import { projectsRouter } from './routes/projects.js';
import { sessionsRouter } from './routes/sessions.js';
import { chatRouter } from './routes/chat.js';
import { uploadRouter } from './routes/upload.js';
import { creditsRouter } from './routes/credits.js';
import { feedbackRouter } from './routes/feedback.js';
import { adminRouter } from './routes/admin.js';
import { jobsRouter } from './routes/jobs.js';
import { shuluFilmRouter } from './routes/shulu-film.js';
import { storyboardRouter } from './routes/storyboard.js';
import { assetsRouter } from './routes/assets.js';
import { assertFilmToolkitReady } from './services/film-toolkit.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => {
  let shuluEngine: { ok: boolean; mode: 'internal-worker'; error?: string } = {
    ok: true,
    mode: 'internal-worker',
  };
  try {
    assertFilmToolkitReady();
  } catch (error: any) {
    shuluEngine = {
      ...shuluEngine,
      ok: false,
      error: error?.message || String(error),
    };
  }
  res.json({
    ok: true,
    model: config.deepseek.model,
    realModel: hasRealModel(),
    shuluEngine,
  });
});

app.use('/api/auth', authRouter);
app.use('/api/agents', agentsRouter);
app.use('/api/models', modelsRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/sessions', sessionsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/credits', creditsRouter);
app.use('/api/feedback', feedbackRouter);
app.use('/api/admin', adminRouter);
app.use('/api/jobs', jobsRouter);
app.use('/api/shulu-film', shuluFilmRouter);
app.use('/api/storyboard', storyboardRouter);
app.use('/api/assets', assetsRouter);

// 生产环境：直接由后端托管前端构建产物（无需 nginx；同源，/api 直连，SSE 原生流式）
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  // 单页应用回退（排除 /api）
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
  console.log(`  前端静态托管: ${distDir}`);
}

// 兜底错误处理（含错误落盘，供管理后台「系统状态」查看）
const ERROR_LOG = path.join(DATA_DIR, 'error.log');
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  try {
    const line = `[${new Date().toISOString()}] ${req.method} ${req.path} - ${err?.message || err}\n`;
    fs.appendFileSync(ERROR_LOG, line);
  } catch { /* ignore */ }
  res.status(500).json({ error: err?.message || '服务器内部错误' });
});

app.listen(config.port, () => {
  console.log(`\n  后端已启动: http://localhost:${config.port}`);
  console.log(`  模型: ${config.deepseek.model}  (${hasRealModel() ? '真实 API' : 'mock 演示模式'})`);
  console.log(`  健康检查: http://localhost:${config.port}/api/health\n`);
});
