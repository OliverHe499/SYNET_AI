import type { OrganizerStyleTable } from './types';

const clean = (value?: string | string[] | null) => Array.isArray(value)
  ? value.filter(Boolean).join('、')
  : String(value || '').trim();

export type ShotOrganizationStylePolicy = {
  videoType: string;
  intervention: '低介入' | '中介入' | '高介入';
  splitBias: '克制拆分' | '均衡拆分' | '高密度拆分';
  emptyShotBias: '少补空镜' | '按需补空镜' | '允许空镜留白';
  reactionBias: '少补反应镜' | '按情绪点补反应镜' | '强化反应镜';
  motionMergeBias: '避免炫技合并' | '允许服务叙事的运动合并' | '鼓励风格化运动合并';
  note: string;
};

export const summarizeStyleTable = (styleTable?: OrganizerStyleTable) => [
  clean(styleTable?.styleName),
  clean(styleTable?.style_words?.genre),
  clean(styleTable?.type_tone?.genre),
  clean(styleTable?.type_tone?.tone),
  clean(styleTable?.type_tone?.voice),
  clean(styleTable?.rhythm?.speed),
  clean(styleTable?.rhythm?.beat),
  clean(styleTable?.rhythm?.keyPoint),
  clean(styleTable?.camera?.tendency),
  clean(styleTable?.cut?.tendency),
  clean(styleTable?.performance?.tendency),
  clean(styleTable?.production?.videoType),
  clean(styleTable?.redlines),
].filter(Boolean).join('；');

export const buildShotOrganizationPolicy = (styleTable?: OrganizerStyleTable): ShotOrganizationStylePolicy => {
  const text = summarizeStyleTable(styleTable);
  const videoType = clean(styleTable?.production?.videoType) || '短剧';
  const restrained = /写实|冷峻|克制|纪实|生活|自然|少运动|稳定|沉稳|避免炫技|节制|低介入|无\/极轻|真人/.test(text);
  const kinetic = /快|强节奏|追踪|动作|运动|手持|推拉|甩|摇|跟拍|长镜头|一镜到底|炫|风格化|主观|奇观|预告|广告|MV|短视频|竖屏|动画|3D|2D/.test(text);
  const shortForm = /短视频|预告|广告|MV|竖屏|宣传/.test(videoType + text);
  const animation = /动画|2D|3D|游戏|虚拟|CG/.test(videoType + text);
  if (restrained && !shortForm && !animation) {
    return {
      videoType,
      intervention: '低介入',
      splitBias: '均衡拆分',
      emptyShotBias: '按需补空镜',
      reactionBias: '按情绪点补反应镜',
      motionMergeBias: '避免炫技合并',
      note: `视频类型=${videoType}；风格表偏写实/克制，镜头组织优先保证剧情清晰、动作因果和反应落点，不为炫技强行合并。`,
    };
  }
  if (kinetic || shortForm || animation) {
    return {
      videoType,
      intervention: shortForm || kinetic ? '高介入' : '中介入',
      splitBias: shortForm ? '高密度拆分' : '均衡拆分',
      emptyShotBias: shortForm ? '少补空镜' : '按需补空镜',
      reactionBias: shortForm ? '少补反应镜' : '按情绪点补反应镜',
      motionMergeBias: '允许服务叙事的运动合并',
      note: `视频类型=${videoType}；风格表/视频类型允许更强镜头介入，但运动合并必须承接同一空间、同一动作链或明确转场任务。`,
    };
  }
  return {
    videoType,
    intervention: '中介入',
    splitBias: '均衡拆分',
    emptyShotBias: '按需补空镜',
    reactionBias: '按情绪点补反应镜',
    motionMergeBias: '允许服务叙事的运动合并',
    note: `视频类型=${videoType}；风格表未强限制，采用均衡组织：信息密度高则拆，情绪/空间需要呼吸则补，动作连续可合。`,
  };
};
