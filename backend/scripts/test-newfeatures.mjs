const BASE = 'http://localhost:8787/api';
const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@demo.com', password: 'admin12345' }) })).json();
const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` };
const J = (p, b, m = 'POST') => fetch(`${BASE}${p}`, { method: m, headers: auth, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json());

// count
const cnt = await fetch(`${BASE}/sessions/meta/count`, { headers: auth }).then((r) => r.json());
console.log('会话数/上限:', cnt);

// 建两个会话 + 一个项目，测试批量移动 & 删除
const proj = await J('/projects', { name: '批量测试项目' });
const s1 = await J('/sessions', { title: '批量A' });
const s2 = await J('/sessions', { title: '批量B' });
const ids = [s1.session.id, s2.session.id];
console.log('新建会话:', ids, '项目:', proj.project.id);

const moved = await J('/sessions/batch/move', { ids, projectId: proj.project.id });
console.log('批量移动结果:', moved);
const after = await (await fetch(`${BASE}/projects`, { headers: auth })).json();
const inProj = after.sessions.filter((s) => ids.includes(s.id)).every((s) => s.project_id === proj.project.id);
console.log('两个会话都进项目了吗:', inProj);

const del = await J('/sessions/batch/delete', { ids });
console.log('批量删除结果:', del);

// 截断测试：建会话 -> 发两轮 -> 截断到第一条用户消息
const st = await J('/sessions', { title: '截断测试' });
const sid = st.session.id;
async function chat(msg) {
  const res = await fetch(`${BASE}/chat`, { method: 'POST', headers: auth, body: JSON.stringify({ sessionId: sid, message: msg, thinking: false }) });
  const txt = await res.text();
  const done = txt.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('data:')).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return null; } }).find((e) => e && e.type === 'done');
  return done;
}
const d1 = await chat('第一条消息');
await chat('第二条消息');
let msgs = await (await fetch(`${BASE}/sessions/${sid}/messages`, { headers: auth })).json();
console.log('两轮后消息数:', msgs.messages.length, '(应为4)');
// 截断到第一条用户消息（含）
const trunc = await J(`/sessions/${sid}/truncate`, { fromMessageId: d1.userMessageId });
console.log('截断删除条数:', trunc);
msgs = await (await fetch(`${BASE}/sessions/${sid}/messages`, { headers: auth })).json();
console.log('截断后消息数:', msgs.messages.length, '(应为0)');
// 清理
await J('/sessions/batch/delete', { ids: [sid] });
await fetch(`${BASE}/projects/${proj.project.id}`, { method: 'DELETE', headers: auth });
console.log('完成');
