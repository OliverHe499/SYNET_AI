// 邮箱验证码：nodemailer 发码 + 内存码表（单实例，适配 pm2 单进程）
import nodemailer from 'nodemailer';
import { config, hasSmtp } from '../config.js';

type Purpose = 'register' | 'reset';

interface CodeEntry { code: string; expires: number; lastSent: number; tries: number }
const codes = new Map<string, CodeEntry>(); // key = `${purpose}:${email}`
const CODE_TTL = 10 * 60 * 1000; // 10 分钟过期
const RESEND_GAP = 60 * 1000; // 60 秒内不可重发
const MAX_TRIES = 5; // 单个码最多校验 5 次

const key = (purpose: Purpose, email: string) => `${purpose}:${(email || '').trim().toLowerCase()}`;

let transport: nodemailer.Transporter | null = null;
function getTransport(): nodemailer.Transporter {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    });
  }
  return transport;
}

function genCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10);
  return s;
}

const PURPOSE_TEXT: Record<Purpose, string> = { register: '注册', reset: '重置密码' };

/**
 * 下发验证码：限频（60s）后生成、发邮件、入表。
 * 返回 { ok } 或 { error, retryAfter? }。
 */
export async function issueCode(email: string, purpose: Purpose): Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }> {
  if (!hasSmtp()) return { ok: false, error: '邮件服务未配置' };
  const k = key(purpose, email);
  const existing = codes.get(k);
  if (existing && Date.now() - existing.lastSent < RESEND_GAP) {
    return { ok: false, error: '发送过于频繁，请稍后再试', retryAfter: Math.ceil((RESEND_GAP - (Date.now() - existing.lastSent)) / 1000) };
  }
  const code = genCode();
  const action = PURPOSE_TEXT[purpose];
  try {
    await getTransport().sendMail({
      from: config.smtp.from,
      to: email,
      subject: `【枢元 Synet】${action}验证码`,
      text: `您的${action}验证码是 ${code}，10 分钟内有效。如非本人操作请忽略。`,
      html:
        `<div style="font-family:system-ui,'PingFang SC',sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#1f2330">` +
        `<h2 style="margin:0 0 12px;font-size:18px">枢元 Synet · ${action}验证码</h2>` +
        `<p style="margin:0 0 16px;color:#555">您正在${action}枢元 Synet 账号，验证码为：</p>` +
        `<div style="font-size:30px;font-weight:700;letter-spacing:8px;color:#6d5efc;background:#f3f1ff;border-radius:10px;padding:14px 0;text-align:center">${code}</div>` +
        `<p style="margin:16px 0 0;color:#888;font-size:13px">10 分钟内有效。如非本人操作，请忽略本邮件。</p></div>`,
    });
  } catch (e: any) {
    return { ok: false, error: '验证码发送失败：' + (e?.message || '邮件服务异常') };
  }
  codes.set(k, { code, expires: Date.now() + CODE_TTL, lastSent: Date.now(), tries: 0 });
  return { ok: true };
}

/** 校验验证码（成功即消费）。 */
export function verifyCode(email: string, purpose: Purpose, input: string): boolean {
  const k = key(purpose, email);
  const e = codes.get(k);
  if (!e) return false;
  if (Date.now() > e.expires) { codes.delete(k); return false; }
  e.tries += 1;
  if (e.tries > MAX_TRIES) { codes.delete(k); return false; }
  const ok = !!input && input.trim() === e.code;
  if (ok) codes.delete(k); // 一次性
  return ok;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of codes) if (v.expires < now) codes.delete(k);
}, 60_000).unref?.();
