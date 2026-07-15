import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import Modal from '../components/Modal';

type Tab = 'overview' | 'agents' | 'models' | 'users' | 'settings' | 'tickets' | 'system';

export default function AdminPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('overview');

  return (
    <div className="admin-wrap">
      <div className="topbar">
        <span className="brand">🛠 管理员后台</span>
        <span className="spacer" />
        <button className="btn" onClick={() => navigate('/app')}>← 返回对话</button>
      </div>
      <div className="admin-tabs">
        {([['overview', '概览'], ['agents', 'Agent 管理'], ['models', '模型管理'], ['users', '用户管理'], ['settings', '积分 / 平台'], ['tickets', '意见反馈'], ['system', '系统状态']] as [Tab, string][]).map(
          ([k, label]) => (
            <button key={k} className={`admin-tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          )
        )}
      </div>
      <div className="admin-body">
        {tab === 'overview' && <Overview />}
        {tab === 'agents' && <AgentsAdmin />}
        {tab === 'models' && <ModelsAdmin />}
        {tab === 'users' && <UsersAdmin />}
        {tab === 'settings' && <SettingsAdmin />}
        {tab === 'tickets' && <TicketsAdmin />}
        {tab === 'system' && <SystemAdmin />}
      </div>
    </div>
  );
}

function Overview() {
  const [o, setO] = useState<any>(null);
  const [p, setP] = useState<any>(null);
  const [bal, setBal] = useState<{ isAvailable: boolean | null; balances: any[] } | null>(null);
  const [balErr, setBalErr] = useState('');
  const [balLoading, setBalLoading] = useState(false);

  useEffect(() => {
    api.get('/admin/overview').then((r) => setO(r.overview));
    api.get('/admin/platform').then(setP);
  }, []);

  const queryBalance = async () => {
    setBalLoading(true);
    setBalErr('');
    setBal(null);
    try {
      setBal(await api.get('/admin/platform/balance'));
    } catch (e: any) {
      setBalErr(e.message);
    } finally {
      setBalLoading(false);
    }
  };

  if (!o) return <div>加载中…</div>;
  return (
    <>
      <div className="grid-stats" style={{ marginBottom: 18 }}>
        <Stat n={o.users} l="用户数" />
        <Stat n={o.agents} l="Agent 数" />
        <Stat n={o.requests} l="对话请求数" />
        <Stat n={`${o.inTok}/${o.outTok}`} l="输入/输出 tokens" />
      </div>

      <div className="card">
        <h3>积分消耗</h3>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
          <div className="stat" style={{ flex: '1 1 180px' }}>
            <div className="num" style={{ color: 'var(--primary)' }}>{Number(o.credits).toFixed(2)}</div>
            <div className="lbl">总消耗积分（约 ¥{Number(o.yuan).toFixed(4)}）</div>
          </div>
        </div>
        <h4 style={{ margin: '6px 0 8px', fontSize: 13, color: 'var(--text-dim)' }}>按模型分类消耗</h4>
        <table className="tbl">
          <thead>
            <tr><th>模型</th><th>请求数</th><th>消耗积分</th><th>成本(元)</th><th>输入/输出 tokens</th></tr>
          </thead>
          <tbody>
            {(o.byModel ?? []).map((m: any) => (
              <tr key={m.model}>
                <td>{m.name || m.model}</td>
                <td>{m.requests}</td>
                <td><b>{Number(m.credits).toFixed(2)}</b></td>
                <td>{Number(m.yuan).toFixed(4)}</td>
                <td>{m.inTok}/{m.outTok}</td>
              </tr>
            ))}
            {(o.byModel ?? []).length === 0 && (
              <tr><td colSpan={5} style={{ color: 'var(--text-dim)' }}>暂无消耗</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {p && (
        <div className="card">
          <h3>平台 API（仅服务端持有）</h3>
          <div className="kv">
            <div className="k">base_url</div><div>{p.baseUrl}</div>
            <div className="k">API Key</div>
            <div>{p.apiKeyConfigured ? <span className="tag ok">已配置</span> : <span className="tag off">未配置（mock 演示）</span>}</div>
          </div>
          <h4 style={{ margin: '14px 0 8px', fontSize: 13, color: 'var(--text-dim)' }}>已接入模型</h4>
          <table className="tbl">
            <thead><tr><th>模型</th><th>ID</th><th>输入命中/未命中</th><th>输出</th><th>状态</th></tr></thead>
            <tbody>
              {(p.models ?? []).map((m: any) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td><code>{m.id}</code></td>
                  <td>{m.priceInputCached} / {m.priceInputUncached}</td>
                  <td>{m.priceOutput}</td>
                  <td>{m.enabled ? <span className="tag ok">启用</span> : <span className="tag off">停用</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 10 }}>
            API Key 仅存于服务端环境变量，任何接口都不会返回其内容。单价在「模型管理」页调整。
          </div>

          <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <button className="btn primary sm" onClick={queryBalance} disabled={balLoading || !p.apiKeyConfigured}>
              {balLoading ? '查询中…' : '查询平台 API 余额'}
            </button>
            {!p.apiKeyConfigured && (
              <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--text-dim)' }}>
                未配置 API Key，无法查询
              </span>
            )}
            {balErr && <div style={{ color: 'var(--danger)', marginTop: 10, fontSize: 13 }}>⚠ {balErr}</div>}
            {bal && (
              <div style={{ marginTop: 12 }}>
                <div style={{ marginBottom: 8, fontSize: 13 }}>
                  账户状态：{bal.isAvailable ? <span className="tag ok">可用</span> : <span className="tag off">不可用</span>}
                </div>
                <table className="tbl">
                  <thead><tr><th>币种</th><th>总余额</th><th>赠金余额</th><th>充值余额</th></tr></thead>
                  <tbody>
                    {bal.balances.length === 0 ? (
                      <tr><td colSpan={4} style={{ color: 'var(--text-dim)' }}>无余额信息</td></tr>
                    ) : (
                      bal.balances.map((b, i) => (
                        <tr key={i}>
                          <td>{b.currency}</td>
                          <td><b>{b.total_balance}</b></td>
                          <td>{b.granted_balance}</td>
                          <td>{b.topped_up_balance}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const Stat = ({ n, l }: { n: any; l: string }) => (
  <div className="stat"><div className="num">{n}</div><div className="lbl">{l}</div></div>
);

function AgentsAdmin() {
  const [agents, setAgents] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);

  const load = () => api.get('/admin/agents').then((r) => setAgents(r.agents));
  useEffect(() => { load(); }, []);

  const blank = { name: '', description: '', icon: '🤖', system_prompt: '', reasoning_effort: 'high', enabled: 1 };

  const save = async () => {
    if (editing.id) await api.patch(`/admin/agents/${editing.id}`, editing);
    else await api.post('/admin/agents', editing);
    setEditing(null);
    load();
  };
  const remove = async (a: any) => {
    if (!window.confirm(`删除 Agent「${a.name}」？`)) return;
    await api.del(`/admin/agents/${a.id}`);
    load();
  };

  return (
    <div className="card">
      <h3>Agent 管理 <button className="btn sm primary" style={{ marginLeft: 10 }} onClick={() => setEditing({ ...blank })}>+ 新增</button></h3>
      <table className="tbl">
        <thead><tr><th>图标</th><th>名称</th><th>简介</th><th>强度</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          {agents.map((a) => (
            <tr key={a.id}>
              <td>{a.icon}</td>
              <td>{a.name}</td>
              <td>{a.description}</td>
              <td>{a.reasoning_effort}</td>
              <td>{a.enabled ? <span className="tag ok">启用</span> : <span className="tag off">停用</span>}</td>
              <td>
                <button className="btn sm" onClick={() => setEditing({ ...a })}>编辑</button>{' '}
                <button className="btn sm danger" onClick={() => remove(a)}>删除</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {editing && (
        <Modal title={editing.id ? '编辑 Agent' : '新增 Agent'} onClose={() => setEditing(null)}
          footer={<>
            <button className="btn" onClick={() => setEditing(null)}>取消</button>
            <button className="btn primary" onClick={save}>保存</button>
          </>}>
          <div className="form-row"><label>名称</label><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
          <div className="form-row"><label>图标(emoji)</label><input value={editing.icon} onChange={(e) => setEditing({ ...editing, icon: e.target.value })} /></div>
          <div className="form-row"><label>简介</label><input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></div>
          <div className="form-row"><label>系统提示词<br /><small style={{ color: 'var(--text-dim)' }}>(源配置，永不下发用户)</small></label>
            <textarea value={editing.system_prompt} onChange={(e) => setEditing({ ...editing, system_prompt: e.target.value })} /></div>
          <div className="form-row"><label>思考强度</label>
            <select value={editing.reasoning_effort} onChange={(e) => setEditing({ ...editing, reasoning_effort: e.target.value })}>
              <option value="high">high</option><option value="max">max</option>
            </select></div>
          <div className="form-row"><label>状态</label>
            <select value={editing.enabled ? '1' : '0'} onChange={(e) => setEditing({ ...editing, enabled: Number(e.target.value) })}>
              <option value="1">启用</option><option value="0">停用</option>
            </select></div>
        </Modal>
      )}
    </div>
  );
}

function ModelsAdmin() {
  const [models, setModels] = useState<any[]>([]);
  const [savedId, setSavedId] = useState('');
  const load = () => api.get('/admin/models').then((r) => setModels(r.models));
  useEffect(() => { load(); }, []);

  const upd = (i: number, k: string, v: any) =>
    setModels((ms) => ms.map((m, idx) => (idx === i ? { ...m, [k]: v } : m)));
  const save = async (m: any) => {
    await api.patch(`/admin/models/${m.id}`, m);
    setSavedId(m.id);
    setTimeout(() => setSavedId(''), 1500);
  };
  const numStyle = { width: 80, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 8 };

  return (
    <div className="card">
      <h3>可选模型与单价（元 / 百万 tokens）</h3>
      <table className="tbl">
        <thead>
          <tr><th>模型 ID</th><th>显示名</th><th>输入·命中</th><th>输入·未命中</th><th>输出</th><th>启用</th><th>操作</th></tr>
        </thead>
        <tbody>
          {models.map((m, i) => (
            <tr key={m.id}>
              <td><code>{m.id}</code></td>
              <td><input value={m.name} onChange={(e) => upd(i, 'name', e.target.value)} style={{ width: 180, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 8 }} /></td>
              <td><input type="number" step="0.001" value={m.price_input_cached} onChange={(e) => upd(i, 'price_input_cached', e.target.value)} style={numStyle as any} /></td>
              <td><input type="number" step="0.001" value={m.price_input_uncached} onChange={(e) => upd(i, 'price_input_uncached', e.target.value)} style={numStyle as any} /></td>
              <td><input type="number" step="0.001" value={m.price_output} onChange={(e) => upd(i, 'price_output', e.target.value)} style={numStyle as any} /></td>
              <td><input type="checkbox" checked={!!m.enabled} onChange={(e) => upd(i, 'enabled', e.target.checked ? 1 : 0)} /></td>
              <td><button className="btn sm primary" onClick={() => save(m)}>{savedId === m.id ? '✓ 已保存' : '保存'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 10 }}>
        停用某模型后用户端将不再可选；默认模型在「积分 / 平台」页的 default_model 设置。改价后用户端「计算方式」实时更新。
      </div>
    </div>
  );
}

function UsersAdmin() {
  const [users, setUsers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState(''); // 实际提交的搜索词
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const load = () => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (query) params.set('q', query);
    api.get(`/admin/users?${params.toString()}`).then((r) => { setUsers(r.users); setTotal(r.total); });
  };
  useEffect(() => { load(); }, [page, query]);

  const doSearch = () => { setPage(1); setQuery(q.trim()); };

  const grant = async (u: any) => {
    const v = window.prompt(`为 ${u.email} 调整积分（正数增加 / 负数扣减）`, '10');
    if (v === null) return;
    await api.post(`/admin/users/${u.id}/credits`, { delta: Number(v) });
    load();
  };
  const toggle = async (u: any) => {
    const status = u.status === 'active' ? 'disabled' : 'active';
    await api.patch(`/admin/users/${u.id}/status`, { status });
    load();
  };

  return (
    <div className="card">
      <h3>用户管理</h3>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <input
          value={q}
          placeholder="按邮箱搜索…"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') doSearch(); }}
          style={{ flex: '0 0 280px', padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8 }}
        />
        <button className="btn" onClick={doSearch}>搜索</button>
        {query && <button className="btn" onClick={() => { setQ(''); setQuery(''); setPage(1); }}>清除</button>}
        <span style={{ marginLeft: 'auto', color: 'var(--text-dim)', fontSize: 13, alignSelf: 'center' }}>共 {total} 个用户</span>
      </div>
      <table className="tbl">
        <thead><tr><th>ID</th><th>邮箱</th><th>角色</th><th>状态</th><th>积分</th><th>操作</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.id}</td>
              <td>{u.email}</td>
              <td>{u.role}</td>
              <td>{u.status === 'active' ? <span className="tag ok">正常</span> : <span className="tag off">禁用</span>}</td>
              <td>{Number(u.credits).toFixed(2)}</td>
              <td>
                <button className="btn sm" onClick={() => grant(u)}>分配积分</button>{' '}
                {u.role !== 'admin' && (
                  <button className="btn sm" onClick={() => toggle(u)}>{u.status === 'active' ? '禁用' : '启用'}</button>
                )}
              </td>
            </tr>
          ))}
          {users.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>没有匹配的用户</td></tr>}
        </tbody>
      </table>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
        <button className="btn sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
        <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>第 {page} / {pages} 页</span>
        <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>下一页</button>
      </div>
    </div>
  );
}

function SettingsAdmin() {
  const [s, setS] = useState<Record<string, string> | null>(null);
  const [models, setModels] = useState<any[]>([]);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api.get('/admin/settings').then((r) => setS(r.settings));
    api.get('/admin/models').then((r) => setModels(r.models));
  }, []);
  if (!s) return <div>加载中…</div>;

  const f = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value });

  const save = async () => {
    const r = await api.put('/admin/settings', { settings: s });
    setS(r.settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="card">
      <h3>积分换算与默认参数</h3>
      <div className="form-row"><label>换算比例 (积分/元)</label><input value={s.credits_per_yuan} onChange={f('credits_per_yuan')} /></div>
      <div className="form-row"><label>计费精度</label><input value={s.credit_precision} onChange={f('credit_precision')} /></div>
      <div className="form-row"><label>新用户初始积分</label><input value={s.initial_credits} onChange={f('initial_credits')} /></div>
      <div className="form-row"><label>默认模型</label>
        <select value={s.default_model} onChange={(e) => setS({ ...s, default_model: e.target.value })}>
          {models.map((m) => <option key={m.id} value={m.id}>{m.name}（{m.id}）</option>)}
        </select></div>
      <div className="form-row"><label>允许用户切换模型</label>
        <select value={s.allow_model_switch} onChange={(e) => setS({ ...s, allow_model_switch: e.target.value })}>
          <option value="1">允许</option><option value="0">不允许</option>
        </select></div>
      <div className="form-row"><label>默认思考模式</label>
        <select value={s.thinking_default} onChange={(e) => setS({ ...s, thinking_default: e.target.value })}>
          <option value="enabled">enabled</option><option value="disabled">disabled</option>
        </select></div>
      <div className="form-row"><label>默认思考强度</label>
        <select value={s.effort_default} onChange={(e) => setS({ ...s, effort_default: e.target.value })}>
          <option value="high">high</option><option value="max">max</option>
        </select></div>
      <button className="btn primary" onClick={save}>保存设置</button>
      {saved && <span style={{ marginLeft: 12, color: 'var(--ok)' }}>✓ 已保存，用户端同步更新</span>}
      <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 12 }}>
        各模型的具体 token 单价请到「模型管理」页设置。
      </div>
    </div>
  );
}

function TicketsAdmin() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [filter, setFilter] = useState('');
  const [replyId, setReplyId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');

  const load = () => {
    const qs = filter ? `?status=${filter}` : '';
    api.get(`/admin/tickets${qs}`).then((r) => { setTickets(r.tickets); setOpenCount(r.openCount); });
  };
  useEffect(() => { load(); }, [filter]);

  const sendReply = async (id: number) => {
    if (!replyText.trim()) return;
    await api.post(`/admin/tickets/${id}/reply`, { reply: replyText.trim() });
    setReplyId(null); setReplyText('');
    load();
  };
  const close = async (id: number) => { await api.post(`/admin/tickets/${id}/close`, {}); load(); };

  const STATUS: Record<string, string> = { open: '待处理', replied: '已回复', closed: '已关闭' };

  return (
    <div className="card">
      <h3>意见反馈 / 工单（待处理 {openCount}）</h3>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {[['', '全部'], ['open', '待处理'], ['replied', '已回复'], ['closed', '已关闭']].map(([v, l]) => (
          <button key={v} className={`btn sm${filter === v ? ' primary' : ''}`} onClick={() => setFilter(v)}>{l}</button>
        ))}
      </div>
      <table className="tbl">
        <thead><tr><th>ID</th><th>用户</th><th>内容</th><th>状态</th><th>时间</th><th>操作 / 回复</th></tr></thead>
        <tbody>
          {tickets.map((t) => (
            <tr key={t.id}>
              <td>{t.id}</td>
              <td>{t.email}</td>
              <td style={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>
                {t.content}
                {t.reply && <div style={{ marginTop: 6, color: 'var(--primary)', fontSize: 12 }}>↳ 回复：{t.reply}</div>}
              </td>
              <td><span className={`tag ${t.status === 'open' ? 'off' : 'ok'}`}>{STATUS[t.status]}</span></td>
              <td style={{ fontSize: 12 }}>{t.created_at}</td>
              <td>
                {replyId === t.id ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} rows={2}
                      style={{ width: 220, padding: 6, border: '1px solid var(--border)', borderRadius: 8 }} placeholder="输入回复…" autoFocus />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn sm primary" onClick={() => sendReply(t.id)}>发送回复</button>
                      <button className="btn sm" onClick={() => { setReplyId(null); setReplyText(''); }}>取消</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button className="btn sm" onClick={() => { setReplyId(t.id); setReplyText(t.reply || ''); }}>{t.reply ? '修改回复' : '回复'}</button>{' '}
                    {t.status !== 'closed' && <button className="btn sm" onClick={() => close(t.id)}>关闭</button>}
                  </>
                )}
              </td>
            </tr>
          ))}
          {tickets.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>暂无工单</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function SystemAdmin() {
  const [sys, setSys] = useState<any>(null);
  const [err, setErr] = useState('');
  const load = () => api.get('/admin/system').then(setSys).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);
  if (err) return <div className="card" style={{ color: 'var(--danger)' }}>加载失败：{err}</div>;
  if (!sys) return <div>加载中…</div>;

  const fmtUptime = (s: number) => {
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return `${d ? d + '天' : ''}${h}时${m}分`;
  };
  const memPct = sys.osMem ? Math.round((1 - sys.osMem.freeMB / sys.osMem.totalMB) * 100) : 0;

  return (
    <>
      <div className="grid-stats" style={{ marginBottom: 18 }}>
        <Stat n={fmtUptime(sys.uptimeSec)} l="后端运行时长" />
        <Stat n={`${memPct}%`} l={`系统内存占用（${sys.osMem?.freeMB}/${sys.osMem?.totalMB}MB 空闲/总）`} />
        <Stat n={`${sys.mem.rssMB}MB`} l="Node 进程内存(RSS)" />
        <Stat n={sys.disk ? `${sys.disk.freeGB}/${sys.disk.totalGB}GB` : '—'} l="磁盘空闲/总" />
        <Stat n={sys.loadavg?.join(' / ')} l={`负载(1/5/15分) · ${sys.cpus}核`} />
        <Stat n={sys.realModel ? '真实模型' : 'mock'} l={`Node ${sys.node}`} />
      </div>

      <div className="card">
        <h3>今日用量</h3>
        <div className="kv">
          <div className="k">对话请求</div><div>{sys.today?.requests ?? 0} 次</div>
          <div className="k">消耗积分</div><div>{Number(sys.today?.credits ?? 0).toFixed(2)}</div>
          <div className="k">输出 tokens</div><div>{sys.today?.outTok ?? 0}</div>
        </div>
      </div>

      <div className="card">
        <h3>最近错误日志（最新 25 条）</h3>
        {sys.errors?.length ? (
          <pre style={{ background: '#1b1d27', color: '#e6e9f2', borderRadius: 10, padding: 14, overflowX: 'auto', fontSize: 12, lineHeight: 1.7, maxHeight: 320 }}>
            {sys.errors.join('\n')}
          </pre>
        ) : (
          <div style={{ color: 'var(--ok)' }}>✓ 暂无错误日志</div>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>每 10 秒自动刷新。</div>
    </>
  );
}
