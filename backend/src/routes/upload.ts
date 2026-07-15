import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { UPLOAD_DIR, UPLOAD_LIMITS } from '../config.js';
import { extractFile, type ExtractResult } from '../services/fileparse.js';

export const uploadRouter = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const safe = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, safe);
  },
});

// 后端再次硬校验数量与大小（防绕过，PRD 4.2）
const upload = multer({
  storage,
  limits: { fileSize: UPLOAD_LIMITS.maxFileSize, files: UPLOAD_LIMITS.maxFiles },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!UPLOAD_LIMITS.allowedExt.has(ext)) {
      cb(new Error(`不支持的文件类型：${ext}`));
      return;
    }
    cb(null, true);
  },
});

uploadRouter.post('/', requireAuth, (req, res) => {
  upload.array('files', UPLOAD_LIMITS.maxFiles)(req, res, async (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE')
        return res.status(400).json({ error: '单个文件不能超过 20MB' });
      if (err.code === 'LIMIT_FILE_COUNT')
        return res.status(400).json({ error: '单次最多上传 20 个文件' });
      return res.status(400).json({ error: err.message || '上传失败' });
    }
    const files = (req.files as Express.Multer.File[]) || [];
    const results = [];
    for (const f of files) {
      const originalName = Buffer.from(f.originalname, 'latin1').toString('utf-8');
      let extracted: ExtractResult = { text: '' };
      try {
        extracted = await extractFile(f.path, originalName);
      } catch (e: any) {
        extracted = { text: '', note: `解析失败：${e?.message || e}` };
      }
      const info = db
        .prepare(
          'INSERT INTO uploads (user_id, original_name, stored_path, size, extracted_text, note) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(req.user!.id, originalName, f.path, f.size, extracted.text, extracted.note ?? null);
      results.push({
        id: Number(info.lastInsertRowid),
        name: originalName,
        size: f.size,
        note: extracted.note ?? null,
        hasText: extracted.text.length > 0,
        text: extracted.text,
      });
    }
    res.json({ files: results });
  });
});

// 删除已上传文件
uploadRouter.delete('/:id', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT * FROM uploads WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as any;
  if (!row) return res.status(404).json({ error: '文件不存在' });
  try {
    fs.unlinkSync(row.stored_path);
  } catch {
    /* ignore */
  }
  db.prepare('DELETE FROM uploads WHERE id = ?').run(row.id);
  res.json({ ok: true });
});
