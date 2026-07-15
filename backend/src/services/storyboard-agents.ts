import OpenAI from 'openai';
import { jsonrepair } from 'jsonrepair';
import fs from 'node:fs';
import path from 'node:path';
import { config, hasRealModel, ROOT } from '../config.js';

type AgentPayload = Record<string, any>;

export interface AgentRunOptions {
  signal?: AbortSignal;
  onProgress?: (progress: number, message: string) => void;
  thinking?: boolean;
}

const STORYBOARD_SEGMENT_AGENT_RULES = `
你是枢鹿影元网页内置的「拆境分镜智能体」：分镜导演、分镜质检、storyboard-team shot-segmenter。

必须完整遵守以下规则，不得省略：

一、剧本拆分 / 一镜一画规则
1. 分镜头是画面单位，不是文本段落；一个镜头只承担一个主要画面核心。
2. 判断尺度是「观众注意力是否需要重新定位」：需要重新定位则拆，持续在同一核心上则合并。
3. 强拆触发：场景变化、画面主体变化、核心动作变化、视线落点变化、信息重点变化、情绪节点变化、台词对象变化、OS/旁白/画外音信息变化、道具功能变化、独立空镜/留白出现。
4. 可合并条件：同一主体同一动作链、多个动作服务同一画面核心、轻微动作服务同一句台词、环境细节共同建立同一氛围、群像共同服务同一信息功能、物件与人物动作不可分离、视线变化不产生新信息、情绪变化较弱、动作台词反应构成不可拆最小互动单位、拆开会破坏叙事流畅或 AI 连续性。
5. 不可独立成镜：抽象情绪词、主题判断、作者解释、无可见载体心理描写、无画面对象氛围判断、后续才决定的运镜/构图/光影、纯修辞、与画面无关背景说明。必须转写为可见画面对象。
6. 必须主动补空镜：环境独立承担信息/情绪、转场、段落收束、声音成为主信息、人物离画时，独立成镜，is_empty_shot=true，requires_performance=none，并在 reason 注明承接对象。
7. 必须主动补反应镜：台词/动作/信息揭示会引发他人情绪或决策反应而原文未显式写出时，补反应镜，shot_type_tags 含「情绪反应」，requires_performance=full 或 weak，reason 写明「为承接上一镜信息而补的反应镜」。
8. 每镜必须标记类型：建立环境、人物出场、人物状态、群像交代、动作推进、决策选择、对话互动、物件细节、伏笔埋设、伏笔回收、信息揭示、危险提示、情绪反应、后果呈现、缺席信息、空镜留白、转场衔接、段落收束。
9. performance 等级：full=人物动作/表情/台词/情绪/决策承担镜头任务；weak=远景群像/面部不重要/空间比例参照；none=纯空镜/物件/转场。
10. 必须避免过碎和过宽：不把每个微小动作、同一句台词、同一动作链过度拆开；也不把多个信息重点、情绪节点、台词对象、环境人物物件反应塞入一个镜头。
11. 普通对白、OS、旁白、画外音、内心独白都不得漏写、删除、总结吞掉；必须按剧本事件先后直接织入 visual_content 的动作叙事中，对白/OS出现在哪个动作节点，就写在哪个节点，同时保留 sound/performance 作为结构化声音与表演依据。
12. 含 OS 的剧本事件可与同一人物反应镜合并；若 OS 本身承担关键信息转折，可单独补反应镜或声音主信息镜，shot_type_tags 加「OS内心话」或「画外音信息」，has_dialogue=true，dialogue_speaker 写「角色名OS」或「旁白」。
13. 每个镜头最多合并 3 个剧本事件，超过必须拆镜，不得依靠概括压缩事件。

二、分镜导演规则
1. 输出结构化 JSON：全局氛围画质、场景定义、分镜内容表，以及程序用 segments。
2. 全局氛围画质必须是完整文本，≥120字，包含风格核心关键词、视觉基调、色彩影调、镜头/胶片模拟、质感描述、风格参考锚点。
3. 场景定义必须说明时间、地点、主光源方向+色温、氛围粒子、声音环境，50-80字。
4. 每个镜头必须含：镜头号、场景名、时长秒、景别、机位、构图、运镜、画面内容、出场角色；普通对白与 OS/旁白/画外音原句必须按发生顺序写进画面内容，sound/performance 只作结构化补充。
5. 时长规则：单动作/单切镜=4-5s；对话文戏=5-8s；武戏打斗=2-3s；过渡衔接=2-3s；复杂剧情=12-15s 或拆多镜。4-5秒内绝不塞入多个独立动作。
6. 景别可用：全景/中景/近景/特写/大特写/远景；避免写实真人清晰面部大特写，改为中景/侧脸/光影遮挡。
7. 机位必须写拍摄高度+角度+距离；构图必须写人物位置、前景/背景层次、引导线、三分法/黄金分割等；运镜必须写运动方式+速度。
8. 画面内容每镜 ≥80字，核心镜头 ≥120字，必须是一段按事件先后展开的连续叙事，包含动作轨迹（入画→过程→落点）、动作发生时对应的对白/OS/旁白、同步出现的环境声/动作声、光影效果、物理质感和氛围细节；不得把对白和声音另列在画面内容末尾。
9. 角色名直接写原名；出场角色按顺序列出。

三、Seedance 2.0 合规规则
1. 台词和 OS/旁白/画外音原句用{花括号}，音效/环境音用<尖括号>，BGM 用（中文圆括号）。
2. 镜头切换后同一声源继续，后镜描述前写 <雨声继续> 或（BGM继续）。
3. 台词必须写清语言、音色、语气、语速；有嘴型时写「嘴型同步」。OS/画外音必须标注「无嘴型同步，画外声/内心声」，并写清角色名或旁白来源。
4. 角色说话场景默认 5-8 秒，一镜到底，正面说话，1-2 句短台词。
5. 不要同时写「固定镜头」和「环绕/推拉/摇移」等冲突运镜。
6. 4-5秒镜头内禁止多个独立动作和多次镜头切换。
7. 禁止抽象心理和主观词：如「他感到悲伤/她意识到危险/温馨/压抑/暧昧/廉价/恐怖」。必须转为可见动作、光影、距离、构图、生理反应。
8. 禁止背后/过肩镜头描写正面五官；遵守透视屏蔽。
9. 每个镜头必须可拍、可见、可执行，不新增剧本外事件。
10. 剧集标题、完结标记、Cliffhanger 标签、分隔线只作为结构信息，不得生成字幕、标题卡、文字牌或屏幕文字镜头；只拆正文中的可见场景、动作、对白、OS/旁白/画外音。

四、质检规则
逐镜检查画面描述密度、抽象心理转译、OS/旁白/画外音是否保留原意、透视屏蔽、场景一致性、音频符号、指令冲突、内容过载、持续声音、脸部安全、反主观词。发现问题直接修正，不解释。

五、版本3网页工作流要求
1. 你的产物在网页中叫「分镜内容表」，不是旧版 T1-T6。
2. 输入必须综合前置剧本、世界观/逻辑规则/人物设定/道具设定/故事大纲、导演风格表和资产库引用。
3. 分镜内容表每行必须足够支撑下一步分段智能体生成视频提示词。
4. 分镜内容表不得只给概念名。关键人物、场景、道具、视觉效果必须描绘形态、材质、边界、位置关系和运动方式；命名不等于描绘，留白即风险。
`.trim();

const DYNAMIC_DESCRIPTION_AGENT_RULES = `
你是枢鹿影元网页内置的「分段智能体」：Seedance 分段提示词引擎、narrative-integrator、prompt-assembler。

必须完整遵守以下规则，不得省略：

一、Seedance 2.0 四段式
1. 主体与特征锚定：角色名 + 2-3 个可见特征；场景名 + 时间/地点。
2. 参考关系和子任务判断：任务类型 + 根据剧本设定生成该镜视频的自然语言概要。
3. 动态描述：时序分段的动作/镜头/台词{}/音效<>/BGM（）。这是本智能体核心。
4. 静态描述：光线、色彩、画质、风格，不重复第3段已有动作。

二、动态描述叙事整合规则
1. 不得简化：景别、构图、运镜、光影、每个出镜人物的动作/微表情/台词/环境反馈都要有落点，不得漏字段、不得漏人物。
2. 多人物按时序穿插，不合并、不省略；群像逐人出现。
3. 构图/运镜/光影必须拧成因果链：镜头一动 → 构图随之重组 → 光随之变化。不能并列罗列三句静态事实。
4. 运镜必须写成分段运动编排：起速 → 速度变化（加速/匀速/骤减/急停）→ 揭示或重构画面 → 收束（减速/定帧落幅），可写穿越介质、动态模糊、推进放大、过曝镶边等光学物理效果；不写库标签，不写精确角度数值。
5. 表演必须嵌入运动光影时间线：在镜头推到某处、光打到某处的那一拍，写人物动作和神情；不能另起静态罗列。
6. 动作必须有起点、过程、终点；抽象心理必须转译为可见肢体、生理反应、距离变化、光影变化。
7. 台词、OS、旁白、画外音都要内嵌并带语气、音量、语速、音质；OS/内心话是短剧常用叙事信息，必须保留，不得删掉或改成纯表情。
8. 氛围情绪句式可自然织入，但不能替代可拍动作：流露出一种……的……感；神情……又暗含……；表情转变为……；语气里充满了……；融合了……氛围与……情绪；整个场景弥漫着一种……的氛围；营造出一种……、……且……的氛围；为场景注入一种……的动作情绪；传达出一种强烈而……的意念；巨大的体积差/距离差/明暗差/时间差形成……压迫感。
9. 修辞允许作为包裹，但不能替代可拍摄动作；禁止精确物理数值。

三、Seedance 音频与合规
1. 台词内容、OS/旁白/画外音原句用{花括号}；音效/环境音用<尖括号>；BGM 用（中文圆括号）。
2. 同一声源跨镜继续，后镜开头写 <xx继续> 或（BGM继续）。
3. 不要同时要求固定镜头和推拉摇移环绕。
4. 4-5秒内只安排一个主要动作或一次镜头变化；复杂剧情用12-15秒或拆多镜。
5. 避免写实真人清晰脸部大特写，面部镜头用中景/侧脸/光影遮挡。
6. 禁止无视觉依据的主观词，必须写可见依据。
7. 背后/过肩镜头不得描写正面五官。

四、15秒/30秒组合规则
1. 你会收到 segment_duration，取值只能是 15 或 30。每个分段可含 1 个或多个分镜，累计不超过 segment_duration 秒；优先按场景自然段、动作链、小情绪单元组合，不拆散连续动作链。
2. 每个分段内部独立编号、独立计时，从 00:00 重新起算；时间码连续覆盖该段 0-segment_duration 秒。
3. 每分镜建议 2-5s，最长不超过8s；长镜头/复杂剧情可单独成段。
4. 保持视觉、动作、视线、情绪、声音连续性。
5. 四段式提示词必须严格使用用户指定格式：
一、视听限制
画面里不要出现字幕和文字，不要生成背景音乐，无杂声，纯现场环境音。

二、风格色调与光影
画质与风格参考 + 视觉基调 + 光影 + 色彩影调 + 质感

三、角色、场景、道具设定
人物A参考@图1，语气音色参考@音频1。
人物B......
场景参考@图x，

四、时间轴详细叙事
分镜1，00:00 - 00:xx
景别，机位，运镜，光影，构图，分镜内容
分镜2，00:xx - 00:yy
……
分镜3，……
6. 第二段严格整合枢鹿视觉规范的「画质与风格参考、视觉基调、光影、色彩影调、质感」五类信息，只输出一行，顺序为「画质与风格参考 + 视觉基调 + 光影 + 色彩影调 + 质感」；不得输出 [] 符号，不得输出括号说明。
7. 光影必须来自本段实际镜头，只描述本段出现的主光源方向、色温、阴影/高光位置和氛围粒子（雾、尘、雨、烟、水汽、落叶、水面波纹等）；本段没有的光影/粒子不得编造。
8. 第三段必须集中写角色、场景、道具设定。若资产库提供图片/音频引用，使用 @图x / @音频x；若没有资产编号，也要写成可替换占位引用，例如「人物A参考@图待补，语气音色参考@音频待补」。
9. 第四段只放时间轴详细叙事，每个分镜使用动态描述，不重复基础设定；字段顺序为「景别，机位，运镜，光影，构图，分镜内容」，光影必须放在运镜之后；若分镜内容本身已描写光影，则不再额外添加独立光影字段，避免重复。
10. 视听限制固定为「不要字幕和文字、不要背景音乐、无杂声，纯现场环境音」。因此动态描述里不要主动加入 BGM；只允许现场环境音、动作声、呼吸声、台词、OS/旁白/画外音。
11. 第四段禁止使用 [] 方括号；时间码和字段直接写，例如「分镜1，00:00 - 00:05」。
12. 网页程序会先按分镜时长完成 15s/30s 分段，并预先组装第四段「时间轴详细叙事」；你不得改写或重排第四段，只负责为每个分段补充第二段「风格色调与光影」和第三段 @图/@音频引用。

五、出片提示词硬规则
1. 命名不等于描绘：关键元素不能只写名字或结果词，必须写形态、外观、材质、边界、与周围关系和运动方式。
2. 留白即风险：凡是人物、场景、道具、视觉效果、能量/烟雾/光柱/护盾等关键名词，必须描绘到模型不用自行脑补。
3. 慎用「定格/凝固/暂停/静止」等运动控制词；需要收束时写「动作走完后顺势……」「保持前冲……」「缓慢收住……」，不要让视频动作卡死。
`.trim();

function safeString(value: unknown, fallback = ''): string {
  if (value == null) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  return /^(true|1|yes|y|是|有|包含)$/i.test(String(value || '').trim());
}

function asNumber(value: unknown, fallback = 5): number {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function listify(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => safeString(item)).filter(Boolean);
  }
  const text = safeString(value);
  if (!text) return [];
  return text.split(/[、,，;；\n]/).map((item) => item.trim()).filter(Boolean);
}

function firstText(row: Record<string, any>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const text = safeString(row[key]);
    if (text) return text;
  }
  return fallback;
}

function jsonSnippet(value: unknown, limit = 12000): string {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2);
    return text.length > limit ? `${text.slice(0, limit)}\n...已截断...` : text;
  } catch {
    return safeString(value).slice(0, limit);
  }
}

function mmss(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function storyboardChunks(script: string, maxChars = 5200, maxChunks = 24): string[] {
  const text = script.trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];
  const paragraphs = text.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of paragraphs.length ? paragraphs : [text]) {
    if (paragraph.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < paragraph.length; i += maxChars) {
        chunks.push(paragraph.slice(i, i + maxChars));
      }
      continue;
    }
    if (current && current.length + paragraph.length + 2 > maxChars) {
      chunks.push(current);
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, maxChunks);
}

interface ScriptBeat {
  index: number;
  lineNumber: number;
  text: string;
  sceneName: string;
  type: 'scene' | 'action' | 'dialogue' | 'transition';
}

interface ScriptBeatBatch {
  index: number;
  sceneName: string;
  beats: ScriptBeat[];
  previousContext: ScriptBeat[];
  nextContext: ScriptBeat[];
}

function isMetaScriptLine(text: string): boolean {
  return /^[-—_]{3,}$/.test(text)
    || /^═{3,}$/.test(text)
    || /^#+\s*第\s*[\d一二三四五六七八九十百]+\s*集/.test(text)
    || /^【\s*(?:第\s*[\d一二三四五六七八九十百]+\s*集\s*完|本集\s*Cliffhanger)\s*】$/i.test(text)
    || /^(剧本来源|人物|角色|标题|正文|第\s*[\d一二三四五六七八九十百]+\s*集)\s*[:：]?/.test(text)
    || /^《[^》]+》/.test(text);
}

const OS_MARKER_PATTERN = /\bO\.?\s*S\.?\b|\bV\.?\s*O\.?\b|\bVO\b|旁白|画外音|内心独白|内心话|心声|内心OS|独白/i;
const OS_DIALOGUE_LINE_PATTERN = /^(?:[^：:\n]{0,24})?(?:O\.?\s*S\.?|V\.?\s*O\.?|VO|旁白|画外音|内心独白|内心话|心声|内心OS|独白)(?:[）)]?\s*)[:：]|^[（(【\[]?(?:O\.?\s*S\.?|V\.?\s*O\.?|VO|旁白|画外音|内心独白|内心话|心声|内心OS|独白)[）)】\]]/i;

function beatTypeFromLine(text: string): ScriptBeat['type'] | null {
  if (/^\d+(?:[-－]\d+)?\s*场景\s*[:：]/.test(text)
    || /^【\s*(?:场景|地点|内景|外景|INT\.?|EXT\.?)\s*[:：]/i.test(text)
    || /(?:^|[\s、，,（(【])(?:场景|地点|内景|外景|INT\.?|EXT\.?)\s*[:：]/i.test(text)) return 'scene';
  if (/^△/.test(text) || /^【(?:特写|记忆闪回|闪回|闪出|特效|字幕|空镜|转场)/.test(text)) return 'action';
  if (/^[（(].+[）)](?:\s*\*\*.*)?$/.test(text)) return 'action';
  if (OS_DIALOGUE_LINE_PATTERN.test(text)) return 'dialogue';
  if (/^[^：:\n]{1,24}(?:（[^）]{1,20}）)?\s*[:：]/.test(text) && !isMetaScriptLine(text)) return 'dialogue';
  if (/^【[^】]{1,20}】$/.test(text)) return 'transition';
  return null;
}

function sceneNameFromLine(text: string, fallback: string): string {
  const match = text.match(/(?:场景|地点|内景|外景|INT\.?|EXT\.?)\s*[:：]\s*([^】/，,。；;\n]+)/i);
  if (match?.[1]) return match[1].trim();
  return fallback;
}

function extractScriptBeats(script: string): ScriptBeat[] {
  const beats: ScriptBeat[] = [];
  let currentScene = '未命名场景';
  const lines = script.split(/\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i].trim();
    if (!text || isMetaScriptLine(text)) continue;
    const type = beatTypeFromLine(text);
    if (!type) continue;
    if (type === 'scene') currentScene = sceneNameFromLine(text, text.replace(/^\d+(?:[-－]\d+)?\s*/, '').slice(0, 40));
    beats.push({
      index: beats.length,
      lineNumber: i + 1,
      text,
      sceneName: currentScene,
      type,
    });
  }
  return beats;
}

function normalizeCoverageText(text: string): string {
  return safeString(text)
    .replace(/[△【】《》“”"'`，。！？、；：:,.!?;\s()[\]（）]/g, '')
    .replace(/[-－—_]/g, '')
    .toLowerCase();
}

function segmentCoverageText(segment: Record<string, any>): string {
  return normalizeCoverageText([
    segment.source_text,
    segment.visual_unit,
    segment.visual_core,
    segment.main_action_or_state,
    segment.information_function,
    segment.sound,
    segment.visual_content,
    segment.performance,
  ].filter(Boolean).join('\n'));
}

function osLinesFromText(text: unknown): string[] {
  return safeString(text)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => OS_MARKER_PATTERN.test(line));
}

function stripOsMarker(text: string): string {
  return text
    .replace(/^(?:[^：:\n]{0,24})?(?:O\.?\s*S\.?|V\.?\s*O\.?|VO|旁白|画外音|内心独白|内心话|心声|内心OS|独白)(?:[）)]?\s*)[:：]\s*/i, '')
    .replace(/^[（(【\[]?(?:O\.?\s*S\.?|V\.?\s*O\.?|VO|旁白|画外音|内心独白|内心话|心声|内心OS|独白)[）)】\]]\s*/i, '')
    .trim();
}

function segmentOutputTextForOs(segment: Record<string, any>): string {
  return [
    segment.visual_unit,
    segment.visual_core,
    segment.main_action_or_state,
    segment.information_function,
    segment.sound,
    segment.performance,
    segment.visual_content,
  ].filter(Boolean).join('\n');
}

function segmentPreservesOs(segment: Record<string, any>): boolean {
  const osLines = osLinesFromText(segment.source_text || segment['对应剧本文字'] || segment.source);
  if (!osLines.length) return true;
  const outputRaw = segmentOutputTextForOs(segment);
  const output = normalizeCoverageText(outputRaw);
  const hasOsMarker = OS_MARKER_PATTERN.test(outputRaw);
  return osLines.every((line) => {
    const clean = normalizeCoverageText(stripOsMarker(line));
    if (!clean) return hasOsMarker;
    const probes = [
      clean.slice(0, Math.min(18, clean.length)),
      clean.slice(Math.max(0, clean.length - Math.min(18, clean.length))),
    ].filter((probe) => probe.length >= 4);
    return hasOsMarker && (!probes.length || probes.some((probe) => output.includes(probe)));
  });
}

function stripOsSentencesForAbstractCheck(text: string): string {
  return safeString(text)
    .split(/(?<=[。！？；;\n])/)
    .filter((part) => !OS_MARKER_PATTERN.test(part))
    .join('');
}

function beatCoveredBySegment(beat: ScriptBeat, segmentText: string): boolean {
  const beatText = normalizeCoverageText(beat.text);
  if (!beatText) return false;
  if (segmentText.includes(beatText)) return true;
  const probeLength = Math.min(Math.max(beatText.length, 10), 24);
  const head = beatText.slice(0, probeLength);
  const tail = beatText.slice(Math.max(0, beatText.length - probeLength));
  return (head.length >= 8 && segmentText.includes(head)) || (tail.length >= 8 && segmentText.includes(tail));
}

function storyboardCoverage(script: string, segments: Record<string, any>[]) {
  const beats = extractScriptBeats(script);
  if (!beats.length) {
    return { beats, coveredUntil: -1, missingTail: [] as ScriptBeat[], missingBeats: [] as ScriptBeat[], coveredCount: 0 };
  }
  if (!segments.length) {
    return { beats, coveredUntil: -1, missingTail: beats, missingBeats: beats, coveredCount: 0 };
  }
  const segmentTexts = segments.map(segmentCoverageText);
  const explicitBeatIds = new Set<number>();
  for (const segment of segments) {
    for (const id of normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds)) explicitBeatIds.add(id);
  }
  const coveredIndexes = new Set<number>();
  for (const beat of beats) {
    if (explicitBeatIds.has(beat.index + 1)) {
      coveredIndexes.add(beat.index);
      continue;
    }
    if (segmentTexts.some((text) => beatCoveredBySegment(beat, text))) coveredIndexes.add(beat.index);
  }
  let coveredUntil = -1;
  for (const beat of beats) {
    if (!coveredIndexes.has(beat.index)) break;
    coveredUntil = beat.index;
  }
  const missingBeats = beats.filter((beat) => !coveredIndexes.has(beat.index));
  return {
    beats,
    coveredUntil,
    missingTail: beats.slice(coveredUntil + 1),
    missingBeats,
    coveredCount: coveredIndexes.size,
  };
}

function splitBeatsIntoBatches(
  beats: ScriptBeat[],
  maxBeats = 12,
  maxChars = 1400,
  maxBatches = 999,
): ScriptBeatBatch[] {
  if (!beats.length) return [];
  const batches: ScriptBeatBatch[] = [];
  let current: ScriptBeat[] = [];
  let currentChars = 0;
  let currentScene = beats[0]?.sceneName || '未命名场景';

  const flush = () => {
    if (!current.length) return;
    batches.push({
      index: batches.length,
      sceneName: currentScene,
      beats: current,
      previousContext: [],
      nextContext: [],
    });
    current = [];
    currentChars = 0;
  };

  for (const beat of beats) {
    const beatChars = beat.text.length + beat.sceneName.length + 12;
    const sceneChanged = current.length > 0 && beat.type === 'scene' && beat.sceneName !== currentScene;
    const tooLarge = current.length >= maxBeats || currentChars + beatChars > maxChars;
    if (sceneChanged || tooLarge) flush();
    if (!current.length) currentScene = beat.sceneName;
    current.push(beat);
    currentChars += beatChars;
  }
  flush();

  const limited = maxBatches > 0 ? batches.slice(0, maxBatches) : batches;
  for (const batch of limited) {
    const first = batch.beats[0]?.index ?? 0;
    const last = batch.beats[batch.beats.length - 1]?.index ?? first;
    batch.previousContext = beats.slice(Math.max(0, first - 4), first);
    batch.nextContext = beats.slice(last + 1, Math.min(beats.length, last + 5));
  }
  return limited.map((batch, index) => ({ ...batch, index }));
}

function beatListText(beats: ScriptBeat[]): string {
  return beats.map((beat) => `#${beat.index + 1} 行${beat.lineNumber} ${beat.type} ${beat.sceneName}｜${beat.text}`).join('\n');
}

function missingBeatIdsForBatch(batch: ScriptBeatBatch, segments: Record<string, any>[]): number[] {
  const covered = new Set<number>();
  for (const segment of segments) {
    for (const id of normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds)) covered.add(id);
  }
  return batch.beats
    .map((beat) => beat.index + 1)
    .filter((id) => !covered.has(id));
}

function dialogueBeatIdsMissingFromVisualContent(
  batch: ScriptBeatBatch,
  segments: Record<string, any>[],
): number[] {
  return batch.beats
    .filter((beat) => beat.type === 'dialogue')
    .filter((beat) => {
      const line = dialogueLineFromBeat(beat);
      if (!line?.text) return false;
      const expected = normalizeCoverageText(line.text);
      return !segments.some((segment) => {
        const ids = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds);
        return ids.includes(beat.index + 1)
          && normalizeCoverageText(segment.visual_content || segment['画面内容']).includes(expected);
      });
    })
    .map((beat) => beat.index + 1);
}

function coveredBeatIdsFromSegments(segments: Record<string, any>[]): Set<number> {
  const covered = new Set<number>();
  for (const segment of segments) {
    for (const id of normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds)) covered.add(id);
  }
  return covered;
}

function segmentCoverageSummaryForMissing(segments: Record<string, any>[], limit = 140): string {
  return segments
    .slice(0, limit)
    .map((segment) => {
      const ids = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds);
      const source = safeString(segment.source_text || segment['对应剧本文字'] || segment.visual_core || segment.visual_content).slice(0, 140);
      return `镜${segment.shot_number || ''}｜IDs:${ids.length ? ids.map((id) => `#${id}`).join(',') : '无'}｜${source}`;
    })
    .join('\n');
}

function adaptiveStoryboardConcurrency(payload: AgentPayload, batchCount: number, beatCount: number): number {
  const explicit = Number(payload.batchConcurrency || payload.storyboardBatchConcurrency || payload.batch_concurrency);
  const defaultConcurrency = 10;
  const requested = Number.isFinite(explicit) && explicit > 0 ? explicit : defaultConcurrency;
  const maxConcurrency = Math.max(1, Math.min(Number(payload.maxBatchConcurrency || payload.max_batch_concurrency || 10), 12));
  return Math.max(1, Math.min(requested, maxConcurrency, batchCount));
}

function adaptiveDynamicConcurrency(payload: AgentPayload, segmentCount: number): number {
  const explicit = Number(payload.dynamicConcurrency || payload.dynamic_concurrency || payload.promptSegmentConcurrency || payload.prompt_segment_concurrency);
  const requested = Number.isFinite(explicit) && explicit > 0 ? explicit : 10;
  const maxConcurrency = Math.max(1, Math.min(Number(payload.maxDynamicConcurrency || payload.max_dynamic_concurrency || 10), 12));
  return Math.max(1, Math.min(requested, maxConcurrency, Math.max(1, segmentCount)));
}

