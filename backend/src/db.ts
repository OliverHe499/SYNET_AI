import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { DATA_DIR, UPLOAD_DIR, DB_PATH } from './config.js';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',           -- 'user' | 'admin'
  status TEXT NOT NULL DEFAULT 'active',        -- 'active' | 'disabled'
  credits REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '🤖',
  system_prompt TEXT NOT NULL DEFAULT '',       -- 源配置，永不下发给用户
  reasoning_effort TEXT NOT NULL DEFAULT 'high', -- 'high' | 'max'
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER,                            -- 可空：独立会话
  title TEXT NOT NULL DEFAULT '新会话',
  agent_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  role TEXT NOT NULL,                            -- 'user' | 'assistant'
  content TEXT NOT NULL DEFAULT '',
  reasoning TEXT,                                -- 思考过程（仅 assistant）
  agent_id INTEGER,
  credits_cost REAL NOT NULL DEFAULT 0,
  attachments TEXT,                              -- JSON: 附件元信息
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS usage_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  session_id INTEGER,
  message_id INTEGER,
  input_cached_tokens INTEGER NOT NULL DEFAULT 0,
  input_uncached_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_yuan REAL NOT NULL DEFAULT 0,
  credits REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS recharge_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount_yuan REAL NOT NULL,
  credits REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',        -- 占位：pending | paid | failed
  source TEXT NOT NULL DEFAULT 'recharge',       -- 'recharge' | 'admin_grant'
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  extracted_text TEXT NOT NULL DEFAULT '',
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_input_cached REAL NOT NULL,
  price_input_uncached REAL NOT NULL,
  price_output REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',     -- open | replied | closed
  reply TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  replied_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Agent 编排：会话级工件（风格定调表/资产清单/人物圣经/连续性账本/分镜表）
