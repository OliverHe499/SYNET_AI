import type { T4PreAnalysis, T4ShotContext } from './types';
import { classifyShotAction, cleanText, previousNextSummary, shotText, truncateText } from './utils';

const inferPlotNode = (ctx: T4ShotContext) => {
  const text = shotText(ctx.shot);
  if (ctx.index === 0) return '开场建立';
  if (ctx.shot.sourceType === '转场') return '段落衔接';
  if (ctx.shot.sourceType === '对白') return /分手|秘密|真相|告诉|问|为什么|请问/.test(text) ? '关系/信息推进' : '关系态度显现';
  if (/危险|冲突|逼近|追|打|摔|血|死|杀|惊|吓/.test(text)) return '危险/冲突显现';
  if (/发现|看见|听见|忽然|突然|原来|秘密|真相/.test(text)) return '信息揭示';
  if (/分手|不屑|轻蔑|脸色|热吻|泥水|指节发白|坚定|低头|叹|笑|哭/.test(text)) return '情绪反应';
  if (/特写|玉牌|罗盘|钥匙|木盒|简历|泥水/.test(text)) return '线索/后果呈现';
  if (ctx.index >= ctx.allShots.length - 2) return '段落收束';
  return '行动推进';
};

const inferInformationType = (ctx: T4ShotContext) => {
  if (ctx.shot.sourceType === '对白') return '对白信息';
  if (ctx.shot.sourceType === '转场') return '空间时间信息';
  const action = classifyShotAction(ctx.shot);
  if (action.includes('物件')) return '线索信息';
  if (action.includes('反应')) return '情绪信息';
  return '行动信息';
};

export const t4PreAnalysisExpert = (ctx: T4ShotContext): T4PreAnalysis => {
  const text = shotText(ctx.shot);
  const plotNode = inferPlotNode(ctx);
  const informationType = inferInformationType(ctx);
  const surfaceEvent = truncateText(ctx.shot.dialogue || ctx.shot.content || ctx.shot.sceneRef, 80);
  const relation = previousNextSummary(ctx.prev, ctx.next);
  const action = classifyShotAction(ctx.shot);
  const coreInformation = ctx.shot.sourceType === '对白'
    ? `台词信息：${truncateText(ctx.shot.dialogue || ctx.shot.content, 46)}；作用=改变人物关系或观众认知`
    : action.includes('物件')
      ? `线索/后果：${truncateText(ctx.shot.content || ctx.shot.sceneRef, 52)}`
      : action.includes('关系')
        ? `关系变化：${truncateText(ctx.shot.content || ctx.shot.sceneRef, 52)}`
        : action.includes('反应')
          ? `情绪转折：${truncateText(ctx.shot.content || ctx.shot.sceneRef, 52)}`
          : `动作结果：${truncateText(ctx.shot.content || ctx.shot.sceneRef, 52)}`;
  const secondaryInformation = [
    ctx.shot.sceneRef && `所在场景：${ctx.shot.sceneRef}`,
    relation,
  ].filter(Boolean).slice(0, 3);
  const deepMeaning = ctx.shot.sourceType === '对白'
    ? '对白背后的态度、关系位置和信息差必须成立，但不替后续表演专家写动作'
    : '动作或空间变化背后的因果关系必须清楚，但不提前决定景别、构图和运镜';
  return {
    plotNode,
    necessity: text.length > 0 ? '保留：承担独立可见/可听信息' : '待补：缺少可见/可听信息',
    informationType,
    coreInformation,
    secondaryInformation,
    surfaceEvent,
    deepMeaning,
    keepReason: `按需求文档先做九维依据，本镜属于${informationType}，下游只复用不重新臆测。`,
  };
};