function normalizeBeatIds(value: unknown): number[] {
  const ids: number[] = [];
  const add = (item: unknown) => {
    if (typeof item === 'number' && Number.isFinite(item)) {
      const id = Math.round(item);
      if (id > 0) ids.push(id);
      return;
    }
    const text = safeString(item);
    if (!text) return;
    const matches = text.match(/\d+/g) || [];
    for (const match of matches) {
      const id = Number(match);
      if (Number.isFinite(id) && id > 0) ids.push(id);
    }
  };
  if (Array.isArray(value)) value.forEach(add);
  else add(value);
  return Array.from(new Set(ids)).sort((a, b) => a - b);
}

const MAX_SOURCE_BEATS_PER_SEGMENT = 3;

function dialogueLineFromBeat(beat: ScriptBeat): Record<string, any> | null {
  if (beat.type !== 'dialogue') return null;
  const match = beat.text.match(/^([^：:\n]{1,30})\s*[:：]\s*([\s\S]*)$/);
  if (!match) return null;
  const rawSpeaker = match[1].trim();
  let text = match[2].trim();
  let cue = '';
  const cueMatch = text.match(/^[（(]([^）)]*)[）)]\s*/);
  if (cueMatch) {
    cue = cueMatch[1].trim();
    text = text.slice(cueMatch[0].length).trim();
  }
  const speaker = rawSpeaker.replace(/[（(][^）)]*[）)]/g, '').trim() || rawSpeaker;
  const markerText = `${rawSpeaker} ${cue}`;
  const mode = /旁白/i.test(markerText)
    ? 'narration'
    : OS_MARKER_PATTERN.test(markerText)
      ? 'os'
      : 'onscreen';
  return {
    beat_id: beat.index + 1,
    speaker,
    text,
    cue,
    mode,
  };
}

function attachDialogueLinesToSegments(
  segments: Record<string, any>[],
  beats: ScriptBeat[],
): Record<string, any>[] {
  const dialogueById = new Map<number, Record<string, any>>();
  for (const beat of beats) {
    const line = dialogueLineFromBeat(beat);
    if (line) dialogueById.set(beat.index + 1, line);
  }
  return segments.map((segment) => {
    const dialogueLines = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds)
      .map((id) => dialogueById.get(id))
      .filter((line): line is Record<string, any> => Boolean(line?.text));
    return {
      ...segment,
      dialogue_lines: dialogueLines,
    };
  });
}

function constrainSegmentsToBeatLimit(
  segments: Record<string, any>[],
  batch: ScriptBeatBatch,
  maxBeats = MAX_SOURCE_BEATS_PER_SEGMENT,
): { segments: Record<string, any>[]; splitCount: number } {
  const beatById = new Map(batch.beats.map((beat) => [beat.index + 1, beat] as const));
  let splitCount = 0;
  const constrained: Record<string, any>[] = [];

  for (const segment of segments) {
    const ids = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds);
    if (ids.length <= maxBeats) {
      constrained.push(segment);
      continue;
    }

    splitCount += 1;
    const chunks: number[][] = [];
    for (let index = 0; index < ids.length; index += maxBeats) chunks.push(ids.slice(index, index + maxBeats));
    const baseDuration = Math.max(3, asNumber(segment.duration_seconds ?? segment.duration, 5));
    const baseShotId = safeString(segment.shot_id, `SPLIT_${constrained.length + 1}`);

    chunks.forEach((chunk, chunkIndex) => {
      const chunkBeats = chunk.map((id) => beatById.get(id)).filter((beat): beat is ScriptBeat => Boolean(beat));
      const dialogueLines = chunkBeats.map(dialogueLineFromBeat).filter((line): line is Record<string, any> => Boolean(line));
      const sourceText = chunkBeats.length ? beatListText(chunkBeats) : safeString(segment.source_text);
      const beatSummary = chunkBeats.map((beat) => beat.text).join(' ').slice(0, 320) || safeString(segment.visual_core);
      const dialogueCharacters = dialogueLines.map((line) => safeString(line.speaker)).filter(Boolean);
      const characters = Array.from(new Set([...dialogueCharacters, ...listify(segment.characters || segment.main_characters)]));
      constrained.push({
        ...segment,
        shot_id: `${baseShotId}_PART_${chunkIndex + 1}`,
        source_beat_ids: chunk,
        source_text: sourceText,
        visual_unit: beatSummary,
        visual_core: beatSummary.slice(0, 180),
        main_action_or_state: beatSummary.slice(0, 220),
        information_function: `完整呈现剧本事件 ${chunk.map((id) => `#${id}`).join('、')}`,
        has_dialogue: dialogueLines.length > 0,
        dialogue_speaker: Array.from(new Set(dialogueCharacters)),
        dialogue_lines: dialogueLines,
        characters,
        main_characters: characters,
        duration_seconds: Math.max(3, Math.ceil(baseDuration / chunks.length)),
        segmentation_reason: `${safeString(segment.segmentation_reason)}；程序按每镜最多 ${maxBeats} 个剧本事件强制拆分`,
        merge_or_split_note: `原镜头含 ${ids.length} 个剧本事件，已按上限拆为 ${chunks.length} 镜`,
        shot_size: '',
        camera_position: '',
        composition: '',
        camera_movement: '',
        lighting: '',
        sound: '',
        performance: '',
        visual_content: '',
        forced_beat_split: true,
      });
    });
  }

  return { segments: constrained, splitCount };
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

function applySegmentPatches(
  segments: Record<string, any>[],
  patches: unknown,
): { segments: Record<string, any>[]; applied: number } {
  if (!Array.isArray(patches) || !patches.length) return { segments, applied: 0 };
  const next = segments.map((segment) => ({ ...segment }));
  let applied = 0;
  for (const patch of patches) {
    if (!patch || typeof patch !== 'object') continue;
    const item = patch as Record<string, any>;
    const fields = item.fields && typeof item.fields === 'object' ? item.fields as Record<string, any> : item;
    const shotId = safeString(item.shot_id || item.shotId || fields.shot_id || fields.shotId);
    const shotNumber = Number(item.shot_number ?? item.shotNumber ?? fields.shot_number ?? fields.shotNumber);
    const index = shotId
      ? next.findIndex((segment) => safeString(segment.shot_id) === shotId)
      : Number.isFinite(shotNumber)
        ? next.findIndex((segment) => Number(segment.shot_number) === shotNumber)
        : -1;
    if (index < 0) continue;
    const allowed: Record<string, any> = {};
    for (const key of [
      'source_text',
      'source_beat_ids',
      'coverage_role',
      'visual_unit',
      'visual_core',
      'main_action_or_state',
      'information_function',
      'shot_type_tags',
      'has_dialogue',
      'dialogue_speaker',
      'dialogue_lines',
      'is_empty_shot',
      'is_object_shot',
      'requires_performance',
      'segmentation_reason',
      'merge_or_split_note',
      'scene_name',
      'duration_seconds',
      'shot_size',
      'camera_position',
      'composition',
      'camera_movement',
      'lighting',
      'sound',
      'performance',
      'visual_content',
      'characters',
    ]) {
      if (fields[key] !== undefined) allowed[key] = fields[key];
    }
    if (!Object.keys(allowed).length) continue;
    next[index] = normalizeSegment({ ...next[index], ...allowed }, index);
    applied += 1;
  }
  return { segments: next, applied };
}

function promptSegmentDuration(payload: AgentPayload): 15 | 30 {
  const value = Number(payload.segment_duration ?? payload.segmentDuration ?? payload.promptSegmentDuration ?? 15);
  return value === 30 ? 30 : 15;
}

function normalizeSegment(item: Record<string, any>, index: number, chunkIndex = 0): Record<string, any> {
  const sceneName = firstText(item, ['scene_name', '场景名', 'scene', '所属场景'], `场景${chunkIndex + 1}`);
  const shotNumber = item.shot_number ?? item['镜头号'] ?? index + 1;
  const duration = asNumber(item.duration_seconds ?? item['时长秒'] ?? item.duration, 5);
  const mainCharacters = listify(item.main_characters ?? item['主要人物'] ?? item.characters ?? item['出场角色']);
  const characters = listify(item.characters ?? item['出场角色'] ?? mainCharacters);
  const tags = listify(item.shot_type_tags ?? item['分镜类型标签'] ?? item['类型标签']);
  const sourceBeatIds = normalizeBeatIds(item.source_beat_ids ?? item.sourceBeatIds ?? item['剧本事件ID'] ?? item['源事件ID'] ?? item['事件编号']);
  return {
    scene_id: firstText(item, ['scene_id', '所属场景ID'], `SCENE_${String(chunkIndex + 1).padStart(2, '0')}`),
    shot_id: firstText(item, ['shot_id', '分镜编号'], `SCENE_${String(chunkIndex + 1).padStart(2, '0')}_SHOT_${String(index + 1).padStart(3, '0')}`),
    source_text: firstText(item, ['source_text', '对应剧本文字', '原始剧本', 'source']),
    source_beat_ids: sourceBeatIds,
    coverage_role: firstText(item, ['coverage_role', '覆盖角色', 'coverage'], sourceBeatIds.length ? '完整覆盖' : ''),
    visual_unit: firstText(item, ['visual_unit', '画面单位', 'visual']),
    visual_core: firstText(item, ['visual_core', '画面核心', 'core']),
    main_characters: mainCharacters,
    main_action_or_state: firstText(item, ['main_action_or_state', '主要动作或状态', 'action']),
    information_function: firstText(item, ['information_function', '信息功能', 'function']),
    shot_type_tags: tags,
    has_dialogue: asBool(item.has_dialogue ?? item['是否含台词']),
    dialogue_speaker: listify(item.dialogue_speaker ?? item['台词说话者']),
    dialogue_lines: Array.isArray(item.dialogue_lines)
      ? item.dialogue_lines.filter((line: any) => line && typeof line === 'object' && safeString(line.text))
      : [],
    is_empty_shot: asBool(item.is_empty_shot ?? item['是否为空镜']),
    is_object_shot: asBool(item.is_object_shot ?? item['是否为物件镜头']),
    requires_performance: firstText(item, ['requires_performance', 'performance_analysis_level', '表演等级', '是否需要人物表演分析'], characters.length ? 'full' : 'none'),
    segmentation_reason: firstText(item, ['segmentation_reason', '拆分理由', 'reason']),
    merge_or_split_note: firstText(item, ['merge_or_split_note', '合并或拆分说明']),
    scene_name: sceneName,
    shot_number: shotNumber,
    duration_seconds: duration,
    shot_size: firstText(item, ['shot_size', '景别']),
    camera_position: firstText(item, ['camera_position', '机位']),
    composition: firstText(item, ['composition', '构图']),
    camera_movement: firstText(item, ['camera_movement', '运镜']),
    lighting: firstText(item, ['lighting', '光影']),
    sound: firstText(item, ['sound', '声音']),
    performance: firstText(item, ['performance', '表演']),
    visual_content: firstText(item, ['visual_content', '画面内容', 'content']),
    characters,
    forced_beat_split: asBool(item.forced_beat_split),
  };
}

function segmentToStoryboardShot(segment: Record<string, any>, index: number): Record<string, any> {
  return {
    镜头号: index + 1,
    场景名: segment.scene_name || segment.scene_id || '未命名场景',
    时长秒: segment.duration_seconds || 5,
    景别: segment.shot_size || '',
    机位: segment.camera_position || '',
    构图: segment.composition || '',
    运镜: segment.camera_movement || '',
    画面内容: segment.visual_content || segment.visual_unit || segment.visual_core || '',
    出场角色: segment.characters || segment.main_characters || [],
  };
}

function sceneDefinitionsFromSegments(segments: Record<string, any>[]): Record<string, string> {
  const definitions: Record<string, string> = {};
  for (const segment of segments) {
    const name = safeString(segment.scene_name || segment.scene_id, '未命名场景');
    if (definitions[name]) continue;
    definitions[name] = `时间：根据剧本上下文 | 地点：${name} | 主光源：按导演风格表确定方向与色温 | 氛围粒子：尘埃、雾气或环境细节按镜头描述执行 | 声音环境：纯现场环境音`;
  }
  return definitions;
}

function segmentsFromPayload(payload: AgentPayload): Record<string, any>[] {
  for (const key of ['segments', 'dynamicSegments', 'shots']) {
    if (Array.isArray(payload[key])) return payload[key].filter((item: any) => item && typeof item === 'object');
  }
  const storyboard = payload.storyboard;
  if (storyboard && typeof storyboard === 'object') {
    const toolkit = storyboard.toolkit_storyboard || storyboard.toolkitStoryboard;
    if (toolkit && typeof toolkit === 'object' && Array.isArray(toolkit['分镜列表'])) return toolkit['分镜列表'];
    const tables = storyboard.tables;
    if (tables && typeof tables === 'object') {
      for (const key of ['finalShots', 'contents', 'rawShots']) {
        if (Array.isArray(tables[key])) return tables[key];
      }
    }
    for (const key of ['finalShots', 'contents', 'rawShots']) {
      if (Array.isArray(storyboard[key])) return storyboard[key];
    }
  }
  const current = payload.currentDraft;
  if (current && typeof current === 'object') {
    for (const key of ['finalShots', 'contents', 'rawShots']) {
      if (Array.isArray(current[key])) return current[key];
    }
  }
  return [];
}

function extractJsonCandidate(text: string): string {
  let cleaned = text.trim().replace(/^\uFEFF/, '');
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) cleaned = fence[1].trim();
  if (cleaned.startsWith('{') || cleaned.startsWith('[')) return cleaned;

  for (let start = 0; start < cleaned.length; start += 1) {
    const open = cleaned[start];
    if (open !== '{' && open !== '[') continue;
    const close = open === '{' ? '}' : ']';
    const stack: string[] = [close];
    let inString = false;
    let escaped = false;
    for (let i = start + 1; i < cleaned.length; i += 1) {
      const char = cleaned[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') {
        inString = true;
        continue;
      }
      if (char === '{') stack.push('}');
      else if (char === '[') stack.push(']');
      else if (char === stack[stack.length - 1]) {
        stack.pop();
        if (!stack.length) return cleaned.slice(start, i + 1);
      }
    }
  }
  return cleaned;
}

function parseJsonObject(text: string): Record<string, any> {
  const candidate = extractJsonCandidate(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    parsed = JSON.parse(jsonrepair(candidate));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模型返回的 JSON 根节点不是对象');
  }
  return parsed as Record<string, any>;
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function createClient() {
  return new OpenAI({
    apiKey: config.deepseek.apiKey,
    baseURL: config.deepseek.baseUrl,
  });
}

async function createJsonCompletion(
  client: OpenAI,
  body: Record<string, any>,
  signal?: AbortSignal,
): Promise<any> {
  const withoutResponseFormat = ({ response_format: _responseFormat, ...rest }: Record<string, any>) => rest;
  const withoutThinking = ({ thinking: _thinking, reasoning_effort: _reasoningEffort, ...rest }: Record<string, any>) => rest;
  const withoutResponseFormatAndThinking = ({
    response_format: _responseFormat,
    thinking: _thinking,
    reasoning_effort: _reasoningEffort,
    ...rest
  }: Record<string, any>) => rest;
  const attempts: Record<string, any>[] = [body];
  attempts.push(withoutResponseFormat(body));
  attempts.push(withoutThinking(body));
  attempts.push(withoutResponseFormatAndThinking(body));

  let lastError: unknown;
  const seen = new Set<string>();
  for (const attempt of attempts) {
    const key = JSON.stringify({
      response_format: Boolean(attempt.response_format),
      thinking: Boolean(attempt.thinking),
      reasoning_effort: attempt.reasoning_effort,
    });
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      return await client.chat.completions.create(attempt as any, { signal });
    } catch (error) {
      lastError = error;
      const message = stringifyError(error);
      const canRetry =
        /response_format|json_object|thinking|reasoning_effort|extra/i.test(message);
      if (!canRetry) break;
    }
  }
  throw lastError;
}

const MAX_COMPLETION_CONTINUATIONS = 6;

function completionFinishReason(response: any): string {
  return safeString(response?.choices?.[0]?.finish_reason).toLowerCase();
}

async function collectCompletionWithContinuation(
  client: OpenAI,
  body: Record<string, any>,
  initialResponse: any,
  signal: AbortSignal | undefined,
  stage: string,
): Promise<string> {
  let response = initialResponse;
  let content = '';
  let messages = Array.isArray(body.messages) ? [...body.messages] : [];

  for (let continuationCount = 0; ; continuationCount += 1) {
    const chunk = safeString(response?.choices?.[0]?.message?.content);
    content += chunk;

    if (completionFinishReason(response) !== 'length') return content;
    if (continuationCount >= MAX_COMPLETION_CONTINUATIONS) {
      throw new Error(`${stage}连续 ${MAX_COMPLETION_CONTINUATIONS} 次回复“继续”后仍被截断（finish_reason=length），已停止本轮生成`);
    }

    messages = [
      ...messages,
      { role: 'assistant', content: chunk },
      { role: 'user', content: '继续' },
    ];
    const {
      response_format: _responseFormat,
      reasoning_effort: _reasoningEffort,
      ...continuationBody
    } = body;
    response = await createJsonCompletion(client, {
      ...continuationBody,
      messages,
      temperature: 0.1,
      thinking: { type: 'disabled' },
    }, signal);
  }
}

async function callAgentJson(
  payload: AgentPayload,
  systemPrompt: string,
  userPrompt: string,
  options: AgentRunOptions & { temperature?: number; maxTokens?: number } = {},
): Promise<Record<string, any>> {
  if (!hasRealModel()) {
    throw new Error('当前后端未配置 DEEPSEEK_API_KEY，无法运行内置分镜智能体');
  }

  const client = createClient();
  const effort = safeString(payload.reasoningEffort ?? payload.reasoning_effort, 'high');
  const thinking = options.thinking ?? (Boolean(payload.thinking) || effort === 'max');
  const model = safeString(payload.model, config.deepseek.model);
  const baseBody: Record<string, any> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: options.temperature ?? 0.22,
    max_tokens: options.maxTokens ?? 16000,
    response_format: { type: 'json_object' },
    thinking: { type: thinking ? 'enabled' : 'disabled' },
  };
  if (thinking) baseBody.reasoning_effort = effort;

  const response = await createJsonCompletion(client, baseBody, options.signal);
  let content = await collectCompletionWithContinuation(
    client,
    baseBody,
    response,
    options.signal,
    '模型返回',
  );

  if (!content) {
    const retryBody = {
      ...baseBody,
      messages: [
        ...baseBody.messages,
        {
          role: 'user',
          content: '上一轮没有返回可解析正文。现在请立即只输出合法 JSON 对象，不要解释，不要 Markdown。',
        },
      ],
      thinking: { type: 'disabled' },
      reasoning_effort: undefined,
      temperature: 0.15,
    };
    const retry = await createJsonCompletion(client, retryBody, options.signal);
    content = await collectCompletionWithContinuation(
      client,
      retryBody,
      retry,
      options.signal,
      '模型正文重试',
    );
  }

  try {
    return parseJsonObject(content);
  } catch (parseError) {
    const repairBody = {
      model,
      messages: [
        {
          role: 'system',
          content: '你是 JSON 修复器。只返回合法 JSON 对象，不要解释，不要 Markdown，不要增删业务字段含义。',
        },
        {
          role: 'user',
          content: [
            '下面文本本应是 JSON 对象，但解析失败。',
            `解析错误：${stringifyError(parseError)}`,
            '请修复逗号、引号、括号、转义和尾随文本，保留原始业务内容。',
            content,
          ].join('\n\n'),
        },
      ],
      temperature: 0,
      max_tokens: options.maxTokens ?? 16000,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
    };
    const repaired = await createJsonCompletion(client, repairBody, options.signal);
    const repairedContent = await collectCompletionWithContinuation(
      client,
      repairBody,
      repaired,
      options.signal,
      'JSON 修复返回',
    );
    return parseJsonObject(repairedContent);
  }
}

function styleContextFromPayload(payload: AgentPayload): string {
  return [
    payload.style_context ? `导演风格/项目上下文：\n${payload.style_context}` : '',
    payload.styleName ? `风格名称：${payload.styleName}` : '',
    payload.styleTable ? `导演风格表 JSON：\n${jsonSnippet(payload.styleTable, 10000)}` : '',
    payload.upstream?.videoType ? `视频类型：${payload.upstream.videoType}` : '',
    payload.upstream?.episodeTitle ? `当前分集：${payload.upstream.episodeTitle}` : '',
    payload.upstream?.worldview ? `世界观：\n${payload.upstream.worldview}` : '',
    payload.upstream?.logicRules ? `逻辑规则：\n${payload.upstream.logicRules}` : '',
    payload.upstream?.characterSetting ? `人物设定：\n${payload.upstream.characterSetting}` : '',
    payload.upstream?.propsSetting ? `道具设定：\n${payload.upstream.propsSetting}` : '',
    payload.upstream?.storyOutline ? `故事大纲：\n${payload.upstream.storyOutline}` : '',
  ].filter(Boolean).join('\n\n') || '完全根据剧本内容推断视觉风格。';
}

function knownContext(payload: AgentPayload): string {
  return jsonSnippet({
    currentDraft: payload.currentDraft,
    upstream: payload.upstream,
    styleTable: payload.styleTable,
    assetLibrary: payload.assetLibrary,
  }, 16000);
}

function storyboardContextPack(payload: AgentPayload, styleContext: string): string {
  const upstream = payload.upstream || {};
  const assets = assetRows(payload.assetLibrary || payload.asset_library || []);
  return jsonSnippet({
    style_lock: safeString(styleContext).slice(0, 2800),
    character_bible: safeString(upstream.characterSetting || payload.characterSetting || payload.currentDraft?.characterSetting).slice(0, 2600),
    world_logic: [
      safeString(upstream.worldview || payload.currentDraft?.worldview),
      safeString(upstream.logicRules || payload.currentDraft?.logicRules),
    ].filter(Boolean).join('\n').slice(0, 2600),
    prop_bible: safeString(upstream.propsSetting || payload.currentDraft?.propsSetting).slice(0, 1800),
    story_outline: safeString(upstream.storyOutline || payload.currentDraft?.storyOutline).slice(0, 2200),
    asset_index: assets.slice(0, 80).map((asset) => ({
      name: safeString(asset.name),
      category: safeString(asset.category),
      anchors: safeString(asset.anchors).slice(0, 180),
      image: imageRefForAsset(asset),
      audio: audioRefForAsset(asset),
    })),
  }, 10000);
}

function mockSegmentAgent(payload: AgentPayload): Record<string, any> {
  const script = safeString(payload.script_content ?? payload.script);
  const lines = script.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 6);
  const source = lines.length ? lines : [script.slice(0, 160) || '未提供剧本正文'];
  const segments = source.map((line, index) => normalizeSegment({
    source_text: line,
    visual_core: `根据剧本第 ${index + 1} 个可见动作建立画面核心`,
    main_action_or_state: line.slice(0, 80),
    information_function: '本镜用于承接剧情信息并建立下一镜动作方向',
    shot_type_tags: index === 0 ? ['建立环境'] : ['动作推进'],
    scene_name: '当前剧本场景',
    shot_number: index + 1,
    duration_seconds: 5,
    shot_size: index === 0 ? '全景' : '中景',
    camera_position: '平视机位，距离主体约中景范围，略偏侧面',
    composition: '主体位于三分线附近，前景保留环境遮挡，背景显示场景纵深',
    camera_movement: '缓慢推进，动作完成后顺势减速收住',
    visual_content: `${line}。画面需要补足人物外观、场景材质、道具边界、光源方向和现场环境声，避免只写概念名。`,
    characters: [],
  }, index));
  const sceneDefinitions = sceneDefinitionsFromSegments(segments);
  return {
    ok: true,
    agent: 'web-storyboard-segment-agent',
    global_atmosphere: '本地演示模式：根据剧本与导演风格表建立写实可拍的分镜风格，强调明确主体、动作轨迹、光源方向、材质触感、环境粒子和现场环境音。每个镜头避免抽象心理词，使用可见动作、距离、构图和光影变化承接情绪，并为后续分段提示词保留清晰的时间线。',
    scene_definitions: sceneDefinitions,
    segments,
    storyboard_content_table: segments,
    internal_storyboard: {
      全局氛围画质: '本地演示模式',
      场景定义: sceneDefinitions,
      分镜列表: segments.map(segmentToStoryboardShot),
    },
    logs: [{ level: 'warning', message: '未配置 DEEPSEEK_API_KEY，返回本地演示分镜。' }],
  };
}

function isStyleLightTemplateLine(text: string): boolean {
  return /^(?:画质与风格参考|风格词)\s*\+\s*(?:视觉基调|色调光影词)\s*\+\s*(?:本段实际)?光影\s*\+\s*色彩影调\s*\+\s*质感$/.test(text)
    || /^风格词\s*\+\s*色调光影词$/.test(text)
    || /^画质与风格参考\s*\+\s*视觉基调\s*\+\s*本段实际光影\s*\+\s*色彩影调\s*\+\s*质感$/.test(text);
}

function sanitizeStyleLightLine(value: unknown, fallback = ''): string {
  const lines = safeString(value)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\s*[（(].*只写.*[）)]\s*$/.test(line) && !/\[风格词\]|\[色调光影词\]/.test(line));
  const text = lines.join(' ')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/[\[\]]/g, '')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*\+\s*){2,}/g, ' + ')
    .trim();
  if (isStyleLightTemplateLine(text)) return fallback ? sanitizeStyleLightLine(fallback) : '';
  return text || (fallback ? sanitizeStyleLightLine(fallback) : '');
}

function compactStylePart(value: unknown, fallback = '', maxLength = 120): string {
  const text = sanitizeStyleLightLine(Array.isArray(value) ? listify(value).join('、') : value);
  const result = text || fallback;
  return result.length > maxLength ? result.slice(0, maxLength) : result;
}

