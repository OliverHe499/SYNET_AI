import type { T4RawShot, T4CharacterProfile, T4SceneSetup, T4ShotBasis, T4ShotContext, T4UpstreamContext } from './types';
import { t4CharacterCoreExpert } from './characterCoreExpert';
import { t4ContinuityExpert } from './continuityExpert';
import { t4PreAnalysisExpert } from './preAnalysisExpert';
import { t4ShotTaskExpert } from './shotTaskExpert';
import { uniqueList } from './utils';

const buildContext = (
  shot: T4RawShot,
  index: number,
  allShots: T4RawShot[],
  characters: T4CharacterProfile[],
  scenes: T4SceneSetup[],
  upstream: T4UpstreamContext,
): T4ShotContext => ({
  shot,
  index,
  allShots,
  prev: allShots[index - 1],
  next: allShots[index + 1],
  characters,
  scenes,
  upstream,
});

const aestheticAdvice = (aesthetic: string) => {
  if (aesthetic.includes('关系')) return '保留人物距离、视线和权力变化';
  if (aesthetic.includes('悬念')) return '延迟揭示关键信息，避免提前解释';
  if (aesthetic.includes('连续')) return '保持动作/空间连续，让因果清楚';
  if (aesthetic.includes('情绪')) return '让情绪有可见或可听载体';
  if (aesthetic.includes('空间')) return '空间关系承担叙事，不牺牲方位清晰';
  return '低介入表达，事件和人物关系优先';
};

const clarityFor = (informationType: string) => {
  if (informationType.includes('线索')) return '暗示可读';
  if (informationType.includes('情绪')) return '观众能读出';
  if (informationType.includes('对白')) return '必须听清';
  if (informationType.includes('空间')) return '方位清楚';
  return '信息清楚';
};

export const makeT4ShotBases = (
  rawShots: T4RawShot[] = [],
  characters: T4CharacterProfile[] = [],
  scenes: T4SceneSetup[] = [],
  upstream: T4UpstreamContext = {},
): T4ShotBasis[] => rawShots.map((shot, index, allShots) => {
  const ctx = buildContext(shot, index, allShots, characters, scenes, upstream);
  const pre = t4PreAnalysisExpert(ctx);
  const task = t4ShotTaskExpert(ctx, pre);
  const character = t4CharacterCoreExpert(ctx, pre);
  const continuity = t4ContinuityExpert(ctx, pre, character);
  return {
    rawShotId: shot.id,
    task_aesthetic: `${task.narrativeAesthetic}：${aestheticAdvice(task.narrativeAesthetic)}`,
    task_main: uniqueList([
      `主任务=${task.mainTask}`,
      task.secondaryTasks.length ? `次任务=${task.secondaryTasks.join('、')}` : '',
      `清晰度=${clarityFor(pre.informationType)}`,
    ]).join('；'),
    character_core: character.characterCore,
    character_goal_emotion: character.goalEmotion,
    space_consistency: continuity.spaceConsistency,
    blocking_consistency: continuity.blockingConsistency,
    plot_node: `${pre.plotNode}；信息类型=${pre.informationType}`,
    core_information: pre.coreInformation,
    elements: continuity.elements,
    narrative_viewpoint: uniqueList([task.narrativeViewpoint, task.shotSpaceTendency]).join('；'),
    shot_interest: task.shotInterest,
    expert: '分镜依据专家',
  };
});

export const t4RulePriorityNote = [
  '需求文档优先：T4 只展示逐镜依据，不展示固定规章声明。',
  'film-agent 优先项：九维分析、主任务唯一、人物内核独立、连续性按镜头复用。',
  '本项目保留项：沿用现有 T4 字段结构，表格展示隐藏全局性内容。',
].join('\n');
