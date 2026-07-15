import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { UPLOAD_LIMITS } from '../config.js';

const pexec = promisify(execFile);

// pdf-parse 是 CommonJS，动态导入避免顶层副作用
async function parsePdf(buf: Buffer): Promise<string> {
  const mod: any = await import('pdf-parse');
  const pdf = mod.default || mod;
  const data = await pdf(buf);
  return data.text || '';
}

export interface ExtractResult {
  text: string;          // 提取出的文本（用作对话上下文）
  note?: string;         // 处理说明 / 限制提示
  parsedFiles?: number;  // 压缩包内成功解析的文件数
}

const MAX_CONTEXT_CHARS = 20_000;

function clip(text: string): string {
  return text.length > MAX_CONTEXT_CHARS
    ? text.slice(0, MAX_CONTEXT_CHARS) + '\n…（内容过长已截断）'
    : text;
}

/** 从单个文件 buffer 中按扩展名提取文本 */
async function extractFromBuffer(filename: string, buf: Buffer): Promise<string> {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case '.txt':
    case '.md':
    case '.json':
    case '.csv':
      return buf.toString('utf-8');
    case '.docx': {
      const { value } = await mammoth.extractRawText({ buffer: buf });
      return value;
    }
    case '.pdf':
      return await parsePdf(buf);
    case '.xls':
    case '.xlsx': {
      const wb = XLSX.read(buf, { type: 'buffer' });
      return wb.SheetNames.map(
        (n) => `# 工作表: ${n}\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`
      ).join('\n\n');
    }
    default:
      return '';
  }
}

/** 对外：解析一个已落盘的上传文件 */
export async function extractFile(filePath: string, originalName: string): Promise<ExtractResult> {
  const ext = path.extname(originalName).toLowerCase();
  const buf = fs.readFileSync(filePath);

  if (ext === '.zip') return extractZip(buf);
  if (ext === '.rar' || ext === '.7z') return extract7zArchive(filePath, ext);
  if (UPLOAD_LIMITS.textExtractExt.has(ext)) {
    try {
      const text = await extractFromBuffer(originalName, buf);
      return { text: clip(text) };
    } catch (e: any) {
      return { text: '', note: `文件解析失败：${e?.message || e}` };
    }
  }
  // 图片等：当前文本模型仅按文件名引用
  return { text: '', note: '图片/二进制文件以文件名引用，未提取文本。' };
}

/**
 * 解压并解析 zip，含防压缩炸弹约束（PRD 4.2）：
 *  - 解压后文件数 ≤ 50，总大小 ≤ 30MB
 *  - 仅解析白名单类型，跳过可疑/不支持文件
 *  - 防路径穿越（含 ../ 或绝对路径的条目直接拒绝）
 */
async function extractZip(buf: Buffer): Promise<ExtractResult> {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buf);
  } catch {
    return { text: '', note: '压缩包损坏或为加密压缩包，无法解析。' };
  }

  const entries = zip.getEntries().filter((e) => !e.isDirectory);

  if (entries.length > UPLOAD_LIMITS.zipMaxEntries) {
    return { text: '', note: `压缩包解压后文件数 ${entries.length} 超过上限 ${UPLOAD_LIMITS.zipMaxEntries}，已拒绝。` };
  }

  let totalSize = 0;
  let parsed = 0;
  const skipped: string[] = [];
  const parts: string[] = [];

  for (const entry of entries) {
    const name = entry.entryName;
    // 防路径穿越
    if (name.includes('..') || path.isAbsolute(name) || name.includes('\0')) {
      skipped.push(`${name}（可疑路径，已跳过）`);
      continue;
    }
    const ext = path.extname(name).toLowerCase();
    const size = entry.header.size;
    totalSize += size;
    if (totalSize > UPLOAD_LIMITS.zipMaxTotalSize) {
      return { text: '', note: `压缩包解压后总大小超过上限 ${UPLOAD_LIMITS.zipMaxTotalSize / 1024 / 1024}MB，已拒绝（防压缩炸弹）。` };
    }
    if (!UPLOAD_LIMITS.textExtractExt.has(ext)) {
      skipped.push(`${name}（非可解析类型，已跳过）`);
      continue;
    }
    try {
      const content = entry.getData();
      const text = await extractFromBuffer(name, content);
      if (text.trim()) {
        parts.push(`===== ${name} =====\n${text}`);
        parsed++;
      }
    } catch {
      skipped.push(`${name}（解析失败，已跳过）`);
    }
  }

  const noteParts = [`压缩包共解析 ${parsed} 个文件`];
  if (skipped.length) noteParts.push(`跳过 ${skipped.length} 个`);
  return {
    text: clip(parts.join('\n\n')),
    note: noteParts.join('，'),
    parsedFiles: parsed,
  };
}

