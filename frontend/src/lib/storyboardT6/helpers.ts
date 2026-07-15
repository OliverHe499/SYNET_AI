import type {
  T6CharacterProfile,
  T6Context,
  T6RawShot,
  T6ResolvedInputs,
  T6SceneSetup,
  T6ShotBasis,
  T6ShotContent,
} from './types';

export const clean = (value?: string | number | null) => String(value ?? '').replace(/\s+/g, ' ').trim();

export const truncate = (value?: string, max = 72) => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

export const unique = (items: Array<string | undefined | null>) => Array.from(
  new Set(items.map((item) => clean(item)).filter(Boolean)),
);

export const splitNameList = (value?: string | null) => clean(value)
  .split(/[、,，/／|｜\s]+/)
  .map((item) => item.trim())
  .filter(Boolean);

export const sentence = (value?: string, max = 72) => {
  const text = clean(value);
  const first = text.split(/[。！？!?；;]/).map((item) => item.trim()).find(Boolean) || text;
  return truncate(first, max);
};

export const stripTableReferences = (value?: string | number | null) => {
  const text = clean(value);
  if (!text) return '';
  return text
    .replace(/画内主体按\s*T5\s*内容继续动作/g, '画内主体按当前可见动作完成')
    .replace(/按\s*T3\s*站位关系/g, '按当前站位关系')
    .replace(/落到\s*T6\s*结束帧\/空间衔接/g, '落到结束帧的空间衔接')
    .replace(/语气承接\s*T4\s*[:：]/g, '语气：')
    .replace(/服务\s*T4\s*目的\/情绪/g, '贴合当下目的和情绪')
    .replace(/根据\s*T4\s*目的\/情绪和风格表表演倾向/g, '贴合人物当下目的、情绪和表演风格')
    .replace(/参考\s*T4\s*与视频类型/g, '贴合当前视频类型')
    .replace(/服务\s*T4\s*趣味/g, '保留本镜画面结构')
    .replace(/T4\s*目的\/情绪/g, '人物当下目的/情绪')
    .replace(/T5\s*内容/g, '当前镜头内容')
    .replace(/T6\s*结束帧\/空间衔接/g, '结束帧/空间衔接')
    .replace(/T3\s*场景方位/g, '场景方位')
    .replace(/参考风格\s*[:：]/g, '')
    .replace(/按导演风格表光影倾向处理/g, '自然环境光，主体受光与场景方向保持一致')
    .replace(/\s*T[1-6]\s*(?:表|字段|内容|依据|来源|分镜|场景|站位|趣味|目的\/情绪)?\s*/g, '')
    .replace(/；{2,}/g, '；')
    .replace(/：；/g, '：')
    .replace(/^；|；$/g, '')
    .trim();
};

const textOf = (content: T6ShotContent, raw?: T6RawShot, basis?: T6ShotBasis) => clean([
  content.content,
  content.splitReason,
  ...(content.assetNeeds || []),
  raw?.sceneRef,
  raw?.content,
  raw?.character,
  raw?.dialogue,
  basis?.task_main,
  basis?.character_goal_emotion,
  basis?.core_information,
  basis?.elements,
  basis?.shot_interest,
].filter(Boolean).join(' '));

export const resolveRawShot = (content: T6ShotContent, rawShots: T6RawShot[] = []) => (
  rawShots.find((shot) => shot.id === content.rawShotId)
  || rawShots.find((shot) => shot.id === content.basisRef)
);

export const resolveBasis = (content: T6ShotContent, bases: T6ShotBasis[] = []) => (
  bases.find((basis) => basis.rawShotId === content.basisRef)
  || bases.find((basis) => basis.rawShotId === content.rawShotId)
);

export const resolveScene = (
  content: T6ShotContent,
  raw: T6RawShot | undefined,
  basis: T6ShotBasis | undefined,
  scenes: T6SceneSetup[] = [],
) => {
  const text = textOf(content, raw, basis);
  return scenes.find((scene) => content.assetNeeds?.includes(scene.name))
    || scenes.find((scene) => scene.name && clean(raw?.sceneRef).includes(scene.name))
    || scenes.find((scene) => scene.name && text.includes(scene.name))
    || scenes[0];
};

