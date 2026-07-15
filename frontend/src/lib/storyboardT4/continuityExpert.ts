import type { T4CharacterCore, T4Continuity, T4PreAnalysis, T4ShotContext } from './types';
import { classifyShotAction, cleanText, findSceneForShot, inferVisibleAudibleElements, truncateText } from './utils';

const shotBeat = (ctx: T4ShotContext) => truncateText(ctx.shot.content || ctx.shot.dialogue || ctx.shot.sceneRef, 34);

const spatialBeat = (ctx: T4ShotContext, sceneName: string) => {
  const text = cleanText([ctx.shot.sceneRef, ctx.shot.content].filter(Boolean).join(' '));
  if (/写字楼|公司|街道|豪车|积水/.test(text)) return `落点=${sceneName}内的写字楼出口/街道/豪车动线`;
  if (/小院|木门|竹椅|院子|屋内/.test(text)) return `落点=${sceneName}内的木门、院内、竹椅关系`;
  if (/特写|简历|泥水|玉牌|罗盘|钥匙|木盒/.test(text)) return `落点=人物近身物件或关键道具状态`;
  if (/门口|楼下|屋内|车|桌|床|椅/.test(text)) return `落点=${truncateText(text, 34)}`;
  return `落点=${truncateText(ctx.shot.sceneRef || sceneName, 34)}`;
};

const transitionSummary = (ctx: T4ShotContext, subject: string, action: string) => [
  ctx.prev ? `上一=${truncateText(ctx.prev.content || ctx.prev.dialogue, 24)}` : '上一=无',
  `本镜=${subject}/${action}/${shotBeat(ctx)}`,
  ctx.next ? `下一=${truncateText(ctx.next.content || ctx.next.dialogue, 24)}` : '下一=无',
].join(' → ');

export const t4ContinuityExpert = (
  ctx: T4ShotContext,
  pre: T4PreAnalysis,
  characterCore: T4CharacterCore,
): T4Continuity => {
  const scene = findSceneForShot(ctx.shot, ctx.scenes);
  const sceneName = scene?.name || ctx.shot.sceneRef || '未命名场景';
  const action = classifyShotAction(ctx.shot);
  const spaceConsistency = [
    `场景=${sceneName}`,
    scene?.intExt && scene?.time ? `${scene.intExt}/${scene.time}` : scene?.intExt || scene?.time,
    spatialBeat(ctx, sceneName),
  ].filter(Boolean).join('；') || '空间关系待 T3 补齐后复核';
  const speaker = characterCore.names.join('、') || ctx.shot.character || '当前主体';
  const blockingConsistency = transitionSummary(ctx, speaker, action);
  return {
    scene,
    spaceConsistency,
    blockingConsistency,
    elements: inferVisibleAudibleElements(ctx.shot, ctx.characters, scene, ctx.upstream),
  };
};
