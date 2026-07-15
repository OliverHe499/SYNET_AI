import type { SkillContext } from './types.js';

// ---- 工具 ----
function clip(s: string, n = 3500): string {
  return s && s.length > n ? s.slice(0, n) + '\n…(略)' : s || '';
}
function extractJson<T = any>(text: string): T | null {
  if (!text) return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.search(/[[{]/);
  if (first < 0) return null;
  const last = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  try {
    return JSON.parse(t.slice(first, last + 1)) as T;
  } catch {
    return null;
  }
}

/** 容错抽取 JSON 数组：先整体解析；失败则逐个抢救顶层 {…} 对象（即便数组被截断/未闭合，也能拿回已完整的项）。 */
function extractJsonArrayLoose<T = any>(text: string): T[] {
  if (!text) return [];
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1];
  const whole = extractJson<T[]>(t);
  if (Array.isArray(whole) && whole.length) return whole;
  const start = t.indexOf('[');
  if (start < 0) return [];
  const out: T[] = [];
  let i = start + 1;
  while (i < t.length) {
    while (i < t.length && t[i] !== '{') i++;
    if (i >= t.length) break;
    let depth = 0, inStr = false, esc = false, j = i;
    for (; j < t.length; j++) {
      const c = t[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { j++; break; } }
    }
    if (depth !== 0) break; // 末尾对象不完整 → 丢弃
    try { out.push(JSON.parse(t.slice(i, j)) as T); } catch { /* skip */ }
    i = j;
  }
  return out;
}

// 九维要素（shot-analyst）：先于/伴随拆镜产出、存表、下游每步复用，不重新臆测
export interface NineDim {
  plot_node?: string; // 剧情节点
  core_information?: string; // 核心信息（本镜让观众获得什么）
  elements?: string; // 视听元素（人物/物件/光色/声音）
  blocking?: string; // 场面调度（站位/朝向/视线/走位）
  narrative_aesthetic?: string; // 叙事美学
  narrative_viewpoint?: string; // 叙事视点（全知/主观/限制）
  shot_tasks?: string; // 镜头任务（主任务唯一）
  shot_interest?: string; // 镜头趣味
  spatial_viewpoint?: string; // 空间视点 + 景别/景深/纵深倾向
}
export interface Shot {
  n: number;
  title: string;
  desc: string;
  nine_dim?: NineDim | string; // 结构化九维（兼容旧字符串）
  characters?: string[];
  dialogue?: string;
  is_action?: boolean; // 是否动作戏镜（后续 action-scene 用）
}

/** 九维对象 → 可读文本（喂下游设计/审核）。 */
export function nineDimText(nd: NineDim | string | undefined | null): string {
  if (!nd) return '';
  if (typeof nd === 'string') return nd;
  return [
    nd.plot_node && `剧情节点：${nd.plot_node}`,
    nd.core_information && `核心信息：${nd.core_information}`,
    nd.elements && `视听元素：${nd.elements}`,
    nd.blocking && `场面调度：${nd.blocking}`,
    nd.narrative_aesthetic && `叙事美学：${nd.narrative_aesthetic}`,
    nd.narrative_viewpoint && `叙事视点：${nd.narrative_viewpoint}`,
    nd.shot_tasks && `镜头任务(主)：${nd.shot_tasks}`,
    nd.shot_interest && `镜头趣味：${nd.shot_interest}`,
    nd.spatial_viewpoint && `空间视点/景别倾向：${nd.spatial_viewpoint}`,
  ].filter(Boolean).join('；');
}

/** 廉价确定性字符串哈希（判断输入是否变化→工件是否过期；不依赖时间/随机）。 */
export function hashStr(s: string): string {
  let h = 5381;
  const t = s || '';
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 把剧本按"场（连续时空+连续叙事段落）"切分；输出小（只给定位锚点），按锚点在原文里切片，保留原文不改写。 */
async function splitScenes(ctx: SkillContext, script: string): Promise<{ title: string; text: string }[]> {
  const sys =
    '你是剧本分场专家。把剧本按"连续时空 + 连续叙事段落"切成若干**场**（一个时空+一段连续动作=一场；**不拆到分镜级别**）。' +
    '\n只输出 JSON 数组，每项 {"title":"场标题","start":"本场开头的剧本原文前12字(逐字照抄、用于定位)"}，按出现顺序、不重叠。只 JSON。';
  const out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: clip(script, 15000) }], {
    temperature: 0.3,
    maxTokens: 2000,
  });
  const arr = extractJsonArrayLoose<{ title: string; start: string }>(out);
  // 用锚点在原文中定位、切片（避免重发全文造成再次超长）
  const marks = arr
    .map((a) => ({ title: a.title || '场', i: script.indexOf(String(a.start || '').slice(0, 8)) }))
    .filter((a) => a.i >= 0)
    .sort((a, b) => a.i - b.i);
  if (marks.length < 2) return [{ title: '全片', text: script }];
  marks[0].i = 0; // 第一场从头开始，纳入任何前言
  return marks.map((m, k) => ({ title: m.title, text: script.slice(m.i, k + 1 < marks.length ? marks[k + 1].i : undefined) }));
}

