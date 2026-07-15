// 登录防护：图形验证码 + 失败锁定 + 简单 IP 限流（内存实现，适合单实例）
import type { Request, Response, NextFunction } from 'express';
import svgCaptcha from 'svg-captcha';

// ---------- 图形验证码 ----------
interface Captcha { code: string; expires: number; }
const captchas = new Map<string, Captcha>();
const CAPTCHA_TTL = 5 * 60 * 1000;
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function rid(): string {
  let s = '';
  for (let i = 0; i < 16; i++) s += CHARS[Math.floor(Math.random() * CHARS.length)];
  return s.toLowerCase();
}

export function generateCaptcha(): { id: string; svg: string } {
  // 字符渲染为 SVG 矢量路径（<path>）+ 噪点曲线，答案不以文本形式出现在 DOM 中，爬虫需 OCR
  const cap = svgCaptcha.create({
    size: 4,
    noise: 3,
    color: true,
    ignoreChars: '0Oo1ilI',
    width: 130,
    height: 44,
    fontSize: 48,
    background: '#f1f2f8',
  });
  const id = rid();
  captchas.set(id, { code: cap.text, expires: Date.now() + CAPTCHA_TTL });
  return { id, svg: cap.data };
}

export function verifyCaptcha(id: string, text: string): boolean {
  const c = captchas.get(id);
  if (!c) return false;
  captchas.delete(id); // 一次性
  if (Date.now() > c.expires) return false;
  return !!text && c.code.toLowerCase() === text.trim().toLowerCase();
}

// ---------- 失败锁定（按邮箱）----------
interface Fail { count: number; lockedUntil: number; }
const fails = new Map<string, Fail>();
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

export function isLocked(email: string): number {
  const f = fails.get((email || '').toLowerCase());
  if (f && f.lockedUntil > Date.now()) return Math.ceil((f.lockedUntil - Date.now()) / 60000);
  return 0;
}
export function recordFail(email: string) {
  const key = (email || '').toLowerCase();
  const f = fails.get(key) || { count: 0, lockedUntil: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILS) { f.lockedUntil = Date.now() + LOCK_MS; f.count = 0; }
  fails.set(key, f);
}
export function clearFails(email: string) {
  fails.delete((email || '').toLowerCase());
}

// ---------- IP 限流（滑动窗口）----------
const hits = new Map<string, number[]>();
export function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.headers['x-forwarded-for']?.toString().split(',')[0] || req.ip || 'unknown').trim();
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
    arr.push(now);
    hits.set(ip, arr);
    if (arr.length > maxPerMin) return res.status(429).json({ error: '操作过于频繁，请稍后再试' });
    next();
  };
}

// 定期清理过期验证码
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of captchas) if (v.expires < now) captchas.delete(k);
}, 60_000).unref?.();