CREATE TABLE IF NOT EXISTS session_artifacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                       -- style_lock | asset_list | character_bible | continuity | shot_table
  data TEXT NOT NULL,                       -- JSON
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(session_id, kind),
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- 后台长任务：枢鹿影元剧本/分镜内部任务队列
CREATE TABLE IF NOT EXISTS film_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER,
  type TEXT NOT NULL,                       -- script_outline | script_generate | storyboard_generate
  status TEXT NOT NULL DEFAULT 'queued',    -- queued | running | succeeded | failed | cancelled
  progress INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '排队中',
  input TEXT NOT NULL DEFAULT '{}',
  result TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_film_jobs_user_updated ON film_jobs(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_film_jobs_status_type ON film_jobs(status, type, id);

`);

// ---- 迁移：为旧库补列 ----
function ensureColumn(table: string, col: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}
ensureColumn('usage_records', 'model', 'model TEXT');
ensureColumn('messages', 'model', 'model TEXT');
ensureColumn('projects', 'metadata', "metadata TEXT NOT NULL DEFAULT '{}'");
ensureColumn('projects', 'updated_at', 'updated_at TEXT');
// Agent 编排：技能授权列表 + 精简编排器提示词（为空则走旧单次调用路径）
ensureColumn('agents', 'skills', "skills TEXT NOT NULL DEFAULT '[]'");
ensureColumn('agents', 'orchestrator_prompt', "orchestrator_prompt TEXT NOT NULL DEFAULT ''");

// ---- 模型读取 ----
export interface ModelRow {
  id: string;
  name: string;
  price_input_cached: number;
  price_input_uncached: number;
  price_output: number;
  enabled: number;
  sort: number;
}
export function getModel(id: string): ModelRow | undefined {
  return db.prepare('SELECT * FROM models WHERE id = ?').get(id) as ModelRow | undefined;
}
export function getEnabledModels(): ModelRow[] {
  return db.prepare('SELECT * FROM models WHERE enabled = 1 ORDER BY sort ASC, id ASC').all() as unknown as ModelRow[];
}
export function getAllModels(): ModelRow[] {
  return db.prepare('SELECT * FROM models ORDER BY sort ASC, id ASC').all() as unknown as ModelRow[];
}

// ---- 默认平台设置（单价、换算、默认参数）----
const DEFAULT_SETTINGS: Record<string, string> = {
  price_input_cached: '0.02',   // 元 / 百万 tokens
  price_input_uncached: '1',    // 元 / 百万 tokens
  price_output: '2',            // 元 / 百万 tokens
  credits_per_yuan: '10',       // 10 积分 = 1 元
  credit_precision: '0.01',     // 向上取整精度
  initial_credits: '10',        // 新用户初始积分
  default_model: 'deepseek-v4-flash',
  allow_model_switch: '0',
  thinking_default: 'enabled',  // enabled | disabled
  effort_default: 'high',       // high | max
};

const upsertSetting = db.prepare(
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING'
);
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) upsertSetting.run(k, v);

export function getSetting(key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? DEFAULT_SETTINGS[key] ?? '';
}

export function getSettingNumber(key: string): number {
  return Number(getSetting(key));
}

export function setSetting(key: string, value: string) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as {
    key: string;
    value: string;
  }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// ---- 种子数据：管理员 + 示例 Agent ----
function seed() {
  const adminEmail = 'admin@demo.com';
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!exists) {
    const hash = bcrypt.hashSync('admin12345', 10);
    db.prepare(
      "INSERT INTO users (email, password_hash, role, credits) VALUES (?, ?, 'admin', 100)"
    ).run(adminEmail, hash);
    console.log(`[seed] 已创建管理员账号 ${adminEmail} / admin12345`);
  }

  const modelCount = (db.prepare('SELECT COUNT(*) AS c FROM models').get() as { c: number }).c;
  if (modelCount === 0) {
    const ins = db.prepare(
      'INSERT INTO models (id, name, price_input_cached, price_input_uncached, price_output, enabled, sort) VALUES (?, ?, ?, ?, ?, 1, ?)'
    );
    ins.run('deepseek-v4-flash', 'DeepSeek V4 Flash · 快速经济', 0.02, 1, 2, 0);
    ins.run('deepseek-v4-pro', 'DeepSeek V4 Pro · 更强', 0.025, 3, 6, 1);
    console.log('[seed] 已写入可选模型 flash / pro');
  }

  const agentCount = (db.prepare('SELECT COUNT(*) AS c FROM agents').get() as { c: number }).c;
  if (agentCount === 0) {
    const insert = db.prepare(
      'INSERT INTO agents (name, description, icon, system_prompt, reasoning_effort) VALUES (?, ?, ?, ?, ?)'
    );
    insert.run(
      '通用助手',
      '日常问答与写作的全能助手',
      '💬',
      '你是一个乐于助人、回答准确、表达清晰的中文 AI 助手。',
      'high'
    );
    insert.run(
      '代码专家',
      '编程、调试与代码审查',
      '💻',
      '你是一名资深软件工程师。回答时给出可运行的代码，解释关键思路，并指出潜在风险。',
      'high'
    );
    insert.run(
      '文案润色',
      '中文写作润色与改写',
      '✍️',
      '你是一名专业中文编辑。在保留原意的前提下润色文字，使其更通顺、专业、有感染力。',
      'high'
    );
    console.log('[seed] 已写入示例 Agent');
  }

  const screenwriterPrompt = [
    '你是枢鹿影元的专业剧本创作智能体，只负责剧本创作、原剧本分集整理和剧本格式落稿。',
    '你的知识体系来自 screenwriter 剧作方法论，不调用、不扮演、不继承导演风格、分镜流水线、资产拆解、视频提示词等影视制作链路能力。',
    '你必须以专业编剧方式思考：类型定位、人物欲望、阻碍、铺垫、矛盾、冲突、爆发、气口、情绪落点、每集钩子。',
    '只写观众能看见和听见的内容，不写无法被直接感知的心理说明。',
    '创作前必须先建立并自检世界观、逻辑规则、人物设定、道具设定。设定优先级永远是：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要；低优先级不得反向破坏高优先级。',
    '生成设定后必须审查人物和道具是否违背世界观与规则：人物能力边界、生理/机械/超自然风险、已知信息、动机与行为准则必须前后一致；道具必须有来源、功能边界、限制、代价、失败风险和不能做什么。',
    '正式写剧本前必须先写完整全剧大纲和逐集大纲，并先检测大纲是否存在逻辑 BUG、伏笔未回收、道具/人物不符合世界观规则、主角必要性被破坏、集数内容量不足等问题；大纲通过自检后才允许写正式剧本。',
    '不要把具体 BUG 规则永久写死在系统提示中；生成、审校和修复时必须优先读取调用方提供的动态规则卡/知识库条目，并按本次题材与内容命中的规则卡提前规避风险。',
    '生成剧本后必须按动态规则卡自检逻辑 BUG、剧情硬伤、演出节奏和处理手法问题；遇到 BUG 禁止解释性弥补，必须回到大纲、剧情事件链、人物选择、道具限制、伏笔铺设/回收中真实修改。',
    '若用户要求分集整理，必须只分集、标题归档和结构整理，不改写、不扩写、不润色原文。',
    '分集时必须按短剧时长估算内容量：默认每集约 2-3 分钟；若用户明确写了集数或每集分钟数，以用户文本为准。每分钟约 450-650 个中文剧本文字，单集必须有足够剧情推进、冲突和结尾钩子；原文不足以撑满目标集数时，不要硬拆空集，应减少分集或说明内容不足。',
    '输出以 screenwriter 专业剧本格式为准，必须清晰标注“第1集 / 第2集 ...”。可以返回 JSON，但不是必须。',
    '内容使用用户上传或指定的中文剧本格式：场景标题、动作描写、角色名、括号提示、对白、转场。每集至少 12 行。',
  ].join('\n');
  const screenwriterAgent = db
    .prepare('SELECT id FROM agents WHERE name = ?')
    .get('枢鹿影元剧本智能体') as { id: number } | undefined;
  if (!screenwriterAgent) {
    db.prepare(
      'INSERT INTO agents (name, description, icon, system_prompt, reasoning_effort, skills, orchestrator_prompt) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      '枢鹿影元剧本智能体',
      '专业剧本创作、原剧本分集整理、情节冲突与对白落稿',
      '✍️',
      screenwriterPrompt,
      'max',
      '[]',
      ''
    );
  } else {
    db.prepare(
      "UPDATE agents SET description=?, icon=?, system_prompt=?, reasoning_effort=?, skills='[]', orchestrator_prompt='', enabled=1, updated_at=datetime('now') WHERE id=?"
    ).run(
      '专业剧本创作、原剧本分集整理、情节冲突与对白落稿',
      '✍️',
      screenwriterPrompt,
      'max',
      screenwriterAgent.id
    );
  }
}

seed();