/** 对**一场**先做九维分析、再**据九维拆镜**（九维是拆镜依据），输出本场分镜（含结构化九维）。 */
async function segmentScene(
  ctx: SkillContext,
  sceneTitle: string,
  sceneText: string,
  styleText: string,
  maxShots: number,
  cap: number
): Promise<Shot[]> {
  const sys =
    clip(ctx.loadSkillDoc('storyboard-team/skills/shot-analyst'), 1200) +
    '\n\n' +
    clip(ctx.loadReference('storyboard-team/references/01-script-segmentation.txt'), 1000) +
    '\n\n你是"九维分析→据九维拆镜"专家。**先对本场做九维要素分析，再据九维决定怎么拆、拆几个分镜——九维是拆镜的依据。** 铁律：' +
    '\n1. **一镜一画**：硬切（换机位/景别/空间/时间/动作段）即新分镜，绝不把多硬切/多场景/多动作段塞进一个分镜。' +
    `\n2. 每镜是一个能一镜拍完的连续动作，**≤${cap}秒（2–6秒最佳）**；超时拆成多镜。` +
    '\n3. **空镜按导演风格切**（依风格表叙事节奏/切镜风格决定切几个），给足停留时长；据九维补反应镜（情绪落点）。' +
    '\n4. **台词用剧本原文**写进 dialogue，没有才留空。' +
    '\n5. **标动作戏** is_action（打斗/追逐/技能/对招/BOSS战=true）。' +
    `\n只输出本场分镜 JSON 数组（最多 ${maxShots} 个），每项：{"title":"小标题","desc":"单一画面动作一句","nine_dim":{"plot_node":"","core_information":"","elements":"","blocking":"","narrative_aesthetic":"","narrative_viewpoint":"","shot_tasks":"主任务一个","shot_interest":"","spatial_viewpoint":"含景别倾向"},"characters":["出镜人物"],"dialogue":"台词原文或空","is_action":布尔}。九维每项一个短语。只 JSON。`;
  const user = `【风格定调表】\n${clip(styleText, 700)}\n\n【本场：${sceneTitle}】\n${clip(sceneText, 6000)}\n\n先做九维分析、再据九维拆镜，输出本场分镜 JSON 数组（每镜≤${cap}秒、硬切即新镜、台词用原文）。`;
  const out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], {
    temperature: 0.45,
    maxTokens: 7000,
  });
  return extractJsonArrayLoose<Shot>(out);
}

/**
 * Phase A：**九维驱动拆镜**。按场切分剧本，逐场"先九维分析、再据九维拆镜"——
 * 九维是拆镜依据；分场处理让每次输出有界、不超长截断。容错解析兜底。
 */
export async function analyzeAndSegment(
  ctx: SkillContext,
  script: string,
  styleText: string,
  maxShots: number,
  cap: number
): Promise<Shot[]> {
  const scenes = await splitScenes(ctx, script);
  const all: Shot[] = [];
  for (const sc of scenes) {
    if (ctx.signal?.aborted) break;
    if (all.length >= maxShots) break;
    const shots = await segmentScene(ctx, sc.title, sc.text, styleText, maxShots - all.length, cap);
    all.push(...shots);
  }
  return all.slice(0, maxShots).map((s, i) => ({ ...s, n: i + 1 }));
}

/** 人物内核 → character_bible。 */
export async function characterCore(ctx: SkillContext, script: string): Promise<string> {
  const sys =
    clip(ctx.loadSkillDoc('storyboard-team/skills/character-core-analyst'), 1800) +
    '\n\n你是人物内核分析师。为剧本主要人物各写：目的/阻碍/策略/情绪曲线/关系。条目式、简洁。';
  return ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: clip(script, 15000) }], {
    temperature: 0.5,
  });
}

export interface AssetSheet {
  ref: string;
  name: string;
  kind: 'scene' | 'subject';
  note: string; // 这是什么图（场景图/设定图…）
  prompt: string; // 完整生成提示词（中文说明 + Prompt: + Negative prompt:）
}
export interface AssetList {
  text: string;
  subjects: { ref: string; name: string; dialogue?: boolean }[];
  scenes: { ref: string; name: string }[];
  sheets?: AssetSheet[]; // 资产参考图的生成提示词（核心集）
}
/** 资产参考清单 → asset_list。**只产出清单 JSON**（不加载六类出图底本，避免模型改去写图提示词导致解析失败）。 */
export async function assetPrompt(ctx: SkillContext, script: string, styleText: string): Promise<AssetList> {
  const sys =
    '你是资产参考清单专家。读剧本，列出**主要主体**（人物/载具/道具，按出场序，**先编号**，参考图1 起）与**场景**（在主体之后接着编号）；分配"参考图N"编号；有台词的主体标 dialogue:true；每个主体标 kind（character=人物 / vehicle=载具 / prop=道具）；**人物再标 tier 角色等级**（lead=主角 / support=配角 / extra=路人 / villain=反派，按戏份与立场判断；非人物 tier 给 ""）。' +
    '\n场景只列剧本里真实存在的地点，**不要把"平面图/九宫格/设定图"等出图类型当成场景或主体**。' +
    '\n**严格只输出一个 JSON 对象，不要任何解释/前后缀/代码块标记/英文 Prompt 模板**：' +
    '\n{"subjects":[{"ref":"参考图1","name":"李四","kind":"character","tier":"lead","dialogue":true},{"ref":"参考图2","name":"囚车","kind":"vehicle","tier":"","dialogue":false}],"scenes":[{"ref":"参考图3","name":"荒原古道"}],"text":"一行可读清单"}';
  const user = `【风格】\n${clip(styleText, 600)}\n\n【剧本】\n${clip(script, 15000)}\n\n只输出资产清单 JSON。`;
  let out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.4 });
  let j = extractJson<AssetList>(out);
  // 解析失败/空清单 → 用更强约束重试一次
  if (!j || (!(j.subjects || []).length && !(j.scenes || []).length)) {
    out = await ctx.runLLM(
      [
        { role: 'system', content: sys + '\n上次没给出合法 JSON。这次**第一个字符就是 {**，最后一个字符是 }，中间不写别的。' },
        { role: 'user', content: user },
      ],
      { temperature: 0.2 }
    );
    j = extractJson<AssetList>(out) || j;
  }
  return j && (j.subjects || j.scenes) ? { text: j.text || '', subjects: j.subjects || [], scenes: j.scenes || [] } : { text: out, subjects: [], scenes: [] };
}

