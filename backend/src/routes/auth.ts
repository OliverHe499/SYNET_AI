import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, getSettingNumber } from '../db.js';
import { hasSmtp } from '../config.js';
import { signToken, requireAuth } from '../middleware/auth.js';
import {
  generateCaptcha, verifyCaptcha, isLocked, recordFail, clearFails, rateLimit,
} from '../services/security.js';
import { issueCode, verifyCode } from '../services/mailer.js';

export const authRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 前端取登录页配置：是否启用邮箱验证码（启用则注册/找回走邮箱验证码，否则走图形验证码）
authRouter.get('/config', (_req, res) => res.json({ emailVerify: hasSmtp() }));

// 图形验证码
authRouter.get('/captcha', (_req, res) => {
  const { id, svg } = generateCaptcha();
  res.json({ id, svg });
});

// 发送邮箱验证码（注册/找回密码）——图形验证码防刷 + 限流
authRouter.post('/send-code', rateLimit(10), async (req, res) => {
  const { email, purpose, captchaId, captchaText } = req.body ?? {};
  if (!verifyCaptcha(captchaId, captchaText)) return res.status(400).json({ error: '图形验证码错误或已过期' });
  if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: '邮箱格式不合法' });
  const p = purpose === 'reset' ? 'reset' : 'register';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (p === 'register' && existing) return res.status(409).json({ error: '该邮箱已被注册' });
  if (p === 'reset' && !existing) return res.status(404).json({ error: '该邮箱未注册' });
  const r = await issueCode(email, p);
  if (!r.ok) return res.status(429).json({ error: r.error, retryAfter: (r as any).retryAfter });
  res.json({ ok: true });
});

// 注册（限流 + 邮箱验证码 / 无 SMTP 时退回图形验证码）
authRouter.post('/register', rateLimit(20), (req, res) => {
  const { email, password, confirmPassword, emailCode, captchaId, captchaText } = req.body ?? {};
  if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: '邮箱格式不合法' });
  if (hasSmtp()) {
    if (!verifyCode(email, 'register', emailCode)) return res.status(400).json({ error: '邮箱验证码错误或已过期' });
  } else {
    if (!verifyCaptcha(captchaId, captchaText)) return res.status(400).json({ error: '验证码错误或已过期' });
  }
  if (typeof password !== 'string' || password.length < 8)
    return res.status(400).json({ error: '密码长度需 ≥ 8 位' });
  if (password !== confirmPassword)
    return res.status(400).json({ error: '两次输入的密码不一致' });

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: '该邮箱已被注册' });

  const hash = bcrypt.hashSync(password, 10);
  const initialCredits = getSettingNumber('initial_credits');
  const info = db
    .prepare("INSERT INTO users (email, password_hash, credits) VALUES (?, ?, ?)")
    .run(email, hash, initialCredits);
  const id = Number(info.lastInsertRowid);
  db.prepare(
    "INSERT INTO recharge_records (user_id, amount_yuan, credits, status, source) VALUES (?, 0, ?, 'paid', 'admin_grant')"
  ).run(id, initialCredits);

  const token = signToken(id);
  res.json({ token, user: { id, email, role: 'user', credits: initialCredits } });
});

// 登录（限流 + 验证码 + 失败锁定）
authRouter.post('/login', rateLimit(30), (req, res) => {
  const { email, password, captchaId, captchaText } = req.body ?? {};
  if (!verifyCaptcha(captchaId, captchaText)) return res.status(400).json({ error: '验证码错误或已过期' });

  const lockedMin = isLocked(email);
  if (lockedMin) return res.status(429).json({ error: `登录失败次数过多，请 ${lockedMin} 分钟后再试` });

  const user = db
    .prepare('SELECT id, email, password_hash, role, status, credits FROM users WHERE email = ?')
    .get(email || '') as any;

  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    recordFail(email);
    return res.status(401).json({ error: '账号或密码错误' });
  }
  if (user.status === 'disabled') return res.status(403).json({ error: '账号已被禁用' });

  clearFails(email);
  const token = signToken(user.id);
  res.json({
    token,
    user: { id: user.id, email: user.email, role: user.role, credits: user.credits },
  });
});

authRouter.get('/me', requireAuth, (req, res) => {
  const u = db
    .prepare('SELECT id, email, role, credits FROM users WHERE id = ?')
    .get(req.user!.id) as any;
  res.json({ user: u });
});

// 修改密码（登录态）
authRouter.post('/change-password', requireAuth, (req, res) => {
  const { oldPassword, newPassword } = req.body ?? {};
  if (typeof newPassword !== 'string' || newPassword.length < 8)
    return res.status(400).json({ error: '新密码长度需 ≥ 8 位' });
  const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!u || !bcrypt.compareSync(oldPassword || '', u.password_hash))
    return res.status(400).json({ error: '原密码错误' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), req.user!.id);
  res.json({ ok: true });
});

// 忘记密码：邮箱验证码重置（限流）
authRouter.post('/reset-password', rateLimit(20), (req, res) => {
  const { email, emailCode, newPassword } = req.body ?? {};
  if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: '邮箱格式不合法' });
  if (typeof newPassword !== 'string' || newPassword.length < 8)
    return res.status(400).json({ error: '密码长度需 ≥ 8 位' });
  if (!hasSmtp()) return res.status(400).json({ error: '邮件服务未配置，无法找回密码' });
  if (!verifyCode(email, 'reset', emailCode)) return res.status(400).json({ error: '邮箱验证码错误或已过期' });
  const u = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any;
  if (!u) return res.status(404).json({ error: '该邮箱未注册' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), u.id);
  clearFails(email);
  res.json({ ok: true });
});

authRouter.post('/logout', requireAuth, (_req, res) => res.json({ ok: true }));
