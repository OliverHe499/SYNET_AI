import type { T4CharacterProfile, T4RawShot, T4SceneSetup, T4StyleTable, T4UpstreamContext } from './types';

export const cleanText = (value?: string | number | null) => String(value ?? '').replace(/\s+/g, ' ').trim();

export const truncateText = (value?: string | number | null, max = 72) => {
  const text = cleanText(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

export const uniqueList = (items: Array<string | undefined | null>) => Array.from(new Set(
  items.map((item) => cleanText(item)).filter(Boolean)
));

export const shotText = (shot: T4RawShot) => cleanText([shot.content, shot.character, shot.dialogue].filter(Boolean).join(' '));

const CHARACTER_NAME_STOP_RE = /^(当前主体|主体|抬头认真|低头|抬头|突然|前方|手里|脸色|镜头|画面|特写|反应镜|动作|对白|台词|场景|内景|外景|街道|公司|楼下|豪车|简历|木门|院子|竹椅|道具|物件)$/;

export const splitNames = (value?: string) => uniqueList(cleanText(value).split(/[、,，\s/]+/))
  .filter((name) => name && !CHARACTER_NAME_STOP_RE.test(name) && !/第[一二三四五六七八九十\d]+集|剧本来源|地点|场景/.test(name));

export const findCharactersForShot = (shot: T4RawShot, characters: T4CharacterProfile[]): T4CharacterProfile[] => {
  const text = shotText(shot);
  const explicit = splitNames(shot.character);
  const matched = characters.filter((item) => item.name && (explicit.includes(item.name) || text.includes(item.name)));
  if (matched.length) return matched;
  if (explicit.length) {
    return explicit.map((name) => ({ name }));
  }
  return [];
};

export const findSceneForShot = (shot: T4RawShot, scenes: T4SceneSetup[]) => {
  const sceneRef = cleanText(shot.sceneRef);
  const text = shotText(shot);
  return scenes.find((item) => item.name && (sceneRef.includes(item.name) || item.name.includes(sceneRef)))
    || scenes.find((item) => item.name && text.includes(item.name))
    || scenes.find((item) => item.name && sceneRef && item.name.includes(sceneRef.split(/[ -]/)[0]))
    || scenes[0];
};

export const styleTendency = (styleTable?: T4StyleTable, key?: string) => {
  if (!styleTable || !key) return '';
  const value = styleTable[key];
  if (!value) return '';
  if (typeof value === 'string') return cleanText(value);
  return cleanText(value.tendency);
};

export const styleSummary = (upstream: T4UpstreamContext) => {
  const styleTable = upstream.styleTable;
  return uniqueList([
    upstream.styleName,
    styleTendency(styleTable, 'tone'),
    styleTendency(styleTable, 'color'),
    styleTendency(styleTable, 'camera'),
    styleTendency(styleTable, 'shot_scale'),
    styleTendency(styleTable, 'lighting'),
  ]).slice(0, 4).join('；') || '按导演风格表保持统一';
};

export const settingSummary = (upstream: T4UpstreamContext) => uniqueList([
  upstream.worldview && `世界观：${truncateText(upstream.worldview, 42)}`,
  upstream.logicRules && `规则：${truncateText(upstream.logicRules, 42)}`,
  upstream.propsSetting && `道具：${truncateText(upstream.propsSetting, 42)}`,
  upstream.characterSetting && `人物设定：${truncateText(upstream.characterSetting, 42)}`,
  upstream.storyOutline && `故事线：${truncateText(upstream.storyOutline, 42)}`,
]).slice(0, 3).join('；');

export const inferVisibleAudibleElements = (
  shot: T4RawShot,
  characters: T4CharacterProfile[],
  scene?: T4SceneSetup,
  upstream?: T4UpstreamContext,
) => {
  const text = shotText(shot);
  const names = findCharactersForShot(shot, characters).map((item) => item.name);
  const sceneAnchors = uniqueList((scene?.anchors || '').split(/[、,，;；]/))
    .filter((item) => item && text.includes(item))
    .slice(0, 2);
  const props = uniqueList([
    ...(upstream?.propsSetting || '').match(/[\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:伞|剑|符|铃|玉|包|箱|车|门|牌|灯|桌|椅|镜|手机|书|钱|钥匙)/g) || [],
    ...text.match(/[\u4e00-\u9fa5A-Za-z0-9]{1,10}(?:伞|剑|符|铃|玉|包|箱|车|门|牌|灯|桌|椅|镜|手机|书|钱|钥匙)/g) || [],
  ]).slice(0, 4);
  const sound = shot.sourceType === '对白'
    ? '对白声'
    : /VO|OS|画外|声音|脚步|敲|响|喊|笑|哭/.test(text)
      ? '画外声/环境声'
      : '';
  return uniqueList([
    ...names,
    scene?.name,
    ...sceneAnchors,
    ...props,
    sound,
  ]).slice(0, 6).join('、') || '当前镜内可见人物、空间锚点和可听声音';
};

export const classifyShotAction = (shot: T4RawShot) => {
  const text = shotText(shot);
  if (shot.sourceType === '转场') return '空间/时间衔接';
  if (shot.sourceType === '对白') return /VO|OS|画外/.test(text) ? '画外信息进入' : '对话信息交换';
  if (/特写|泥水|血|简历|玉牌|罗盘|钥匙|木盒|酒肉|符|铃|包|箱|门|牌/.test(text)) return '物件/线索呈现';
  if (/亲|分手|不屑|轻蔑|脸色|热吻|搂|毫不在意/.test(text)) return '关系冲突呈现';
  if (/看|望|盯|听|停|愣|沉默|皱眉|回头/.test(text)) return '反应承接';
  if (/走|跑|冲|推|拉|拿|递|摔|打开|关上|转身|跪|坐|站/.test(text)) return '动作推进';
  return '叙事情境交代';
};

export const previousNextSummary = (prev?: T4RawShot, next?: T4RawShot) => uniqueList([
  prev && `上一镜：${truncateText(prev.content || prev.dialogue, 28)}`,
  next && `下一镜：${truncateText(next.content || next.dialogue, 28)}`,
]).join('；');