// 结构化《风格定调表》（锁定后的单一基准，供 header 与每镜设计引用）
export interface StyleLock {
  style_words: string; // 画面风格词（只写风格词）
  type_tone: string; // 类型与基调 → 场景氛围/故事氛围
  rhythm: string; // 叙事节奏
  color: string; // 色调/调色（简述，供子专家引用）
  lighting: string; // 光影（全局简述）
  composition: string; // 构图风格
  camera: string; // 统一运镜风格（约束每镜运镜）
  cut: string; // 统一切镜·分镜风格
  quality: string; // 画质（简述）
  // 四块"看相要素"——逐项写满（提示词 header 用），见 style-direction SKILL.md
  quality_detail?: string; // 画质：介质感·锐度通透·颗粒·动态范围·材质真实度·镜头光学·噪点控制
  color_detail?: string; // 调色：整体色调·饱和·对比·高光色·中间调色·阴影色·肤色·白平衡·限色板(含唯一重彩点)
  lighting_detail?: string; // 光影：主光(方向/软硬/色温)·补光·轮廓逆光·环境光·明暗对比光比·阴影形态·时间光线
  lens_detail?: string; // 镜头调色：暗角·高光处理·对比曲线·色彩偏移·边缘锐度·光晕·整体影调
  redlines?: string; // 风格红线（出现即跑偏）
}

/** 去否定句式：把"不是X而是Y / 不X而是Y / 而非X"等先否定再肯定的写法收敛成肯定句（红线：全用肯定句）。 */
export function stripNegation(text: string): string {
  if (!text) return text;
  let t = text;
  // "不是A而是B" / "不是A，而是B" → "B"
  t = t.replace(/不是[^，。；、！？\n]{1,30}?[，、]?\s*而是/g, '');
  // "不A而是B" → "B"
  t = t.replace(/不[^，。；、！？\n]{1,20}?而是/g, '');
  // "B而非A" → "B"
  t = t.replace(/而非[^，。；、！？\n]{1,30}/g, '');
  // 收尾残留的多余逗号
  t = t.replace(/[，、]{2,}/g, '，').replace(/。[，、]/g, '。');
  return t;
}

/** 去比喻：删除"如/像/犹如/宛如…X般""如/像…X一样"等明喻插入（视频模型按字面渲染，比喻会被直接画出来）。保守删插入、保留前后主干。 */
export function stripMetaphor(text: string): string {
  if (!text) return text;
  let t = text;
  // "…如铁钉般 / 像潮水般"（般后不接 配/的，避免误删"般配""一般的"）
  t = t.replace(/(?:如同|犹如|宛如|恍若|好似|好比|如|像)[^，。；、！？\n]{1,10}?般(?![配的])/g, '');
  // "…像潮水一样 / 如孩童一样"（像前不接"好"避免动"好像"；一样后不接 东/的）
  t = t.replace(/(?<![好])(?:如同|犹如|宛如|恍若|好似|好比|如|像)[^，。；、！？\n]{1,10}?一样(?![东的])/g, '');
  // "X似的"（"似的"几乎只构成明喻，前面的比喻体一并删去；比较体不接前导词也删）
  t = t.replace(/[^，。；、！？\n]{1,8}?似的/g, '');
  // 清理残留标点
  t = t.replace(/[，、]{2,}/g, '，').replace(/，(?=[。；！？])/g, '');
  return t;
}

/** 锁定一套结构化《风格定调表》：优先用用户选定的预设/风格倾向，产出单一基准（不含预设对比/寒暄）。 */
export async function lockStyle(ctx: SkillContext, script: string, styleHint: string): Promise<StyleLock> {
  const sys =
    clip(ctx.loadSkillDoc('style-direction'), 1800) +
    '\n\n你是导演风格定调专家。把用户已选定的方向**锁定成唯一一套《风格定调表》**（不要给多套预设、不要寒暄、不要"请确认"）。' +
    '\n四块"看相要素"必须**逐项写满、不许一句带过**：' +
    '\n· 画质：摄影介质感(数字/胶片)·锐度与通透·胶片颗粒·动态范围/宽容度·材质真实度·镜头光学(轻微畸变/色散/光晕)·噪点控制。' +
    '\n· 调色：整体色调·饱和度·对比度·高光色彩·中间调色彩·阴影色彩·肤色处理·白平衡冷暖·限色板(含是否有唯一重彩点)。' +
    '\n· 光影：主光(方向/软硬/色温)·补光·轮廓光或逆光·环境光·明暗对比与光比·阴影形态·时间光线特征。' +
    '\n· 镜头调色：暗角·高光处理(柔化/bloom/过曝)·对比曲线(高调/低调)·色彩偏移(冷暖青橙)·边缘锐度衰减·镜头滤镜/光晕·整体影调。' +
    '\n只输出 JSON：{"style_words":"画面风格词(逗号分隔,只写风格词)","type_tone":"类型与基调","rhythm":"叙事节奏","color":"色调一句简述","lighting":"光影一句简述","composition":"构图风格","camera":"统一运镜风格(写清方向/幅度/速度/稳定，全片一致)","cut":"统一切镜·分镜风格","quality":"画质一句简述","quality_detail":"画质七要素逐项写满","color_detail":"调色九要素逐项写满","lighting_detail":"光影七要素逐项写满","lens_detail":"镜头调色七要素逐项写满","redlines":"风格红线若干(出现即跑偏)"}。每项具体可执行。';
  const out = await ctx.runLLM(
    [
      { role: 'system', content: sys },
      { role: 'user', content: `【剧本】\n${clip(script, 15000)}\n\n【已选定的风格方向】\n${clip(styleHint, 1500) || '据剧本气质自定'}\n\n锁定成单一《风格定调表》JSON。` },
    ],
    { temperature: 0.5 }
  );
  const j = extractJson<StyleLock>(out);
  return (
    j || {
      style_words: styleHint || '写实, 冷调',
      type_tone: '',
      rhythm: '',
      color: '',
      lighting: '',
      composition: '',
      camera: '',
      cut: '',
      quality: '数字模拟胶片，适中颗粒',
    }
  );
}

