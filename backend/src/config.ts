import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StringValue } from 'ms';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(ROOT, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'app.db');

export const config = {
  port: Number(process.env.PORT) || 8787,
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-me',
  jwtExpiresIn: '7d' as StringValue,
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY || '',
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash',
  },
  filmToolkit: {
    root:
      process.env.FILM_TOOLKIT_ROOT ||
      path.resolve(ROOT, '../../Film-Production-Toolkit-main'),
    python: process.env.FILM_TOOLKIT_PYTHON || process.env.PYTHON_BIN || 'python',
    scriptConcurrency: Number(process.env.FILM_SCRIPT_CONCURRENCY) || 2,
    storyboardConcurrency: Number(process.env.FILM_STORYBOARD_CONCURRENCY) || 1,
    timeoutMs: Number(process.env.FILM_TOOLKIT_TIMEOUT_MS) || 45 * 60 * 1000,
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (process.env.SMTP_SECURE ?? 'true') !== 'false', // 465 默认 SSL
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || (process.env.SMTP_USER ? `枢元 Synet <${process.env.SMTP_USER}>` : ''),
  },
};

/** 是否已配置真实模型 Key；否则走 mock 流式输出 */
export const hasRealModel = () => Boolean(config.deepseek.apiKey);

/** 是否已配置 SMTP 邮件服务 */
export const hasSmtp = () => Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);

// 文件上传限制（PRD 4.2）
export const UPLOAD_LIMITS = {
  maxFiles: 20,
  maxFileSize: 20 * 1024 * 1024, // 20MB
  zipMaxEntries: 50,
  zipMaxTotalSize: 30 * 1024 * 1024, // 30MB
  allowedExt: new Set([
    '.jpg', '.jpeg', '.png', '.gif', '.webp',
    '.doc', '.docx', '.pdf',
    '.xls', '.xlsx', '.csv',
    '.txt', '.md', '.json',
    '.zip', '.rar', '.7z',
  ]),
  // 可被服务端提取文本的类型
  textExtractExt: new Set([
    '.txt', '.md', '.json', '.csv', '.docx', '.pdf', '.xls', '.xlsx',
  ]),
};
