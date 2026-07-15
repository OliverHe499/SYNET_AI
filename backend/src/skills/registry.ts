import type { Skill, SkillContext } from './types.js';
import type { ToolSpec } from '../services/deepseek.js';
import { styleDirection } from './style-direction.js';
import { shotTimer } from './shot-timer.js';
import { storyboardPipeline } from './storyboard-pipeline.js';
import { assetPromptSkill } from './asset-prompt.js';
import { storyboardImages } from './storyboard-images.js';

// 编排器可调用的顶层技能（分镜专家在 storyboard_pipeline 内部调用，不单独暴露）
const ALL: Skill[] = [styleDirection, assetPromptSkill, storyboardPipeline, storyboardImages, shotTimer];
const BY_NAME = new Map<string, Skill>(ALL.map((s) => [s.name, s]));

export function getSkill(name: string): Skill | undefined {
  return BY_NAME.get(name);
}

/** 把一组技能名导出为 OpenAI tools 定义（未知名跳过）。 */
export function toolSpecsFor(names: string[]): ToolSpec[] {
  return names
    .map((n) => BY_NAME.get(n))
    .filter((s): s is Skill => !!s)
    .map((s) => ({
      type: 'function' as const,
      function: { name: s.name, description: s.description, parameters: s.parameters },
    }));
}

/** 已注册技能名集合（用于校验 agent 配置）。 */
export function knownSkillNames(): string[] {
  return [...BY_NAME.keys()];
}

export type { Skill, SkillContext };