export interface ShotDesign {
  shot_type: string; // 景别（仅内部用，分镜块不单列）
  initial_frame: string; // 初始帧画面散文：景别+初始空间关系(+构图+起始光影)，不带字段标签
  narrative: string; // 叙事过程画面散文：随叙述写景别运镜变化/人物动作表情/台词/光影变化/音效/结束空间，不带字段标签
  camera_move_key: string; // 给 shot-timer 的运镜关键词
  spatial_anchor?: string; // 空间锚点（场景里唯一、无歧义的固定参照）
  spatial_start?: string; // 初始空间关系（各人物相对锚点与彼此）
  spatial_end: string; // 结束空间关系（续跑连续性用）
  framing_note?: string; // 取景可行性：一镜装不下时如何用运镜覆盖/或建议拆镜
  in_frame?: string[]; // 本镜画框内实际出现的人物（据景别+位置判定）
  emotions: { char: string; words: string }[]; // 逐人逐镜情绪词（聚合成情绪弧线用）
  dialogue: string;
  action_beats: number;
  is_empty?: boolean; // 空镜/环境氛围镜（无台词、无人物主动作）→ 计时给足留白
  sfx: string; // 收尾音效
}
/** Phase C 单镜：依九维 + **严格落在统一运镜/切镜框架内** 出设计；逐人情绪词；全用肯定句。 */
export async function designShot(
  ctx: SkillContext,
  shot: Shot,
  style: StyleLock,
  charText: string,
  prevContinuity: string,
  feedback?: string
): Promise<ShotDesign> {
  // 共用的输出形态 + JSON 规格（动作戏与常规镜一致，便于下游统一处理）
  const OUTPUT_SPEC =
    '\n# 输出形态：本镜分镜块是【画面散文】，写两段连贯描写，**不要任何字段标签/分点/冒号小标题**：' +
    '\n· initial_frame（初始帧）：**开头先点明景别**（远景/全景/中景/近景/特写…），再写各人物初始空间关系，融入构图与起始光影，只描写画面。' +
    '\n· narrative（叙事过程）：随叙述自然展开——景别与运镜的变化、各人物≥2主动作(连辅助+微动作)与≥2微表情、台词(直接用「」引号嵌进句子，**并写明说话语气**：语速/轻重/口吻)、光影变化、音效；**结尾以一句明确的结束空间关系收尾**——写清各出镜人物结束时相对锚点与彼此的位置（如"李四立于车前三步，囚车停在他右后侧"），不用"各归其位/仍在原处"这类含糊词；一段流动散文，**全用肯定句、不用任何修辞**，不分点。' +
    '\n只输出 JSON：{"shot_type":"景别","initial_frame":"初始帧画面散文(无字段标签)","narrative":"叙事过程画面散文(无字段标签)","camera_move_key":"static|pan|tilt|push|pull|track|follow","spatial_anchor":"唯一锚点","spatial_start":"初始空间关系","spatial_end":"结束空间关系","framing_note":"取景可行性说明(可空)","in_frame":["画框内人物"],"emotions":[{"char":"人物名","words":"本镜情绪词,逗号分隔"}],"dialogue":"本镜台词或空","action_beats":动作节拍数整数,"is_empty":本镜是否空镜布尔,"sfx":"收尾音效"}。';
  const sys = shot.is_action
    ? // —— 动作戏专用设计（接管 visual+performance）——
      clip(ctx.loadSkillDoc('action-scene'), 1700) +
      '\n\n' +
      clip(ctx.loadSkillDoc('prompt-craft-rules'), 900) +
      '\n\n你是动作戏专用设计师（本镜是动作戏：打斗/追逐/技能/对招/BOSS战）。硬规则：' +
      '\n1. **位移为轴**：写清各人物"从哪到哪"的位移（闪现/翻滚/踩跃/贴地滑行/伴飞），运镜随位移走。' +
      '\n2. **打击因果链**：每一击写明受力方向与后果——击中→击飞向何处→撞到什么→如何坠落，空间连续、有来龙去脉。' +
      '\n3. **节奏挡**：把 快(速度线/动态模糊)→顿(打击命中镜头一震)→慢(升格拉长关键一击/余波) 的切换写进叙述。' +
      '\n4. **抽象技能必须描绘成画面**：用"幻影/能量/残影"类必须写清几道、形态颜色、从哪个方位、命中后什么效果，绝不只甩技能名。' +
      `\n5. 动作戏可用主跟法/环绕（后肩或侧后跟随、180°/360°环绕、镜头绑在被打飞物上跟飞）——这是**合理跟随**，不受"禁跟随/禁手持"限制；但仍 camera_move_key 取最贴近的一项。` +
      '\n6. **全用肯定句（否定动作改肯定）、禁定格类词(定格/凝固/暂停)、禁精确数值、禁一切修辞(比喻/隐喻/拟人/夸张)、不加括号/字段标签**（继承 prompt-craft-rules：命名必须描绘）。' +
      '\n7. **首帧锚点 + 各人物初始位置**：spatial_anchor 唯一，逐拍写位置变化，结尾写 spatial_end；群像逐人、相对、无精确数值；in_frame 填齐。' +
      '\n8. 依本镜九维（镜头任务/空间视点）设计；is_empty=false。' +
      '\n9. 一镜内若超过 2–3 个大位移/长链（撞墙+多方位连击+俯冲坠地），在 framing_note 标"建议拆镜"，不要硬写连续散文（长链是动作戏最主要渲糊源）。' +
      OUTPUT_SPEC
    : // —— 常规镜（visual + performance）——
      clip(ctx.loadSkillDoc('storyboard-team/skills/visual-shot-designer'), 1500) +
      '\n\n' +
      clip(ctx.loadSkillDoc('prompt-craft-rules'), 1100) +
      '\n\n你是单镜视觉+表演设计师。硬规则（违反即废）：' +
      '\n1. **运镜必须落在【统一运镜风格】内**：' +
      `「${style.camera || '稳定克制'}」。除非统一风格明确包含，**禁止手持/晃动/猛推/急拉/甩镜**；运镜方向·幅度·速度·稳定性要和全片一致。` +
      `\n2. **切镜须符合【统一切镜风格】**：「${style.cut || '硬切为主'}」。` +
      '\n3. **全用肯定句**：禁"不是X而是Y / 而非"；并且**把否定动作改写成肯定动作**——"没看她"→"目光移向窗外"、"不动"→"保持静止"、"没回头"→"视线停在前方"、"不再挣扎"→"瘫软下来"；不写"没/不+动作"。' +
      '\n4. 描绘不命名、禁定格类词(定格/静止帧/停格)、禁精确数值(毫米/厘米/秒/度)、不默认跟随。' +
      '\n4b. **禁一切修辞**：不只比喻（像/如/仿佛/似的）——隐喻（"尘土翻卷成烟幕"、"X化作Y"、"他是一头困兽"）、拟人（"风在低语""影子吞噬"）、夸张/成语堆砌（"浩荡""千军万马"）一律禁。**只写镜头能拍到的真实物体、动作、光线**——视频模型按字面渲染，修辞会被画歪。' +
      '\n5. 本镜光影要落在全局光影/色调内，不与定调冲突。' +
      '\n6. **空镜**（环境/氛围/入场/空间揭示，无台词且无人物主动作）：is_empty 标 true，画面要让观众读得完——运镜缓慢克制、构图交代空间，叙事过程写环境/光线/氛围的变化，不塞硬动作。其余镜 is_empty 标 false。' +
      '\n7. **依本镜九维设计**：景别/景深落在【空间视点】的景别倾向内；构图与走位服从【场面调度】；运镜服务【镜头任务】的主任务与【镜头趣味】；叙事美学与视点与九维一致。不要脱离九维另起一套。' +
      '\n8. **空间锚点唯一无歧义**：先用场景里一个固定参照定 spatial_anchor，再写各人物相对锚点与彼此的【初始空间关系 spatial_start → 结束空间关系 spatial_end】；多门/多同类物分别命名、写清方位朝向。' +
      '\n9. **取景可行**：所写画面必须一个镜头能摄录；装不下就用运镜覆盖或在 framing_note 标"建议拆镜"。' +
      '\n10. **据位置判入镜**：按景别+各人物位置核定画框内实际有谁，填 in_frame；密集场景（同船/同桌/同屋）里陪入镜的人要写进画面与 in_frame，或用景别/机位/遮挡明确排除——不能只写目标人。载具/空间里的人也算出镜。' +
      OUTPUT_SPEC;
  const user =
    `【风格基准】运镜:${style.camera}；切镜:${style.cut}；色调:${style.color}；光影:${style.lighting}；构图:${style.composition}\n\n【人物内核】\n${clip(
      charText,
      800
    )}\n\n【上一镜连续性/账本】\n${clip(prevContinuity, 600)}\n\n【本镜】#${shot.n} ${shot.title}：${shot.desc}\n【本镜九维（据此设计、不要另起一套）】\n${
      nineDimText(shot.nine_dim) || '（无）'
    }\n出镜人物：${(shot.characters || []).join('、') || '据剧情'}\n台词：${shot.dialogue || '无'}${
      feedback ? `\n\n【上一版设计被工艺门打回，必须修正这些问题】\n${clip(feedback, 600)}` : ''
    }\n\n输出本镜设计 JSON（依九维、运镜落在统一运镜内、空间锚点唯一、取景可行、全用肯定句）。`;
  const out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], {
    temperature: 0.55,
  });
  const j = extractJson<ShotDesign>(out);
  const d: ShotDesign =
    j || {
      shot_type: '',
      initial_frame: shot.desc || '',
      narrative: out,
      camera_move_key: 'static',
      spatial_end: '',
      emotions: [],
      dialogue: shot.dialogue || '',
      action_beats: 2,
      is_empty: !shot.dialogue,
      sfx: '',
    };
  // 去否定句 + 去比喻兜底（即便模型没听话）
  d.initial_frame = stripMetaphor(stripNegation(d.initial_frame || ''));
  d.narrative = stripMetaphor(stripNegation(d.narrative || ''));
  if (!Array.isArray(d.emotions)) d.emotions = [];
  if (!d.dialogue || !d.dialogue.trim()) d.dialogue = shot.dialogue || ''; // 台词承自拆镜
  return d;
}