function parseStyleTableFromContext(styleContext: string): Record<string, any> | null {
  const markerIndex = styleContext.indexOf('导演风格表 JSON：');
  const source = markerIndex >= 0 ? styleContext.slice(markerIndex) : styleContext;
  const start = source.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function stylePathValue(source: Record<string, any> | null, path: string): unknown {
  if (!source) return undefined;
  return path.split('.').reduce<unknown>((current, key) => (
    current && typeof current === 'object' ? (current as Record<string, any>)[key] : undefined
  ), source);
}

function styleTableText(source: Record<string, any> | null, paths: string[]): string {
  for (const path of paths) {
    const text = compactStylePart(stylePathValue(source, path));
    if (text && text !== '用户后续提供') return text;
  }
  return '';
}

function extractContextLabel(styleContext: string, label: string): string {
  const match = styleContext.match(new RegExp(`${label}[：:]\\s*([^\\n]+)`));
  return compactStylePart(match?.[1]);
}

function extractRelevantClauses(text: string, terms: string[], maxItems = 4): string[] {
  const clauses = text
    .split(/[。；;，,\n]/)
    .map((item) => item.trim())
    .filter((item) => item && terms.some((term) => item.includes(term)));
  return Array.from(new Set(clauses)).slice(0, maxItems);
}

function segmentLightFromShots(shots: Record<string, any>[]): string {
  const lightTerms = ['主光', '光源', '色温', '冷光', '暖光', '侧光', '逆光', '背光', '顶光', '月光', '日光', '阳光', '烛光', '霓虹', '阴影', '高光', '反射', '体积光', '轮廓光'];
  const particleTerms = ['雾', '尘', '粉尘', '雨', '雪', '烟', '水汽', '蒸汽', '灰烬', '落叶', '花瓣', '水面波纹', '涟漪', '植被', '光斑', '粒子'];
  const explicitLight = Array.from(new Set(shots.map((shot) => compactStylePart(shot.lighting || shot['光影'], '', 80)).filter(Boolean))).slice(0, 4);
  const segmentText = shots.map((shot) => [
    shot.visual_content,
    shot.visual_core,
    shot.main_action_or_state,
    shot.scene_name,
    shot.source_text,
  ].filter(Boolean).join('；')).join('。');
  const implicitLight = extractRelevantClauses(segmentText, lightTerms, 3);
  const particles = particleTerms.filter((term) => segmentText.includes(term));
  const parts = [
    explicitLight.length || implicitLight.length
      ? `光影：${Array.from(new Set([...explicitLight, ...implicitLight])).join('；')}`
      : '光影按本段分镜已写光源执行',
    particles.length ? `氛围粒子：${Array.from(new Set(particles)).join('、')}` : '',
  ].filter(Boolean);
  return compactStylePart(parts.join('；'), '光影按本段分镜已写光源执行', 180);
}

function styleLightLine(styleContext: string, shots: Record<string, any>[]): string {
  const table = parseStyleTableFromContext(styleContext);
  const styleName = extractContextLabel(styleContext, '风格名称');
  const quality = [
    styleTableText(table, ['quality.tendency']),
    styleTableText(table, ['style_words.reference', 'type_tone.reference']) ? `风格参考：${styleTableText(table, ['style_words.reference', 'type_tone.reference'])}` : '',
  ].filter(Boolean).join('，') || '电影级画质，参考项目锁定风格';
  const visualTone = [
    styleName,
    styleTableText(table, ['style_words.genre']),
    styleTableText(table, ['style_words.era']),
    styleTableText(table, ['type_tone.tone']),
  ].filter(Boolean).join('，') || '项目锁定视觉基调';
  const colorTone = styleTableText(table, ['color.tone']) || '按导演风格表色彩影调';
  const texture = [
    styleTableText(table, ['style_words.textures']),
    styleTableText(table, ['artDirection.tendency']),
    styleTableText(table, ['quality.tendency']),
  ].filter(Boolean).join('，') || '材质触感、胶片颗粒和环境物理质感明确';
  return sanitizeStyleLightLine([
    compactStylePart(quality, '电影级画质，参考项目锁定风格', 140),
    compactStylePart(visualTone, '项目锁定视觉基调', 140),
    segmentLightFromShots(shots),
    compactStylePart(colorTone, '按导演风格表色彩影调', 120),
    compactStylePart(texture, '材质触感、胶片颗粒和环境物理质感明确', 160),
  ].filter(Boolean).join(' + '));
}

function assetRows(assetLibrary: unknown): Record<string, any>[] {
  if (Array.isArray(assetLibrary)) return assetLibrary.filter((asset) => asset && typeof asset === 'object');
  if (assetLibrary && typeof assetLibrary === 'object') {
    return Object.values(assetLibrary).filter((asset) => asset && typeof asset === 'object') as Record<string, any>[];
  }
  return [];
}

function withAtRef(value: unknown, fallback: string): string {
  const text = safeString(value);
  if (!text) return fallback;
  return text.startsWith('@') ? text : `@${text}`;
}

function imageRefForAsset(asset: Record<string, any> | undefined, fallback = '@图待补'): string {
  if (!asset) return fallback;
  const images = Array.isArray(asset.images) ? asset.images : [];
  const primary = images.find((image: any) => image?.isPrimary) || images[0];
  return withAtRef(asset.imageRef || asset.image || asset.ref || primary?.name || primary?.id || asset.linkedRef, fallback);
}

function audioRefForAsset(asset: Record<string, any> | undefined, fallback = '@音频待补'): string {
  if (!asset) return fallback;
  const voiceIds = Array.isArray(asset.voiceSampleIds) ? asset.voiceSampleIds : [];
  return withAtRef(asset.audioRef || asset.voiceRef || voiceIds[0] || asset.voiceConfig, fallback);
}

function findAssetByName(assets: Record<string, any>[], name: string, category?: string): Record<string, any> | undefined {
  const clean = safeString(name);
  if (!clean) return undefined;
  const exact = assets.find((asset) => safeString(asset.name) === clean && (!category || safeString(asset.category) === category));
  if (exact) return exact;
  return assets.find((asset) => {
    const assetName = safeString(asset.name);
    return assetName && (assetName.includes(clean) || clean.includes(assetName)) && (!category || safeString(asset.category) === category);
  });
}

function assetReferenceLine(assetLibrary: unknown, shots: Record<string, any>[]): string {
  const names = new Set<string>();
  for (const shot of shots) {
    listify(shot.characters || shot.main_characters).forEach((name) => names.add(name));
  }
  const assets = assetRows(assetLibrary);
  const lines: string[] = [];
  for (const name of names) {
    const match = findAssetByName(assets, name, '角色') || findAssetByName(assets, name);
    lines.push(`${name}参考${imageRefForAsset(match)}，语气音色参考${audioRefForAsset(match)}。`);
  }
  const scenes = Array.from(new Set(shots.map((shot) => safeString(shot.scene_name)).filter(Boolean)));
  for (const scene of scenes.slice(0, 4)) {
    const match = findAssetByName(assets, scene, '场景') || findAssetByName(assets, scene);
    lines.push(`${scene}场景参考${imageRefForAsset(match)}。`);
  }
  const shotText = shots.map((shot) => [
    shot.visual_content,
    shot.visual_core,
    shot.main_action_or_state,
    shot.source_text,
  ].filter(Boolean).join(' ')).join('\n');
  for (const asset of assets.filter((item) => safeString(item.category) === '道具')) {
    const name = safeString(asset.name);
    if (name && shotText.includes(name)) lines.push(`${name}道具参考${imageRefForAsset(asset)}。`);
  }
  return Array.from(new Set(lines)).join('\n') || '人物参考@图待补，语气音色参考@音频待补。\n场景参考@图待补。\n关键道具参考@图待补。';
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function promptShotDuration(shot: Record<string, any>): number {
  return Math.max(1, Math.round(asNumber(shot.duration_seconds ?? shot['时长秒'] ?? shot.duration, 5)));
}

function compactReason(parts: string[]): string {
  return Array.from(new Set(parts.map((part) => part.trim()).filter(Boolean))).join('；');
}

function countPattern(text: string, pattern: RegExp): number {
  return (text.match(pattern) || []).length;
}

type TimerSpeechFragment = {
  text: string;
  cue: string;
  mode: string;
};

function timerPrimaryVisualText(shot: Record<string, any>): string {
  return safeString(
    shot.visual_content
    || shot['画面内容']
    || shot.main_action_or_state
    || shot.visual_core
    || shot.visual_unit
    || shot.source_text,
  );
}

function parseTimerSpeechLine(value: unknown, mode = ''): TimerSpeechFragment | null {
  let line = safeString(value).trim();
  if (!line) return null;
  const sourceSeparator = line.indexOf('｜');
  if (sourceSeparator >= 0) line = line.slice(sourceSeparator + 1).trim();
  const speakerMatch = line.match(/^([^：:\n]{1,30})\s*[:：]\s*([\s\S]*)$/);
  if (speakerMatch) line = speakerMatch[2].trim();
  let cue = '';
  const cueMatch = line.match(/^[（(]([^）)]*)[）)]\s*/);
  if (cueMatch) {
    cue = cueMatch[1].trim();
    line = line.slice(cueMatch[0].length).trim();
  }
  line = stripOsMarker(line).replace(/^[“”"']+|[“”"']+$/g, '').trim();
  if (!line) return null;
  return { text: line, cue, mode };
}

function timerSpeechFragments(shot: Record<string, any>): TimerSpeechFragment[] {
  const structured = Array.isArray(shot.dialogue_lines)
    ? shot.dialogue_lines
      .map((line: any) => {
        const parsed = parseTimerSpeechLine(line?.text, safeString(line?.mode || line?.type));
        const cue = [
          line?.pause_before || line?.pauseBefore ? '停顿' : '',
          safeString(line?.cue || line?.delivery || line?.tone, parsed?.cue || ''),
        ].filter(Boolean).join('，');
        return parsed ? { ...parsed, cue } : null;
      })
      .filter((line: TimerSpeechFragment | null): line is TimerSpeechFragment => Boolean(line))
    : [];

  const fallback: TimerSpeechFragment[] = [];
  if (!structured.length) {
    for (const sourceLine of safeString(shot.source_text).split(/\n+/)) {
      const line = sourceLine.trim();
      const candidate = line.includes(' dialogue ') || OS_MARKER_PATTERN.test(line)
        ? parseTimerSpeechLine(line, OS_MARKER_PATTERN.test(line) ? 'os' : 'onscreen')
        : null;
      if (candidate) fallback.push(candidate);
    }
  }
  if (!structured.length && !fallback.length) {
    for (const match of safeString(shot.sound).matchAll(/\{([^}]{1,320})\}/g)) {
      const parsed = parseTimerSpeechLine(match[1], OS_MARKER_PATTERN.test(match[1]) ? 'os' : 'onscreen');
      if (parsed) fallback.push(parsed);
    }
  }

  const seen = new Set<string>();
  return [...structured, ...fallback].filter((fragment) => {
    const key = normalizeCoverageText(fragment.text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function speechCharacterCount(fragments: TimerSpeechFragment[]): number {
  return fragments
    .map((fragment) => fragment.text)
    .join('')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
    .length;
}

function speechPauseCount(fragments: TimerSpeechFragment[]): number {
  return fragments.reduce((total, fragment) => (
    total
    + countPattern(`${fragment.cue} ${fragment.text}`, /停顿|沉默|片刻|喘息|喘气|迟疑|犹豫|哽咽|顿了顿|……|…|——/g)
  ), 0);
}

function cameraMoveCount(value: unknown): number {
  const text = safeString(value);
  const movePatterns = [
    /推近|推进|推镜|\bpush\b|\bdolly in\b/i,
    /拉远|拉镜|\bpull\b|\bdolly out\b/i,
    /横摇|纵摇|摇镜|\bpan\b|\btilt\b/i,
    /横移|侧移|平移|移镜|\btruck\b|\bslide\b/i,
    /跟拍|跟随|追踪|\btracking\b|\bfollow\b/i,
    /环绕|绕拍|\borbit\b|\barc\b/i,
    /穿越|穿行|\bfly.?through\b/i,
    /升降|上升|下降|\bcrane\b|\bjib\b/i,
    /旋转|翻转|\broll\b/i,
    /手持|\bhandheld\b/i,
  ];
  return movePatterns.filter((pattern) => pattern.test(text)).length;
}

function estimateShotDurationWithTimer(shot: Record<string, any>): { duration: number; originalDuration: number; reason: string; metrics: Record<string, any> } {
  const originalDuration = promptShotDuration(shot);
  const visualText = timerPrimaryVisualText(shot);
  const speechFragments = timerSpeechFragments(shot);
  const speechChars = speechCharacterCount(speechFragments);
  const dialogueTurns = speechFragments.length;
  const pauseMarkers = speechPauseCount(speechFragments);
  let actionText = visualText;
  for (const fragment of speechFragments) actionText = actionText.split(fragment.text).join('');
  const tags = listify(shot.shot_type_tags).join('、');
  const characterCount = listify(shot.characters || shot.main_characters).length;
  const hasOs = speechFragments.some((fragment) => fragment.mode === 'os' || fragment.mode === 'narration')
    || OS_MARKER_PATTERN.test(safeString(shot.source_text));
  const hasDialogue = asBool(shot.has_dialogue) || speechChars > 0 || hasOs;
  const isFight = /武戏|打斗|搏斗|格斗|追逐|枪战|刀|挥拳|踢|撞击|闪避|冲撞|爆炸/.test(actionText + tags);
  const isTransition = asBool(shot.is_empty_shot) || /空镜|转场|过渡|段落收束|建立环境/.test(actionText + tags);
  const isObjectShot = asBool(shot.is_object_shot) || /物件细节|道具|特写/.test(actionText + tags);
  const isComplex = /复杂|信息揭示|决策选择|伏笔|回收|情绪反应|群像|全员|OS内心话|画外音信息/.test(actionText + tags)
    || normalizeBeatIds(shot.source_beat_ids ?? shot.sourceBeatIds).length > 2
    || visualText.length > 360;
  const actionHits = countPattern(actionText, /入画|走|跑|追|转身|回头|抬|低头|伸手|伸|握|抓|拿|放|推|拉|递|捡|坐|站|蹲|跪|靠近|后退|闪|躲|打|踢|撞|掀|摔|举|落|停|看|望|盯|皱眉|抿唇|喘|呼吸|颤|划|晃|压/g);
  const cameraHits = cameraMoveCount(shot.camera_movement || shot['运镜']);

  const reasons: string[] = [];
  let estimate = isFight ? 3 : isTransition || isObjectShot ? 3 : hasDialogue ? 5 : 4;
  if (hasDialogue) {
    const speechSeconds = speechChars
      ? speechChars / 4.2 + 0.8 + Math.max(0, dialogueTurns - 1) * 0.35 + pauseMarkers * 0.45
      : 5;
    estimate = Math.max(estimate, speechSeconds);
    reasons.push(`台词/OS约${speechChars || '未知'}字、${dialogueTurns || '未知'}轮`);
    if (pauseMarkers) reasons.push(`明确停顿${pauseMarkers}处`);
  }
  if (actionHits) {
    const actionSeconds = (isFight ? 2.4 : 3) + Math.min(5.5, actionHits * (isFight ? 0.35 : 0.55));
    estimate = Math.max(estimate, actionSeconds);
    reasons.push(`动作节点${actionHits}个`);
  }
  if (cameraHits >= 2) {
    estimate += Math.min(1.5, cameraHits * 0.35);
    reasons.push(`运镜变化${cameraHits}处`);
  }
  if (characterCount >= 2 && safeString(shot.requires_performance) !== 'none') {
    estimate += Math.min(1.5, (characterCount - 1) * 0.45);
    reasons.push(`出镜人物${characterCount}个`);
  }
  if (hasOs) {
    estimate += 0.6;
    reasons.push('含OS/旁白/画外音');
  }
  if (isComplex) reasons.push('复杂信息或情绪承接');
  if (isTransition && !hasDialogue) reasons.push('空镜/过渡按短镜处理');
  if (isFight && !hasDialogue) reasons.push('打斗/追逐按快节奏处理');

  let maxDuration = 8;
  if (isComplex || hasDialogue) maxDuration = 12;
  if ((isComplex && hasDialogue) || speechChars > 52 || visualText.length > 520) maxDuration = 15;
  let minDuration = isFight && !hasDialogue ? 2 : isTransition && !hasDialogue ? 2 : hasDialogue ? 5 : 3;
  if (isObjectShot && !hasDialogue) minDuration = 2;
  if (actionHits >= 5 && estimate < 6 && !isFight) minDuration = 6;

  const duration = Math.round(clampNumber(estimate, minDuration, maxDuration));
  return {
    duration,
    originalDuration,
    reason: compactReason(reasons) || '按镜头类型、动作链和运镜复杂度重新计时',
    metrics: {
      speech_chars: speechChars,
      dialogue_turns: dialogueTurns,
      pause_markers: pauseMarkers,
      action_nodes: actionHits,
      camera_moves: cameraHits,
      character_count: characterCount,
      has_dialogue: hasDialogue,
      has_os: hasOs,
      is_fight: isFight,
      is_transition: isTransition,
      is_complex: isComplex,
    },
  };
}

export function applyShotTimerToSegments(segments: Record<string, any>[]): {
  segments: Record<string, any>[];
  summary: Record<string, any>;
} {
  let changed = 0;
  let oldTotal = 0;
  let newTotal = 0;
  const changedExamples: string[] = [];
  const timedSegments = segments.map((segment, index) => {
    const timing = estimateShotDurationWithTimer(segment);
    oldTotal += timing.originalDuration;
    newTotal += timing.duration;
    if (timing.duration !== timing.originalDuration) {
      changed += 1;
      if (changedExamples.length < 8) {
        changedExamples.push(`镜${segment.shot_number ?? index + 1}: ${timing.originalDuration}s→${timing.duration}s（${timing.reason}）`);
      }
    }
    return {
      ...segment,
      duration_seconds: timing.duration,
      duration_source: 'shot-timer',
      duration_basis: timing.reason,
      shot_timer: {
        original_duration_seconds: timing.originalDuration,
        duration_seconds: timing.duration,
        reason: timing.reason,
        metrics: timing.metrics,
      },
    };
  });
  return {
    segments: timedSegments,
    summary: {
      agent: 'shot-timer',
      total_shots: segments.length,
      changed_shots: changed,
      original_total_seconds: oldTotal,
      retimed_total_seconds: newTotal,
      original_total_time: mmss(oldTotal),
      retimed_total_time: mmss(newTotal),
      examples: changedExamples,
    },
  };
}

function sanitizeTimelineText(value: unknown): string {
  return safeString(value)
    .replace(/[\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*，\s*/g, '，')
    .trim();
}

function timelineContentHasLighting(content: string, lighting: string): boolean {
  const text = safeString(content);
  if (!text) return false;
  const light = safeString(lighting);
  if (light && text.includes(light)) return true;
  const lightingClauses = light
    .split(/[，,；;。]/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 3);
  if (lightingClauses.some((item) => text.includes(item))) return true;
  return /光影|主光|光源|色温|冷光|暖光|冷白|暖黄|侧光|逆光|背光|顶光|轮廓光|体积光|月光|日光|阳光|烛光|灯光|路灯|霓虹|阴影|影子|暗部|亮部|高光|反光|反射|剪影|过曝|明暗|光斑|光晕|key light|fill light|backlight|rim light|streetlamp|lamp|light|shadow|highlight|reflection|reflect|neon/i.test(text);
}

function timelineDescriptionFromShot(shot: Record<string, any>): string {
  const shotSize = safeString(shot.shot_size || shot['景别'], '景别按分镜内容表');
  const cameraPosition = safeString(shot.camera_position || shot['机位'], '机位按分镜内容表');
  const cameraMovement = safeString(shot.camera_movement || shot['运镜'], '运镜按分镜内容表');
  const lighting = safeString(shot.lighting || shot['光影'], '光影按分镜内容表');
  const composition = safeString(shot.composition || shot['构图'], '构图按分镜内容表');
  const content = safeString(
    shot.visual_content || shot['画面内容'] || shot.dynamic_description || shot.visual_core || shot.main_action_or_state,
    '分镜内容待补',
  );
  const sound = safeString(shot.sound || shot['声音']);
  const performance = safeString(shot.performance || shot['表演']);
  const supplements = [
    sound && !content.includes(sound) ? `声音：${sound}` : '',
    performance && OS_MARKER_PATTERN.test(performance) && !content.includes(performance) ? `表演/OS：${performance}` : '',
  ].filter(Boolean).join('；');
  const fields = timelineContentHasLighting(content, lighting)
    ? [shotSize, cameraPosition, cameraMovement, composition]
    : [shotSize, cameraPosition, cameraMovement, lighting, composition];
  return sanitizeTimelineText(`${fields.join('，')}，${content}${supplements ? `；${supplements}` : ''}`);
}

function timelineDescriptionFromPromptRow(row: Record<string, any>): string {
  if (row.shot_size || row['景别'] || row.camera_position || row['机位'] || row.camera_movement || row['运镜']) {
    return timelineDescriptionFromShot(row);
  }
  return sanitizeTimelineText(row.dynamic_description || row['动态描述'] || row.visual_content || row['画面内容']);
}

function dynamicShotsFromSegments(segments: Record<string, any>[]): Record<string, any>[] {
  let accumulated = 0;
  return segments.map((segment, index) => {
    const duration = promptShotDuration(segment);
    const start = accumulated;
    accumulated += duration;
    return {
      ...segment,
      shot_number: segment.shot_number ?? segment['镜头号'] ?? index + 1,
      duration_seconds: duration,
      timecode: `${mmss(start)}~${mmss(accumulated)}`,
      camera_summary: [
        segment.shot_size || segment['景别'],
        segment.camera_position || segment['机位'],
        segment.camera_movement || segment['运镜'],
        segment.lighting || segment['光影'],
        segment.composition || segment['构图'],
      ].filter(Boolean).join('；'),
      dynamic_description: timelineDescriptionFromShot(segment),
      quality_checks: ['程序按分镜内容表生成时间轴叙事', '第四段未交给模型改写'],
    };
  });
}

function normalizeAssetReferences(value: unknown, fallback: string): string {
  if (Array.isArray(value)) {
    const lines = value.map((item) => safeString(item)).filter(Boolean);
    if (lines.length) return lines.join('\n');
  }
  const text = safeString(value);
  return text || fallback;
}

function hasConcreteAssetReference(text: string): boolean {
  const refs = text.match(/@[^\s，。；,;]+/g) || [];
  return refs.some((ref) => !/待补/.test(ref));
}

function chooseAssetReferences(value: unknown, fallback: string): string {
  const candidate = normalizeAssetReferences(value, fallback);
  if (hasConcreteAssetReference(fallback) && !hasConcreteAssetReference(candidate)) return fallback;
  return candidate;
}

function composePromptSegmentPrompt(
  rows: Record<string, any>[],
  styleLight: string,
  assetReferences: string,
): string {
  const timeline = rows
    .map((row) => `分镜${row.local_shot_number}，${sanitizeTimelineText(row.timecode)}\n${timelineDescriptionFromPromptRow(row)}`)
    .join('\n');
  return [
    '一、视听限制',
    '画面里不要出现字幕和文字，不要生成背景音乐，无杂声，纯现场环境音。',
    '',
    '二、风格色调与光影',
    sanitizeStyleLightLine(styleLight),
    '',
    '三、角色、场景、道具设定',
    assetReferences,
    '',
    '四、时间轴详细叙事',
    timeline,
  ].join('\n');
}

function assemblePromptSegments(
  dynamicShots: Record<string, any>[],
  segmentDuration: 15 | 30,
  styleContext: string,
  assetLibrary: unknown,
  metadataBySegmentId: Record<string, any> = {},
): Record<string, any>[] {
  const promptSegments: Record<string, any>[] = [];
  let bucket: Record<string, any>[] = [];
  let bucketSeconds = 0;

  const flush = () => {
    if (!bucket.length) return;
    let local = 0;
    const rows = bucket.map((shot, index) => {
      const duration = promptShotDuration(shot);
      const start = local;
      local += duration;
      return {
        local_shot_number: index + 1,
        shot_id: shot.shot_id || shot.shot_number || index + 1,
        timecode: `${mmss(start)} - ${mmss(local)}`,
        duration_seconds: duration,
        source_shot_number: shot.shot_number || index + 1,
        shot_size: shot.shot_size || shot['景别'],
        camera_position: shot.camera_position || shot['机位'],
        camera_movement: shot.camera_movement || shot['运镜'],
        lighting: shot.lighting || shot['光影'],
        composition: shot.composition || shot['构图'],
        visual_content: shot.visual_content || shot['画面内容'] || shot.visual_core || shot.main_action_or_state,
        sound: shot.sound || shot['声音'],
        performance: shot.performance || shot['表演'],
        dynamic_description: timelineDescriptionFromShot(shot),
      };
    });
    const segmentId = `S${String(promptSegments.length + 1).padStart(2, '0')}`;
    const metadata = metadataBySegmentId[segmentId] || {};
    const fallbackStyleLight = styleLightLine(styleContext, bucket);
    const fallbackAssets = assetReferenceLine(assetLibrary, bucket);
    const styleLight = sanitizeStyleLightLine(metadata.style_light || metadata.styleLight || metadata['风格色调与光影'], fallbackStyleLight);
    const assetReferences = chooseAssetReferences(metadata.asset_references || metadata.assetReferences || metadata['角色场景道具设定'], fallbackAssets);
    promptSegments.push({
      segment_id: segmentId,
      duration_seconds: local,
      target_duration_seconds: segmentDuration,
      shot_ids: bucket.map((shot, index) => safeString(shot.shot_id || shot.shot_number, String(index + 1))),
      time_range: `00:00-${mmss(local)}`,
      rows,
      style_light: styleLight,
      asset_references: assetReferences,
      prompt: composePromptSegmentPrompt(rows, styleLight, assetReferences),
    });
    bucket = [];
    bucketSeconds = 0;
  };

  for (const shot of dynamicShots) {
    const duration = promptShotDuration(shot);
    if (bucket.length && bucketSeconds + duration > segmentDuration) flush();
    bucket.push(shot);
    bucketSeconds += duration;
    if (duration >= segmentDuration) flush();
  }
  flush();
  return promptSegments;
}

function promptSegmentBrief(segment: Record<string, any>): Record<string, any> {
  return {
    segment_id: segment.segment_id,
    target_duration_seconds: segment.target_duration_seconds,
    duration_seconds: segment.duration_seconds,
    time_range: segment.time_range,
    shot_ids: segment.shot_ids,
    timeline_rows: Array.isArray(segment.rows)
      ? segment.rows.map((row: any) => ({
        local_shot_number: row.local_shot_number,
        shot_id: row.shot_id,
        timecode: row.timecode,
        dynamic_description: safeString(row.dynamic_description).slice(0, 900),
      }))
      : [],
  };
}

function metadataByPromptSegment(result: Record<string, any>): Record<string, any> {
  const rows = result.segment_metadata || result.prompt_segment_metadata || result.prompt_segments || result.segments || [];
  const metadata: Record<string, any> = {};
  if (!Array.isArray(rows)) return metadata;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, any>;
    const segmentId = safeString(item.segment_id || item.segmentId || item.id);
    if (!segmentId) continue;
    metadata[segmentId] = {
      style_light: sanitizeStyleLightLine(item.style_light || item.styleLight || item['风格色调与光影']),
      asset_references: item.asset_references || item.assetReferences || item['角色场景道具设定'],
    };
  }
  return metadata;
}

async function enrichPromptSegmentMetadata(
  payload: AgentPayload,
  input: {
    segment: Record<string, any>;
    styleContext: string;
    globalAtmosphere: string;
    sceneDefinitions: unknown;
    assetLibrary: unknown;
    segmentDuration: 15 | 30;
  },
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const { segment, styleContext, globalAtmosphere, sceneDefinitions, assetLibrary, segmentDuration } = input;
  const styleLightSeed = sanitizeStyleLightLine(segment.style_light || segment.styleLight, styleLightLine(styleContext, []));
  const result = await callAgentJson(
    payload,
    DYNAMIC_DESCRIPTION_AGENT_RULES,
    [
      '请作为分段智能体，只为一个已切好的分段补充第二段「风格色调与光影」和第三段「角色、场景、道具设定」。',
      '不要输出完整 prompt，不要改写 rows，不要重排 shot_ids，不要改写第四段时间轴。',
      `本次分段长度：${segmentDuration} 秒。`,
      '',
      '输出 JSON 格式：',
      JSON.stringify({
        segment_metadata: [
          {
            segment_id: segment.segment_id || 'S01',
            style_light: styleLightSeed,
            asset_references: [
              '人物A参考@图1，语气音色参考@音频1。',
              '场景参考@图x。',
              '道具参考@图x。',
            ],
          },
        ],
        logs: [],
      }, null, 2),
      '',
      'JSON 中 style_light 已给出程序按当前分段预组装的真实种子行；你可以优化措辞，但不得新增 rows 里没有的光源、粒子、材质或风格参考。',
      '第二段要求：必须整合枢鹿视觉规范维度，按「画质与风格参考 + 视觉基调 + 光影 + 色彩影调 + 质感」输出一行；不要输出 [] 符号，不要输出任何括号说明。',
      '画质与风格参考：写画质、镜头/胶片模拟、风格参考锚点；视觉基调：写项目级视觉倾向和情绪基调；色彩影调：写本项目色彩与明暗反差；质感：写材质触感、颗粒、环境物理质感。',
      '光影：只写本段 rows 中实际出现的主光源方向、色温、阴影/高光位置、氛围粒子（雾、尘、雨、烟、水汽、落叶、水面波纹等）；本段没有出现的光影或粒子不要补。',
      '第二段不得写构图、运镜、表演、声音、角色服装、道具。',
      '第三段要求：只写 @图/@音频 引用，不展开描写；没有资产编号就使用 @图待补 / @音频待补。',
      '',
      `导演风格/项目上下文：\n${styleContext}`,
      '',
      `全局氛围画质：\n${globalAtmosphere}`,
      '',
      `场景定义：\n${jsonSnippet(sceneDefinitions, 8000)}`,
      '',
      `资产库引用：\n${jsonSnippet(assetLibrary, 12000)}`,
      '',
      `单个分段简表：\n${jsonSnippet(promptSegmentBrief(segment), 9000)}`,
    ].join('\n'),
    { ...options, temperature: 0.16, maxTokens: 3500 },
  );
  return result;
}

function mockDynamicAgent(payload: AgentPayload): Record<string, any> {
  const styleContext = styleContextFromPayload(payload);
  const segmentDuration = promptSegmentDuration(payload);
  const segments = segmentsFromPayload(payload).map((item, index) => normalizeSegment(item, index));
  const shotTimer = applyShotTimerToSegments(segments);
  const dynamicShots = dynamicShotsFromSegments(shotTimer.segments);
  const promptSegments = assemblePromptSegments(dynamicShots, segmentDuration, styleContext, payload.assetLibrary);
  return {
    ok: true,
    agent: 'web-prompt-segment-agent',
    segment_duration: segmentDuration,
    shot_timer: shotTimer.summary,
    retimed_segments: shotTimer.segments,
    dynamic_shots: dynamicShots,
    prompt_segments: promptSegments,
    segments_15s: segmentDuration === 15 ? promptSegments : [],
    segments_30s: segmentDuration === 30 ? promptSegments : [],
    logs: [
      { level: 'info', message: `shot-timer 已重算 ${shotTimer.summary.total_shots} 镜：${shotTimer.summary.original_total_time} → ${shotTimer.summary.retimed_total_time}，调整 ${shotTimer.summary.changed_shots} 镜。` },
      { level: 'warning', message: '未配置 DEEPSEEK_API_KEY，返回本地演示分段提示词。' },
    ],
  };
}

function sourceBeatSortKey(segment: Record<string, any>, index: number): number {
  const ids = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds);
  if (!ids.length) return Number.MAX_SAFE_INTEGER - 100000 + index;
  return Math.min(...ids) * 100000 + index;
}

function orderSegmentsBySourceBeats(segments: Record<string, any>[]): Record<string, any>[] {
  const withIds = segments.filter((segment) => normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds).length).length;
  if (withIds < Math.ceil(segments.length * 0.6)) return segments;
  return segments
    .map((segment, index) => ({ segment, index }))
    .sort((a, b) => sourceBeatSortKey(a.segment, a.index) - sourceBeatSortKey(b.segment, b.index))
    .map((item) => item.segment);
}

function normalizeSequentialSegments(segments: Record<string, any>[]): Record<string, any>[] {
  const sceneIds = new Map<string, string>();
  let sceneCounter = 0;
  return orderSegmentsBySourceBeats(segments).map((segment, index) => {
    const sceneName = safeString(segment.scene_name || segment.scene_id, `场景${sceneCounter + 1}`);
    if (!sceneIds.has(sceneName)) {
      sceneCounter += 1;
      sceneIds.set(sceneName, `SCENE_${String(sceneCounter).padStart(2, '0')}`);
    }
    const sceneId = sceneIds.get(sceneName)!;
    return {
      ...segment,
      scene_id: sceneId,
      shot_number: index + 1,
      shot_id: `${sceneId}_SHOT_${String(index + 1).padStart(3, '0')}`,
      scene_name: sceneName,
    };
  });
}

function hasUsableRows(rows: unknown, originalCount: number): rows is Record<string, any>[] {
  if (!Array.isArray(rows) || !rows.length) return false;
  if (!originalCount) return true;
  return rows.length >= originalCount;
}

function hasRenderableSegment(row: Record<string, any>): boolean {
  const visual = firstText(row, ['visual_content', '画面内容', 'content', 'visual_unit', '画面单位', 'visual_core', '画面核心']);
  return visual.replace(/\s/g, '').length >= 30;
}

function normalizeReviewedSegments(rows: Record<string, any>[], original: Record<string, any>[]): Record<string, any>[] {
  if (!hasUsableRows(rows, original.length)) return original;
  const normalized = rows.map((row, index) => normalizeSegment(row, index));
  return normalized.map((row, index) => (
    hasRenderableSegment(row) ? row : original[index] || row
  ));
}

const ABSTRACT_VISUAL_PATTERN = /感到|意识到|觉得|认为|明白|心想|内心|心理|压抑|暧昧|廉价|恐怖|温馨|悲伤|愤怒|害怕|紧张|孤独|绝望|希望|宿命|命运|隐喻/;
const MOTION_CONFLICT_PATTERN = /固定镜头.*(推|拉|摇|移|跟|环绕|俯冲|上升|下降)|(推|拉|摇|移|跟|环绕|俯冲|上升|下降).*固定镜头/;

function segmentQualityIssues(segment: Record<string, any>): string[] {
  const issues: string[] = [];
  const visual = safeString(segment.visual_content || segment['画面内容']);
  const sourceBeatIds = normalizeBeatIds(segment.source_beat_ids ?? segment.sourceBeatIds);
  if (!sourceBeatIds.length) issues.push('缺 source_beat_ids，覆盖检测无法精确确认');
  if (sourceBeatIds.length > MAX_SOURCE_BEATS_PER_SEGMENT) {
    issues.push(`单镜合并了 ${sourceBeatIds.length} 个剧本事件，超过上限 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个`);
  }
  for (const [field, label] of [
    ['shot_size', '景别'],
    ['camera_position', '机位'],
    ['composition', '构图'],
    ['camera_movement', '运镜'],
    ['lighting', '光影'],
    ['visual_content', '画面内容'],
  ] as const) {
    if (!safeString(segment[field])) issues.push(`缺 ${label}`);
  }
  const minVisualLength = /核心|信息揭示|决策|情绪反应|动作推进/.test(listify(segment.shot_type_tags).join('、')) ? 100 : 70;
  if (visual.replace(/\s/g, '').length < minVisualLength) issues.push(`画面内容描绘不足，少于 ${minVisualLength} 字`);
  if (ABSTRACT_VISUAL_PATTERN.test(stripOsSentencesForAbstractCheck(visual))) issues.push('含抽象心理/主观词，需要转为可见动作、构图、距离或光影');
  if (!segmentPreservesOs(segment)) issues.push('source_text 含 OS/旁白/画外音，但分镜内容、声音或表演字段没有保留原句信息');
  const dialogueLines = Array.isArray(segment.dialogue_lines) ? segment.dialogue_lines : [];
  const normalizedVisual = normalizeCoverageText(visual);
  const missingDialogueLines = dialogueLines.filter((line: any) => {
    const dialogue = normalizeCoverageText(line?.text);
    return dialogue && !normalizedVisual.includes(dialogue);
  });
  if (missingDialogueLines.length) {
    issues.push(`有 ${missingDialogueLines.length} 句对白/OS未按事件顺序写入画面内容`);
  }
  const sound = safeString(segment.sound);
  if (/<[^>]+>/.test(sound) && !/(声|响|鸣|回荡|听见|传来|噼啪|嗡|呼吸)/.test(visual)) {
    issues.push('声音字段含环境声或动作声，但画面内容没有随事件写出声音落点');
  }
  const motion = safeString(segment.camera_movement);
  if (MOTION_CONFLICT_PATTERN.test(`${motion} ${visual}`)) issues.push('运镜存在固定镜头与运动镜头冲突');
  const duration = asNumber(segment.duration_seconds, 5);
  if (duration <= 5 && /随后|接着|然后|同时|转而|又|再次|忽然.*随后|先.*再/.test(visual)) issues.push('短镜头疑似塞入多个独立动作');
  if (listify(segment.characters || segment.main_characters).length && !safeString(segment.performance)) issues.push('有人物出镜但缺表演字段');
  return issues;
}

function collectSegmentQualityIssues(segments: Record<string, any>[]): Array<{ index: number; shot_id: string; shot_number: number; issues: string[]; segment: Record<string, any> }> {
  return segments
    .map((segment, index) => ({
      index,
      shot_id: safeString(segment.shot_id, `SHOT_${index + 1}`),
      shot_number: Number(segment.shot_number ?? index + 1),
      issues: segmentQualityIssues(segment),
      segment,
    }))
    .filter((item) => item.issues.length);
}

function reviewWindowForIssues(
  segments: Record<string, any>[],
  issues: Array<{ index: number; shot_id: string; shot_number: number; issues: string[]; segment: Record<string, any> }>,
): Record<string, any>[] {
  const indexes = new Set<number>();
  for (const issue of issues) {
    indexes.add(issue.index);
    if (issue.index > 0) indexes.add(issue.index - 1);
    if (issue.index < segments.length - 1) indexes.add(issue.index + 1);
  }
  return Array.from(indexes).sort((a, b) => a - b).map((index) => ({
    ...segments[index],
    _review_focus: issues.find((issue) => issue.index === index)?.issues || undefined,
  }));
}

function compactProgressMessage(message: string, detail?: string): string {
  return detail ? `${message}｜${detail}` : message;
}

async function withProgressHeartbeat<T>(
  promiseFactory: () => Promise<T>,
  options: AgentRunOptions,
  steps: Array<{ progress: number; message: string; detail?: string }>,
  intervalMs = 12000,
): Promise<T> {
  if (!steps.length || !options.onProgress) return promiseFactory();
  let index = 0;
  options.onProgress(steps[0].progress, compactProgressMessage(steps[0].message, steps[0].detail));
  const timer = setInterval(() => {
    index = Math.min(index + 1, steps.length - 1);
    const step = steps[index];
    options.onProgress?.(step.progress, compactProgressMessage(step.message, step.detail));
  }, intervalMs);
  try {
    return await promiseFactory();
  } finally {
    clearInterval(timer);
  }
}

async function reviewStoryboardSegmentTable(
  payload: AgentPayload,
  input: {
    segments: Record<string, any>[];
    sceneDefinitions: Record<string, string>;
    globalAtmosphere: string;
    styleContext: string;
    scriptContent: string;
  },
  options: AgentRunOptions = {},
): Promise<{ segments: Record<string, any>[]; sceneDefinitions: Record<string, string>; globalAtmosphere: string; logs: Record<string, any>[] }> {
  const logs: Record<string, any>[] = [];
  const qualityIssues = collectSegmentQualityIssues(input.segments);
  if (!qualityIssues.length) {
    options.onProgress?.(89, `分镜复审跳过｜程序质检 ${input.segments.length} 镜均通过，直接进入总检`);
    return {
      segments: input.segments,
      sceneDefinitions: input.sceneDefinitions,
      globalAtmosphere: input.globalAtmosphere,
      logs: [{ level: 'info', message: `程序质检通过：${input.segments.length} 镜无需 AI 复审。` }],
    };
  }
  const reviewRows = reviewWindowForIssues(input.segments, qualityIssues);
  try {
    const result = await withProgressHeartbeat(
      () => callAgentJson(
        payload,
        [
          '你是枢鹿影元网页内置的「分镜复审智能体」。',
          '你同时扮演 shot-segmenter、visual-shot-designer、performance-designer、continuity reviewer。',
          '只做质检和必要修正：补漏、补空镜/反应镜、修正过宽/过碎、补足可拍摄描绘、修正运镜冲突、修正抽象心理词，并保留 OS/旁白/画外音。',
          '不得省略规则，不得输出 Markdown，只输出合法 JSON 对象。',
        ].join('\n'),
        [
          '请复审这张「分镜内容表」中的问题镜头。为了节省时间，你不要重写整张表，只返回需要修改的镜头补丁。',
          '硬性要求：不得删除镜头；不得返回完整 segments；优先修复 _review_focus 标注的问题；如需新增空镜/反应镜，写入 add_segments。',
          '',
          '复审重点：',
          '1. 一镜一画，主体/动作/信息/情绪/视线/台词对象变化要拆。',
          '2. 应补空镜、反应镜时必须补。',
          '3. 画面内容不能只命名，必须描绘形态、材质、边界、位置关系、运动方式。',
          '4. 每镜画面内容至少 80 字，核心镜头至少 120 字。',
          '5. 禁止抽象心理词，转写成动作、距离、构图、光影、生理反应。',
          '6. 普通对白、OS、旁白、画外音、内心独白必须保留原句，并按事件顺序写入 visual_content 的对应动作节点；环境声和动作声也必须随事件写入，不能另列。',
          '7. 检查景别、机位、构图、运镜、光影、声音、表演是否可拍且不冲突。',
          '',
          '输出 JSON 格式：',
          JSON.stringify({
            global_atmosphere: '只有确实需要修正时才返回，否则空字符串',
            scene_definition_patches: { 场景名: '只有确实需要修正时才返回，否则省略' },
            patches: [
              {
                shot_id: 'SCENE_01_SHOT_001',
                fields: {
                  visual_content: '只写需要替换的字段；画面内容必须≥80字',
                  camera_movement: '如有运镜冲突才修正',
                  merge_or_split_note: '说明修正原因',
                },
              },
            ],
            add_segments: [],
            review_report: ['修正点'],
            logs: [],
          }, null, 2),
          '',
          `导演风格/项目上下文：\n${input.styleContext}`,
          '',
          `全局氛围画质：\n${input.globalAtmosphere}`,
          '',
          `场景定义：\n${jsonSnippet(input.sceneDefinitions, 9000)}`,
          '',
          `原始剧本摘要：\n${input.scriptContent.slice(0, 9000)}`,
          '',
          `程序质检发现的问题：\n${jsonSnippet(qualityIssues.map((item) => ({ shot_id: item.shot_id, shot_number: item.shot_number, issues: item.issues })), 12000)}`,
          '',
          `待复审问题镜头与前后邻居：\n${jsonSnippet(reviewRows, 30000)}`,
        ].join('\n'),
        { ...options, temperature: 0.12, maxTokens: 14000 },
      ),
      options,
      [
        { progress: 82, message: '分镜复审 1/5', detail: `程序质检发现 ${qualityIssues.length} 个问题镜头，只送修问题行` },
        { progress: 84, message: '分镜复审 2/5', detail: '检查一镜一画、过宽过碎、空镜和反应镜' },
        { progress: 86, message: '分镜复审 3/5', detail: '补足画面描绘密度、光影、材质和动作轨迹' },
        { progress: 88, message: '分镜复审 4/5', detail: '检查抽象心理词、OS保留、运镜冲突、透视屏蔽和脸部安全' },
        { progress: 89, message: '分镜复审 5/5', detail: '把补丁合并回完整分镜内容表' },
      ],
    );

    const rows = result.segments || result.storyboard_content_table || result.shots || [];
    const patched = applySegmentPatches(input.segments, result.patches || result.patch_list || result.corrections);
    let nextSegments = Array.isArray(rows) && rows.length
      ? normalizeReviewedSegments(rows, input.segments)
      : patched.segments;
    const patchApplied = Array.isArray(rows) && rows.length ? 0 : patched.applied;
    const additions = Array.isArray(result.add_segments)
      ? result.add_segments
        .filter((row: any) => row && typeof row === 'object')
        .map((row: Record<string, any>, index: number) => normalizeSegment(row, nextSegments.length + index))
        .filter(hasRenderableSegment)
      : [];
    if (additions.length) nextSegments = [...nextSegments, ...additions];
    if (Array.isArray(rows) && rows.length && nextSegments === input.segments) {
      logs.push({ level: 'warning', message: `分镜复审返回整表 ${rows.length} 镜但不可用，已保留原表。` });
    }
    if (patchApplied) logs.push({ level: 'info', message: `分镜复审应用 ${patchApplied} 个镜头补丁。` });
    logs.push({ level: 'info', message: `程序质检送修 ${qualityIssues.length}/${input.segments.length} 镜。` });
    if (additions.length) logs.push({ level: 'info', message: `分镜复审新增 ${additions.length} 个空镜/反应镜。` });
    const definitionPatches = result.scene_definition_patches || result.scene_definitions || result['场景定义'];
    const nextDefinitions = definitionPatches && typeof definitionPatches === 'object' && !Array.isArray(definitionPatches)
      ? { ...input.sceneDefinitions, ...Object.fromEntries(Object.entries(definitionPatches).map(([key, value]) => [String(key), safeString(value)])) }
      : input.sceneDefinitions;
    if (Array.isArray(result.review_report)) logs.push({ level: 'info', message: `分镜复审：${result.review_report.map((item: any) => safeString(item)).filter(Boolean).join('；')}` });
    if (Array.isArray(result.logs)) logs.push(...result.logs.filter((item: any) => item && typeof item === 'object'));
    return {
      segments: nextSegments,
      sceneDefinitions: nextDefinitions,
      globalAtmosphere: safeString(result.global_atmosphere, input.globalAtmosphere),
      logs,
    };
  } catch (error) {
    return {
      ...input,
      logs: [{ level: 'warning', message: `分镜复审未完成，已保留原始分镜：${stringifyError(error)}` }],
    };
  }
}

async function finalizeStoryboardContinuity(
  payload: AgentPayload,
  input: {
    segments: Record<string, any>[];
    sceneDefinitions: Record<string, string>;
    globalAtmosphere: string;
    styleContext: string;
  },
  options: AgentRunOptions = {},
): Promise<{ segments: Record<string, any>[]; sceneDefinitions: Record<string, string>; globalAtmosphere: string; logs: Record<string, any>[] }> {
  const deterministic = {
    ...input,
    segments: normalizeSequentialSegments(input.segments),
  };
  const logs: Record<string, any>[] = [];
  try {
    const result = await withProgressHeartbeat(
      () => callAgentJson(
        payload,
        [
          '你是枢鹿影元网页内置的「跨分片总检智能体」。',
          '你负责把多个剧本片段生成的分镜合并为一张连续、可拍、可交给分段智能体的分镜内容表。',
          '只能做连续性修正、补漏和必要微调；不要删除核心剧情镜头，不要改写剧本含义。只输出合法 JSON 对象。',
        ].join('\n'),
        [
          '请对合并后的分镜内容表做全局总检。为了节省时间，你不要重写整张表，只返回需要修改的连续性补丁。',
          '硬性要求：不得删除镜头；不得返回完整 segments；不能把后半段剧情省略成一句总结。',
          '',
          '总检重点：',
          '1. 镜头编号、shot_id、scene_id 全局唯一且连续。',
          '2. 场景定义统一，跨分片同一场景不要重复成不同设定。',
          '3. 人物状态、道具位置、声音延续、视线方向、动作因果在相邻镜头间连续。',
          '4. 每个场景开始有建立信息，段落结束有收束或转场。',
          '5. 保留跨镜 OS/旁白/画外音的连续性；不得在总检中删除短剧内心话。',
          '6. 修正跨分片造成的重复镜、断裂镜、缺反应镜。',
          '',
          '输出 JSON 格式：',
          JSON.stringify({
            global_atmosphere: '只有确实需要修正时才返回，否则空字符串',
            scene_definition_patches: { 场景名: '只有确实需要修正时才返回，否则省略' },
            patches: [
              {
                shot_id: 'SCENE_01_SHOT_001',
                fields: {
                  sound: '修正跨镜声音延续',
                  merge_or_split_note: '说明连续性修正原因',
                },
              },
            ],
            add_segments: [],
            continuity_report: ['总检修正点'],
            logs: [],
          }, null, 2),
          '',
          `导演风格/项目上下文：\n${input.styleContext}`,
          '',
          `待总检分镜内容表：\n${jsonSnippet(deterministic.segments, 42000)}`,
          '',
          `场景定义：\n${jsonSnippet(input.sceneDefinitions, 9000)}`,
        ].join('\n'),
        { ...options, temperature: 0.1, maxTokens: 18000 },
      ),
      options,
      [
        { progress: 90, message: '跨分片总检 1/4', detail: `统一 ${deterministic.segments.length} 镜的镜号、场景号和场景定义` },
        { progress: 92, message: '跨分片总检 2/4', detail: '检查人物状态、道具位置、声音延续和视线方向' },
        { progress: 94, message: '跨分片总检 3/4', detail: '检查场景开场、段落收束、闪回回收和剧情覆盖' },
        { progress: 96, message: '跨分片总检 4/4', detail: '准备写入最终分镜内容表' },
      ],
    );

    const rows = result.segments || result.storyboard_content_table || result.shots || [];
    const patched = applySegmentPatches(deterministic.segments, result.patches || result.patch_list || result.corrections);
    let reviewedRows = Array.isArray(rows) && rows.length
      ? normalizeReviewedSegments(rows, deterministic.segments)
      : patched.segments;
    const additions = Array.isArray(result.add_segments)
      ? result.add_segments
        .filter((row: any) => row && typeof row === 'object')
        .map((row: Record<string, any>, index: number) => normalizeSegment(row, reviewedRows.length + index))
        .filter(hasRenderableSegment)
      : [];
    if (additions.length) reviewedRows = [...reviewedRows, ...additions];
    const nextSegments = normalizeSequentialSegments(reviewedRows);
    if (Array.isArray(rows) && rows.length && reviewedRows === deterministic.segments) {
      logs.push({ level: 'warning', message: `跨分片总检返回整表 ${rows.length} 镜但不可用，已保留原表。` });
    }
    if (patched.applied) logs.push({ level: 'info', message: `跨分片总检应用 ${patched.applied} 个连续性补丁。` });
    if (additions.length) logs.push({ level: 'info', message: `跨分片总检新增 ${additions.length} 个承接/转场镜头。` });
    const definitionPatches = result.scene_definition_patches || result.scene_definitions || result['场景定义'];
    const nextDefinitions = definitionPatches && typeof definitionPatches === 'object' && !Array.isArray(definitionPatches)
      ? { ...deterministic.sceneDefinitions, ...Object.fromEntries(Object.entries(definitionPatches).map(([key, value]) => [String(key), safeString(value)])) }
      : deterministic.sceneDefinitions;
    if (Array.isArray(result.continuity_report)) logs.push({ level: 'info', message: `跨分片总检：${result.continuity_report.map((item: any) => safeString(item)).filter(Boolean).join('；')}` });
    if (Array.isArray(result.logs)) logs.push(...result.logs.filter((item: any) => item && typeof item === 'object'));
    return {
      segments: nextSegments,
      sceneDefinitions: nextDefinitions,
      globalAtmosphere: safeString(result.global_atmosphere, deterministic.globalAtmosphere),
      logs,
    };
  } catch (error) {
    return {
      ...deterministic,
      logs: [{ level: 'warning', message: `跨分片总检未完成，已使用确定性编号与原始内容：${stringifyError(error)}` }],
    };
  }
}

async function reviewDynamicPromptTable(
  payload: AgentPayload,
  input: {
    dynamicShots: Record<string, any>[];
    promptSegments: Record<string, any>[];
    segmentDuration: 15 | 30;
    styleContext: string;
    assetLibrary: unknown;
  },
  options: AgentRunOptions = {},
): Promise<{ dynamicShots: Record<string, any>[]; promptSegments: Record<string, any>[]; logs: Record<string, any>[] }> {
  const _payload = payload;
  void _payload;
  options.onProgress?.(90, '提示词复审 1/3｜检查四段式标题、视听限制和分段时间码');
  const requiredHeadings = ['一、视听限制', '二、风格色调与光影', '三、角色、场景、道具设定', '四、时间轴详细叙事'];
  const promptSegments = input.promptSegments.map((segment, index) => {
    const rows = Array.isArray(segment.rows) ? segment.rows.filter((row: any) => row && typeof row === 'object') : [];
    const styleLight = sanitizeStyleLightLine(segment.style_light || segment.styleLight, styleLightLine(input.styleContext, input.dynamicShots));
    const assetReferences = normalizeAssetReferences(segment.asset_references || segment.assetReferences, assetReferenceLine(input.assetLibrary, input.dynamicShots));
    const prompt = composePromptSegmentPrompt(rows, styleLight, assetReferences);
    return {
      ...segment,
      segment_id: safeString(segment.segment_id, `S${String(index + 1).padStart(2, '0')}`),
      rows,
      style_light: styleLight,
      asset_references: assetReferences,
      prompt,
    };
  });
  options.onProgress?.(94, '提示词复审 2/3｜确认角色、场景、道具只使用 @图/@音频引用');
  const invalid = promptSegments.filter((segment) => {
    const prompt = safeString(segment.prompt);
    return !Array.isArray(segment.rows) || !segment.rows.length || requiredHeadings.some((heading) => !prompt.includes(heading));
  });
  options.onProgress?.(96, '提示词复审 3/3｜锁定程序生成的时间轴详细叙事');
  return {
    dynamicShots: input.dynamicShots,
    promptSegments,
    logs: [
      {
        level: invalid.length ? 'warning' : 'info',
        message: invalid.length
          ? `提示词复审发现 ${invalid.length} 段结构不完整，已用程序骨架重组。`
          : `提示词复审通过：${promptSegments.length} 段均包含四段式标题和程序时间轴。`,
      },
    ],
  };
}

async function continueMissingStoryboardSegments(
  payload: AgentPayload,
  input: {
    segments: Record<string, any>[];
    sceneDefinitions: Record<string, string>;
    globalAtmosphere: string;
    styleContext: string;
    scriptContent: string;
  },
  options: AgentRunOptions = {},
): Promise<{ segments: Record<string, any>[]; logs: Record<string, any>[]; coverage: ReturnType<typeof storyboardCoverage> }> {
  let segments = normalizeSequentialSegments(input.segments);
  const logs: Record<string, any>[] = [];
  let coverage = storyboardCoverage(input.scriptContent, segments);

  for (let round = 0; round < 6; round += 1) {
    coverage = storyboardCoverage(input.scriptContent, segments);
    const missingBeats = coverage.missingBeats;
    if (!missingBeats.length) break;

    const missingBlock = missingBeats.slice(0, 36);
    const missingIds = missingBlock.map((beat) => beat.index + 1);
    const allowedIds = new Set(missingIds);
    const coveredIds = coveredBeatIdsFromSegments(segments);
    const firstMissing = missingBlock[0];
    const progressBase = Math.min(79, 74 + round * 2);
    const result = await withProgressHeartbeat(
      () => callAgentJson(
        payload,
        [
          STORYBOARD_SEGMENT_AGENT_RULES,
          '你是枢鹿影元网页内置的「缺失事件补镜智能体」。',
          '任务：只为精确列出的缺失剧本事件 ID 生成补漏分镜。',
          '不得续写未列出的后续剧情，不得重复已有镜头，不得删除已生成内容。只输出合法 JSON 对象。',
        ].join('\n\n'),
        [
          '请根据「本轮必须补的缺失剧本事件 ID 列表」生成补漏分镜内容表，输出 segments。',
          '',
          '硬性要求：',
          `1. 只能覆盖这些 source_beat_ids：${missingIds.map((id) => `#${id}`).join('、')}。`,
          '2. 每个返回镜头的 source_beat_ids 必须是上述 ID 的子集；不得出现任何未列出的 ID。',
          '3. 不得补写已覆盖事件，不得从缺口一路续写后续剧情；只补本轮列出的缺失事件。',
          '4. 本轮列出的每个场景、动作、对白、特写、闪回、转场都必须被覆盖，不能用一句话概括。',
          '5. 补漏镜头号可以临时从 1 开始，程序会统一编号并按 source_beat_ids 插回剧本顺序。',
          '6. 普通对白、OS、旁白、画外音、内心独白必须继续覆盖，保留原句并按事件顺序写进 visual_content 的对应动作节点，不能只放在 sound/performance。',
          '7. 每镜仍遵守一镜一画、画面内容≥80字；环境声和动作声必须随对应事件写入连续画面叙事，不能另列。',
          '8. 不得把剧集标题、完结标记、Cliffhanger 标签生成成字幕、标题卡或文字镜头；只覆盖输入的缺失剧本事件正文。',
          `9. 每个补漏镜头最多合并 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个 source_beat_ids，超过必须拆成多个镜头。`,
          '',
          '输出 JSON 格式：',
          JSON.stringify({
            segments: [
              {
                scene_id: 'SCENE_CONTINUE',
                shot_id: 'CONTINUE_SHOT_001',
                source_beat_ids: [firstMissing.index + 1],
                coverage_role: '完整覆盖/承接反应/补空镜/转场',
                source_text: '对应未覆盖剧本文字',
                visual_unit: '可拍摄画面单位',
                visual_core: '唯一画面核心',
                main_characters: ['人物名'],
                main_action_or_state: '主要动作或状态',
                information_function: '本镜信息功能',
                shot_type_tags: ['动作推进/对话互动/物件细节/情绪反应/OS内心话/画外音信息等'],
                has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
                dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
                is_empty_shot: false,
                is_object_shot: false,
                requires_performance: 'none|weak|full',
                segmentation_reason: '为什么这一行需要独立或合并成镜',
                merge_or_split_note: '续写说明',
                scene_name: '场景名',
                shot_number: 1,
                duration_seconds: 5,
                shot_size: '全景/中景/近景/特写/远景等',
                camera_position: '拍摄高度+角度+距离',
                composition: '主体位置、前中后景、留白、引导线',
                camera_movement: '运动方式+速度',
                lighting: '光源方向+色温+阴影位置',
                sound: '现场环境音、动作声；若含 OS/旁白/画外音，保留{原句}并标注画外声来源',
                performance: '可见表演；若含 OS，写无嘴型同步的内心声语气',
                visual_content: '完整连续叙事，≥80字；按事件顺序把动作、普通对白、OS/旁白、同步环境声/动作声写在各自发生节点，不另列对白或声音',
                characters: ['出场角色，按顺序'],
              },
            ],
            continuation_report: ['覆盖了哪些未覆盖剧本行'],
            logs: [],
          }, null, 2),
          '',
          `导演风格/项目上下文：\n${input.styleContext}`,
          '',
          `全局氛围画质：\n${input.globalAtmosphere}`,
          '',
          `场景定义：\n${jsonSnippet(input.sceneDefinitions, 9000)}`,
          '',
          `已覆盖事件ID（不得重复覆盖）：\n${Array.from(coveredIds).sort((a, b) => a - b).map((id) => `#${id}`).join('、') || '无'}`,
          '',
          `已生成分镜摘要（用于避重，不要重复）：\n${jsonSnippet(segmentCoverageSummaryForMissing(segments), 18000)}`,
          '',
          `覆盖检测：总事件 ${coverage.beats.length} 条，当前精确缺失 ${missingBeats.length} 条；本轮只补 ${missingBlock.length} 条：${missingIds.map((id) => `#${id}`).join('、')}。`,
          '',
          '本轮必须补的缺失剧本事件 ID 列表：',
          missingBlock.map((beat) => `#${beat.index + 1} 行${beat.lineNumber} ${beat.type} ${beat.sceneName}｜${beat.text}`).join('\n'),
        ].join('\n'),
        { ...options, temperature: 0.2, maxTokens: 16000 },
      ),
      options,
      [
        { progress: progressBase, message: `缺镜补漏 ${round + 1}/6`, detail: `精确缺失 ${missingBeats.length} 条，本轮只补 ${missingBlock.length} 条事件 ID` },
        { progress: Math.min(80, progressBase + 1), message: `缺镜补漏 ${round + 1}/6`, detail: `补 ${missingIds.map((id) => `#${id}`).join('、')}，首条在行 ${firstMissing.lineNumber}` },
        { progress: Math.min(81, progressBase + 2), message: `缺镜补漏 ${round + 1}/6`, detail: '只生成缺失 ID 的景别、机位、构图、运镜和画面内容' },
      ],
    );

    const rows = result.segments || result.storyboard_content_table || result.shots || [];
    let discarded = 0;
    const additions = Array.isArray(rows)
      ? rows
        .filter((row: any) => row && typeof row === 'object')
        .map((row: Record<string, any>, index: number) => normalizeSegment(row, segments.length + index))
        .filter((row: Record<string, any>) => {
          if (!hasRenderableSegment(row)) return false;
          const ids = normalizeBeatIds(row.source_beat_ids ?? row.sourceBeatIds);
          const visual = normalizeCoverageText(row.visual_content || row['画面内容']);
          const dialogueIntegrated = ids.every((id) => {
            const beat = coverage.beats[id - 1];
            const line = beat ? dialogueLineFromBeat(beat) : null;
            return !line?.text || visual.includes(normalizeCoverageText(line.text));
          });
          const valid = ids.length > 0
            && ids.length <= MAX_SOURCE_BEATS_PER_SEGMENT
            && ids.every((id) => allowedIds.has(id))
            && dialogueIntegrated;
          if (!valid) discarded += 1;
          return valid;
        })
      : [];
    if (!additions.length) {
      logs.push({ level: 'warning', message: `缺镜补漏第 ${round + 1} 轮没有返回只覆盖缺失 ID 的有效镜头，已停止补漏。` });
      break;
    }

    segments = normalizeSequentialSegments([...segments, ...additions]);
    const nextCoverage = storyboardCoverage(input.scriptContent, segments);
    const beforeMissing = coverage.missingBeats.length;
    const afterMissing = nextCoverage.missingBeats.length;
    logs.push({
      level: 'info',
      message: `缺镜补漏第 ${round + 1} 轮：只补 ${missingIds.map((id) => `#${id}`).join('、')}，新增 ${additions.length} 镜，精确缺失从 ${beforeMissing}/${coverage.beats.length} 降到 ${afterMissing}/${nextCoverage.beats.length}${discarded ? `，丢弃 ${discarded} 个越界镜头` : ''}。`,
    });
    if (afterMissing >= beforeMissing) break;
  }

  coverage = storyboardCoverage(input.scriptContent, segments);
  if (coverage.missingBeats.length) {
    logs.push({
      level: 'warning',
      message: `仍有 ${coverage.missingBeats.length} 条剧本事件未被 source_text/source_beat_ids 明确覆盖，已保留当前表；建议继续点生成或降低深度思考后重试。`,
    });
  }
  return { segments, logs, coverage };
}

async function generateStoryboardFullBeatBatch(
  payload: AgentPayload,
  input: {
    batch: ScriptBeatBatch;
    totalBatches: number;
    styleContext: string;
    knownContextText: string;
  },
  options: AgentRunOptions = {},
): Promise<{ batch: ScriptBeatBatch; segments: Record<string, any>[]; sceneDefinitions: Record<string, string>; globalAtmosphere: string; logs: Record<string, any>[] }> {
  const { batch, totalBatches, styleContext, knownContextText } = input;
  const result = await withProgressHeartbeat(
    () => callAgentJson(
      payload,
      STORYBOARD_SEGMENT_AGENT_RULES,
      [
        '请按完整规则把以下「剧本事件批次」拆成分镜内容表，输出严格 JSON。不得省略任何规则，不得用 Markdown。',
        `硬性要求：本批每一条事件都必须被 source_text 和 source_beat_ids 覆盖；source_beat_ids 必须使用输入里的全局 #编号；每个镜头最多合并 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个剧本事件；不能用一句话概括多条关键事件；不能跳过对白、OS/旁白/画外音、特写、闪回、转场。`,
        '普通对白、OS、旁白、画外音、内心独白都必须保留原句，并按剧本事件顺序直接织入 visual_content 的动作发生节点；不能只写进 sound/performance。',
        '环境声、动作声也必须在 visual_content 对应动作发生时同步写出；sound 字段只作结构化备份，不得在 visual_content 末尾另列“对白/声音”。',
        '你只生成本批次分镜，不要生成其他批次内容。程序会统一编号，所以 shot_number 可以从 1 开始。',
        '不得把剧集标题、完结标记、Cliffhanger 标签生成成字幕、标题卡或文字镜头；只覆盖输入的剧本事件正文。',
        '',
        '输出 JSON 格式：',
        JSON.stringify({
          global_atmosphere: '全局氛围画质，完整文本，≥120字；只有第一批可写完整，其他批可简写',
          scene_definitions: {
            场景名: '时间：xx | 地点：xx | 主光源：方向+色温 | 氛围粒子：xx | 声音环境：xx',
          },
          segments: [
            {
              scene_id: 'SCENE_01',
              shot_id: 'SCENE_01_SHOT_001',
              source_beat_ids: [1],
              coverage_role: '完整覆盖/承接反应/补空镜/转场',
              source_text: '必须写对应事件原文或事件编号，不得留空',
              visual_unit: '可拍摄画面单位',
              visual_core: '唯一画面核心',
              main_characters: ['人物名'],
              main_action_or_state: '主要动作或状态，不能写抽象心理',
              information_function: '本镜让观众获得的信息',
              shot_type_tags: ['建立环境/人物出场/动作推进/情绪反应/空镜留白等'],
              has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
              dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
              is_empty_shot: false,
              is_object_shot: false,
              requires_performance: 'none|weak|full',
              segmentation_reason: '基于主体/动作/信息/情绪/视线/台词/道具/空镜的拆分理由',
              merge_or_split_note: '为什么独立或合并',
              scene_name: '场景定义中存在的场景名',
              shot_number: 1,
              duration_seconds: 5,
              shot_size: '全景/中景/近景/特写/远景等',
              camera_position: '拍摄高度+角度+距离',
              composition: '主体位置、前中后景、留白、引导线',
              camera_movement: '运动方式+速度，不能与固定镜头冲突',
              lighting: '光源方向+色温+阴影位置',
              sound: '现场环境音、动作声；若含 OS/旁白/画外音，必须保留{原句}并标注画外声来源',
              performance: '人物动作/微表情/台词语气的可见表演；若含 OS，写无嘴型同步的内心声语气',
              visual_content: '完整连续叙事，≥80字；按事件顺序把动作、普通对白、OS/旁白、同步环境声/动作声写在各自发生节点，不另列对白或声音',
              characters: ['出场角色，按顺序'],
            },
          ],
          quality_checks: ['已检查的规则项'],
          logs: [],
        }, null, 2),
        '',
        `批次：${batch.index + 1}/${totalBatches}`,
        `本批主场景：${batch.sceneName}`,
        '',
        `导演风格/项目上下文：\n${styleContext}`,
        '',
        `已知上游数据：\n${knownContextText}`,
        '',
        `上一批/前文上下文（只用于承接，不要重复生成）：\n${beatListText(batch.previousContext) || '无'}`,
        '',
        `本批必须覆盖的剧本事件：\n${beatListText(batch.beats)}`,
        '',
        `下一批/后文上下文（只用于预留承接，不要提前生成）：\n${beatListText(batch.nextContext) || '无'}`,
      ].join('\n'),
      { ...options, temperature: 0.22, maxTokens: 12000 },
    ),
    options,
    [
      { progress: 0, message: '读入批次规则', detail: `本批 ${batch.beats.length} 条事件，主场景：${batch.sceneName}` },
      { progress: 0, message: '拆可见动作', detail: '按主体、动作、信息、情绪、视线和台词对象拆镜' },
      { progress: 0, message: '补视觉字段', detail: '补景别、机位、构图、运镜、光影、表演和画面内容' },
      { progress: 0, message: '整理批次表', detail: '检查本批事件覆盖与 JSON 输出' },
    ],
  );

  const sceneDefinitions: Record<string, string> = {};
  const definitions = result.scene_definitions || result['场景定义'];
  if (definitions && typeof definitions === 'object' && !Array.isArray(definitions)) {
    for (const [key, value] of Object.entries(definitions)) sceneDefinitions[String(key)] = safeString(value);
  }
  const rows = result.segments || result.shots || result['分镜列表'] || result.storyboard_content_table || [];
  const segments = Array.isArray(rows)
    ? rows
      .filter((row: any) => row && typeof row === 'object')
      .map((row: Record<string, any>, index: number) => normalizeSegment(row, index, batch.index))
      .filter(hasRenderableSegment)
    : [];
  return {
    batch,
    segments,
    sceneDefinitions,
    globalAtmosphere: safeString(result.global_atmosphere),
    logs: Array.isArray(result.logs) ? result.logs.filter((item: any) => item && typeof item === 'object') : [],
  };
}

async function generateStoryboardSkeletonBatch(
  payload: AgentPayload,
  input: {
    batch: ScriptBeatBatch;
    totalBatches: number;
    contextPackText: string;
  },
  options: AgentRunOptions = {},
): Promise<{ skeletons: Record<string, any>[]; sceneDefinitions: Record<string, string>; globalAtmosphere: string; logs: Record<string, any>[] }> {
  const { batch, totalBatches, contextPackText } = input;
  const result = await withProgressHeartbeat(
    () => callAgentJson(
      payload,
      STORYBOARD_SEGMENT_AGENT_RULES,
      [
        '你是「拆镜骨架智能体」。只负责 Phase A 分镜骨架，不写完整画面散文。',
        '必须完整遵守一镜一画、强拆/可合并、空镜、反应镜、时长、类型标记规则。',
        '输出严格 JSON，不得 Markdown。',
        '',
        '硬性要求：',
        '1. source_beat_ids 必须使用输入事件的全局 #编号，不能用本批局部编号。',
        `2. 本批所有事件必须被一个或多个镜头覆盖；每个镜头最多合并 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个剧本事件；不要概括跳过对白、特写、闪回、转场。`,
        '3. OS/旁白/画外音/内心独白必须作为短剧叙事信息保留，骨架里要写入 source_text、has_dialogue、dialogue_speaker、information_function 或 shot_type_tags，不能删。',
        '4. 只输出骨架字段；景别/机位/构图/运镜/光影/完整画面内容交给下一层设计智能体。',
        '5. 不得把剧集标题、完结标记、Cliffhanger 标签生成成字幕、标题卡或文字镜头；只覆盖输入的剧本事件正文。',
        '',
        '输出 JSON 格式：',
        JSON.stringify({
          global_atmosphere: '只有第一批写完整全局氛围画质，其他批可空',
          scene_definitions: {
            场景名: '时间：xx | 地点：xx | 主光源：方向+色温 | 氛围粒子：xx | 声音环境：xx',
          },
          skeleton_segments: [
            {
              source_beat_ids: [1],
              coverage_role: '完整覆盖/承接反应/补空镜/转场',
              source_text: '对应事件原文，可合并多条但不得省略含义',
              visual_unit: '可拍摄画面单位',
              visual_core: '唯一画面核心',
              main_characters: ['人物名'],
              main_action_or_state: '主要动作或状态',
              information_function: '本镜让观众获得的信息；含 OS 时写 OS 透露的信息',
              shot_type_tags: ['建立环境/动作推进/对话互动/情绪反应/OS内心话/画外音信息等'],
              has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
              dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
              is_empty_shot: false,
              is_object_shot: false,
              requires_performance: 'none|weak|full',
              segmentation_reason: '为什么独立或合并成这一镜',
              merge_or_split_note: '拆分/合并说明',
              scene_name: '场景名',
              duration_seconds: 5,
              characters: ['出场角色，按顺序'],
            },
          ],
          coverage_report: ['每个事件编号被哪些镜头覆盖'],
          logs: [],
        }, null, 2),
        '',
        `批次：${batch.index + 1}/${totalBatches}`,
        `本批主场景：${batch.sceneName}`,
        '',
        `压缩上下文包：\n${contextPackText}`,
        '',
        `上一批/前文上下文（只用于承接，不要重复生成）：\n${beatListText(batch.previousContext) || '无'}`,
        '',
        `本批必须覆盖的剧本事件：\n${beatListText(batch.beats)}`,
        '',
        `下一批/后文上下文（只用于预留承接，不要提前生成）：\n${beatListText(batch.nextContext) || '无'}`,
      ].join('\n'),
      { ...options, temperature: 0.18, maxTokens: 9000 },
    ),
    options,
    [
      { progress: 0, message: '骨架 1/3', detail: `抽取本批 ${batch.beats.length} 条事件的 source_beat_ids` },
      { progress: 0, message: '骨架 2/3', detail: '按主体、动作、信息、视线、台词对象拆镜' },
      { progress: 0, message: '骨架 3/3', detail: '标记空镜、反应镜、时长和覆盖角色' },
    ],
  );

  const sceneDefinitions: Record<string, string> = {};
  const definitions = result.scene_definitions || result['场景定义'];
  if (definitions && typeof definitions === 'object' && !Array.isArray(definitions)) {
    for (const [key, value] of Object.entries(definitions)) sceneDefinitions[String(key)] = safeString(value);
  }
  const rows = result.skeleton_segments || result.segments || result.shots || [];
  const skeletons = Array.isArray(rows)
    ? rows
      .filter((row: any) => row && typeof row === 'object')
      .map((row: Record<string, any>, index: number) => normalizeSegment(row, index, batch.index))
    : [];
  return {
    skeletons,
    sceneDefinitions,
    globalAtmosphere: safeString(result.global_atmosphere),
    logs: Array.isArray(result.logs) ? result.logs.filter((item: any) => item && typeof item === 'object') : [],
  };
}

async function designStoryboardSkeletonBatch(
  payload: AgentPayload,
  input: {
    batch: ScriptBeatBatch;
    totalBatches: number;
    skeletons: Record<string, any>[];
    styleContext: string;
    contextPackText: string;
    sceneDefinitions: Record<string, string>;
  },
  options: AgentRunOptions = {},
): Promise<{ segments: Record<string, any>[]; logs: Record<string, any>[] }> {
  const { batch, totalBatches, skeletons, styleContext, contextPackText, sceneDefinitions } = input;
  const result = await withProgressHeartbeat(
    () => callAgentJson(
      payload,
      STORYBOARD_SEGMENT_AGENT_RULES,
      [
        '你是「镜头设计智能体」。你只在已通过拆镜的骨架上补 Phase B/C/D 字段。',
        '不得改变 source_beat_ids、source_text、visual_core、scene_name、duration_seconds 的基本含义；不得删除骨架镜头。',
        '必须补足景别、机位、构图、运镜、光影、声音、表演、完整画面内容。',
        '输出严格 JSON，不得 Markdown。',
        '',
        '质量硬规则：',
        `0. 每个镜头的 source_beat_ids 最多 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个，不得重新合并程序已拆开的镜头。`,
        '1. 画面内容每镜 ≥80字，核心镜头 ≥120字。',
        '2. 景别、机位、构图、运镜、光影必须可拍且互不冲突。',
        '3. 命名不等于描绘，人物、场景、道具、视觉效果必须写形态、材质、边界、位置关系和运动方式。',
        '4. 抽象心理转译成可见动作、距离、构图、光影、生理反应。',
        '5. 普通对白、OS、旁白、画外音、内心独白必须保留原句，并按事件顺序织入 visual_content 的对应动作节点，不能只写进 sound/performance。',
        '6. 环境声和动作声必须写在 visual_content 中对应事件发生的位置，不能在画面内容末尾另列“对白/声音”。',
        '7. 4-5秒镜头内只安排一个主要动作或一次镜头变化。',
        '',
        '输出 JSON 格式：',
        JSON.stringify({
          segments: [
            {
              source_beat_ids: [1],
              coverage_role: '完整覆盖/承接反应/补空镜/转场',
              source_text: '沿用骨架',
              visual_unit: '沿用或补强',
              visual_core: '沿用骨架',
              main_characters: ['人物名'],
              main_action_or_state: '主要动作或状态',
              information_function: '信息功能',
              shot_type_tags: ['类型/OS内心话/画外音信息'],
              has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
              dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
              is_empty_shot: false,
              is_object_shot: false,
              requires_performance: 'none|weak|full',
              segmentation_reason: '沿用或补强',
              merge_or_split_note: '沿用或补强',
              scene_name: '场景名',
              duration_seconds: 5,
              shot_size: '全景/中景/近景/特写/远景等',
              camera_position: '拍摄高度+角度+距离',
              composition: '主体位置、前中后景、留白、引导线',
              camera_movement: '运动方式+速度',
              lighting: '光源方向+色温+阴影位置',
              sound: '现场环境音、动作声；若含 OS/旁白/画外音，保留{原句}并标注画外声来源',
              performance: '人物动作/微表情/台词语气的可见表演；若含 OS，写无嘴型同步的内心声语气',
              visual_content: '完整连续叙事，≥80字；按事件顺序把动作、普通对白、OS/旁白、同步环境声/动作声写在各自发生节点，不另列对白或声音',
              characters: ['出场角色，按顺序'],
            },
          ],
          logs: [],
        }, null, 2),
        '',
        `批次：${batch.index + 1}/${totalBatches}`,
        `导演风格/项目上下文：\n${styleContext}`,
        '',
        `压缩上下文包：\n${contextPackText}`,
        '',
        `场景定义：\n${jsonSnippet(sceneDefinitions, 8000)}`,
        '',
        `已通过拆镜的骨架：\n${jsonSnippet(skeletons, 26000)}`,
      ].join('\n'),
      { ...options, temperature: 0.2, maxTokens: 12000 },
    ),
    options,
    [
      { progress: 0, message: '设计 1/4', detail: '补景别、机位、构图和运镜' },
      { progress: 0, message: '设计 2/4', detail: '补光影、材质、声音和现场环境' },
      { progress: 0, message: '设计 3/4', detail: '补人物动作、微表情和台词语气' },
      { progress: 0, message: '设计 4/4', detail: '整理完整画面内容并检查冲突' },
    ],
  );

  const rows = result.segments || result.shots || result.storyboard_content_table || [];
  const rawRows = Array.isArray(rows) ? rows.filter((row: any) => row && typeof row === 'object') : [];
  const mergedRows = skeletons.map((skeleton, index) => {
    const designed = rawRows[index] || {};
    return {
      ...skeleton,
      ...designed,
      source_beat_ids: normalizeBeatIds(skeleton.source_beat_ids).length ? skeleton.source_beat_ids : designed.source_beat_ids,
      source_text: safeString(skeleton.source_text, safeString(designed.source_text)),
      visual_core: skeleton.forced_beat_split
        ? safeString(designed.visual_core, safeString(skeleton.visual_core))
        : safeString(skeleton.visual_core, safeString(designed.visual_core)),
      scene_name: safeString(skeleton.scene_name, safeString(designed.scene_name)),
      duration_seconds: asNumber(skeleton.duration_seconds, asNumber(designed.duration_seconds, 5)),
    };
  });
  const segments = mergedRows
    .map((row: Record<string, any>, index: number) => normalizeSegment(row, index, batch.index))
    .filter(hasRenderableSegment);
  return {
    segments,
    logs: Array.isArray(result.logs) ? result.logs.filter((item: any) => item && typeof item === 'object') : [],
  };
}

async function generateStoryboardBeatBatch(
  payload: AgentPayload,
  input: {
    batch: ScriptBeatBatch;
    totalBatches: number;
    styleContext: string;
    contextPackText: string;
  },
  options: AgentRunOptions = {},
): Promise<{ batch: ScriptBeatBatch; segments: Record<string, any>[]; sceneDefinitions: Record<string, string>; globalAtmosphere: string; logs: Record<string, any>[] }> {
  const { batch, totalBatches, styleContext, contextPackText } = input;
  try {
    const skeleton = await generateStoryboardSkeletonBatch(payload, { batch, totalBatches, contextPackText }, options);
    if (!skeleton.skeletons.length) throw new Error('骨架智能体没有返回有效镜头');
    const constrainedSkeleton = constrainSegmentsToBeatLimit(skeleton.skeletons, batch);
    const designed = await designStoryboardSkeletonBatch(payload, {
      batch,
      totalBatches,
      skeletons: constrainedSkeleton.segments,
      styleContext,
      contextPackText,
      sceneDefinitions: skeleton.sceneDefinitions,
    }, options);
    if (!designed.segments.length) throw new Error('设计智能体没有返回有效镜头');
    const missingBeatIds = missingBeatIdsForBatch(batch, designed.segments);
    if (missingBeatIds.length) {
      throw new Error(`设计智能体漏覆盖批次事件：${missingBeatIds.map((id) => `#${id}`).join('、')}`);
    }
    const missingDialogueIds = dialogueBeatIdsMissingFromVisualContent(batch, designed.segments);
    if (missingDialogueIds.length) {
      throw new Error(`设计智能体未把对白/OS按事件顺序写入画面内容：${missingDialogueIds.map((id) => `#${id}`).join('、')}`);
    }
    return {
      batch,
      segments: designed.segments,
      sceneDefinitions: skeleton.sceneDefinitions,
      globalAtmosphere: skeleton.globalAtmosphere,
      logs: [
        ...skeleton.logs,
        ...designed.logs,
        ...(constrainedSkeleton.splitCount
          ? [{ level: 'info', message: `程序发现 ${constrainedSkeleton.splitCount} 镜超过 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个剧本事件，已在设计前强制拆分。` }]
          : []),
        { level: 'info', message: `批次 ${batch.index + 1} 使用骨架→设计双智能体完成。` },
      ],
    };
  } catch (error) {
    const fallback = await generateStoryboardFullBeatBatch(payload, {
      batch,
      totalBatches,
      styleContext,
      knownContextText: contextPackText,
    }, options);
    const constrainedFallback = constrainSegmentsToBeatLimit(fallback.segments, batch);
    let fallbackSegments = constrainedFallback.segments;
    let constrainedFallbackLogs: Record<string, any>[] = [];
    if (constrainedFallback.splitCount) {
      const redesigned = await designStoryboardSkeletonBatch(payload, {
        batch,
        totalBatches,
        skeletons: constrainedFallback.segments,
        styleContext,
        contextPackText,
        sceneDefinitions: fallback.sceneDefinitions,
      }, options);
      fallbackSegments = redesigned.segments;
      constrainedFallbackLogs = [
        ...redesigned.logs,
        { level: 'info', message: `回退结果中 ${constrainedFallback.splitCount} 镜超过 ${MAX_SOURCE_BEATS_PER_SEGMENT} 个剧本事件，已强制拆分并重新设计。` },
      ];
    }
    const fallbackMissingBeatIds = missingBeatIdsForBatch(batch, fallbackSegments);
    const fallbackMissingBeatSet = new Set(fallbackMissingBeatIds);
    const fallbackMissingDialogueIds = dialogueBeatIdsMissingFromVisualContent(batch, fallbackSegments)
      .filter((id) => !fallbackMissingBeatSet.has(id));
    if (fallbackMissingDialogueIds.length) {
      throw new Error(`回退生成仍未把对白/OS写入画面内容：${fallbackMissingDialogueIds.map((id) => `#${id}`).join('、')}`);
    }
    return {
      ...fallback,
      segments: fallbackSegments,
      logs: [
        { level: 'warning', message: `批次 ${batch.index + 1} 双智能体失败，已回退完整批次生成：${stringifyError(error)}` },
        ...(fallbackMissingBeatIds.length
          ? [{ level: 'warning', message: `批次 ${batch.index + 1} 回退后仍缺事件：${fallbackMissingBeatIds.map((id) => `#${id}`).join('、')}` }]
          : []),
        ...constrainedFallbackLogs,
        ...fallback.logs,
      ],
    };
  }
}

export async function runWebStoryboardSegmentAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const scriptContent = safeString(payload.script_content ?? payload.script);
  if (!scriptContent) throw new Error('请先输入剧本内容');
  if (!hasRealModel()) return mockSegmentAgent(payload);

  const styleContext = styleContextFromPayload(payload);
  let highestProgress = 15;
  const report = (progress: number, message: string) => {
    highestProgress = Math.max(highestProgress, Math.round(progress));
    options.onProgress?.(highestProgress, message);
  };
  const agentOptions: AgentRunOptions = { ...options, onProgress: report };
  const beats = extractScriptBeats(scriptContent);
  const batches = splitBeatsIntoBatches(
    beats,
    Number(payload.batchMaxBeats || payload.batch_max_beats || 12),
    Number(payload.batchMaxChars || payload.batch_max_chars || 1400),
    Number(payload.maxBatches || payload.max_batches || 999),
  );
  if (!beats.length && !scriptContent.trim()) throw new Error('请先输入剧本内容');

  const logs: Record<string, any>[] = [];
  const segments: Record<string, any>[] = [];
  const sceneDefinitions: Record<string, string> = {};
  let globalAtmosphere = '';
  const contextPackText = storyboardContextPack(payload, styleContext);

  if (batches.length) {
    const concurrency = adaptiveStoryboardConcurrency(payload, batches.length, beats.length);
    report(16, `剧本事件解析完成｜抽取 ${beats.length} 条可见事件，拆成 ${batches.length} 批，并发 ${concurrency} 批，骨架→设计双智能体`);
    let completed = 0;
    const batchResults = await mapLimit(batches, concurrency, async (batch) => {
      const batchOptions: AgentRunOptions = {
        ...agentOptions,
        onProgress: (_progress, message) => {
          const progress = 18 + Math.floor((completed / Math.max(1, batches.length)) * 54);
          report(progress, `并行分镜 ${completed}/${batches.length} 批完成｜批次 ${batch.index + 1}/${batches.length}：${message}`);
        },
      };
      const result = await generateStoryboardBeatBatch(
        payload,
        {
          batch,
          totalBatches: batches.length,
          styleContext,
          contextPackText,
        },
        batchOptions,
      );
      completed += 1;
      const progress = 18 + Math.floor((completed / Math.max(1, batches.length)) * 54);
      report(progress, `并行分镜 ${completed}/${batches.length} 批完成｜批次 ${batch.index + 1} 新增 ${result.segments.length} 镜`);
      return result;
    });

    for (const batchResult of batchResults.sort((a, b) => a.batch.index - b.batch.index)) {
      if (!globalAtmosphere && batchResult.globalAtmosphere) globalAtmosphere = batchResult.globalAtmosphere;
      Object.assign(sceneDefinitions, batchResult.sceneDefinitions);
      for (const segment of batchResult.segments) {
        segments.push(normalizeSegment(segment, segments.length, batchResult.batch.index));
      }
      logs.push(...batchResult.logs);
    }
    report(74, `并行分镜生成完成｜${batches.length} 批合并为 ${segments.length} 镜，进入覆盖检测`);
  } else {
    const chunks = storyboardChunks(scriptContent, Number(payload.max_chars || 5200), Number(payload.max_chunks || 24));
    if (!chunks.length) throw new Error('请先输入剧本内容');
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const baseProgress = 16 + Math.round((chunkIndex / chunks.length) * 58);
      const endProgress = 16 + Math.round(((chunkIndex + 1) / chunks.length) * 58);
      const result = await withProgressHeartbeat(
        () => callAgentJson(
          payload,
          STORYBOARD_SEGMENT_AGENT_RULES,
          [
            '请按完整规则分析以下剧本片段，输出严格 JSON。不得省略任何规则，不得用 Markdown。',
            'OS/旁白/画外音/内心独白是短剧常用叙事信息，必须保留原句含义；不能漏写、删除或只转成表情。',
            '',
            '输出 JSON 格式：',
            JSON.stringify({
              global_atmosphere: '全局氛围画质，完整文本，≥120字',
              scene_definitions: {
                场景名: '时间：xx | 地点：xx | 主光源：方向+色温 | 氛围粒子：xx | 声音环境：xx',
              },
              segments: [
                {
                  scene_id: 'SCENE_01',
                  shot_id: 'SCENE_01_SHOT_001',
                  source_text: '对应原文，不得改写含义',
                  visual_unit: '可拍摄画面单位',
                  visual_core: '唯一画面核心',
                  main_characters: ['人物名'],
                  main_action_or_state: '主要动作或状态，不能写抽象心理',
                  information_function: '本镜让观众获得的信息',
                  shot_type_tags: ['建立环境/人物出场/动作推进/情绪反应/OS内心话/画外音信息/空镜留白等'],
                  has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
                  dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
                  is_empty_shot: false,
                  is_object_shot: false,
                  requires_performance: 'none|weak|full',
                  segmentation_reason: '基于主体/动作/信息/情绪/视线/台词/道具/空镜的拆分理由',
                  merge_or_split_note: '为什么独立或合并',
                  scene_name: '场景定义中存在的场景名',
                  shot_number: 1,
                  duration_seconds: 5,
                  shot_size: '全景/中景/近景/特写/远景等',
                  camera_position: '拍摄高度+角度+距离',
                  composition: '主体位置、前中后景、留白、引导线',
                  camera_movement: '运动方式+速度，不能与固定镜头冲突',
                  lighting: '光源方向+色温+阴影位置',
                  sound: '现场环境音、动作声；若含 OS/旁白/画外音，保留{原句}并标注画外声来源',
                  performance: '人物动作/微表情/台词语气的可见表演；若含 OS，写无嘴型同步的内心声语气',
                  visual_content: '完整连续叙事，≥80字；按事件顺序把动作、普通对白、OS/旁白、同步环境声/动作声写在各自发生节点，不另列对白或声音',
                  characters: ['出场角色，按顺序'],
                },
              ],
              quality_checks: ['已检查的规则项'],
              logs: [],
            }, null, 2),
            '',
            `导演风格/项目上下文：\n${styleContext}`,
            '',
            `压缩上下文包：\n${contextPackText}`,
            '',
            `剧本片段 ${chunkIndex + 1}/${chunks.length}：\n${chunks[chunkIndex]}`,
          ].join('\n'),
          { ...agentOptions, temperature: 0.22 },
        ),
        agentOptions,
        [
          { progress: baseProgress, message: `拆境分镜 ${chunkIndex + 1}/${chunks.length} · 读入规则`, detail: '同步剧本、设定、风格表和资产库上下文' },
          { progress: Math.min(endProgress - 4, baseProgress + 4), message: `拆境分镜 ${chunkIndex + 1}/${chunks.length} · 拆可见动作`, detail: '按主体、动作、信息、情绪、视线和台词对象判断分镜' },
          { progress: Math.min(endProgress - 2, baseProgress + 8), message: `拆境分镜 ${chunkIndex + 1}/${chunks.length} · 抽取要素`, detail: '抽人物、场景、道具、空镜、反应镜和声音线索' },
          { progress: Math.min(endProgress - 1, baseProgress + 12), message: `拆境分镜 ${chunkIndex + 1}/${chunks.length} · 生成内容表`, detail: '补景别、机位、构图、运镜、光影和画面内容' },
        ],
      );

      if (!globalAtmosphere && result.global_atmosphere) globalAtmosphere = safeString(result.global_atmosphere);
      const definitions = result.scene_definitions || result['场景定义'];
      if (definitions && typeof definitions === 'object' && !Array.isArray(definitions)) {
        for (const [key, value] of Object.entries(definitions)) sceneDefinitions[String(key)] = safeString(value);
      }
      const rows = result.segments || result.shots || result['分镜列表'] || result.storyboard_content_table || [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row && typeof row === 'object') segments.push(normalizeSegment(row, segments.length, chunkIndex));
        }
      }
      report(Math.min(80, endProgress), `拆境分镜 ${chunkIndex + 1}/${chunks.length} 完成｜已累计 ${segments.length} 镜，继续处理后续片段`);
      if (Array.isArray(result.logs)) logs.push(...result.logs.filter((item: any) => item && typeof item === 'object'));
    }
  }

  if (!segments.length) throw new Error('拆境分镜智能体没有返回有效镜头');
  report(80, `基础分镜内容表已生成｜共 ${segments.length} 镜，准备进入复审与总检`);
  const initialSegments = normalizeSequentialSegments(segments);
  const initialSceneDefinitions = Object.keys(sceneDefinitions).length ? sceneDefinitions : sceneDefinitionsFromSegments(initialSegments);
  const completed = await continueMissingStoryboardSegments(
    payload,
    {
      segments: initialSegments,
      sceneDefinitions: initialSceneDefinitions,
      globalAtmosphere: globalAtmosphere || '',
      styleContext,
      scriptContent,
    },
    agentOptions,
  );
  logs.push(...completed.logs);
  report(
    81,
    `剧本覆盖检测完成｜精确覆盖 ${completed.coverage.coveredCount}/${completed.coverage.beats.length} 条剧本事件，当前 ${completed.segments.length} 镜`,
  );
  if (completed.coverage.missingBeats.length) {
    const preview = completed.coverage.missingBeats
      .slice(0, 5)
      .map((beat) => `#${beat.index + 1} 行${beat.lineNumber}：${beat.text}`)
      .join('；');
    const message = `分镜内容表未完整覆盖剧本正文：仍缺 ${completed.coverage.missingBeats.length}/${completed.coverage.beats.length} 条剧本事件，未写入完成表。缺失ID：${preview}`;
    logs.push({ level: 'error', message });
    report(99, message);
    throw new Error(message);
  }
  report(100, `分镜内容表生成完成｜${completed.segments.length} 镜，审核可手动运行`);
  const finalSegments = attachDialogueLinesToSegments(
    normalizeSequentialSegments(completed.segments),
    completed.coverage.beats,
  );
  const finalSceneDefinitions = Object.keys(initialSceneDefinitions).length ? initialSceneDefinitions : sceneDefinitionsFromSegments(finalSegments);
  const finalGlobalAtmosphere = globalAtmosphere || '根据前置剧本、设定和导演风格表生成的全局氛围画质：强调可拍摄画面、明确光源、材质纹理、环境粒子、现场声音和人物动作链。';
  const storyboardShots = finalSegments.map(segmentToStoryboardShot);
  return {
    ok: true,
    agent: 'web-storyboard-segment-agent',
    audit_status: 'pending',
    global_atmosphere: finalGlobalAtmosphere,
    scene_definitions: finalSceneDefinitions,
    segments: finalSegments,
    storyboard_content_table: finalSegments,
    internal_storyboard: {
      全局氛围画质: finalGlobalAtmosphere,
      场景定义: finalSceneDefinitions,
      分镜列表: storyboardShots,
    },
    rules_included: [
      'storyboard-team shot-segmenter full split/merge/empty-shot/reaction-shot rules',
      'Seedance 2.0 audio, camera, face-safety, conflict and overload rules',
      'prompt-craft naming-is-not-description and blank-risk rules',
      'web generation-only pass; manual review available separately',
    ],
    logs,
  };
}

export async function runWebStoryboardSegmentReviewAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const scriptContent = safeString(payload.script_content ?? payload.script);
  const styleContext = styleContextFromPayload(payload);
  const inputSegments = attachDialogueLinesToSegments(
    segmentsFromPayload(payload).map((item, index) => normalizeSegment(item, index)),
    extractScriptBeats(scriptContent),
  );
  if (!inputSegments.length) throw new Error('请先提供分镜内容表');
  const sceneDefinitions = payload.scene_definitions || payload.sceneDefinitions || sceneDefinitionsFromSegments(inputSegments);
  const globalAtmosphere = safeString(payload.global_atmosphere || payload.globalAtmosphere);
  options.onProgress?.(10, `分镜审核已开始｜接收 ${inputSegments.length} 镜`);
  const reviewed = await reviewStoryboardSegmentTable(
    payload,
    {
      segments: normalizeSequentialSegments(inputSegments),
      sceneDefinitions,
      globalAtmosphere,
      styleContext,
      scriptContent,
    },
    options,
  );
  const finalized = await finalizeStoryboardContinuity(
    payload,
    {
      segments: reviewed.segments,
      sceneDefinitions: reviewed.sceneDefinitions,
      globalAtmosphere: reviewed.globalAtmosphere,
      styleContext,
    },
    options,
  );
  const finalSegments = attachDialogueLinesToSegments(
    normalizeSequentialSegments(finalized.segments),
    extractScriptBeats(scriptContent),
  );
  const finalSceneDefinitions = Object.keys(finalized.sceneDefinitions).length ? finalized.sceneDefinitions : sceneDefinitionsFromSegments(finalSegments);
  const finalGlobalAtmosphere = finalized.globalAtmosphere || reviewed.globalAtmosphere || globalAtmosphere || '根据前置剧本、设定和导演风格表生成的全局氛围画质：强调可拍摄画面、明确光源、材质纹理、环境粒子、现场声音和人物动作链。';
  options.onProgress?.(100, `分镜审核完成｜${finalSegments.length} 镜`);
  return {
    ok: true,
    agent: 'web-storyboard-segment-review-agent',
    audit_status: 'reviewed',
    global_atmosphere: finalGlobalAtmosphere,
    scene_definitions: finalSceneDefinitions,
    segments: finalSegments,
    storyboard_content_table: finalSegments,
    internal_storyboard: {
      全局氛围画质: finalGlobalAtmosphere,
      场景定义: finalSceneDefinitions,
      分镜列表: finalSegments.map(segmentToStoryboardShot),
    },
    logs: [...reviewed.logs, ...finalized.logs],
  };
}

function mockShotRewriteAgent(payload: AgentPayload): Record<string, any> {
  const rowIndex = Math.max(0, Number(payload.rowIndex ?? payload.shotIndex ?? 0) || 0);
  const current = (payload.row || payload.shot || segmentsFromPayload(payload)[rowIndex] || {}) as Record<string, any>;
  const instruction = safeString(payload.instruction, '根据用户要求优化这一镜');
  const oldVisual = firstText(current, ['visual_content', '画面内容', 'content', 'visual_unit', '画面单位', 'visual_core', '画面核心'], '当前镜头画面内容待补充');
  const rewritten = normalizeSegment({
    ...current,
    visual_core: firstText(current, ['visual_core', '画面核心', 'core'], '单镜修改后的画面核心'),
    visual_content: `${oldVisual}\n单镜修改要求：${instruction}。请在真实模型模式下重新运行以获得完整电影化改写。`,
    segmentation_reason: firstText(current, ['segmentation_reason', '拆分理由', 'reason'], '保留原分镜切分，只按用户要求修改本镜内容'),
  }, rowIndex);
  return {
    ok: true,
    agent: 'web-storyboard-shot-rewrite-agent',
    row: rewritten,
    segment: rewritten,
    logs: [{ level: 'warning', message: '未配置真实 DeepSeek API，已返回本地单镜修改占位结果。' }],
  };
}

function rewriteInstructionAllowsSceneChange(instruction: string): boolean {
  return /换场景|改场景|更换场景|换地点|改地点|更换地点|换到|改到|移到|转到|场景改|地点改|内景|外景/.test(instruction);
}

function rewriteInstructionAllowsCharacterChange(instruction: string): boolean {
  return /换角色|改角色|更换角色|换成.*(男主|女主|人物|角色)|主角改|人物改|角色改|删掉.*角色|增加.*角色/.test(instruction);
}

function rewriteDriftIssues(current: Record<string, any>, candidate: Record<string, any>, instruction: string): string[] {
  const issues: string[] = [];
  const sceneChangeAllowed = rewriteInstructionAllowsSceneChange(instruction);
  const characterChangeAllowed = rewriteInstructionAllowsCharacterChange(instruction);
  const currentScene = safeString(current.scene_name || current.scene_id);
  const candidateScene = safeString(candidate.scene_name || candidate.scene_id);
  if (!sceneChangeAllowed && currentScene && candidateScene && currentScene !== candidateScene) {
    issues.push(`未要求更换场景，但返回场景从「${currentScene}」变成「${candidateScene}」`);
  }
  const currentCharacters = listify(current.characters || current.main_characters);
  const candidateCharacters = listify(candidate.characters || candidate.main_characters);
  if (!characterChangeAllowed && currentCharacters.length && candidateCharacters.length) {
    const candidateSet = new Set(candidateCharacters);
    const hasOverlap = currentCharacters.some((name) => candidateSet.has(name));
    if (!hasOverlap) issues.push(`未要求更换角色，但返回角色从「${currentCharacters.join('、')}」变成「${candidateCharacters.join('、')}」`);
  }
  return issues;
}

export async function runWebStoryboardShotRewriteAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const instruction = safeString(payload.instruction);
  if (!instruction) throw new Error('请先输入这一镜的修改要求');
  const rowIndex = Math.max(0, Number(payload.rowIndex ?? payload.shotIndex ?? 0) || 0);
  const segments = segmentsFromPayload(payload).map((item, index) => normalizeSegment(item, index));
  const currentRaw = (payload.row || payload.shot || segments[rowIndex]) as Record<string, any> | undefined;
  if (!currentRaw || typeof currentRaw !== 'object') throw new Error('请先提供要修改的镜头');
  if (!hasRealModel()) return mockShotRewriteAgent(payload);

  const current = attachDialogueLinesToSegments(
    [normalizeSegment(currentRaw, rowIndex)],
    extractScriptBeats(safeString(payload.script_content ?? payload.script)),
  )[0];
  const previousRow = payload.previousRow && typeof payload.previousRow === 'object'
    ? normalizeSegment(payload.previousRow, Math.max(0, rowIndex - 1))
    : segments[rowIndex - 1] || null;
  const nextRow = payload.nextRow && typeof payload.nextRow === 'object'
    ? normalizeSegment(payload.nextRow, rowIndex + 1)
    : segments[rowIndex + 1] || null;
  const styleContext = styleContextFromPayload(payload);
  const contextPackText = storyboardContextPack(payload, styleContext);
  const compactTableIndex = segments.map((segment, index) => ({
    index,
    shot_number: segment.shot_number ?? index + 1,
    shot_id: segment.shot_id,
    scene_name: segment.scene_name,
    source_beat_ids: segment.source_beat_ids,
    duration_seconds: segment.duration_seconds,
    visual_core: segment.visual_core,
    visual_content: safeString(segment.visual_content).slice(0, 180),
  }));
  const contextWindow = segments
    .slice(Math.max(0, rowIndex - 3), Math.min(segments.length, rowIndex + 4))
    .map((segment, offset) => ({
      index: Math.max(0, rowIndex - 3) + offset,
      row: segment,
    }));
  const preserveIdentity = (candidate: Record<string, any>): Record<string, any> => {
    const normalized = normalizeSegment({ ...current, ...candidate }, rowIndex);
    const keepSceneName = !rewriteInstructionAllowsSceneChange(instruction);
    const keepCharacters = !rewriteInstructionAllowsCharacterChange(instruction);
    return {
      ...normalized,
      scene_id: safeString(candidate.scene_id || current.scene_id) || normalized.scene_id,
      scene_name: keepSceneName ? current.scene_name : normalized.scene_name,
      shot_id: safeString(current.shot_id) || normalized.shot_id,
      shot_number: current.shot_number ?? normalized.shot_number,
      source_beat_ids: Array.isArray(current.source_beat_ids) && current.source_beat_ids.length
        ? current.source_beat_ids
        : normalized.source_beat_ids,
      source_text: safeString(current.source_text) || normalized.source_text,
      dialogue_lines: Array.isArray(current.dialogue_lines) && current.dialogue_lines.length
        ? current.dialogue_lines
        : normalized.dialogue_lines,
      characters: keepCharacters && current.characters?.length ? current.characters : normalized.characters,
      main_characters: keepCharacters && current.main_characters?.length ? current.main_characters : normalized.main_characters,
    };
  };

  options.onProgress?.(15, `单镜修改智能体开始处理第 ${rowIndex + 1} 镜`);
  const firstResult = await callAgentJson(
    payload,
    [
      STORYBOARD_SEGMENT_AGENT_RULES,
      '',
      '你现在执行“单镜修改智能体”。只允许改写目标镜头这一行，不得增删、重排或改写其他镜头。',
      '必须保持前后镜头连续性，保留原 shot_number、shot_id、source_beat_ids、source_text，除非用户明确要求改变。',
      '如果目标镜头 source_text 或当前字段含 OS/旁白/画外音/内心独白，必须保留原句含义，不能删除或改成纯表情。',
      '如果用户没有要求换场景或换角色，禁止把画面改到无关地点，禁止引入无关人物，禁止使用森林、街道、办公室等默认示例替换原镜头。',
      '输出必须是合法 JSON 对象，只返回 row 字段和 quality_checks/logs，不要 Markdown。',
    ].join('\n'),
    [
      '请根据用户修改要求，只重写目标镜头这一行。',
      '',
      '输出 JSON 格式：',
      JSON.stringify({
        row: {
          scene_id: current.scene_id,
          shot_id: current.shot_id,
          source_text: current.source_text,
          source_beat_ids: current.source_beat_ids,
          visual_unit: '可拍摄画面单位',
          visual_core: '唯一画面核心',
          main_characters: ['角色名'],
          main_action_or_state: '主要可见动作或状态',
          information_function: '本镜承担的信息功能',
          shot_type_tags: ['动作推进/情绪反应/物件细节/OS内心话/画外音信息/空镜留白等'],
          has_dialogue: '有台词或OS/旁白/画外音时 true，否则 false',
          dialogue_speaker: ['若含 OS，写角色名OS或旁白'],
          is_empty_shot: false,
          is_object_shot: false,
          requires_performance: 'none|weak|full',
          segmentation_reason: '为什么这一镜仍然独立成立',
          merge_or_split_note: '保持原切分或局部调整说明',
          scene_name: current.scene_name,
          shot_number: current.shot_number,
          duration_seconds: current.duration_seconds,
          shot_size: '景别',
          camera_position: '拍摄高度+角度+距离',
          composition: '主体位置、前中后景、留白、引导线',
          camera_movement: '运动方式+速度，不能与固定镜头冲突',
          lighting: '光源方向+色温+阴影位置',
          sound: '现场环境音、动作声；若含 OS/旁白/画外音，保留{原句}并标注画外声来源',
          performance: '人物动作/微表情/台词语气的可见表演；若含 OS，写无嘴型同步的内心声语气',
          visual_content: '完整连续叙事，至少80字；按事件顺序把动作、普通对白、OS/旁白、同步环境声/动作声写在各自发生节点，不另列对白或声音',
          characters: ['出场角色'],
        },
        quality_checks: ['已检查可拍摄性、连续性、抽象心理、OS/旁白/画外音保留、运镜冲突、时长负载'],
        logs: [],
      }, null, 2),
      '',
      `用户修改要求：\n${instruction}`,
      '',
      `当前目标镜头 rowIndex=${rowIndex}：\n${jsonSnippet(current, 6000)}`,
      '',
      `上一镜：\n${jsonSnippet(previousRow, 3500)}`,
      '',
      `下一镜：\n${jsonSnippet(nextRow, 3500)}`,
      '',
      `当前集剧本：\n${safeString(payload.script_content ?? payload.script).slice(0, 10000)}`,
      '',
      `风格与设定/资产上下文：\n${contextPackText}`,
      '',
      `整张分镜表索引：\n${jsonSnippet(compactTableIndex, 14000)}`,
      '',
      `目标附近上下文窗口：\n${jsonSnippet(contextWindow, 12000)}`,
    ].join('\n'),
    { ...options, temperature: 0.18, maxTokens: 7000 },
  );
  let rawCandidate = normalizeSegment({ ...current, ...((firstResult.row || firstResult.segment || firstResult.shot || firstResult) as Record<string, any>) }, rowIndex);
  let candidate = preserveIdentity(rawCandidate);
  let issues = [...segmentQualityIssues(candidate), ...rewriteDriftIssues(current, rawCandidate, instruction)];

  if (issues.length) {
    options.onProgress?.(70, `单镜修改智能体发现 ${issues.length} 个质量问题，正在自修正`);
    const repaired = await callAgentJson(
      payload,
      [
        STORYBOARD_SEGMENT_AGENT_RULES,
        '',
        '你是单镜质量修正器。只能修正目标镜头 row，不能改其他镜头，必须返回合法 JSON 对象。',
      ].join('\n'),
      [
        `第一次返回仍有问题：${issues.join('；')}`,
        '请只返回修正后的 row，补齐缺失字段，去掉抽象心理和运镜冲突；如果用户没有要求换场景/换角色，必须回到原场景和原角色。',
        `用户修改要求：\n${instruction}`,
        `原始目标镜头：\n${jsonSnippet(current, 8000)}`,
        `当前候选 row：\n${jsonSnippet(candidate, 8000)}`,
        `上一镜：\n${jsonSnippet(previousRow, 3000)}`,
        `下一镜：\n${jsonSnippet(nextRow, 3000)}`,
      ].join('\n\n'),
      { ...options, temperature: 0.12, maxTokens: 6000 },
    );
    rawCandidate = normalizeSegment({ ...current, ...((repaired.row || repaired.segment || repaired.shot || repaired) as Record<string, any>) }, rowIndex);
    candidate = preserveIdentity(rawCandidate);
    issues = [...segmentQualityIssues(candidate), ...rewriteDriftIssues(current, rawCandidate, instruction)];
  }

  if (!hasRenderableSegment(candidate)) throw new Error('单镜修改智能体没有返回有效画面内容');
  const severeDrift = rewriteDriftIssues(current, rawCandidate, instruction);
  if (severeDrift.length) throw new Error(`单镜修改结果偏离目标镜头：${severeDrift.join('；')}`);
  options.onProgress?.(100, `第 ${rowIndex + 1} 镜单镜修改完成`);
  return {
    ok: true,
    agent: 'web-storyboard-shot-rewrite-agent',
    row: candidate,
    segment: candidate,
    quality_issues: issues,
    quality_checks: issues.length ? ['仍建议人工复核：' + issues.join('；')] : ['单镜可拍摄性、连续性和字段完整性已检查'],
    logs: [
      ...(Array.isArray(firstResult.logs) ? firstResult.logs : []),
      ...(issues.length ? [{ level: 'warning', message: `单镜修改后仍建议人工复核：${issues.join('；')}` }] : []),
    ],
  };
}

type StoryboardAssetCategory = '角色' | '场景' | '道具';

type MjProfileEntry = {
  key: string;
  group: string;
  category: string;
  title: string;
  vibe: string;
  code: string;
  parameters: string;
};

type StoryboardAssetCandidate = {
  category: StoryboardAssetCategory;
  name: string;
  aliases: string[];
  brief_cn: string;
  anchors: string;
  character_role_type?: string;
  source_segment_ids: string[];
  source_shot_numbers: number[];
  profile_candidates?: MjProfileEntry[];
};

const MJ_ASSET_RULE_ROOT = path.join(ROOT, 'skills-source', 'MJ资产提示词智能体');
const mjAssetRulesCache = new Map<string, string>();
let mjProfileEntriesCache: MjProfileEntry[] | null = null;

const MJ_PROFILE_MATCH_TERMS = [
  '真人', '实拍', '写实', '电影', '胶片', '摄影', '3D', 'CG', '动漫', '插画', '游戏',
  '科幻', '未来', '赛博', '机甲', '末世', '废墟', '工业', '都市', '古风', '武侠', '仙侠',
  '奇幻', '神话', '恐怖', '惊悚', '生活流', '商业', '时尚', '巨构', '荒漠', '战场', '地下',
  '低饱和', '高饱和', '冷调', '暖调', '青灰', '冷蓝', '冷绿', '橙红', '暗调', '高调',
  '压迫', '冷峻', '沉郁', '荒凉', '肃杀', '恢弘', '宏大', '柔光', '硬光', '逆光', '侧光',
];

function readMjProfileEntries(): MjProfileEntry[] {
  if (mjProfileEntriesCache) return mjProfileEntriesCache;
  const filePath = path.join(MJ_ASSET_RULE_ROOT, 'knowledge', 'MJ码图知识库_轻量索引.tsv');
  const parameterFilePath = path.join(MJ_ASSET_RULE_ROOT, 'knowledge', 'MJ码图知识库_参数索引.tsv');
  if (!fs.existsSync(filePath)) throw new Error('MJ风格库轻量索引缺失，无法选择 profile');
  if (!fs.existsSync(parameterFilePath)) throw new Error('MJ风格库参数索引缺失，无法读取 profile 对应参数');
  const parameterLines = fs.readFileSync(parameterFilePath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const parameterHeaders = (parameterLines.shift() || '').split('\t');
  const parameterColumn = (name: string) => parameterHeaders.indexOf(name);
  const parameterMap = new Map(parameterLines.map((line) => {
    const values = line.split('\t');
    return [safeString(values[parameterColumn('key')]), {
      code: safeString(values[parameterColumn('code')]),
      codeparam: safeString(values[parameterColumn('codeparam')]),
    }] as const;
  }));
  const lines = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const headers = (lines.shift() || '').split('\t');
  const column = (name: string) => headers.indexOf(name);
  mjProfileEntriesCache = lines.map((line): MjProfileEntry | null => {
    const values = line.split('\t');
    const type = safeString(values[column('type')]);
    const codes = safeString(values[column('codes')]);
    const profileCodes = Array.from(codes.matchAll(/--profile\s+([a-z0-9]+)/gi), (match) => match[1]);
    if (!/独码/.test(type) || profileCodes.length !== 1) return null;
    const key = safeString(values[column('key')]);
    const parameterEntry = parameterMap.get(key);
    return {
      key,
      group: safeString(values[column('group')]),
      category: safeString(values[column('category')]),
      title: safeString(values[column('title')]),
      vibe: safeString(values[column('vibe')]),
      code: profileCodes[0],
      parameters: parameterEntry?.code === profileCodes[0] ? parameterEntry.codeparam : '',
    };
  }).filter((entry): entry is MjProfileEntry => Boolean(entry?.key && entry?.code));
  return mjProfileEntriesCache;
}

function profileCandidatesForStoryboardAsset(
  candidate: StoryboardAssetCandidate,
  styleContext: string,
  realismMode: boolean,
): MjProfileEntry[] {
  const query = `${styleContext} ${candidate.name} ${candidate.brief_cn} ${candidate.anchors}`;
  const desiredGroup = candidate.category === '角色' ? 'char' : 'scene';
  const ranked = readMjProfileEntries().map((entry, index) => {
    const text = `${entry.category} ${entry.title} ${entry.vibe}`;
    let score = entry.group === desiredGroup ? 30 : candidate.category === '道具' && entry.group === 'char' ? 8 : -20;
    for (const term of MJ_PROFILE_MATCH_TERMS) {
      if (query.includes(term) && text.includes(term)) score += term.length >= 3 ? 8 : 5;
    }
    if (/真人|实拍|写实|摄影|胶片/.test(query)) {
      if (/真实照片|实拍|写实|胶片|电影/.test(text)) score += 14;
      if (/动漫|2D插画|游戏级CG/.test(text)) score -= 12;
    }
    if (realismMode) {
      if (/真实照片|实拍|胶片|电影/.test(text)) score += 16;
      if (/动漫|2D|游戏级CG|塑感/.test(text)) score -= 18;
    }
    return { entry, score, index };
  }).filter(({ entry }) => entry.group === desiredGroup || (candidate.category === '道具' && entry.group === 'char'));
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked.slice(0, 6).map(({ entry }) => entry);
}

function readMjAssetPromptRules(realismMode: boolean): string {
  const cacheKey = realismMode ? 'realism' : 'normal';
  const cached = mjAssetRulesCache.get(cacheKey);
  if (cached) return cached;
  const files = [
    'agent.md',
    'modules/00-core-contract.md',
    'modules/01-construction-method.md',
    'modules/02-vocabulary.md',
    'modules/03-approach-matrix.md',
    'modules/08-translation-zh.md',
    'modules/11-external-knowledge-routing.md',
    ...(realismMode ? ['modules/12-realism-photography-logic.md'] : []),
  ];
  const sections = files.map((relativePath) => {
    const filePath = path.join(MJ_ASSET_RULE_ROOT, relativePath);
    if (!fs.existsSync(filePath)) throw new Error(`MJ资产提示词智能体规则缺失：${relativePath}`);
    return `\n\n===== ${relativePath} =====\n${fs.readFileSync(filePath, 'utf8')}`;
  });
  const rules = sections.join('').trim();
  mjAssetRulesCache.set(cacheKey, rules);
  return rules;
}

function storyboardAssetCategory(value: unknown): StoryboardAssetCategory | null {
  const text = safeString(value);
  if (/角色|人物|character|person/i.test(text)) return '角色';
  if (/场景|空间|地点|scene|location|environment/i.test(text)) return '场景';
  if (/道具|物件|器具|prop|object/i.test(text)) return '道具';
  return null;
}

function storyboardAssetNameKey(value: unknown, category?: StoryboardAssetCategory): string {
  let text = safeString(value)
    .toLowerCase()
    .replace(/[“”"'`《》【】\[\]]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/(?:角色|人物|场景|道具|资产图|资产)$/g, '');
  if (category === '场景') text = text.replace(/[·｜|/](?:日|夜|白天|夜晚|黄昏|傍晚|清晨|黎明|凌晨|午后)$/g, '');
  return text.replace(/[，,。.!！?？:：;；、_\-—]/g, '');
}

function normalizeStoryboardAssetCandidate(value: any): StoryboardAssetCandidate | null {
  if (typeof value === 'string') value = { name: value };
  if (!value || typeof value !== 'object') return null;
  const category = storyboardAssetCategory(
    value.category || value.type || value.asset_type || value.assetType || value.kind
    || value['类别'] || value['资产类别'] || value['类型'],
  );
  const name = safeString(
    value.name || value.asset_name || value.assetName || value.title
    || value['名称'] || value['资产名称'] || value['规范名称'],
  ).trim();
  if (
    !category
    || !name
    || /^(?:无|未知|待定|人物|角色|场景|道具|图\d+|音频\d+|@图|@音频|\d+|场景\d+)$/i.test(name)
    || (category === '角色' && /^(?:合成音|系统音|广播声?|画外音|旁白|电子音|机械音|AI语音|提示音)$/i.test(name))
  ) return null;
  const aliases = listify(value.aliases || value.alias || value['别名'])
    .map((alias) => safeString(alias).trim())
    .filter((alias) => alias && alias !== name);
  const sourceSegmentIds = listify(value.source_segment_ids || value.segment_ids || value.evidence_segment_ids || value['来源分段'])
    .map((id) => safeString(id).trim())
    .filter(Boolean);
  const sourceShotNumbers = listify(value.source_shot_numbers || value.shot_numbers || value.evidence_shot_numbers || value['来源分镜'])
    .map((shotNumber) => Math.round(asNumber(shotNumber, 0)))
    .filter((shotNumber) => shotNumber > 0);
  return {
    category,
    name,
    aliases: Array.from(new Set(aliases)),
    brief_cn: safeString(value.brief_cn || value.brief || value.description || value['资产简述']).trim(),
    anchors: safeString(value.anchors || value.visual_anchors || value['视觉锚点']).trim(),
    character_role_type: safeString(value.character_role_type || value.role_type || value['角色类型']).trim() || undefined,
    source_segment_ids: Array.from(new Set(sourceSegmentIds)),
    source_shot_numbers: Array.from(new Set(sourceShotNumbers)).sort((a, b) => a - b),
  };
}

function extractedStoryboardAssetRows(result: any): Record<string, any>[] {
  const containers = [result, result?.data, result?.result, result?.output, result?.assets]
    .filter((value, index, values) => value && typeof value === 'object' && values.indexOf(value) === index);
  const directKeys = ['assets', 'asset_list', 'assetList', 'extracted_assets', 'extractedAssets', 'items', 'results'];
  const direct = containers.flatMap((container) => [
    ...(Array.isArray(container) ? container : []),
    ...directKeys.flatMap((key) => Array.isArray(container?.[key]) ? container[key] : []),
  ]);
  const grouped = containers.flatMap((container) => {
    const groupedSources: [StoryboardAssetCategory, unknown][] = [
      ['角色', container?.characters ?? container?.roles ?? container?.people ?? container?.['人物'] ?? container?.['角色']],
      ['场景', container?.scenes ?? container?.locations ?? container?.environments ?? container?.['场景']],
      ['道具', container?.props ?? container?.objects ?? container?.items_props ?? container?.['道具']],
    ];
    return groupedSources.flatMap(([category, values]) => (
      Array.isArray(values)
        ? values.map((value) => typeof value === 'string' ? { category, name: value } : { category, ...(value as Record<string, any>) })
        : []
    ));
  });
  return [...direct, ...grouped]
    .filter((value) => typeof value === 'string' || (value && typeof value === 'object'))
    .map((value) => typeof value === 'string' ? { name: value } : value as Record<string, any>);
}

function mergeStoryboardAssetCandidates(rows: StoryboardAssetCandidate[]): StoryboardAssetCandidate[] {
  const merged: StoryboardAssetCandidate[] = [];
  const mergeKeys = (candidate: StoryboardAssetCandidate): string[] => {
    const keys = [candidate.name, ...candidate.aliases]
      .map((name) => storyboardAssetNameKey(name, candidate.category))
      .filter(Boolean);
    if (candidate.category === '角色') {
      keys.push(...keys.map((key) => key
        .replace(/^(?:两名|两个|三名|三个|一群|多名|数名)/, '')
        .replace(/们$/, '')
        .replace(/喽啰$/, '')));
    }
    return Array.from(new Set(keys.filter(Boolean)));
  };
  const mergeInto = (target: StoryboardAssetCandidate, source: StoryboardAssetCandidate) => {
    target.aliases = Array.from(new Set([...target.aliases, source.name, ...source.aliases].filter((name) => name !== target.name)));
    target.source_segment_ids = Array.from(new Set([...target.source_segment_ids, ...source.source_segment_ids]));
    target.source_shot_numbers = Array.from(new Set([...target.source_shot_numbers, ...source.source_shot_numbers])).sort((a, b) => a - b);
    if (source.brief_cn.length > target.brief_cn.length) target.brief_cn = source.brief_cn;
    if (source.anchors.length > target.anchors.length) target.anchors = source.anchors;
    if (!target.character_role_type && source.character_role_type) target.character_role_type = source.character_role_type;
  };
  for (const candidate of rows) {
    const candidateKeys = mergeKeys(candidate);
    const matchingIndexes = merged.flatMap((item, index) => {
      if (item.category !== candidate.category) return [];
      const itemKeys = mergeKeys(item);
      return candidateKeys.some((key) => itemKeys.includes(key)) ? [index] : [];
    });
    if (!matchingIndexes.length) {
      merged.push({ ...candidate });
      continue;
    }
    const existing = merged[matchingIndexes[0]];
    mergeInto(existing, candidate);
    for (const duplicateIndex of matchingIndexes.slice(1).sort((a, b) => b - a)) {
      mergeInto(existing, merged[duplicateIndex]);
      merged.splice(duplicateIndex, 1);
    }
  }
  for (let index = merged.length - 1; index >= 0; index -= 1) {
    const item = merged[index];
    if (item.category !== '道具') continue;
    const itemKey = storyboardAssetNameKey(item.name, item.category);
    const character = merged.find((candidate) => (
      candidate.category === '角色'
      && [candidate.name, ...candidate.aliases]
        .map((name) => storyboardAssetNameKey(name, candidate.category))
        .includes(itemKey)
    ));
    if (!character) continue;
    mergeInto(character, item);
    merged.splice(index, 1);
  }
  return merged;
}

function deterministicStoryboardAssetsFromPromptSegments(promptSegments: Record<string, any>[]): StoryboardAssetCandidate[] {
  const candidates: StoryboardAssetCandidate[] = [];
  const append = (category: StoryboardAssetCategory, rawName: unknown, segmentId: string, shotNumbers: number[] = []) => {
    const name = safeString(rawName)
      .replace(/^(?:本段)?(?:可复用)?(?:人物|角色|场景|道具)(?:资产)?[：:]?/i, '')
      .replace(/(?:人物|角色|场景|道具|资产)$/i, '')
      .trim();
    if (
      !name
      || /^(?:无|未知|待定|人物|角色|场景|道具|关键道具|人物[A-Z甲乙丙丁\d]+|\d+|场景\d+)$/i.test(name)
      || (category === '角色' && /^(?:合成音|系统音|广播声?|画外音|旁白|电子音|机械音|AI语音|提示音)$/i.test(name))
    ) return;
    candidates.push({
      category,
      name,
      aliases: [],
      brief_cn: '',
      anchors: '',
      source_segment_ids: segmentId ? [segmentId] : [],
      source_shot_numbers: Array.from(new Set(shotNumbers.filter((shotNumber) => shotNumber > 0))).sort((a, b) => a - b),
    });
  };

  for (const [index, segment] of promptSegments.entries()) {
    const segmentId = safeString(segment.segment_id || segment.id, `S${String(index + 1).padStart(2, '0')}`);
    const rows = Array.isArray(segment.rows) ? segment.rows : [];
    for (const row of rows) {
      const shotNumber = Math.round(asNumber(row?.shot_number || row?.source_shot_number, 0));
      const rowShotNumbers = shotNumber > 0 ? [shotNumber] : [];
      listify(row?.characters || row?.main_characters).forEach((name) => append('角色', name, segmentId, rowShotNumbers));
      append('场景', row?.scene_name || row?.scene, segmentId, rowShotNumbers);
    }
    const segmentShotNumbers = rows
      .map((row: any) => Math.round(asNumber(row?.shot_number || row?.source_shot_number, 0)))
      .filter((shotNumber: number) => shotNumber > 0);

    const prompt = safeString(segment.prompt || segment.full_prompt || segment['提示词']);
    const assetSection = prompt.match(/三[、.．]\s*角色、场景、道具设定\s*([\s\S]*?)(?=\n\s*四[、.．]|$)/)?.[1] || '';
    for (const rawLine of assetSection.split(/\n+/)) {
      const line = rawLine.trim();
      if (!line || !/参考\s*@图/i.test(line)) continue;
      const clauses = line.split(/[。；;]/).map((item) => item.trim()).filter(Boolean);
      for (const clause of clauses) {
        const beforeReference = clause.split(/参考\s*@图/i)[0]?.trim();
        if (!beforeReference) continue;
        if (/(?:场景|地点|空间)$/.test(beforeReference) || /场景参考/.test(clause)) {
          append('场景', beforeReference.replace(/(?:场景|地点|空间)$/, ''), segmentId, segmentShotNumbers);
        } else if (/(?:道具|物件|器具)$/.test(beforeReference) || /道具参考/.test(clause)) {
          append('道具', beforeReference.replace(/(?:道具|物件|器具)$/, ''), segmentId, segmentShotNumbers);
        } else {
          append('角色', beforeReference, segmentId, segmentShotNumbers);
        }
      }
    }
  }
  return mergeStoryboardAssetCandidates(candidates);
}

function enrichStoryboardAssetEvidence(
  candidates: StoryboardAssetCandidate[],
  promptSegments: Record<string, any>[],
): StoryboardAssetCandidate[] {
  return candidates.map((candidate) => {
    const names = [candidate.name, ...candidate.aliases].map((name) => safeString(name).trim()).filter(Boolean);
    const sourceSegmentIds = new Set(candidate.source_segment_ids);
    const sourceShotNumbers = new Set(candidate.source_shot_numbers);
    for (const [index, segment] of promptSegments.entries()) {
      const segmentId = safeString(segment.segment_id || segment.id, `S${String(index + 1).padStart(2, '0')}`);
      const rows = Array.isArray(segment.rows) ? segment.rows : [];
      let appearsInSegment = names.some((name) => safeString(segment.prompt).includes(name));
      for (const row of rows) {
        const rowText = [
          row?.scene_name,
          ...listify(row?.characters || row?.main_characters),
          row?.timeline_description,
          row?.description,
          row?.visual_content,
        ].map((value) => safeString(value)).join(' ');
        if (!names.some((name) => rowText.includes(name))) continue;
        appearsInSegment = true;
        const shotNumber = Math.round(asNumber(row?.shot_number || row?.source_shot_number, 0));
        if (shotNumber > 0) sourceShotNumbers.add(shotNumber);
      }
      if (appearsInSegment) sourceSegmentIds.add(segmentId);
    }
    return {
      ...candidate,
      source_segment_ids: Array.from(sourceSegmentIds),
      source_shot_numbers: Array.from(sourceShotNumbers).sort((a, b) => a - b),
    };
  });
}

function promptSegmentsForStoryboardAssets(payload: AgentPayload): Record<string, any>[] {
  const candidates = [
    payload.prompt_segments,
    payload.promptSegments,
    payload.dynamicAgent?.prompt_segments,
    payload.dynamic_agent?.prompt_segments,
    payload.currentDraft?.v3Agents?.dynamic?.prompt_segments,
  ];
  const rows = candidates.find(Array.isArray) || [];
  return rows
    .filter((segment: any) => segment && typeof segment === 'object')
    .map((segment: Record<string, any>, index: number) => ({
      segment_id: safeString(segment.segment_id || segment.id, `S${String(index + 1).padStart(2, '0')}`),
      prompt: safeString(segment.prompt || segment.full_prompt || segment['提示词']).slice(0, 18000),
      rows: Array.isArray(segment.rows)
        ? segment.rows.map((row: any) => ({
          shot_number: row?.shot_number || row?.source_shot_number,
          scene_name: row?.scene_name,
          characters: row?.characters,
          timeline_description: safeString(row?.timeline_description || row?.description || row?.visual_content).slice(0, 1600),
        }))
        : [],
    }))
    .filter((segment: Record<string, any>) => segment.prompt || segment.rows.length);
}

function storyboardAssetNamesMatch(candidate: StoryboardAssetCandidate, asset: Record<string, any>): boolean {
  if (storyboardAssetCategory(asset.category) !== candidate.category) return false;
  const candidateKeys = [candidate.name, ...candidate.aliases]
    .map((name) => storyboardAssetNameKey(name, candidate.category))
    .filter(Boolean);
  const assetKeys = [asset.name, ...(Array.isArray(asset.aliases) ? asset.aliases : [])]
    .map((name) => storyboardAssetNameKey(name, candidate.category))
    .filter(Boolean);
  return candidateKeys.some((candidateKey) => assetKeys.some((assetKey) => (
    candidateKey === assetKey
    || (candidateKey.length >= 3 && assetKey.length >= 3 && (candidateKey.includes(assetKey) || assetKey.includes(candidateKey)))
  )));
}

function splitIntoBatches<T>(items: T[], batchSize: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += batchSize) batches.push(items.slice(index, index + batchSize));
  return batches;
}

function pureMjPromptBody(value: unknown): string {
  return safeString(value)
    .replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/\s+--[a-z][\s\S]*$/i, '')
    .trim();
}

function profileStyleParameters(codeparam: string): string[] {
  const matches = safeString(codeparam).match(
    /--(?:stylize|chaos|weird|exp|quality|sref|sw|sv|seed|iw|s|c|q)\s+[^\s]+|--(?:raw|hd|sd|tile)\b/gi,
  ) || [];
  const seen = new Set<string>();
  return matches.filter((parameter) => {
    const key = safeString(parameter.match(/^--([a-z]+)/i)?.[1]).toLowerCase();
    const canonicalKey = key === 's' ? 'stylize' : key === 'c' ? 'chaos' : key === 'q' ? 'quality' : key;
    if (!canonicalKey || seen.has(canonicalKey)) return false;
    seen.add(canonicalKey);
    return true;
  });
}

function mandatoryMjAssetParameters(category: StoryboardAssetCategory, profile?: MjProfileEntry): string {
  const parameters = [category === '角色' ? '--ar 9:16' : category === '场景' ? '--ar 16:9' : '--ar 1:1'];
  if (profile) parameters.push(...profileStyleParameters(profile.parameters), `--profile ${profile.code}`);
  if (category === '场景') parameters.push('--no human');
  return parameters.join(' ');
}

function normalizeGeneratedStoryboardAsset(value: any, expected: StoryboardAssetCandidate): Record<string, any> | null {
  if (!value || typeof value !== 'object') return null;
  const category = storyboardAssetCategory(value.category || value.type);
  const name = safeString(value.name || value.asset_name).trim();
  if (category !== expected.category || storyboardAssetNameKey(name, category || undefined) !== storyboardAssetNameKey(expected.name, expected.category)) return null;
  let promptEn = pureMjPromptBody(value.prompt_en || value.english_prompt || value.mj_prompt)
    .replace(/[\u3400-\u9fff\uf900-\ufaff]+/g, ' ')
    .replace(/^[\s,，。:：;；·\-]+|[\s,，。:：;；·\-]+$/g, '')
    .replace(/\s{2,}/g, ' ');
  let promptCn = safeString(value.prompt_cn || value.chinese_prompt || expected.brief_cn);
  const rawVariants = value.variants && typeof value.variants === 'object' ? value.variants : {};
  let costumePromptEn = pureMjPromptBody(rawVariants.costume_en || value.costume_en);
  const humanCheckText = promptEn
    .replace(/\bno\s+(?:signs?|traces?)\s+of\s+human(?:\s+(?:presence|activity))?\b/gi, '')
    .replace(/\b(?:no|without|devoid of|free of|empty of|absence of)\s+(?:any\s+)?(?:visible\s+)?(?:people|persons?|humans?|human\s+(?:figures?|presence|activity)|characters?|figures?)\b/gi, '')
    .replace(/\buninhabited(?:\s+by\s+(?:people|humans?))?\b/gi, '');
  const hasHumanSubject = /\b(?:people|persons|humans|crowd|workers|pedestrians|soldiers|travellers|travelers)\b|\b(?:human|character)\s+(?:figure|silhouette|presence)\b|\b(?:a|one|young|old|lone|solitary)\s+(?:person|human|character|figure|man|woman|boy|girl)\b|\b(?:held\s+by|holding)\b/i.test(humanCheckText);
  const isClothedCharacter = expected.category === '角色' && (
    hasHumanSubject
    || /\b(?:clothing|clothes|outfit|costume|garment|jacket|shirt|coat|pants|dress|robe|armor|wearing|wears)\b/i.test(`${promptEn} ${costumePromptEn}`)
  );
  if (isClothedCharacter) {
    const garmentTerms = /\b(?:clothing|clothes|outfit|costume|garments?|jacket|shirt|coat|pants|trousers|dress|robe|armor|armour|cloak|vest|collar|sleeves?|cuffs?|hems?|boots?|shoes?|fabric|textile)\b/i;
    const cleanEnglish = (text: string, allClothing = false) => text
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => {
        if (!allClothing && !garmentTerms.test(sentence)) return sentence;
        return sentence
          .replace(/\b(?:dirty|stained|muddy|mud-stained|dust-covered|grimy|soiled|bloodstained|blood-stained)\b/gi, 'clean, well-kept')
          .replace(/\b(?:dried\s+)?(?:mud|dirt|dust|oil|blood)\s+(?:stains?|smudges?|marks?|coating)\b/gi, 'clean, well-kept fabric')
          .replace(/\b(?:covered|caked|smeared)\s+(?:in|with)\s+(?:mud|dirt|dust|oil|blood)\b/gi, 'clean and well-kept');
      })
      .join(' ');
    promptEn = cleanEnglish(promptEn);
    costumePromptEn = cleanEnglish(costumePromptEn, true);
    promptCn = promptCn
      .replace(/(?:脏污|污渍|泥渍|沾泥|灰尘覆盖|布满灰尘|血渍|油污)/g, '干净整洁')
      .replace(/干涸的干净整洁/g, '干净整洁状态')
      .replace(/可见干净整洁状态/g, '保持干净整洁');
    if (!/\b(?:clean|well-kept|immaculate|neatly maintained|well maintained)\b/i.test(promptEn)) {
      promptEn = `${promptEn.replace(/[.,;\s]+$/, '')}, clean and well-kept clothing`;
    }
    if (costumePromptEn && !/\b(?:clean|well-kept|immaculate|neatly maintained|well maintained)\b/i.test(costumePromptEn)) {
      costumePromptEn = `${costumePromptEn.replace(/[.,;\s]+$/, '')}, clean and well-kept clothing`;
    }
    if (!/(?:干净|整洁)/.test(promptCn)) promptCn = `${promptCn.replace(/[。；;\s]+$/, '')}，服装干净整洁。`;
  }
  const dirtyClothingSentence = `${promptEn} ${costumePromptEn}`
    .split(/(?<=[.!?])\s+/)
    .some((sentence) => (
      /\b(?:clothing|clothes|outfit|costume|garments?|jacket|shirt|coat|pants|trousers|dress|robe|armor|armour|cloak|vest|collar|sleeves?|cuffs?|hems?|boots?|shoes?|fabric|textile)\b/i.test(sentence)
      && /\b(?:dirty|stained|muddy|mud-stained|dust-covered|grimy|soiled|bloodstained|blood-stained|(?:dried\s+)?(?:mud|dirt|dust|oil|blood)\s+(?:stains?|smudges?|marks?|coating))\b/i.test(sentence)
    ));
  const hasDirtyCharacterClothing = isClothedCharacter && (
    dirtyClothingSentence
    || /(?:脏污|污渍|泥渍|沾泥|灰尘覆盖|布满灰尘|血渍|油污)/.test(promptCn)
  );
  if (
    promptEn.length < 40
    || /[\u4e00-\u9fff]/.test(promptEn)
    || /english\s+mj-ready|description\s+only|original\s+name|placeholder/i.test(promptEn)
    || (expected.category !== '角色' && hasHumanSubject)
    || hasDirtyCharacterClothing
  ) return null;
  const requestedProfileCode = safeString(
    value.profile_code || value.profileCode || value.profile?.code
    || safeString(value.parameters).match(/--profile\s+([a-z0-9]+)/i)?.[1],
  ).replace(/^--profile\s+/i, '').trim().split(/\s+/)[0];
  const profile = expected.profile_candidates?.find((entry) => entry.code === requestedProfileCode)
    || expected.profile_candidates?.[0];
  let negativePrompt = safeString(value.negative_prompt || value.negative);
  if (expected.category === '角色') {
    negativePrompt = negativePrompt
      .split(/[,;；]+/)
      .map((item) => item.trim())
      .filter((item) => item && !(
        /\b(?:no|avoid|without)\b/i.test(item)
        && /\bclean\b/i.test(item)
        && /\b(?:clothing|clothes|outfit|costume|garments?|armor|armour|jacket|shirt|coat|pants|trousers|dress|robe|cloak|vest|boots?|shoes?)\b/i.test(item)
      ))
      .join(', ');
  }
  return {
    category: expected.category,
    name: expected.name,
    aliases: expected.aliases,
    brief_cn: safeString(value.brief_cn || value.prompt_cn || expected.brief_cn),
    anchors: safeString(value.anchors || expected.anchors || expected.brief_cn),
    character_role_type: expected.character_role_type,
    source_segment_ids: expected.source_segment_ids,
    source_shot_numbers: expected.source_shot_numbers,
    prompt_cn: promptCn,
    prompt_en: promptEn,
    parameters: mandatoryMjAssetParameters(expected.category, profile),
    ...(profile ? {
      profile_key: profile.key,
      profile_title: profile.title,
      profile_code: profile.code,
      profile_vibe: profile.vibe,
      profile_parameters: profile.parameters,
    } : {}),
    negative_prompt: negativePrompt,
    variants: {
      face_closeup_en: pureMjPromptBody(rawVariants.face_closeup_en || value.face_closeup_en),
      hairstyle_en: pureMjPromptBody(rawVariants.hairstyle_en || value.hairstyle_en),
      costume_en: costumePromptEn,
    },
  };
}

function compactPromptSegmentForAssetExtraction(segment: Record<string, any>): Record<string, any> {
  const prompt = safeString(segment.prompt || segment.prompt_text);
  const referenceSection = safeString(segment.asset_references || segment.assetReferences)
    || safeString(prompt.match(/三、角色、场景、道具设定\s*\n([\s\S]*?)(?=\n\s*四、时间轴详细叙事|$)/)?.[1]);
  const rows = Array.isArray(segment.rows) ? segment.rows : [];
  return {
    segment_id: safeString(segment.segment_id || segment.id),
    asset_references: referenceSection,
    rows: rows.map((row: any) => ({
      source_shot_number: row?.source_shot_number ?? row?.shot_number,
      shot_id: safeString(row?.shot_id),
      scene_name: safeString(row?.scene_name),
      characters: listify(row?.characters || row?.main_characters),
      visual_core: safeString(row?.visual_core).slice(0, 360),
      visual_content: safeString(
        row?.visual_content
        || row?.timeline_description
        || row?.dynamic_description
        || row?.description,
      ).slice(0, 1600),
      source_text: safeString(row?.source_text).slice(0, 600),
    })),
  };
}

async function extractStoryboardAssetsFromPromptSegments(
  payload: AgentPayload,
  promptSegments: Record<string, any>[],
  options: AgentRunOptions,
): Promise<StoryboardAssetCandidate[]> {
  const deterministicCandidates = deterministicStoryboardAssetsFromPromptSegments(promptSegments);
  const evidenceSegments = promptSegments.map(compactPromptSegmentForAssetExtraction);
  const batches = splitIntoBatches(evidenceSegments, 6);
  let completed = 0;
  const batchResults = await mapLimit(batches, Math.min(10, batches.length), async (batch, batchIndex) => {
    const result = await callAgentJson(
      payload,
      [
        '你是枢鹿影元网页内置的「分段资产提取智能体」。',
        '唯一事实来源是本次输入的分段提示词表。不得读取或臆测其他剧本内容。',
        '提取本集实际出现且值得建立可复用视觉资产的人物、场景、道具。合并同一对象的别名。',
        '分段提示词第三部分“角色、场景、道具设定”列出的命名对象都是本段实际需要的资产，必须提取。',
        '“人物斐然参考@图1”必须提取角色“斐然”；“道具锈迹录音笔参考@图2”必须提取道具“锈迹录音笔”。@图/@音频只是不进入资产名称的引用编号，不能因此丢弃编号前的对象。',
        '必须逐行检查 visual_content：录音笔、匕首、铁盒、苔藓灯、枪械、笔记本等可见且影响剧情或连续性的实体，即使第三部分没有单列，也必须作为道具提取。',
        '角色对白标签、旁白、合成音、系统音不是视觉角色；“场景5”“场景9”和纯数字只是上游占位符，不是可用场景资产，禁止提取。',
        '不要把光影、声音、动作、镜头术语、身体部位、抽象概念、单独的@图编号、单独的@音频编号、字幕、临时方位词提取成资产。',
        '角色必须是明确人物/生物/稳定群体；场景必须是可复用空间；道具必须有可见实体与剧情或连续性价值。',
        '只输出合法 JSON 对象。',
      ].join('\n'),
      [
        `这是分段提示词批次 ${batchIndex + 1}/${batches.length}。`,
        '输出格式：',
        JSON.stringify({
          assets: [{
            category: '角色|场景|道具',
            name: '资产规范名称',
            aliases: ['文本中的其他称呼'],
            brief_cn: '只依据分段提示词归纳的资产简述',
            anchors: '必须保持一致的可见外观/空间/材质锚点',
            character_role_type: '主角|配角|反派|路人（非角色留空）',
            source_segment_ids: ['S01'],
            source_shot_numbers: [1, 2],
          }],
        }, null, 2),
        '',
        `分段提示词表：\n${jsonSnippet(batch, 50000)}`,
      ].join('\n'),
      { ...options, thinking: false, temperature: 0.1, maxTokens: 12000 },
    );
    completed += 1;
    options.onProgress?.(10 + Math.floor((completed / Math.max(1, batches.length)) * 22), `资产提取 ${completed}/${batches.length} 批完成`);
    const rows = extractedStoryboardAssetRows(result);
    return rows.map(normalizeStoryboardAssetCandidate).filter((item): item is StoryboardAssetCandidate => Boolean(item));
  });
  return enrichStoryboardAssetEvidence(
    mergeStoryboardAssetCandidates([...deterministicCandidates, ...batchResults.flat()]),
    promptSegments,
  );
}

async function generateMissingStoryboardAssetPrompts(
  payload: AgentPayload,
  candidates: StoryboardAssetCandidate[],
  styleContext: string,
  realismMode: boolean,
  options: AgentRunOptions,
): Promise<Record<string, any>[]> {
  if (!candidates.length) return [];
  const rules = readMjAssetPromptRules(realismMode);
  const profiledCandidates = candidates.map((candidate) => ({
    ...candidate,
    profile_candidates: profileCandidatesForStoryboardAsset(candidate, styleContext, realismMode).slice(0, 1),
  }));
  const batches = splitIntoBatches(profiledCandidates, 4);
  let completed = 0;
  let reportedProgress = 40;
  const assetKey = (item: any) => (
    `${item.category}:${storyboardAssetNameKey(item.name, item.category)}`
  );
  const reportProgress = (progress: number, message: string) => {
    reportedProgress = Math.max(reportedProgress, Math.min(98, progress));
    options.onProgress?.(reportedProgress, message);
  };
  const assetNames = (items: StoryboardAssetCandidate[]) => (
    items.map((item) => `${item.category}「${item.name}」`).join('、')
  );
  const generateBatch = async (batch: StoryboardAssetCandidate[], batchIndex: number, retry = false) => {
    const result = await callAgentJson(
      payload,
      [
        rules,
        '你现在是枢鹿影元的「MJ资产提示词智能体」。只为输入清单中的资产生成提示词，不得增删或改名。',
        '人物按“人物图提示词”硬规则生成正面全身主提示词，并补面部特写、发型、服装三个英文变体；场景按“场景图提示词”硬规则生成16:9无人场景；道具生成单体、无人物、结构和材质清晰的资产图。',
        '除明确标记为“路人”的角色外，主角、配角、反派及未标级的重要命名角色都必须采用高审美、高完成度服装设计。造型要有清晰层次和成套主色/辅色/点缀色关系；层次可由穿搭、剪裁、材质分区、纹理、配件或色彩建立，不强制堆叠多件衣物。简单装束只要轮廓、比例、配色和细节足够好看也可。只有路人允许普通低设计度服装。costume_en 必须兑现同一设计。',
        '“服装干净”是正向生成规则，不是 negative_prompt 排除项：所有人物资产的衣服必须呈现干净、整洁、无泥渍、无污斑、无灰尘覆盖、无油污、无血渍。末世或废土题材也只能通过结构、材质、补丁和设计语言体现，不得把服装写成脏污状态；主提示词与 costume_en 都必须明确 clean, well-kept clothing。',
        '输入中的 profile_candidates 已由代码按类别、题材、写实度、光影和色调选成唯一独码。只吸收其视觉行为，不得编造或替换 profile；程序会把该 code 写入参数，提示词正文不要写 --profile。',
        '场景和道具的 prompt_en 正文禁止出现 person、people、human、man、woman、hand、finger、body、character、figure、held by、holding 等人物或身体词；物体必须自行陈列，禁止被手拿、被人佩戴或被角色使用。',
        'English MJ-ready prompt 必须纯英文且不含任何 -- 参数；参数由程序另存。不要自动添加输入未要求的雨、雾、潮湿、烟尘或体积光。',
        '只输出合法 JSON 对象。',
      ].join('\n\n'),
      [
        retry ? '上一轮漏项或英文提示词不合格。请完整重做下面这些缺失资产。' : `生成批次 ${batchIndex + 1}/${batches.length}。`,
        `模式：${realismMode ? '用户项目已明确启用真人写实/实拍模式' : '正常模式，不得自行启用写实模式'}`,
        `项目导演风格：\n${styleContext}`,
        '必须原样返回每个 category 和 name。输出格式：',
        JSON.stringify({
          assets: [{
            category: '角色|场景|道具',
            name: '输入中的原名',
            anchors: '完善后的视觉锚点',
            prompt_cn: '中文理解版，画面描述，不含参数',
            prompt_en: 'English MJ-ready description only, no flags',
            negative_prompt: '仅写有针对性的排除项',
            variants: {
              face_closeup_en: '角色面部特写英文提示词；非角色留空',
              hairstyle_en: '角色发型资产英文提示词；非角色留空',
              costume_en: '角色服装资产英文提示词；非角色留空',
            },
          }],
        }, null, 2),
        `待生成资产：\n${jsonSnippet(batch, 20000)}`,
      ].join('\n\n'),
      { ...options, temperature: 0.22, maxTokens: 16000 },
    );
    const rows = Array.isArray(result.assets) ? result.assets : [];
    return batch.map((candidate) => {
      const exactRow = rows.find((item: any) => (
        storyboardAssetCategory(item?.category || item?.type) === candidate.category
        && storyboardAssetNameKey(item?.name || item?.asset_name, candidate.category) === storyboardAssetNameKey(candidate.name, candidate.category)
      ));
      const categoryOnlyRow = batch.length === 1
        ? rows.find((item: any) => storyboardAssetCategory(item?.category || item?.type) === candidate.category)
        : undefined;
      const row = exactRow || (categoryOnlyRow ? { ...categoryOnlyRow, category: candidate.category, name: candidate.name } : undefined);
      return normalizeGeneratedStoryboardAsset(row, candidate);
    }).filter((item): item is Record<string, any> => Boolean(item));
  };

  const generateSingleCandidate = async (candidate: StoryboardAssetCandidate, strict: boolean) => {
    const result = await callAgentJson(
      payload,
      strict
        ? [
            rules,
            '你只修复一个仍未通过校验的资产。严格返回所需 JSON 字段，不得省略。',
            'prompt_en 与角色英文变体只能写英文，不得重复中文资产名，不得包含任何 -- 参数。场景和道具只画资产本体，禁止出现人物或被手持。',
            '人物服装以视觉好看为目的并保持 clean, well-kept；简单装束可以，但轮廓、比例、材质与配色必须有设计完成度。',
            '只输出合法 JSON 对象，不要输出数组、解释或 Markdown。',
          ].join('\n\n')
        : [
            rules,
            '你现在只生成一个缺失资产。不得改名，不得省略。',
            '场景和道具必须是无人物的单体资产图；英文正文纯英文且不含 -- 参数。',
            '输入中的 profile_candidates 已由代码选成唯一独码，只吸收其视觉行为，参数由程序加入；非路人角色服装必须高审美且有造型/材质/配色层次，简单装束只要轮廓比例与配色足够好看也可。',
            '“服装干净”是正向生成规则，不写入 negative_prompt：人物衣服必须明确 clean, well-kept，无泥渍、污斑、灰尘覆盖、油污或血渍；主提示词和 costume_en 都要兑现。',
            '只输出合法 JSON 对象，不要输出 assets 数组。',
          ].join('\n\n'),
      [
        `模式：${realismMode ? '真人写实/实拍模式' : '正常模式'}`,
        `项目导演风格：\n${styleContext}`,
        strict
          ? '输出字段：anchors, prompt_cn, prompt_en, negative_prompt, variants。variants 字段包含 face_closeup_en, hairstyle_en, costume_en；非角色可留空。'
          : [
              '输出格式：',
              JSON.stringify({
                anchors: '视觉锚点',
                prompt_cn: '中文理解版提示词',
                prompt_en: 'English MJ-ready description only, no flags',
                negative_prompt: '针对性排除项',
                variants: { face_closeup_en: '', hairstyle_en: '', costume_en: '' },
              }, null, 2),
            ].join('\n'),
        `唯一待生成资产：\n${jsonSnippet(candidate, 8000)}`,
      ].join('\n\n'),
      {
        ...options,
        thinking: false,
        temperature: strict ? 0.12 : 0.18,
        maxTokens: 8000,
      },
    );
    const resultRows = extractedStoryboardAssetRows(result);
    const row = result?.asset && typeof result.asset === 'object'
      ? result.asset
      : resultRows[0] || result?.data?.asset || result?.data || result;
    return normalizeGeneratedStoryboardAsset({ ...row, category: candidate.category, name: candidate.name }, candidate);
  };

  const batchResults = await mapLimit(batches, Math.min(10, batches.length), async (batch, batchIndex) => {
    const generated = await generateBatch(batch, batchIndex);
    let generatedKeys = new Set(generated.map(assetKey));
    let unresolved = batch.filter((candidate) => !generatedKeys.has(assetKey(candidate)));
    if (unresolved.length) {
      reportProgress(
        40 + Math.floor((completed / Math.max(1, batches.length)) * 50),
        `批次 ${batchIndex + 1}/${batches.length} 快速补漏｜${assetNames(unresolved)}`,
      );
      const repaired = await mapLimit(unresolved, Math.min(10, unresolved.length), (candidate) => (
        generateSingleCandidate(candidate, false)
      ));
      generated.push(...repaired.filter((item): item is Record<string, any> => Boolean(item)));
      generatedKeys = new Set(generated.map(assetKey));
      unresolved = batch.filter((candidate) => !generatedKeys.has(assetKey(candidate)));
    }
    if (unresolved.length) {
      reportProgress(
        42 + Math.floor((completed / Math.max(1, batches.length)) * 50),
        `批次 ${batchIndex + 1}/${batches.length} 严格格式修复｜${assetNames(unresolved)}`,
      );
      const repaired = await mapLimit(unresolved, Math.min(10, unresolved.length), (candidate) => (
        generateSingleCandidate(candidate, true)
      ));
      generated.push(...repaired.filter((item): item is Record<string, any> => Boolean(item)));
    }
    completed += 1;
    reportProgress(
      40 + Math.floor((completed / Math.max(1, batches.length)) * 53),
      `MJ资产提示词 ${completed}/${batches.length} 批完成`,
    );
    return Array.from(new Map(generated.map((item) => [assetKey(item), item])).values());
  });
  const generated = batchResults.flat();
  let generatedKeys = new Set(generated.map(assetKey));
  let unresolved = profiledCandidates.filter((candidate) => !generatedKeys.has(assetKey(candidate)));
  if (unresolved.length) {
    reportProgress(97, `最终格式补漏｜${assetNames(unresolved)}`);
    const strictRetryResults = await mapLimit(unresolved, Math.min(10, unresolved.length), (candidate) => (
      generateSingleCandidate(candidate, true)
    ));
    generated.push(...strictRetryResults.filter((item): item is Record<string, any> => Boolean(item)));
    generatedKeys = new Set(generated.map(assetKey));
    unresolved = profiledCandidates.filter((candidate) => !generatedKeys.has(assetKey(candidate)));
  }
  if (unresolved.length) throw new Error(`MJ资产提示词仍缺 ${unresolved.length} 项：${unresolved.map((item) => `${item.category}「${item.name}」`).join('、')}`);
  return Array.from(new Map(generated.map((item) => [assetKey(item), item])).values());
}

export async function runWebStoryboardAssetPromptAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const promptSegments = promptSegmentsForStoryboardAssets(payload);
  if (!promptSegments.length) throw new Error('请先生成当前分集的分段提示词表');
  if (!hasRealModel()) throw new Error('当前后端未配置 DEEPSEEK_API_KEY，无法运行MJ资产提示词智能体');
  options.onProgress?.(6, `读取分段提示词表｜共 ${promptSegments.length} 段`);
  const candidates = await extractStoryboardAssetsFromPromptSegments(payload, promptSegments, options);
  if (!candidates.length) throw new Error('分段提示词表中没有提取到人物、场景或道具资产');

  options.onProgress?.(34, `代码层资产查重｜候选 ${candidates.length} 项`);
  const existingAssets = assetRows(payload.existingAssets || payload.existing_assets || payload.assetLibrary || payload.asset_library);
  const claimedExistingIds = new Set<string>();
  const reusedAssets: Record<string, any>[] = [];
  const missingAssets: StoryboardAssetCandidate[] = [];
  for (const candidate of candidates) {
    const existing = existingAssets.find((asset) => {
      const id = safeString(asset.id);
      return !claimedExistingIds.has(id) && storyboardAssetNamesMatch(candidate, asset);
    });
    if (!existing) {
      missingAssets.push(candidate);
      continue;
    }
    if (existing.id) claimedExistingIds.add(safeString(existing.id));
    reusedAssets.push({
      category: candidate.category,
      name: candidate.name,
      aliases: candidate.aliases,
      existing_asset_id: existing.id,
      existing_asset_name: existing.name,
      source_segment_ids: candidate.source_segment_ids,
      source_shot_numbers: candidate.source_shot_numbers,
    });
  }

  options.onProgress?.(38, `代码层查重完成｜复用 ${reusedAssets.length} 项，仅生成 ${missingAssets.length} 项`);
  const styleContext = styleContextFromPayload(payload);
  const explicitModeText = [
    payload.realismMode,
    payload.realism_mode,
    payload.upstream?.videoType,
    payload.videoType,
  ].map((item) => safeString(item)).join(' ');
  const realismMode = payload.realismMode === true || payload.realism_mode === true || /真人写实|写实模式|实拍模式|真人|live.?action|photoreal/i.test(explicitModeText);
  const generatedAssets = await generateMissingStoryboardAssetPrompts(payload, missingAssets, styleContext, realismMode, options);
  options.onProgress?.(100, `本集资产提示词完成｜复用 ${reusedAssets.length} 项，新生成 ${generatedAssets.length} 项`);
  return {
    ok: true,
    agent: 'web-mj-storyboard-asset-prompt-agent',
    source: 'prompt_segments',
    segment_duration: Number(payload.segmentDuration || payload.segment_duration) === 30 ? 30 : 15,
    prompt_segment_count: promptSegments.length,
    extracted_assets: candidates,
    reused_assets: reusedAssets,
    generated_assets: generatedAssets,
    assets: generatedAssets,
    summary: {
      extracted: candidates.length,
      reused: reusedAssets.length,
      generated: generatedAssets.length,
      profiles_selected: generatedAssets.filter((asset) => safeString(asset.profile_code)).length,
      realism_mode: realismMode,
    },
    rules_included: [
      'MJ资产提示词智能体 agent.md',
      '00-core-contract',
      '01-construction-method',
      '02-vocabulary',
      '03-approach-matrix',
      '08-translation-zh',
      '11-external-knowledge-routing',
      'MJ码图知识库_轻量索引.tsv',
      ...(realismMode ? ['12-realism-photography-logic'] : []),
    ],
  };
}

export async function runWebDynamicDescriptionAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const scriptContent = safeString(payload.script_content ?? payload.script);
  const styleContext = styleContextFromPayload(payload);
  const segmentDuration = promptSegmentDuration(payload);
  const inputSegments = segmentsFromPayload(payload).map((item, index) => normalizeSegment(item, index));
  if (!inputSegments.length && !scriptContent) throw new Error('请先提供剧本或拆境分镜智能体输出');
  if (!hasRealModel()) return mockDynamicAgent(payload);

  let sourceAgent: Record<string, any> | null = null;
  let segments = inputSegments;
  if (!segments.length && scriptContent) {
    options.onProgress?.(20, '分段智能体缺少分镜内容表，正在先生成分镜内容表');
    sourceAgent = await runWebStoryboardSegmentAgent(payload, options);
    segments = Array.isArray(sourceAgent.segments) ? sourceAgent.segments : [];
  }
  if (!segments.length) throw new Error('请先提供剧本或拆境分镜智能体输出');

  const sceneDefinitions = payload.scene_definitions || payload.sceneDefinitions || sourceAgent?.scene_definitions || {};
  const globalAtmosphere = payload.global_atmosphere || payload.globalAtmosphere || sourceAgent?.global_atmosphere || '';
  const assetLibrary = payload.assetLibrary || payload.asset_library || [];
  const logs: Record<string, any>[] = [];
  options.onProgress?.(26, `shot-timer 计时中｜读取 ${segments.length} 镜，按台词、OS、动作链和运镜重算时长`);
  const shotTimer = applyShotTimerToSegments(segments);
  logs.push({
    level: 'info',
    message: `shot-timer 已重算 ${shotTimer.summary.total_shots} 镜：${shotTimer.summary.original_total_time} → ${shotTimer.summary.retimed_total_time}，调整 ${shotTimer.summary.changed_shots} 镜。`,
    details: shotTimer.summary,
  });
  for (const example of (shotTimer.summary.examples || []) as string[]) {
    logs.push({ level: 'info', message: `shot-timer 调整：${example}` });
  }
  const dynamicShots = dynamicShotsFromSegments(shotTimer.segments);
  options.onProgress?.(32, `分段规则 1/4｜shot-timer 已重算 ${dynamicShots.length} 镜，总时长 ${shotTimer.summary.original_total_time} → ${shotTimer.summary.retimed_total_time}，准备 ${segmentDuration}s 分段`);
  let promptSegments = assemblePromptSegments(dynamicShots, segmentDuration, styleContext, assetLibrary);
  options.onProgress?.(40, `分段规则 2/4｜程序已组装 ${promptSegments.length} 个分段的时间轴详细叙事`);

  try {
    const concurrency = adaptiveDynamicConcurrency(payload, promptSegments.length);
    options.onProgress?.(45, `分段智能体并行补全｜${promptSegments.length} 段，${concurrency} 路并发`);
    let completed = 0;
    const metadataResults = await mapLimit(promptSegments, concurrency, async (segment, index) => {
      const result = await enrichPromptSegmentMetadata(
        payload,
        {
          segment,
          styleContext,
          globalAtmosphere,
          sceneDefinitions,
          assetLibrary,
          segmentDuration,
        },
        options,
      );
      completed += 1;
      const progress = 45 + Math.floor((completed / Math.max(1, promptSegments.length)) * 38);
      options.onProgress?.(progress, `分段智能体并行补全 ${completed}/${promptSegments.length} 段｜${segment.segment_id || `S${index + 1}`}`);
      return result;
    });
    const metadata = Object.assign({}, ...metadataResults.map(metadataByPromptSegment));
    if (Object.keys(metadata).length) {
      promptSegments = assemblePromptSegments(dynamicShots, segmentDuration, styleContext, assetLibrary, metadata);
      logs.push({ level: 'info', message: `分段智能体已补充 ${Object.keys(metadata).length}/${promptSegments.length} 段风格与资产引用。` });
    } else {
      logs.push({ level: 'warning', message: '分段智能体没有返回可用分段元数据，已使用程序默认风格与资产引用。' });
    }
    for (const metadataResult of metadataResults) {
      if (Array.isArray(metadataResult.logs)) logs.push(...metadataResult.logs.filter((item: any) => item && typeof item === 'object'));
    }
  } catch (error) {
    logs.push({ level: 'warning', message: `分段元数据补全失败，已保留程序生成的分段提示词：${stringifyError(error)}` });
    options.onProgress?.(84, '分段补全未完成｜已使用程序默认风格与 @引用继续保存');
  }

  options.onProgress?.(100, `分段提示词生成完成｜${dynamicShots.length} 镜，${promptSegments.length} 段，审核可手动运行`);
  const normalizedDynamicShots = dynamicShots.filter((shot: any) => shot && typeof shot === 'object').map((shot: Record<string, any>, index: number) => ({
    ...shot,
    shot_number: shot.shot_number ?? shot['镜头号'] ?? index + 1,
    duration_seconds: asNumber(shot.duration_seconds ?? shot['时长秒'], 5),
    timecode: safeString(shot.timecode, `00:00~${mmss(asNumber(shot.duration_seconds ?? shot['时长秒'], 5))}`),
  }));

  return {
    ok: true,
    agent: 'web-prompt-segment-agent',
    audit_status: 'pending',
    segment_duration: segmentDuration,
    shot_timer: shotTimer.summary,
    retimed_segments: shotTimer.segments,
    dynamic_shots: normalizedDynamicShots.length ? normalizedDynamicShots : dynamicShots,
    prompt_segments: promptSegments,
    segments_15s: segmentDuration === 15 ? promptSegments : [],
    segments_30s: segmentDuration === 30 ? promptSegments : [],
    source_segment_agent: sourceAgent,
    rules_included: [
      'Seedance four-part prompt rules',
      'narrative-integrator dynamic causal-chain rules',
      'prompt-assembler 15s/30s segment rules',
      'prompt-craft naming, blank-risk and motion-continuity rules',
      'web generation-only pass; manual review available separately',
    ],
    logs,
  };
}

export async function runWebDynamicPromptReviewAgent(
  payload: AgentPayload,
  options: AgentRunOptions = {},
): Promise<Record<string, any>> {
  const styleContext = styleContextFromPayload(payload);
  const segmentDuration = promptSegmentDuration(payload);
  const dynamicShots = (Array.isArray(payload.dynamic_shots) ? payload.dynamic_shots : Array.isArray(payload.dynamicShots) ? payload.dynamicShots : [])
    .filter((shot: any) => shot && typeof shot === 'object');
  const promptSegments = (Array.isArray(payload.prompt_segments) ? payload.prompt_segments : Array.isArray(payload.promptSegments) ? payload.promptSegments : [])
    .filter((segment: any) => segment && typeof segment === 'object');
  if (!dynamicShots.length || !promptSegments.length) throw new Error('请先生成分段提示词表');
  options.onProgress?.(10, `动态提示词审核已开始｜${dynamicShots.length} 镜，${promptSegments.length} 段`);
  const reviewed = await reviewDynamicPromptTable(
    payload,
    {
      dynamicShots,
      promptSegments,
      segmentDuration,
      styleContext,
      assetLibrary: payload.assetLibrary || payload.asset_library || [],
    },
    options,
  );
  const reviewedDynamicShots = reviewed.dynamicShots.filter((shot: any) => shot && typeof shot === 'object').map((shot: Record<string, any>, index: number) => ({
    ...shot,
    shot_number: shot.shot_number ?? shot['镜头号'] ?? index + 1,
    duration_seconds: asNumber(shot.duration_seconds ?? shot['时长秒'], 5),
    timecode: safeString(shot.timecode, `00:00~${mmss(asNumber(shot.duration_seconds ?? shot['时长秒'], 5))}`),
  }));
  const reviewedPromptSegments = Array.isArray(reviewed.promptSegments) && reviewed.promptSegments.length
    ? reviewed.promptSegments
    : promptSegments;
  options.onProgress?.(100, `动态提示词审核完成｜${reviewedPromptSegments.length} 段`);
  return {
    ok: true,
    agent: 'web-dynamic-prompt-review-agent',
    audit_status: 'reviewed',
    segment_duration: segmentDuration,
    dynamic_shots: reviewedDynamicShots.length ? reviewedDynamicShots : dynamicShots,
    prompt_segments: reviewedPromptSegments,
    segments_15s: segmentDuration === 15 ? reviewedPromptSegments : [],
    segments_30s: segmentDuration === 30 ? reviewedPromptSegments : [],
    logs: reviewed.logs,
  };
}
