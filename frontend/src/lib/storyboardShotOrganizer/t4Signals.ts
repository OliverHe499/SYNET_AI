import type { OrganizerBasis, OrganizerRawShot } from './types';

const clean = (value?: string | number | null) => String(value ?? '').replace(/\s+/g, ' ').trim();

const unique = (items: Array<string | undefined | null>) => Array.from(new Set(
  items.map((item) => clean(item)).filter(Boolean)
));

const textOf = (shot?: OrganizerRawShot) => clean([
  shot?.content,
  shot?.character,
  shot?.dialogue,
].filter(Boolean).join(' '));

const PROP_WORDS = [
  '随缘堂牌匾',
  '祖师爷画像',
  '旅行包',
  '猪头肉',
  '画中人',
  '简历',
  '玉牌',
  '罗盘',
  '钥匙',
  '木盒',
  '酒杯',
  '酒肉',
  '泥水',
  '血迹',
  '裤腿',
  '豪车',
  '牌匾',
  '画像',
  '符',
  '铃',
  '伞',
  '包',
  '箱',
  '车',
  '门',
  '灯',
  '纸',
  '血',
];

export const propNamesFromText = (value: string) => unique(PROP_WORDS.filter((item) => value.includes(item)));

const interestTypeFrom = (basis?: OrganizerBasis) => {
  const text = clean(basis?.shot_interest);
  if (!text) return '';
  return clean(text.split(/[：:；]/)[0].replace(/^主趣味=/, ''));
};

const isReactionLike = (shot?: OrganizerRawShot) => {
  const text = textOf(shot);
  if (!text || /VO|OS|画外|声音/.test(text)) return false;
  return /反应|眼神|脸色|沉默|低头不语|犹豫|坚定|不可置信|愣|怔|停住|看着|望着|叹/.test(text);
};

const isPureObjectText = (shot: OrganizerRawShot, props: string[]) => {
  const text = textOf(shot);
  if (!props.length) return false;
  if (/【特写】|特写/.test(text)) return true;
  if (/上刻着|背面|眼珠|微微转动|裤腿上的泥水|攥紧简历|指节发白/.test(text)) return true;
  return false;
};

export type T5T4Signals = {
  interestType: string;
  hasInterest: boolean;
  props: string[];
  objectFocus: boolean;
  pureObjectShot: boolean;
  soundFocus: boolean;
  lightFocus: boolean;
  delayFocus: boolean;
  relationFocus: boolean;
  emotionFocus: boolean;
  silenceFocus: boolean;
  aftermathFocus: boolean;
  spaceFocus: boolean;
  sceneChanged: boolean;
  nextAlreadyReaction: boolean;
  multiBeat: boolean;
};

export const readT4Signals = (
  shot: OrganizerRawShot,
  basis: OrganizerBasis | undefined,
  prev?: OrganizerRawShot,
  next?: OrganizerRawShot,
): T5T4Signals => {
  const rawText = textOf(shot);
  const basisText = clean([
    basis?.task_main,
    basis?.character_goal_emotion,
    basis?.core_information,
    basis?.plot_node,
    basis?.shot_interest,
  ].filter(Boolean).join('；'));
  const text = `${rawText}；${basisText}`;
  const interestType = interestTypeFrom(basis);
  const props = propNamesFromText(text);
  const objectFocus = /物件伏笔|道具变化|道具状态变化|伏笔回收|后果凝视/.test(interestType)
    || /呈现线索|道具意义|线索\/后果|物件|道具|伏笔/.test(basisText);
  const soundFocus = /声音先行|画外提示/.test(interestType) || /VO|OS|画外|听见|声音/.test(rawText);
  const lightFocus = /光色提示|光色变化/.test(interestType) || /金光|微光|五色气流|阳光照进|特效/.test(rawText);
  const delayFocus = /延迟揭示|信息隐藏/.test(interestType) || /秘密|真相|凶险|泄露天机|断子绝孙|阴宅|剪影/.test(text);
  const relationFocus = /关系凝视|人物错位|视线错位/.test(interestType) || /分手|不屑|轻蔑|热吻|亲|搂|看什么看/.test(text);
  const emotionFocus = /情绪压制|情绪反应/.test(interestType) || /犹豫|慌张|低头不语|沉默|眼神|坚定|不可置信/.test(text);
  const silenceFocus = /沉默传递|动作停顿/.test(interestType) || /沉默|停住|顿住|不回应/.test(text);
  const aftermathFocus = /后果凝视/.test(interestType) || /泥水|指节发白|脸色难看|残躯|下场/.test(text);
  const spaceFocus = /空间压迫|空间留白|空间吞没/.test(interestType)
    || /完成空间|交代环境|段落衔接|空间时间/.test(basisText);
  const punctuationBeats = (rawText.match(/[；。！？!?]/g) || []).length;
  const actionBeats = (rawText.match(/突然|忽然|发现|看见|听见|转身|停住|打开|递|摔|跪|拿出|合上|热吻|亲/g) || []).length;
  return {
    interestType,
    hasInterest: !!interestType,
    props,
    objectFocus,
    pureObjectShot: isPureObjectText(shot, props),
    soundFocus,
    lightFocus,
    delayFocus,
    relationFocus,
    emotionFocus,
    silenceFocus,
    aftermathFocus,
    spaceFocus,
    sceneChanged: !!prev && prev.sceneRef !== shot.sceneRef,
    nextAlreadyReaction: isReactionLike(next),
    multiBeat: punctuationBeats >= 2 || actionBeats >= 2,
  };
};
