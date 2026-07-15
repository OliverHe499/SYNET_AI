// 验证：影视工作室 agent 在请用户拍板时是否输出 film-options 块
const BASE = 'http://localhost:8787/api';
const login = await (await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@demo.com', password: 'admin12345' }) })).json();
const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` };
const s = await (await fetch(`${BASE}/sessions`, { method: 'POST', headers: auth, body: JSON.stringify({ agentId: 4 }) })).json();

const msg = process.argv[2] || '我想做一个30秒悬疑短片，主角深夜回家发现门虚掩着。帮我开始定调。';
const res = await fetch(`${BASE}/chat`, { method: 'POST', headers: auth, body: JSON.stringify({ sessionId: s.session.id, agentId: 4, message: msg, thinking: false }) });
const reader = res.body.getReader();
const dec = new TextDecoder();
let full = '', content = '';
while (true) { const { done, value } = await reader.read(); if (done) break; full += dec.decode(value, { stream: true }); }
for (const line of full.split('\n')) { const t = line.trim(); if (!t.startsWith('data:')) continue; try { const e = JSON.parse(t.slice(5)); if (e.type === 'content') content += e.text; } catch {} }

const m = content.match(/```film-options\s*([\s\S]*?)```/);
console.log('=== 是否含 film-options 块:', !!m, '===');
if (m) {
  try {
    const obj = JSON.parse(m[1].trim());
    console.log('问题:', obj.question);
    console.log('维度:', obj.dimension);
    console.log('选项:', obj.options.map(o => `${o.key}.${o.label}${o.recommended ? '(荐)' : ''}`).join(' | '));
    console.log('出口:', obj.exits);
    console.log('JSON 合法: 是');
  } catch (e) { console.log('JSON 解析失败:', e.message, '\n原文:', m[1].slice(0, 300)); }
}
console.log('\n--- 正文前 200 字 ---\n', content.replace(/```film-options[\s\S]*```/, '[film-options块]').slice(0, 200));