/** 代码级红线扫描（确定性、廉价）：返回命中的红线名（可空）。用于逐镜与成片自检。 */
export function redlineScan(text: string): string[] {
  const v: string[] = [];
  const t = text || '';
  if (/不跟拍|镜头不跟|非跟随|不跟随|镜头不动/.test(t)) v.push('否定句红线(运镜)');
  // 否定动作（应改写成肯定动作）——保守动词表，避开情绪形容词(不安/不耐烦)与成语
  if (/[没不](看(?![得不])|理(?!解|睬时)|睬|回头|回应|应答|出声|说话|松手|松开|抬头|搭理|理会|吭声|答话|睁眼|迈步|挣扎)/.test(t)) v.push('否定句红线(动作)');
  if (/定格|凝固|暂停|静止帧|停格|停住不动/.test(t)) v.push('定格类词红线');
  // 精确物理数值（不含"秒"——分镜时长"约X秒"是合法的）
  if (
    /\d+(\.\d+)?\s*(毫米|厘米|分米|公分|千米|公里|米|mm|cm|km)/.test(t) ||
    /\d+(\.\d+)?\s*度(?!过|量|的)/.test(t) ||
    /\d+(\.\d+)?\s*(开尔文|勒克斯|lux|像素|px|焦)/.test(t)
  )
    v.push('精确数值红线');
  if (/[（(]\s*(辅助|主?动作|微动作|微表情|运镜)\s*[):：]|(辅助|主动作|微动作)[：:]/.test(t)) v.push('括号/字段标签红线');
  if (/(仿佛|犹如|宛如|恍若|好似|好比|如同)[^，。；、\n]{0,12}(般|一样)|[^，。；、\n]{1,8}似的/.test(t)) v.push('比喻红线');
  if (/依次硬切|切到[^，。]|再切到|接着切/.test(t)) v.push('一镜一画红线(多硬切)');
  return [...new Set(v)];
}

/**
 * 逐分镜工艺门（storyboard-reviewer）：对照红线判 PASS/FAIL + 列具体问题，供当场返工。
 * 解析失败时放行（不卡死流程）。
 */