// 探测可用的 7z 命令（一次性缓存）
let cached7z: string | null | undefined;
async function find7z(): Promise<string | null> {
  if (cached7z !== undefined) return cached7z;
  for (const bin of ['7z', '7zz', '7za', '7zr']) {
    try { await pexec(bin, ['i'], { timeout: 5000 }); cached7z = bin; return bin; } catch { /* try next */ }
  }
  cached7z = null;
  return null;
}

/**
 * 解压并解析 .rar / .7z（调用服务器上的 7z）。
 * 安全：先列举校验「文件数 ≤50、解压后总大小 ≤30MB」（防压缩炸弹）；
 * 解压到隔离临时目录并只遍历该目录内文件（防路径穿越）；加密包以哑密码触发失败而非挂起。
 */
async function extract7zArchive(filePath: string, label: string): Promise<ExtractResult> {
  const bin = await find7z();
  if (!bin) return { text: '', note: `服务器未安装解压工具（7z），暂无法解析 ${label} 文件。` };

  // 1) 列举：统计文件数与解压后总大小
  let listOut = '';
  try {
    const { stdout } = await pexec(bin, ['l', '-slt', '-pnopass', filePath], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
    listOut = stdout;
  } catch {
    return { text: '', note: `${label} 文件列举失败（可能已加密或损坏）。` };
  }
  let count = 0, total = 0;
  for (const block of listOut.split(/\r?\n\r?\n/)) {
    if (!/^Folder = -/m.test(block)) continue; // 只数文件，不数目录
    count++;
    const s = block.match(/^Size = (\d+)/m);
    if (s) total += parseInt(s[1], 10);
  }
  if (count > UPLOAD_LIMITS.zipMaxEntries)
    return { text: '', note: `解压后文件数 ${count} 超过上限 ${UPLOAD_LIMITS.zipMaxEntries}，已拒绝。` };
  if (total > UPLOAD_LIMITS.zipMaxTotalSize)
    return { text: '', note: `解压后总大小超过上限 ${UPLOAD_LIMITS.zipMaxTotalSize / 1024 / 1024}MB，已拒绝（防压缩炸弹）。` };

  // 2) 解压到隔离临时目录
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'unar-'));
  try {
    await pexec(bin, ['x', '-y', '-pnopass', `-o${tmp}`, filePath], { timeout: 60000, maxBuffer: 16 * 1024 * 1024 });

    const walk = (dir: string): string[] => {
      let out: string[] = [];
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) out = out.concat(walk(full));
        else out.push(full);
      }
      return out;
    };

    const parts: string[] = [];
    let parsed = 0;
    const skipped: string[] = [];
    for (const f of walk(tmp)) {
      const rel = path.relative(tmp, f);
      const ext = path.extname(f).toLowerCase();
      if (!UPLOAD_LIMITS.textExtractExt.has(ext)) { skipped.push(rel); continue; }
      try {
        const text = await extractFromBuffer(f, fs.readFileSync(f));
        if (text.trim()) { parts.push(`===== ${rel} =====\n${text}`); parsed++; }
      } catch { skipped.push(rel); }
    }
    const noteParts = [`压缩包共解析 ${parsed} 个文件`];
    if (skipped.length) noteParts.push(`跳过 ${skipped.length} 个`);
    return { text: clip(parts.join('\n\n')), note: noteParts.join('，'), parsedFiles: parsed };
  } catch {
    return { text: '', note: `${label} 解压失败（可能已加密或损坏）。` };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
