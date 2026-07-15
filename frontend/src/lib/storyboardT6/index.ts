import { t6PerformanceDesignExpert } from './performanceExpert';
import { t6VisualDesignExpert } from './visualExpert';
import { clean, stripTableReferences } from './helpers';
import type { T6Context, T6FinalStoryboardShot, T6Performance, T6VisualResult } from './types';

export const t6RulePriorityNote = {
  rules: '需求文档 T6 字段结构优先；对比 film-agent 后择优采用：视觉用“初始帧→关键帧→结束空间”连续性，表演用“人人有戏、可见性裁剪、动作起点→过程→终点、台词不新增、语气五维”。最终表只写结果，不写前表引用链。',
  inputs: ['T5 分镜内容', 'T4 九维依据', 'T3 场景空间锚点', 'T2 人物锚点', '项目前置设定', '导演风格表', '视频类型', '上一镜结束空间'],
};

export const sanitizeT6FinalShot = (shot: T6FinalStoryboardShot): T6FinalStoryboardShot => ({
  ...shot,
  shotSize: stripTableReferences(shot.shotSize),
  initFrame: stripTableReferences(shot.initFrame),
  keyFrame: stripTableReferences(shot.keyFrame),
  endSpatial: stripTableReferences(shot.endSpatial),
  lighting: stripTableReferences(shot.lighting),
  camera: stripTableReferences(shot.camera),
  performance: {
    action: stripTableReferences(shot.performance?.action),
    microExpression: stripTableReferences(shot.performance?.microExpression),
    dialogue: clean(shot.performance?.dialogue),
    tone: stripTableReferences(shot.performance?.tone),
  },
  finalPrompt: sanitizePromptText(shot.finalPrompt),
});

const sanitizePromptText = (value?: string | number | null) => stripTableReferences(value)
  .replace(/主动作：/g, '')
  .replace(/辅助动作：/g, '')
  .replace(/微动作：/g, '')
  .replace(/动作走完后?停住/g, '动作走完后顺势收住')
  .replace(/动作收尾时停住/g, '动作收尾时顺势收住')
  .replace(/突然停住/g, '突然收住')
  .replace(/停住/g, '收住')
  .replace(/停下/g, '收住')
  .replace(/静止/g, '保持稳定')
  .replace(/定格/g, '收束')
  .replace(/凝固/g, '保持')
  .replace(/暂停/g, '短暂收住')
  .replace(/；{2,}/g, '；')
  .replace(/。{2,}/g, '。')
  .trim();

const promptSentence = (value?: string | number | null) => {
  const text = sanitizePromptText(value);
  if (!text) return '';
  return /[。！？!?]$/.test(text) ? text : `${text}。`;
};

const dialogueNarrative = (dialogue: string, tone: string) => {
  const text = clean(dialogue);
  if (!text) return '';
  const match = text.match(/^([^:：]{1,18})[:：]\s*(.+)$/);
  const rawSpeaker = clean(match?.[1] || '');
  const rawBody = clean(match?.[2] || text);
  let body = rawBody
    .replace(/[（(]\s*(?:VO|OS|画外|画外声|内心|旁白)\s*[）)]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const stageTone = clean(body.match(/^[（(]([^）)]+)[）)]/)?.[1]);
  body = body.replace(/^[（(][^）)]+[）)]\s*/, '').trim();
  const toneText = sanitizePromptText(tone)
    .replace(/^无$/, '')
    .replace(/^画外声，?/, '')
    .replace(/，句尾收住。?$/, '，句尾收住')
    .trim();
  const fullTone = clean([stageTone, toneText].filter(Boolean).join('，'));
  const offscreen = /VO|OS|画外|旁白|内心/.test(`${rawSpeaker} ${rawBody}`);
  const speaker = rawSpeaker.replace(/作为声音层|声音层|VO|OS|画外声|画外|旁白|内心/g, '').trim();
  if (offscreen) {
    const voiceName = speaker || (/内心|OS/.test(`${rawSpeaker} ${rawBody}`) ? '内心声' : '画外声');
    return clean(`${voiceName}作为声音层出现：“${body}”${fullTone ? `，${fullTone}` : ''}`);
  }
  return clean(`${speaker || '说话者'}说：“${body}”${fullTone ? `，${fullTone}` : ''}`);
};

const performanceNarrative = (performance: T6Performance) => {
  const action = sanitizePromptText(performance.action)
    .replace(/([^；。]{1,18})：/g, '$1')
    .replace(/；/g, '，');
  const micro = sanitizePromptText(performance.microExpression)
    .replace(/([^；。]{1,18})：/g, '$1')
    .replace(/；/g, '，');
  const speech = dialogueNarrative(performance.dialogue, performance.tone);
  return clean([action, micro, speech].filter(Boolean).join('。'));
};

const makeShotPromptLine = (
  visual: T6VisualResult,
  performance: T6Performance,
  index: number,
) => {
  const keyFrame = visual.keyFrame ? `运动后的关键画面为${visual.keyFrame}` : '';
  const process = clean([
    sanitizePromptText(visual.camera),
    performanceNarrative(performance),
  ].filter(Boolean).join('。'));
  const duration = Math.max(1, Math.round(Number(visual.duration) || 4));
  const body = [
    `分镜${index + 1}，[0-${duration}秒]。`,
    promptSentence(`初始帧是${visual.initFrame}`),
    promptSentence(keyFrame),
    promptSentence(visual.lighting),
    promptSentence(process),
    visual.endSpatial ? promptSentence(`结束时${visual.endSpatial}`) : '',
  ].filter(Boolean).join('\n');
  return sanitizePromptText(body);
};

export const makeT6FinalShots = (ctx: T6Context): T6FinalStoryboardShot[] => {
  let previousEndSpatial = '';
  return ctx.contents.map((content, index) => {
    const visual = t6VisualDesignExpert(ctx, content, index, previousEndSpatial);
    const performance = t6PerformanceDesignExpert(ctx, content, visual);
    previousEndSpatial = visual.endSpatial;
    const finalPrompt = makeShotPromptLine(visual, performance, index);
    return sanitizeT6FinalShot({
      shotContentId: content.id,
      ...visual,
      performance,
      finalPrompt,
      visualExpert: '视觉设计专家',
      perfExpert: '表演设计专家',
    });
  });
};

export type {
  T6Context,
  T6FinalStoryboardShot,
  T6Performance,
  T6RawShot,
  T6CharacterProfile,
  T6SceneSetup,
  T6ShotBasis,
  T6ShotContent,
  T6StyleTable,
} from './types';
