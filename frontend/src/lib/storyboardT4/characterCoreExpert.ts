import type { T4CharacterCore, T4PreAnalysis, T4ShotContext } from './types';
import { cleanText, findCharactersForShot, splitNames, truncateText } from './utils';

const shotLine = (ctx: T4ShotContext) => cleanText([ctx.shot.content, ctx.shot.dialogue].filter(Boolean).join(' '));

const firstSpeaker = (ctx: T4ShotContext) => splitNames(ctx.shot.character)[0] || '';

const goalForShot = (ctx: T4ShotContext, name?: string) => {
  const text = shotLine(ctx);
  if (ctx.shot.sourceType === '对白') {
    const speaker = firstSpeaker(ctx);
    if (name && speaker && name !== speaker) return '接收对方信息，维持关系位置';
    if (/分手|不屑|看什么看/.test(text)) return '划清关系并压制对方反应';
    if (/请问|在吗|下一位/.test(text)) return '发出询问或推进流程';
    return `把“${truncateText(ctx.shot.dialogue || ctx.shot.content, 20)}”说出口`;
  }
  if (ctx.shot.sourceType === '转场') return '完成位置或时间承接';
  if (/热吻|搂|亲/.test(text)) return '公开关系状态，刺激旁观者';
  if (/泥水|指节发白|简历|特写/.test(text)) return '让物件/身体状态替人物说话';
  if (/推开|拎着|走进|走出|上车|经过/.test(text)) return `完成动作落点：${truncateText(ctx.shot.content, 24)}`;
  if (/抬头|低头|停住|看见|听见/.test(text)) return '接收信息并发生情绪转向';
  return `完成动作落点：${truncateText(ctx.shot.content || ctx.shot.sceneRef, 24)}`;
};

const emotionForShot = (ctx: T4ShotContext, pre: T4PreAnalysis) => {
  const text = shotLine(ctx);
  if (/分手|不屑|热吻|泥水|指节发白/.test(text)) return '受辱/震动→压住→转为决心';
  if (/坚定|抬头/.test(text)) return '失落→凝住→坚定';
  if (/爷爷|李天成|小院/.test(text)) return '疲惫→放松警惕→被重新牵动';
  if (/危险|冲突|逼近|追|打|摔|血|死|杀|惊|吓/.test(text)) return '警觉上升→准备应对';
  if (pre.plotNode.includes('危险')) return '警觉上升';
  if (pre.plotNode.includes('情绪')) return '压住情绪到露出变化';
  if (ctx.shot.sourceType === '对白') return '表达目标与克制反应并存';
  return '随行动累积';
};

const obstacleForShot = (ctx: T4ShotContext) => {
  const text = shotLine(ctx);
  if (/分手|不屑|热吻|富二代/.test(text)) return '尊严受挫与对方挑衅';
  if (/泥水|简历|指节发白/.test(text)) return '情绪不能直接爆发，只能压在物件/身体上';
  if (/请问|在吗|下一位/.test(text)) return '信息未确认或对方未回应';
  if (/爷爷|小院|木门/.test(text)) return '熟悉关系里藏着未说出的压力';
  return '对方、环境或信息差限制反应';
};

const strategyForShot = (ctx: T4ShotContext) => {
  const text = shotLine(ctx);
  if (/分手|不屑|看什么看/.test(text)) return '用直接台词压住对方';
  if (/热吻|亲|搂/.test(text)) return '用亲密动作展示关系';
  if (/泥水|指节发白|特写/.test(text)) return '把情绪压到物件/身体细节';
  if (/抬头|坚定/.test(text)) return '由停顿转入决心';
  return ctx.shot.sourceType === '对白' ? '通过台词推进关系' : '通过可见动作推进情境';
};

const performanceNeedForShot = (ctx: T4ShotContext) => {
  if (ctx.shot.sourceType === '对白') return '完整：台词、停顿和听说关系都进入 T6';
  if (ctx.shot.sourceType === '转场') return '弱：只保留状态承接，不展开微表情';
  return '完整：动作起止、身体状态和反应节点进入 T6';
};

export const t4CharacterCoreExpert = (ctx: T4ShotContext, pre: T4PreAnalysis): T4CharacterCore => {
  const matched = findCharactersForShot(ctx.shot, ctx.characters);
  const names = matched.map((item) => item.name).filter(Boolean);
  if (!names.length) {
    return {
      names: [],
      characterCore: '无明确出场人物；人物内核不在本镜展开。',
      goalEmotion: `目的=${goalForShot(ctx)}；情绪=${emotionForShot(ctx, pre)}；表演需求=不进完整表演，只保留画面/环境/物件状态`,
    };
  }
  const core = matched.map((item) => {
    const identity = item.note || item.anchors || item.appearance || '沿用 T2 人物表';
    return `${item.name}：身份/关系=${truncateText(identity, 32)}；外在目的=${goalForShot(ctx, item.name)}；阻碍=${obstacleForShot(ctx)}；策略=${strategyForShot(ctx)}`;
  }).join('；');
  const goalEmotion = matched.map((item) => (
    `${item.name}：目的=${goalForShot(ctx, item.name)}；情绪=${emotionForShot(ctx, pre)}；阻碍=${obstacleForShot(ctx)}；策略=${strategyForShot(ctx)}；表演需求=${performanceNeedForShot(ctx)}`
  )).join('；');
  return { names, characterCore: core, goalEmotion };
};