export async function reviewShot(
  ctx: SkillContext,
  shot: Shot,
  d: ShotDesign,
  style: StyleLock,
  prevContinuity: string
): Promise<{ pass: boolean; issues: string[] }> {
  const sys =
    '你是逐分镜工艺门审核员，只审【本镜】。**默认 PASS；只有存在明确、客观、确凿的硬伤才 FAIL；拿不准一律 PASS。**' +
    '\n**issues 数组只放真正需要返工的硬伤**——绝不要放"通过/达标/无此问题"之类评语，绝不要放"可能/若是/建议确认"这类不确定项；没硬伤就给空数组。' +
    '\n\n只在下列**确凿**情况判 FAIL（命中几条列几条）：' +
    '\n1. 一镜一画破坏：叙事里**明确出现多个硬切画面**（"切到/再切/接着切/依次硬切"）。注意——一个连续镜头内的运镜/推拉/景别渐变（如车队远去缩成黑点、镜头推近）**不算**多镜，绝不要误判。' +
    '\n2. 缺**结束空间关系**，或**收尾完全没有任何声音**（sfx 空且叙事里也无环境声）。' +
    '\n3. 空间锚点缺失或自相矛盾（同场两个同类物没分别命名导致"推开门"有歧义）。' +
    '\n4. OS 被写成开口台词：**仅当**剧本明确标了"内心独白/OS"却写成"他说"/对口型/字幕时。台词放在台词字段=正常对话，**不要臆测成 OS**。' +
    '\n5. 静止人物：某出镜人物全程无任何动作和表情，且非剧本指定的遗体/昏迷。' +
    '\n6. 运镜明显违背【统一运镜】（如统一是"固定克制"却写了手持狂甩/急拉甩镜）。' +
    '\n7. **用了修辞**：隐喻（"尘土翻卷成烟幕"、"X化作Y"、"他是一头困兽"）、拟人（"风在低语""影子吞噬"）、夸张/成语堆砌（"浩荡""千军万马"）——只要不是镜头能直接拍到的真实物体/动作/光线，就判 FAIL 并指出该词。' +
    '\n8. **否定动作**：把"没看/不动/没回头/不再挣扎"这类否定写法当 FAIL（应改成肯定动作）。' +
    (shot.is_action
      ? '\n（本镜是**动作戏**：主跟法/环绕/绑被打飞物跟飞属合理跟随，**不判第6条**；可看位移因果链是否闭合、是否一镜过长该拆——这两点也只在明显缺失时才 FAIL。）'
      : '') +
    '\n\n**以下情形一律不 FAIL（是正常的、或本就要求的）：**' +
    '\n· 叙事过程里写了景别/运镜变化、光影变化、音效——**这是要求的内容**，不是结构违规；"画面风格只写风格词"只管文档头部，**不要拿它卡叙事散文**。' +
    '\n· 环境微元素（尘土/飞鸟/光影/影子）没有逐一归属到某个人物——不算违规。' +
    '\n· 动作数/微表情数你数不准——散文里融了就算达标，**不要因为"数量可能不够"而 FAIL**。' +
    '\n· **明喻**(像/如/仿佛/似的)、定格词、精确数值、括号标签——这些由代码红线另查，不用管；但**隐喻/拟人/夸张/否定动作要按第 7、8 条抓出来**。' +
    '\n\n只输出 JSON：{"pass":true或false,"issues":[...]}。pass=true 时 issues 必须是空数组；FAIL 时 issues 只列上面 1–6 类里**确凿**的那几条、每条点明在哪。';
  const user =
    `【统一运镜】${style.camera}；【统一切镜】${style.cut}\n【本镜九维】${nineDimText(shot.nine_dim)}\n【上一镜账本】${clip(prevContinuity, 400)}\n【本镜设计】\n初始帧：${d.initial_frame}\n叙事：${d.narrative}\n锚点：${d.spatial_anchor || ''}；初始空间：${d.spatial_start || ''}；结束空间：${d.spatial_end || ''}；画框内：${(d.in_frame || []).join('、')}；音效：${d.sfx || ''}\n判 PASS/FAIL，FAIL 列出具体问题 JSON。`;
  const out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.3 });
  const j = extractJson<{ pass: boolean; issues: string[] }>(out);
  if (!j) return { pass: true, issues: [] };
  return { pass: !!j.pass, issues: Array.isArray(j.issues) ? j.issues.filter(Boolean) : [] };
}

/** Phase E：review-rubric 成片打分。 */
export async function reviewRubric(ctx: SkillContext, doc: string, styleText: string): Promise<string> {
  const sys =
    clip(ctx.loadSkillDoc('review-rubric'), 2600) +
    '\n\n你是审片官。对照评分表与《风格定调表》给成片提示词打分：光影/色调/叙事节奏/运镜/构图 + 故事 + 技术，并过专项红线（参考图/情绪词/空间/跟随/时长/可渲染性/**禁比喻**——出现"像…一样、仿佛、如同"等明喻暗喻即判红线）。给总分(百分)、各维度短评、扣分项与红线判定。简洁。';
  const user = `【风格定调表】\n${clip(styleText, 900)}\n\n【成片提示词】\n${clip(doc, 4000)}`;
  return ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.3 });
}

/** 结构化《风格定调表》→ 可读文本（供子专家引用）。 */
export function styleToText(style: StyleLock): string {
  return [
    `画面风格：${style.style_words}`,
    `类型与基调：${style.type_tone}`,
    `叙事节奏：${style.rhythm}`,
    `色调：${style.color}`,
    `光影：${style.lighting}`,
    `构图：${style.composition}`,
    `统一运镜：${style.camera}`,
    `切镜风格：${style.cut}`,
    `画质：${style.quality}`,
  ].join('\n');
}

