import type { Request, Response, NextFunction } from 'express';
import type { SignOptions } from 'jsonwebtoken';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db.js';

export interface AuthUser {
  id: number;
  email: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(userId: number) {
  const options: SignOptions = { expiresIn: config.jwtExpiresIn };
  return jwt.sign({ uid: userId }, config.jwtSecret, options);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: '未登录' });
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { uid: number };
    const user = db
      .prepare('SELECT id, email, role, status FROM users WHERE id = ?')
      .get(payload.uid) as AuthUser | undefined;
    if (!user) return res.status(401).json({ error: '账号不存在' });
    if (user.status === 'disabled') return res.status(403).json({ error: '账号已被禁用' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: '需要管理员权限' });
  next();
}