export const resolveCharacters = (
  content: T6ShotContent,
  raw: T6RawShot | undefined,
  basis: T6ShotBasis | undefined,
  characters: T6CharacterProfile[] = [],
) => {
  const text = textOf(content, raw, basis);
  const direct = characters.filter((character) => (
    !!character.name
    && (
      content.assetNeeds?.includes(character.name)
      || clean(raw?.character).includes(character.name)
      || text.includes(character.name)
    )
  ));
  return unique(direct.map((item) => item.name)).map((name) => direct.find((item) => item.name === name)!);
};

export const resolveInputs = (ctx: T6Context, content: T6ShotContent): T6ResolvedInputs => {
  const rawShot = resolveRawShot(content, ctx.rawShots);
  const basis = resolveBasis(content, ctx.bases);
  const scene = resolveScene(content, rawShot, basis, ctx.scenes);
  const characters = resolveCharacters(content, rawShot, basis, ctx.characters);
  const videoType = clean(ctx.videoType || ctx.styleTable?.production?.videoType || '短剧');
  const styleText = clean([
    ctx.styleName,
    videoType,
    ctx.styleTable?.type_tone?.genre,
    ctx.styleTable?.type_tone?.tone,
    ctx.styleTable?.type_tone?.targetEmotion,
    ctx.styleTable?.composition?.tendency,
    ctx.styleTable?.shot_scale?.tendency,
    ctx.styleTable?.lighting?.tendency,
    ctx.styleTable?.camera?.tendency,
    ctx.styleTable?.rhythm?.speed,
    ctx.styleTable?.rhythm?.beat,
    ctx.styleTable?.cut?.tendency,
    ctx.styleTable?.performance?.tendency,
    ctx.upstream?.projectTitle,
    ctx.upstream?.worldview,
    ctx.upstream?.logicRules,
    ctx.upstream?.propsSetting,
    ctx.upstream?.characterSetting,
    ctx.upstream?.storyOutline,
    ...(ctx.styleTable?.style_words?.textures || []),
  ].filter(Boolean).join('；'));
  return { content, rawShot, basis, characters, scene, styleText, videoType };
};

export const subjectNames = (inputs: T6ResolvedInputs) => unique([
  ...inputs.characters.map((item) => item.name),
  ...splitNameList(inputs.rawShot?.character),
]).filter((name) => !isVoiceOrOffscreen(name)).slice(0, 4);

export const sceneBrief = (scene?: T6SceneSetup) => {
  if (!scene) return '未指定场景';
  const rawLayout = sentence(scene.layout, 54);
  const layout = /待专家细化|请根据|待补齐|按完整剧本上下文补齐/.test(rawLayout)
    ? `${scene.name}主要空间、入口出口、前中后景和角色动线保持清楚`
    : rawLayout;
  const rawAnchors = scene.anchors ? sentence(scene.anchors, 44) : '';
  const anchors = /待标注|待补齐|请填写/.test(rawAnchors)
    ? `${scene.name}固定方位、主光源、关键陈设`
    : rawAnchors;
  return clean([
    scene.name,
    scene.intExt,
    scene.time,
    layout,
    anchors ? `锚点：${anchors}` : '',
  ].filter(Boolean).join('；'));
};

export const basisBrief = (basis?: T6ShotBasis) => clean([
  basis?.task_main ? `主任务=${sentence(basis.task_main, 48)}` : '',
  basis?.core_information ? `核心信息=${sentence(basis.core_information, 48)}` : '',
  basis?.character_goal_emotion ? `目的/情绪=${sentence(basis.character_goal_emotion, 48)}` : '',
  basis?.space_consistency ? `空间=${sentence(basis.space_consistency, 44)}` : '',
  basis?.blocking_consistency ? `站位=${sentence(basis.blocking_consistency, 44)}` : '',
  basis?.shot_interest ? `趣味=${sentence(basis.shot_interest, 44)}` : '',
].filter(Boolean).join('；'));

export const isVoiceOrOffscreen = (text: string) => /VO|OS|画外|旁白|内心|声音覆盖|画外声/.test(text);

export const isFastVideoType = (videoType: string, styleText: string) => /短剧|短视频|广告|预告|MV|竖屏|强节奏|快节奏|高能/.test(`${videoType} ${styleText}`);

export const isRestrainedStyle = (styleText: string) => /写实|克制|自然|稳定|冷峻|生活流|纪实/.test(styleText);

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const readableAssets = (content: T6ShotContent, scene?: T6SceneSetup, characters: T6CharacterProfile[] = []) => {
  const characterNames = new Set(characters.map((item) => item.name));
  return unique(content.assetNeeds || [])
    .filter((item) => item !== scene?.name && !characterNames.has(item))
    .slice(0, 5);
};