export interface SegLook { quality: string; color: string; lighting: string; lens: string }
/** 为**某一分段**统筹四块"看相要素"（画质/调色/光影/镜头调色）——贴合本段时间/场景/氛围，与整片基准成体系。 */
export async function segmentLook(ctx: SkillContext, shots: any[], style: StyleLock): Promise<SegLook> {
  const lights = [...new Set(shots.map((r) => String(r?.design?.lighting || '').trim()).filter(Boolean))].join('；');
  const brief = shots
    .slice(0, 8)
    .map((r) => `${r?.design?.shot_type || ''}:${String(r?.design?.initial_frame || r?.title || '').slice(0, 22)}`)
    .join('；');
  const fallback: SegLook = {
    quality: style.quality_detail || style.quality,
    color: style.color_detail || style.color,
    lighting: lights || style.lighting_detail || style.lighting,
    lens: style.lens_detail || style.color,
  };
  const sys =
    '你是调色/光影统筹。给定整片基准 + 本段镜头，**只为本段**写四块"看相要素"，逐项写满、贴合本段的时间/场景/氛围（本段是夜戏就写夜的光影色调，是日戏就写日的），与整片基准成体系、不脏跳。' +
    '\n只输出 JSON：{"quality":"画质(介质感/锐度通透/颗粒/动态范围/材质/镜头光学/噪点)","color":"调色(整体色调/饱和/对比/高光/中间调/阴影/肤色/白平衡/限色)","lighting":"光影(主光方向软硬色温/补光/轮廓逆光/环境光/明暗对比/阴影形态/时间光线)","lens":"镜头调色(暗角/高光处理/对比曲线/色彩偏移/边缘锐度/光晕/影调)"}。每项一句、具体。只 JSON。';
  const user =
    `【整片基准】画质:${clip(style.quality_detail || style.quality, 200)}；调色:${clip(style.color_detail || style.color, 200)}；光影:${clip(style.lighting_detail || style.lighting, 200)}；镜头调色:${clip(style.lens_detail || style.color, 200)}\n【本段各镜光影】${lights || '见镜头'}\n【本段画面】${brief}\n\n为本段写四块 JSON。`;
  try {
    const out = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.4, maxTokens: 1200 });
    const j = extractJson<SegLook>(out);
    return j && j.lighting ? { quality: j.quality || fallback.quality, color: j.color || fallback.color, lighting: j.lighting || fallback.lighting, lens: j.lens || fallback.lens } : fallback;
  } catch {
    return fallback;
  }
}

/** 解析/锁定结构化《风格定调表》：已锁定则直接返回；否则据已选预设(style_presets)+风格倾向锁一套并存盘。 */
/** 据已选预设(style_presets)把 styleHint 映射成完整风格 hint 串（没预设就原样返回）。 */
export function presetHint(ctx: SkillContext, styleHint: string): string {
  let hint = styleHint;
  const presets: any = ctx.getArtifact('style_presets');
  if (presets && Array.isArray(presets.presets) && presets.presets.length) {
    const chosen =
      presets.presets.find((p: any) => styleHint && p?.name && (styleHint.includes(p.name) || p.name.includes(styleHint))) ||
      presets.presets[0];
    if (chosen)
      hint = `方案「${chosen.name}」：类型与基调=${chosen.type_tone}；叙事节奏=${chosen.rhythm}；色调=${chosen.color}；光影=${chosen.lighting}；构图=${chosen.composition}；统一运镜=${chosen.camera}；切镜风格=${chosen.cut}`;
  }
  return hint;
}

export async function resolveStyleLock(ctx: SkillContext, script: string, styleHint: string): Promise<StyleLock> {
  const sl: any = ctx.getArtifact('style_lock');
  const hint = presetHint(ctx, styleHint);
  // 已锁定：未给新 hint 或 hint 与上次一致 → 复用；hint 变了（用户改了风格）→ 按新风格重锁
  if (sl && typeof sl === 'object' && sl.camera) {
    if (sl._hint == null) {
      sl._hint = hint;
      ctx.setArtifact('style_lock', sl);
      return sl as StyleLock;
    }
    if (!styleHint || sl._hint === hint) return sl as StyleLock;
  }
  const finalHint = hint || (sl && (sl.text || (typeof sl === 'string' ? sl : ''))) || '';
  const style = await lockStyle(ctx, script, finalHint);
  (style as any)._hint = hint;
  ctx.setArtifact('style_lock', style);
  return style;
}

/** 强制据已选预设+可选微调锁定一套完整《风格定调表》并存盘（确认闸门用）。 */
export async function lockAndStore(ctx: SkillContext, script: string, styleHint: string, adjustment?: string): Promise<StyleLock> {
  const hint = presetHint(ctx, styleHint);
  const parts = [hint || '据剧本气质自定'];
  if (adjustment) parts.push(`【用户微调要求】${adjustment}`);
  const style = await lockStyle(ctx, script, parts.filter(Boolean).join('\n'));
  (style as any)._hint = hint;
  ctx.setArtifact('style_lock', style);
  return style;
}

/** 《风格定调表》完整可读版（含四块写满），供用户确认展示。 */
export function styleTableText(s: StyleLock): string {
  return [
    `画面风格：${s.style_words}`,
    `类型与基调：${s.type_tone}`,
    `叙事节奏：${s.rhythm}`,
    `构图：${s.composition}`,
    `统一运镜：${s.camera}`,
    `统一切镜：${s.cut}`,
    '',
    `画质：${s.quality_detail || s.quality}`,
    `调色：${s.color_detail || s.color}`,
    `光影：${s.lighting_detail || s.lighting}`,
    `镜头调色：${s.lens_detail || s.color}`,
    s.redlines ? `风格红线：${s.redlines}` : '',
  ].filter(Boolean).join('\n');
}

