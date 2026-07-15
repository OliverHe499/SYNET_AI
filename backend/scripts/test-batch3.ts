// 验证 Batch3：rar/7z 解压 + /admin/system。用 tsx 运行：node node_modules/tsx/dist/cli.mjs scripts/test-batch3.ts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractFile } from '../src/services/fileparse.js';
import { db } from '../src/db.js';
import { signToken } from '../src/middleware/auth.js';

// 1) 7z 解压解析
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-'));
fs.writeFileSync(path.join(dir, 'a.txt'), 'hello from a.txt');
fs.writeFileSync(path.join(dir, 'b.md'), '# 标题\n正文 b 内容');
let bin = '';
for (const c of ['7zz', '7za', '7z']) {
  try { execFileSync(c, ['i'], { stdio: 'ignore' }); bin = c; break; } catch { /* next */ }
}
console.log('7z 命令:', bin || '(未安装)');
if (bin) {
  const arc = path.join(dir, 't.7z');
  execFileSync(bin, ['a', '-bso0', '-bsp0', arc, path.join(dir, 'a.txt'), path.join(dir, 'b.md')]);
  const res = await extractFile(arc, 't.7z');
  console.log('  7z 解析文件数:', res.parsedFiles, '| note:', res.note);
  console.log('  含 a.txt 内容:', res.text.includes('hello from a.txt'), '| 含 b 内容:', res.text.includes('正文 b 内容'));
}

// 2) /admin/system（服务端直签 token，绕过验证码）
const admin = db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").get() as any;
const token = signToken(admin.id);
const sys: any = await fetch('http://127.0.0.1/api/admin/system', { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.json());
console.log('system: uptime', sys.uptimeSec, 's | osMem', JSON.stringify(sys.osMem), '| disk', JSON.stringify(sys.disk), '| today', JSON.stringify(sys.today), '| 错误条数', sys.errors?.length);
process.exit(0);
