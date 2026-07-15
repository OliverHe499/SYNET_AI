import type { ChatMessage } from '../services/deepseek.js';
import type { TokenUsage } from '../services/billing.js';

export type ArtifactKind =
  | 'style_lock'
  | 'style_presets'
  | 'asset_list'
  | 'character_bible'
  | 'continuity'
  | 'shot_table'
  | 'setup';

// 技能运行上下文：子-LLM 调用封装 + 参考懒加载 + 工件读写 + 进度上报
export interface SkillContext {
  sessionId: number;
  /** 跑一次聚焦的子-LLM 调用，usage 自动累加进本轮总用量 */
  runLLM(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): Promise<string>;
  /** 读 skills-source 里某技能的 SKILL.md */
  loadSkillDoc(skill: string): string;
  /** 读 skills-source 里的参考文件，相对 .claude/skills 的路径 */
  loadReference(relPath: string): string;
  /** 读会话工件（不存在返回 null） */
  getArtifact(kind: ArtifactKind): any | null;
  /** 写会话工件（事务内 upsert，并发 artifact_update 事件） */
  setArtifact(kind: ArtifactKind, data: any): void;
  /** 进度上报（转成 SSE 事件，前端可选渲染；当前 UI 忽略） */
  progress(ev: Record<string, unknown>): void;
  signal?: AbortSignal;
  model?: string;
}

export interface SkillResult {
  /** 回灌给编排器的结果文本 */
  result: string;
  /** 给前端/日志的一句话摘要 */
  summary: string;
  /** 终稿：直接把 result 作为本轮最终内容呈现，不再回灌编排器二次生成（省 token、保原样） */
  final?: boolean;
}

export interface Skill {
  name: string; // 工具名（function name，用下划线）
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
  kind: 'llm' | 'code';
  run(args: any, ctx: SkillContext): Promise<SkillResult>;
}