// 各类资产图的"出图指令"（接在底本之后）
const ASSET_VARIANTS: Record<string, string> = {
  establishing:
    '产出"场景图"（跨镜锁空间的参考图）：真实纪实摄影、16:9、**画面里绝不出现任何人物**，讲究**构图与场景布置、要足够漂亮、有电影质感**，并**严格贴合下方剧本里对本场景的画面描述**（地点/时代/时间天气/关键陈设/氛围都照剧本来）；按底本结构写满（前景/中景/背景、光源方向与时间、真实材质与生活痕迹），默认不加潮湿/雨雾/积水。负面必含 no people, no human, no figures, no characters, no silhouettes。',
  floorplan:
    '产出"场景俯视图"（俯视平面线稿）：**沿用并参考该场景的"场景图"的空间布局与外观、并贴合剧本里本场景的陈设布局**，顶视正交、**蓝图/线稿风格(非写实照片)**、黑白线条、带标注（区域名/出入口/窗/主要家具道具位置 + 机位编号与朝向箭头）、无透视、无人物。负面必含 no perspective, no photorealism, no 3D render, no people。',
  char_face:
    '产出"人物脸部特写图"（**单独一张图、灰色背景**，专锁脸型与五官）：正面 / 侧面 / 45° 三个脸部特写并排——**头发束起或挽到脑后、露出完整脸型轮廓与五官、脸不被头发遮挡**；自然人脸、真实皮肤纹理、轻微不对称、避免塑料脸。因为整张图就是脸，**Negative 可直接写明不要发型遮挡**：no elaborate hairstyle, no loose hair covering the face, no hat / headwear + 通用质量缺陷词（no text/labels、no plastic skin、no 3D render、low quality 等）。',
  char_hair:
    '产出"人物发型图"（**单独一张图、灰色背景**，专锁发型）：正面 / 侧面 / 背面 三视图的发型——**画在无面、中性的头模上，只呈现发型本身**。因为整张图就是头发，**Negative 可直接写明不要人脸**：no face, no facial features, no eyes, no nose, no mouth, no skin of face + 通用质量缺陷词。',
  char_outfit:
    '产出"人物服饰图"（**单独一张图、灰色背景**，锁服装与鞋）：服装 正 / 侧 / 背 三视图 + 鞋子 正 / 侧 / 背 三视图——**按角色等级设定款式与质感**（主角=醒目考究有记忆点 / 反派=暗沉压迫有威胁感 / 配角=中性得体 / 路人=朴素日常），用**贴合该角色的真实颜色**（参考剧本对该角色的描述），别用统一的灰。可挂中性人台或平铺。Negative 用通用质量缺陷词即可。',
  asset_obj:
    '产出"道具/载具资产图"：多视图(正/侧/背或三个不同角度)+关键细节特写，中性背景、均匀光、真实材质与使用痕迹、贴合剧本描述。',
};

const TIER_LABEL: Record<string, string> = { lead: '主角', support: '配角', extra: '路人', villain: '反派' };

async function genSheet(
  ctx: SkillContext,
  base: string,
  styleText: string,
  ref: string,
  name: string,
  kind: 'scene' | 'subject',
  variant: keyof typeof ASSET_VARIANTS,
  note: string,
  extra = ''
): Promise<AssetSheet> {
  const sys =
    base +
    `\n\n你是资产提示词专家。为下面这个对象${ASSET_VARIANTS[variant]}` +
    '\n**输出中英两个版本**，严格按下面四段，不要别的解释：' +
    '\n①一句中文说明这是什么图；' +
    '\n②【中文版】\n提示词：<中文正向提示词>\n负面提示词：<中文负面>' +
    '\n③【English】\nPrompt: <english positive prompt>\nNegative prompt: <english negative>' +
    '\n（中英两版内容必须一一对应、一致。）';
  const user = `【风格定调表】\n${clip(styleText, 800)}\n\n【对象】${name}（${ref}）${extra}`;
  const text = await ctx.runLLM([{ role: 'system', content: sys }, { role: 'user', content: user }], { temperature: 0.6 });
  return { ref, name, kind, note, prompt: (text || '').trim() };
}

/**
 * 资产步只出 **4 类**资产参考图（不精简）：
 *  场景 → ①场景图（无人物，要漂亮、贴合剧本画面）②场景俯视图（参考场景图）；
 *  人物 → ③人物资产图（灰底·脸型区无发/发型区无脸·服饰按等级真实颜色·鞋）；载具/道具 → ④资产图。
 * 九宫格 / 分镜图 / 分镜线稿图 不在这里出——等全部分段提示词出完后再询问（见 storyboard-images）。
 * script：传剧本原文，供场景图贴合画面描述、人物图参考角色描述。
 */
export async function assetSheets(
  ctx: SkillContext,
  assets: { subjects?: any[]; scenes?: any[] },
  styleText: string,
  script = ''
): Promise<AssetSheet[]> {
  const base = clip(ctx.loadSkillDoc('asset-prompt'), 2000) + '\n\n' + clip(ctx.loadReference('asset-prompt/references/scene-prompt-rules.txt'), 1400);
  const sheets: AssetSheet[] = [];
  const scenes = (assets?.scenes || []).slice(0, 4);
  const subjects = (assets?.subjects || []).slice(0, 8);
  const sceneCtx = script ? `\n\n【剧本（据其中关于本场景的画面描述来画——地点/时代/时间天气/陈设/氛围都照剧本，要漂亮有电影质感）】\n${clip(script, 5000)}` : '';

  for (const s of scenes) {
    if (ctx.signal?.aborted) break;
    sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'scene', 'establishing', '场景图', sceneCtx));
    if (ctx.signal?.aborted) break;
    sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'scene', 'floorplan', '场景俯视图', sceneCtx));
  }

  for (const s of subjects) {
    if (ctx.signal?.aborted) break;
    const kind: string = s.kind || (s.dialogue ? 'character' : 'prop');
    if (kind === 'character') {
      const tier = TIER_LABEL[String(s.tier || '')] || '配角';
      const charCtx = `\n\n【角色等级】${tier}（据此设定服饰款式与真实颜色，别用统一灰色）${script ? `\n【剧本（参考其中对该角色外貌/服饰/气质的描述）】\n${clip(script, 4000)}` : ''}`;
      // 拆成 3 张独立图，各自负面互不干扰：脸部 / 发型 / 服饰
      sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'subject', 'char_face', '人物脸部特写图', charCtx));
      if (ctx.signal?.aborted) break;
      sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'subject', 'char_hair', '人物发型图', charCtx));
      if (ctx.signal?.aborted) break;
      sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'subject', 'char_outfit', '人物服饰图', charCtx));
    } else {
      sheets.push(await genSheet(ctx, base, styleText, s.ref, s.name, 'subject', 'asset_obj', kind === 'vehicle' ? '载具资产图' : '道具资产图', script ? `\n\n【剧本（参考对该${kind === 'vehicle' ? '载具' : '道具'}的描述）】\n${clip(script, 2500)}` : ''));
    }
  }
  return sheets;
}
