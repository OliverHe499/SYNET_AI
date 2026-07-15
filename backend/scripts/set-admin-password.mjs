// 修改管理员密码（部署到公网后务必改掉默认密码）
// 用法：node scripts/set-admin-password.mjs <新密码> [邮箱，默认 admin@demo.com]
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.resolve(__dirname, '../data/app.db'));

const pw = process.argv[2];
const email = process.argv[3] || 'admin@demo.com';
if (!pw || pw.length < 8) {
  console.error('用法：node scripts/set-admin-password.mjs <至少8位的新密码> [邮箱]');
  process.exit(1);
}
const hash = bcrypt.hashSync(pw, 10);
const r = db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(hash, email);
console.log(r.changes ? `已更新 ${email} 的密码` : `未找到用户 ${email}`);
