export interface Agent {
  id: number;
  name: string;
  description: string;
  icon: string;
}

export interface Project {
  id: number;
  name: string;
  created_at: string;
}

export interface Session {
  id: number;
  project_id: number | null;
  title: string;
  agent_id: number | null;
  updated_at: string;
}

export interface Attachment {
  id: number;
  name: string;
}

export interface AgentStep {
  name: string;
  phase: 'running' | 'done' | 'error';
  summary?: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string | null;
  agent_id?: number | null;
  credits_cost?: number;
  attachments?: Attachment[];
  created_at?: string;
  // 前端临时态
  pending?: boolean;
  error?: string;
  steps?: AgentStep[]; // Agent 编排：技能调用步骤
}

export interface SessionArtifact {
  kind: string;
  data: any;
  updated_at?: string;
}

export interface ModelParams {
  thinking: boolean;
  effort: 'high' | 'max';
  temperature: number;
  model: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  priceInputCached: number;
  priceInputUncached: number;
  priceOutput: number;
}

export interface FilmOption {
  key: string;
  label: string;
  consequence?: string;
  recommended?: boolean;
}

export interface FilmOptions {
  question: string;
  dimension?: string;
  options: FilmOption[];
  exits?: string[];
  allowDescribe?: boolean;
}

// ---- 影视工作室结构化产出 ----
export interface FilmStyleDim { key: string; value: string; note?: string }
export interface FilmStyle {
  title?: string;
  dimensions: FilmStyleDim[];
  palette?: string[];      // 色值
  redlines?: string[];     // 风格红线
}

export interface FilmSegment { time?: string; label?: string; desc: string; camera?: string }
export interface FilmShot {
  no?: string;
  title?: string;
  duration?: string;
  segments?: FilmSegment[];  // 四段式
  prompt?: string;           // 可直接投喂视频模型的完整提示词
}
export interface FilmShots { shots: FilmShot[] }

export interface FilmShotItem { no?: string; size?: string; duration?: string; content: string; ref?: string }
export interface FilmShotlist { shots: FilmShotItem[] }

export type FilmPart =
  | { kind: 'md'; text: string }
  | { kind: 'options'; data: FilmOptions; synthesized?: boolean }
  | { kind: 'style'; data: FilmStyle }
  | { kind: 'shots'; data: FilmShots }
  | { kind: 'shotlist'; data: FilmShotlist };
