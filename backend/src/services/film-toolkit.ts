import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export type FilmToolkitCommand =
  | 'outline'
  | 'scripts'
  | 'script_v2_creative'
  | 'script_v2_rewrite'
  | 'script_v2_analysis'
  | 'storyboard'
  | 'storyboard_segment_agent'
  | 'dynamic_description_agent'
  | 'asset_extract'
  | 'assets';

export interface FilmToolkitResult {
  ok?: boolean;
  error?: string;
  [key: string]: unknown;
}

function normalizeBaseUrl(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  return clean === 'https://api.deepseek.com' ? `${clean}/v1` : clean;
}

function cliPath(): string {
  return path.join(config.filmToolkit.root, 'film_toolkit_cli.py');
}

export function assertFilmToolkitReady() {
  const root = config.filmToolkit.root;
  const cli = cliPath();
  if (!fs.existsSync(root)) throw new Error(`枢鹿内部创作引擎目录不存在：${root}`);
  if (!fs.existsSync(cli)) throw new Error(`枢鹿内部创作引擎执行器不存在：${cli}`);
}

export async function runFilmToolkit(
  command: FilmToolkitCommand,
  payload: Record<string, unknown>,
  options: { signal?: AbortSignal; onProgress?: (progress: number, message: string, phase?: string) => void } = {}
): Promise<FilmToolkitResult> {
  assertFilmToolkitReady();
  if (options.signal?.aborted) {
    throw Object.assign(new Error('枢鹿创作任务已取消'), { name: 'AbortError' });
  }
  const finalPayload = {
    ...payload,
    api_key: config.deepseek.apiKey,
    base_url: normalizeBaseUrl(config.deepseek.baseUrl),
    model: String(payload.model || config.deepseek.model),
  };

  return new Promise((resolve, reject) => {
    const child = spawn(config.filmToolkit.python, [cliPath(), command], {
      cwd: config.filmToolkit.root,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        NO_PROXY: 'localhost,127.0.0.1,::1',
        DEEPSEEK_API_KEY: config.deepseek.apiKey,
        DEEPSEEK_BASE_URL: normalizeBaseUrl(config.deepseek.baseUrl),
      },
    });

    let stdout = '';
    let stderr = '';
    let stderrLineBuffer = '';
    let settled = false;
    let timer: NodeJS.Timeout;
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      const error = Object.assign(new Error('枢鹿创作任务已取消'), { name: 'AbortError' });
      reject(error);
    };

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`枢鹿内部创作引擎执行超时：${command}`));
    }, config.filmToolkit.timeoutMs);
    options.signal?.addEventListener('abort', abort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      stderrLineBuffer += chunk;
      const lines = stderrLineBuffer.split(/\r?\n/);
      stderrLineBuffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('FILM_PROGRESS ')) continue;
        try {
          const event = JSON.parse(line.slice('FILM_PROGRESS '.length)) as { progress?: number; message?: string; phase?: string };
          const progress = Math.max(0, Math.min(100, Number(event.progress) || 0));
          options.onProgress?.(progress, String(event.message || '枢鹿创作引擎正在处理'), event.phase);
        } catch {
          /* 普通 stderr 日志或不完整进度行不影响任务。 */
        }
      }
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', abort);
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', abort);
      clearTimeout(timer);
      if (stderrLineBuffer.startsWith('FILM_PROGRESS ')) {
        try {
          const event = JSON.parse(stderrLineBuffer.slice('FILM_PROGRESS '.length)) as { progress?: number; message?: string; phase?: string };
          options.onProgress?.(Math.max(0, Math.min(100, Number(event.progress) || 0)), String(event.message || '枢鹿创作引擎正在处理'), event.phase);
        } catch {
          /* ignore trailing malformed progress event */
        }
      }
      let parsed: FilmToolkitResult | undefined;
      try {
        parsed = JSON.parse(stdout.trim() || '{}') as FilmToolkitResult;
      } catch {
        reject(new Error(`枢鹿内部创作引擎返回了不可解析 JSON：${stdout.slice(0, 500)}${stderr ? `\n${stderr.slice(-1000)}` : ''}`));
        return;
      }
      if (code !== 0 || parsed.ok === false) {
        reject(new Error(String(parsed.error || stderr || `枢鹿内部创作引擎退出码 ${code}`)));
        return;
      }
      resolve({
        ...parsed,
        stderr: stderr.trim() ? stderr.slice(-8000) : undefined,
      });
    });

    child.stdin.end(JSON.stringify(finalPayload));
  });
}
