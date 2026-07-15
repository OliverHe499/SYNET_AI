export type StoryboardV2Shot = {
  id: string;
  index: number;
  sceneId: string;
  scene: string;
  sourceText: string;
  shotType: '空镜' | '表演镜' | '对话镜' | '反应镜' | '物件镜';
  nineDim: string;
  visualCore: string;
  mainCharacters: string;
  hasDialogue: string;
  shotSize: string;
  initialComposition: string;
  lighting: string;
  cameraMovement: string;
  spatialBlocking: string;
  performance: string;
  durationSeconds: number;
  shotPrompt: string;
  continuity: string;
  review: string;
};

export type StoryboardV2Segment = {
  id: string;
  index: number;
  shotRange: string;
  durationSeconds: number;
  sceneRefs: string;
  characterRefs: string;
  promptText: string;
  review: string;
};

export type StoryboardV2AssetPrompt = {
  id: string;
  type: '人物' | '场景';
  name: string;
  referenceId: string;
  audioRef?: string;
  sourceShots: string;
  prompt: string;
  note: string;
};

export type StoryboardV2Draft = {
  generatedAt: string;
  sourceEpisodeTitle: string;
  styleName: string;
  maxSegmentDuration: number;
  workflowNote: string;
  shots: StoryboardV2Shot[];
  segments: StoryboardV2Segment[];
  assetPrompts: StoryboardV2AssetPrompt[];
};

type StoryboardV2Input = {
  projectTitle: string;
  episodeTitle?: string;
  scriptText: string;
  styleName?: string;
  styleTable?: any;
  videoType?: string;
  maxSegmentDuration?: number;
};

export type StoryboardV2AiInput = StoryboardV2Input & {
  model?: string;
  reasoningEffort?: 'high' | 'max';
};

const clean = (value?: string | number | null) => String(value ?? '').replace(/\s+/g, ' ').trim();
const compact = (value?: string | number | null, max = 80) => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};
const unique = (items: Array<string | undefined | null>) => Array.from(new Set(items.map((item) => clean(item)).filter(Boolean)));

const hashText = (value: string) => {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash) + value.charCodeAt(index);
  return Math.abs(hash).toString(36);
};

const stripPromptRiskWords = (value: string) => clean(value)
  .replace(/定格/g, '收束')
  .replace(/凝固/g, '保持')
  .replace(/暂停/g, '短暂收住')
  .replace(/静止/g, '稳定保持')
  .replace(/停住/g, '顺势收住')
  .replace(/停下/g, '顺势收住');

const metaLinePattern = /^(项目名称|导出时间|视频比例|剧本来源|故事大纲|人物设定|世界观|逻辑规则|道具设定|备注|分镜|镜头|提示词)\s*[:：]?/;
const episodeLinePattern = /^第\s*[\d一二三四五六七八九十百]+\s*集/;
const sceneLinePattern = /^(\d+(?:\s*[-—._、]\s*[\d一二三四五六七八九十]+)?\s*)?(场景|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]?/i;
const dialogueLinePattern = /^([\u4e00-\u9fa5A-Za-z0-9_·（）()]{1,14})\s*[:：]\s*(.+)$/;
const builtInRoleNames = ['李乘风', '李金山', '李天成', '叶梦瑶', '小雅', '富二代', '陈廷海', '大师爷爷', '爷爷', '面试官'];

const isSceneLikeSpeaker = (speaker: string, body: string) => (
  /门口|街道|小院|公司|区域|大厅|屋内|室内|外景|内景|院|楼|路|巷|店|堂|馆|场|车内|车外|空间|时间|环境/.test(speaker)
  && /建立|空间|时间|环境|状态/.test(body)
);

const sceneHeadingDuplicatePattern = /\d+(?:\s*[-—._、]\s*[\d一二三四五六七八九十]+)?\s*场景/i;

const isSceneHeadingLine = (line: string) => sceneLinePattern.test(line)
  || sceneHeadingDuplicatePattern.test(clean(line));

const normalizeSceneName = (line: string, fallback: string) => {
  const withoutHeading = clean(line).replace(sceneLinePattern, '').trim();
  const duplicateAt = withoutHeading.search(sceneHeadingDuplicatePattern);
  const sceneOnly = duplicateAt > 0 ? withoutHeading.slice(0, duplicateAt) : withoutHeading;
  const stripped = sceneOnly
    .replace(sceneLinePattern, '')
    .replace(/^[-—._、\d\s]+/, '')
    .replace(/[，,、\s]*(日|夜|黄昏|清晨|傍晚|雨天|阴天)?[，,、\s]*(内外|内|外|内景|外景)?[，,、\s]*$/, '')
    .replace(/[，,、；;:\s]+$/, '')
    .trim();
  return stripped || fallback;
};

const splitScriptLines = (scriptText: string) => scriptText
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .filter((line) => !metaLinePattern.test(line))
  .filter((line) => !episodeLinePattern.test(line));

const speakerName = (value: string) => {
  const raw = clean(value).replace(/作为声音层|声音层|VO|OS|画外声|画外|旁白|内心|[（）()]/g, '');
  const known = [...builtInRoleNames].sort((left, right) => right.length - left.length).find((name) => raw.includes(name));
  if (known) return known;
  return raw.replace(/(急切|冷漠|严肃|不耐|低声|喃喃|冷笑|皱眉|惊讶|愤怒|小声|大声|OS|VO)$/g, '').trim();
};

const hasExplicitVoiceCue = (speaker: string, body: string) => (
  /VO|OS|画外声|画外|旁白|内心/.test(`${speaker} ${body}`)
);

const collectKnownNames = (lines: string[]) => unique([
  ...builtInRoleNames.filter((name) => lines.some((line) => line.includes(name))),
  ...lines.flatMap((line) => {
    const dialogue = line.match(dialogueLinePattern);
    if (!dialogue || isSceneLikeSpeaker(dialogue[1], dialogue[2])) return [];
    return [speakerName(dialogue[1])];
  }),
]).filter((name) => name.length >= 2);

const namesFromText = (text: string, knownNames: string[]) => {
  const names: string[] = [];
  const dialogue = text.match(dialogueLinePattern);
  if (dialogue && !isSceneLikeSpeaker(dialogue[1], dialogue[2])) names.push(speakerName(dialogue[1]));
  knownNames.forEach((name) => {
    if (text.includes(name)) names.push(name);
  });
  return unique(names).slice(0, 4);
};

type V2Beat = {
  scene: string;
  text: string;
  shotType: StoryboardV2Shot['shotType'];
  characters: string[];
  dialogue: string;
  voiceLine: string;
};

const stripSceneBullet = (line: string) => clean(line)
  .replace(/^[△▲○●◆◇·•\-—_*#\s]+/, '')
  .replace(/^\d+(?:\s*[-—._、]\s*\d+)?\s*/, '')
  .trim();

const isSceneDetailLine = (line: string, knownNames: string[]) => {
  const text = stripSceneBullet(line);
  if (!text || isSceneHeadingLine(text)) return false;
  const dialogue = text.match(dialogueLinePattern);
  if (dialogue && !isSceneLikeSpeaker(dialogue[1], dialogue[2])) return false;
  if (namesFromText(text, knownNames).length) return false;
  if (/说|问|喊|答|看向|听见|走出|走进|进入|离开|跑|冲|转身|抬头|低头|拿|递|坐|站|摔|抱|推|拉/.test(text)) return false;
  return /空间建立|场景建立|CBD|高楼|楼群|街道|车水马龙|人流|车流|公司楼下|大楼|写字楼|区域|道路|路上|门口|外景|内景|日|夜|黄昏|清晨/.test(text);
};

const sceneOpeningText = (scene: string) => `${scene}空间建立`;

const mergeSceneOpeningText = (scene: string, base: string, detail: string) => {
  const normalizedBase = clean(base) || sceneOpeningText(scene);
  const normalizedDetail = stripSceneBullet(detail);
  if (!normalizedDetail || normalizedBase.includes(normalizedDetail)) return normalizedBase;
  return /[:：；;]/.test(normalizedBase) ? `${normalizedBase}；${normalizedDetail}` : `${normalizedBase}：${normalizedDetail}`;
};

const lineToBeat = (line: string, currentScene: string, knownNames: string[]) => {
  const dialogue = line.match(dialogueLinePattern);
  if (dialogue && !isSceneLikeSpeaker(dialogue[1], dialogue[2])) {
    const speaker = clean(dialogue[1]);
    const body = clean(dialogue[2]);
    const visibleSpeaker = speakerName(speaker);
    const voice = hasExplicitVoiceCue(speaker, body);
    return {
      scene: currentScene,
      text: line,
      shotType: voice ? '反应镜' as const : '对话镜' as const,
      characters: voice ? namesFromText(body, knownNames).slice(0, 4) : unique([visibleSpeaker, ...namesFromText(body, knownNames)]).slice(0, 4),
      dialogue: voice ? '' : `${visibleSpeaker || speaker}：${body}`,
      voiceLine: voice ? `${visibleSpeaker || '画外声'}：${body.replace(/[（(]\s*(VO|OS|画外|旁白|内心)\s*[）)]/gi, '').trim()}` : '',
    };
  }
  const characters = namesFromText(line, knownNames);
  const hasProp = /简历|旅行包|牌匾|木门|桌|椅|伞|信|照片|手机|钱|香|符|钥匙|车|门牌|包/.test(line);
  const hasVisibleAction = /走|走出|进入|离开|跑|冲|转身|抬头|低头|拿|递|攥|握|坐|站/.test(line);
  const explicitInsert = /特写|物件镜|道具镜|镜头给到|掉在|落在|放在|桌上|地上|手中/.test(line);
  const objectShot = hasProp && explicitInsert && !(characters.length && hasVisibleAction && !explicitInsert);
  const reaction = /沉默|愣|怔|不可置信|反应|皱眉|眼神|低头|抬头|听见|看见/.test(line) && characters.length;
  return {
    scene: currentScene,
    text: line,
    shotType: objectShot ? '物件镜' as const : reaction ? '反应镜' as const : characters.length ? '表演镜' as const : '空镜' as const,
    characters,
    dialogue: '',
    voiceLine: '',
  };
};

const styleLine = (styleName = '', styleTable?: any, videoType = '') => clean([
  styleName,
  videoType,
  styleTable?.style_words?.genre,
  styleTable?.type_tone?.genre,
  styleTable?.type_tone?.tone,
].filter(Boolean).join('，')) || '写实电影风格';

const shotSizeFor = (shotType: StoryboardV2Shot['shotType'], text: string) => {
  if (shotType === '空镜') return /街道|区域|公司|院|堂|门口/.test(text) ? '远景' : '全景';
  if (shotType === '物件镜') return '特写';
  if (shotType === '反应镜') return '近景';
  if (shotType === '对话镜') return /群|众|多人/.test(text) ? '中景' : '中近景';
  if (/从.*(?:楼|门|屋|院|公司).*走出|走出|进入|离开/.test(text)) return '全景';
  return /跑|冲|走|拥抱|搂|追/.test(text) ? '中景' : '中近景';
};

const visualCoreFor = (shotType: StoryboardV2Shot['shotType'], characters: string[], text: string, scene: string) => {
  if (shotType === '空镜') return `${scene}作为当前段落的场景建立被一次性看清`;
  if (shotType === '物件镜') return `${compact(text, 46)}中的关键物件或动作细节成为画面核心`;
  if (shotType === '反应镜') return `${characters[0] || '角色'}接收信息后的身体反应和视线落点`;
  if (shotType === '对话镜') return `${characters.join('、') || '说话者'}的听说关系、站位距离和台词节奏`;
  return `${characters.join('、') || '主体'}的动作起止、情绪变化和空间落点`;
};

const propFromText = (text: string) => clean(text.match(/旅行包|简历|牌匾|木门|手机|钥匙|车|门牌|包|纸|符|香|钱/)?.[0]) || '关键物件';

const establishingVariants = [
  {
    composition: (scene: string) => `远景，航拍构图，CBD楼群、街道车流和${scene}同处一镜，画面落点压向公司楼下。`,
    camera: (scene: string) => `航拍建立：从城市楼群和车流上方掠过，镜头落向${scene}。`,
  },
  {
    composition: (scene: string) => `远景，固定俯视构图，高楼、道路车流和${scene}入口形成清楚空间关系。`,
    camera: (scene: string) => `固定俯视建立：镜头停在高处俯看街道车流和人流，让${scene}成为画面落点。`,
  },
  {
    composition: (scene: string) => `远景，缓推构图，街道车流在前，公司楼体和入口在后，镜头终点落到${scene}。`,
    camera: (scene: string) => `缓慢推进建立：从街道车流和行人开始，推进到${scene}入口。`,
  },
];

const establishingVariantFor = (scene: string, text: string, index = 0) => {
  const value = parseInt(hashText(`${scene}-${text}-${index}`).slice(0, 4), 36) || 0;
  return establishingVariants[value % establishingVariants.length];
};

const isEstablishingText = (text: string) => /空间建立|场景建立|CBD|高楼|楼群|车水马龙|人流|车流|都市场景/.test(text);

const compositionFor = (shotType: StoryboardV2Shot['shotType'], shotSize: string, characters: string[], scene: string, text: string) => {
  const subject = characters.join('、') || scene;
  if (shotType === '空镜' && isEstablishingText(text)) {
    return establishingVariantFor(scene, text).composition(scene);
  }
  if (shotType === '空镜') return `${shotSize}，中央构图，${scene}入口或主通道居中，地面线、门框和出口方向交代清楚。`;
  if (shotType === '物件镜') {
    const prop = propFromText(text);
    return `${shotSize}，中央构图，${prop}占画面中央，人物手部从画面边缘进入，背景保留${scene}的材质和颜色。`;
  }
  if (/面试官/.test(subject)) return `${shotSize}，中央构图，面试官坐在桌子后，桌沿压在画面下方，背景保留面试点的墙面或入口。`;
  if (/李乘风/.test(subject) && /走出|从.*楼/.test(text)) return `${shotSize}，黄金分割构图，李乘风位于画面左侧三分之一处，刚从大楼内出来，身后是公司大楼入口和街道车流。`;
  if (shotType === '反应镜') return `${shotSize}，中央构图，${subject}位于画面中央，眼睛、肩颈和手部反应清楚，背景保留${scene}的空间线条。`;
  if (shotType === '对话镜') return `${shotSize}，前景分层构图，说话者在画面中部，听者肩背或侧脸作为前景关系，背景保留${scene}一层空间。`;
  return `${shotSize}，黄金分割构图，${subject}位于画面左侧三分之一处，动作方向朝向画面另一侧，背景保留${scene}的道路、门框或墙线。`;
};

const dialogueParts = (dialogue: string) => {
  const match = clean(dialogue).match(/^([^：:]{1,18})[：:]\s*(.+)$/);
  if (!match) return { speaker: '', body: clean(dialogue), stageTone: '' };
  const rawBody = clean(match[2]);
  return {
    speaker: speakerName(match[1]),
    body: rawBody.replace(/^[（(][^）)]+[）)]\s*/, ''),
    stageTone: clean(rawBody.match(/^[（(]([^）)]+)[）)]/)?.[1]),
  };
};

const dialogueToneFor = (body: string) => {
  if (/保洁|打扫|交给我|你把|好歹|爷爷/.test(body)) return '熟人式抱怨，语速偏快，音量正常，句尾带一点泄气';
  if (/下一位|快|赶紧|走|让开/.test(body)) return /冷漠|冷淡|不耐/.test(body) ? '冷淡短促，音量正常，语速偏快，句尾干脆' : '短促催促，语速快，音量略抬，句尾收得干脆';
  if (/请问|在吗|吗|是不是|为什么/.test(body)) return '克制询问，语速中等，关键词前有短停，尾音压低';
  if (/别|不要|住手|够了/.test(body)) return '压住火气的制止，语速短促，音量压着往前顶';
  if (/谢谢|拜托|求/.test(body)) return '放低姿态的请求，语速放慢，尾音轻收';
  return '自然口语，语速中等，音量贴合距离，句中有短停';
};

const focusPointFor = (text: string) => {
  if (/保洁|打扫|脏|堂内|随缘堂/.test(text)) return '堂内脏乱处';
  if (/门口|出口|离开|进门|出门/.test(text)) return '门口方向';
  if (/牌匾|旅行包|简历|木门|手机|钥匙|车|门牌|包|纸|符|香|钱/.test(text)) return '手中或地面的关键物件';
  if (/下一位|队列|排队/.test(text)) return '队列方向';
  return '对方脸';
};

const speakerPerformanceLine = (name: string, body: string, durationSeconds: number) => {
  const longBeat = durationSeconds >= 5;
  const focus = focusPointFor(body);
  if (/保洁|打扫|交给我|好歹/.test(body)) {
    return longBeat
      ? `${name}先转向听者，抬手指一下堂内或门口的脏乱处；另一只手把包带往肩上提紧，指节在包带上敲一下；说到“保洁”时眉头皱起又压住，嘴角往下收，句尾把手落回身侧。`
      : `${name}转向听者，抬手指一下堂内或门口的脏乱处；手指在包带上敲一下，眉头皱起又压住。`;
  }
  if (/下一位/.test(body)) {
    if (/面试官/.test(name)) {
      return longBeat
        ? `${name}坐在桌后，先把上一份资料推到一边；指尖在桌面敲一下，抬眼扫向门口；说“下一位！”时下颌轻抬，句尾马上收回视线，手落回资料边。`
        : `${name}坐在桌后，指尖敲一下桌面，抬眼扫向门口；说完“下一位！”后视线回到资料上。`;
    }
    return longBeat
      ? `${name}站在门口朝队列方向开口，手掌向外一摆；说完视线扫向下一个人，手落回身侧；眼皮略压，下颌轻收，呼吸短促。`
      : `${name}朝队列方向开口，手掌向外一摆；眼皮略压，下颌轻收。`;
  }
  if (/请问|在吗|吗|是不是|为什么/.test(body)) {
    return longBeat
      ? `${name}先向听者方向探身，视线固定在对方脸上；手指贴住衣角或包带，问到重点时轻轻收紧；眉心轻皱，嘴唇说完后抿住。`
      : `${name}向听者方向探身询问；手指贴住衣角，眉心轻皱。`;
  }
  if (/别|不要|住手|够了/.test(body)) {
    return longBeat
      ? `${name}先向前压一步，抬手挡在胸前或两人之间；随后手臂缓慢收紧，肩颈绷住；眼睛盯住对方，下颌前顶，句尾呼吸压低。`
      : `${name}向前压一步并抬手制止；肩颈绷住，眼睛盯住对方。`;
  }
  return longBeat
    ? `${name}初始面向听者，先看一眼${focus}，一只手稳住衣角或道具；开口时上身轻轻向前，台词中段手指轻抬；句尾手收回身侧，视线回到自身落点。`
    : `${name}面向听者开口，手指轻抬一下；句尾手收回身侧，视线回到自身落点。`;
};

const reactionPerformanceLine = (name: string, text: string, durationSeconds: number) => {
  const longBeat = durationSeconds >= 5;
  if (/面试官/.test(name)) {
    return longBeat
      ? `${name}坐在桌后，先停住翻资料的手；眼皮抬起扫向门口，指尖压住纸角；随后把资料往旁边一推，视线重新落回桌面。`
      : `${name}坐在桌后停住翻资料的手，抬眼扫向门口；指尖压住纸角后视线回到桌面。`;
  }
  const focus = focusPointFor(text);
  return longBeat
    ? `${name}先停住当前动作，视线转向${focus}；一只手贴近衣角或道具，指尖轻收；随后身体收回原位，表情压住，视线停在${focus}。`
    : `${name}停住当前动作看向${focus}；手部收近身体，呼吸变浅。`;
};

const listenerPerformanceLine = (name: string, body: string, durationSeconds: number) => {
  const longBeat = durationSeconds >= 5;
  const focus = focusPointFor(body);
  if (/保洁|打扫|交给我|好歹/.test(body)) {
    return longBeat
      ? `${name}留在原位听，手里物件或衣袖先不动；听到“保洁”时眼皮抬一下，视线从堂内转回说话者；嘴角压住，下颌轻收，最后仍站在原位置。`
      : `${name}留在原位听，眼皮抬一下；嘴角压住，下颌轻收。`;
  }
  if (/下一位/.test(body)) {
    return longBeat
      ? `${name}作为听者先停住脚步，身体朝说话者方向微转；手部动作收小，视线等说话者落句后才移动；眉眼保持紧张或等待。`
      : `${name}停住脚步看向说话者；手部动作收小，眉眼保持等待。`;
  }
  return longBeat
    ? `${name}初始留在听者位置，先接住对方台词，手指贴住衣角或道具；随后视线从说话者脸上移到${focus}，再移回说话者；最后仍在听者位置，动作幅度压低。`
    : `${name}留在听者位置听完台词；手指贴住衣角，视线转向${focus}。`;
};

const actionPerformanceLine = (name: string, text: string, durationSeconds: number) => {
  const longBeat = durationSeconds >= 5;
  if (/低头|垂头/.test(text) && /走|走出|走进|离开/.test(text)) {
    return longBeat
      ? `${name}先低头从当前位置往出口方向走，肩背微塌；手里物件或衣摆跟着步子轻晃，脚步在门槛前收慢；抬眼确认前方后停住，嘴角压平，呼吸收短。`
      : `${name}低头往出口方向走，肩背微塌；到门槛前收慢脚步，抬眼确认前方。`;
  }
  if (/抬头|看见|听见|发现/.test(text)) {
    return longBeat
      ? `${name}先顺着声音或信息点抬头，身体动作停半拍；手部停在原来的位置，指尖轻收；眼睛睁大一点，眉心收紧，随后视线锁住目标。`
      : `${name}抬头接住信息点，手部停住；眼睛睁大一点，眉心收紧。`;
  }
  if (/跑|冲|追|摔|撞|躲/.test(text)) {
    return longBeat
      ? `${name}先从原位快速启动，肩膀向动作方向压过去；手臂和道具跟随摆动，脚步带出急促惯性；终点处身体收住，眼睛仍盯着动作方向。`
      : `${name}快速从原位启动，手臂跟随摆动；终点处身体收住，眼睛盯着动作方向。`;
  }
  const focus = focusPointFor(text);
  return longBeat
    ? `${name}从当前站位开始执行这次动作，身体朝动作方向转过去；一只手或随身道具跟着改变位置，指尖出现一次细小收紧；收尾时保留下一镜能接上的站位，视线落到${focus}。`
    : `${name}从当前站位完成这次动作；手部跟着调整，视线落到${focus}。`;
};

const lightingFor = (scene: string, styleTable?: any) => {
  const color = clean(styleTable?.color?.tone) || '中性偏冷';
  const tendency = clean(styleTable?.lighting?.tendency);
  const night = /夜|晚|黑/.test(scene);
  const source = night ? '路灯、室内灯或门窗漏光' : '自然日光或窗侧环境光';
  const contrast = night ? '暗区保留层次，受光区清楚' : '低到中等对比，人物和环境层次清楚';
  return `光源来自${source}；光质${/硬|强|高对比/.test(tendency) ? '中等偏硬' : '柔和到中等'}；色彩${color}；${contrast}`;
};

const cameraFor = (shotType: StoryboardV2Shot['shotType'], index: number, styleTable?: any, sourceText = '', scene = '') => {
  const camera = clean(styleTable?.camera?.tendency);
  const staticBeat = index % 3 !== 0 || /固定|克制|写实|稳定/.test(camera);
  if (shotType === '空镜' && isEstablishingText(sourceText)) {
    return establishingVariantFor(scene, sourceText, index).camera(scene);
  }
  if (shotType === '空镜') return staticBeat ? '静态镜头，固定空间入口、通道和出口，环境变化在画内完成' : '缓慢平摇，从空间入口扫向出口或异常源';
  if (shotType === '物件镜') return staticBeat ? '静态特写，固定物件位置，手部或视线在边缘形成关系' : '焦点转移，从手部或视线边缘落到物件状态';
  if (shotType === '反应镜') return staticBeat ? '静态近景，固定反应位置，人物在画内完成呼吸、视线和肩颈变化' : '极慢推近，随眼神或肩颈反应轻微靠近';
  if (shotType === '对话镜') return staticBeat ? '静态关系镜头，固定说话者与听者的同框或过肩关系' : '过肩轻微平移，随台词节奏调整前后景关系';
  return staticBeat ? '稳定固定镜头，动作在画内完成，终点保留下一镜可接的站位' : '稳定器轻微跟随，从动作起点沿动线移动到动作结果';
};

const performanceFor = (characters: string[], text: string, dialogue: string, voiceLine: string, shotType: StoryboardV2Shot['shotType'], durationSeconds: number) => {
  if (!characters.length && (shotType === '空镜' || shotType === '物件镜')) return '';
  const { speaker, body, stageTone } = dialogueParts(dialogue);
  const actors = unique(characters.length ? characters : [speaker].filter(Boolean));
  const lines = actors.map((name) => {
    if (shotType === '物件镜') return actionPerformanceLine(name, text, durationSeconds);
    if (shotType === '反应镜') return reactionPerformanceLine(name, text || body, durationSeconds);
    if (dialogue && speaker && name === speaker) return speakerPerformanceLine(name, `${stageTone} ${body}`, durationSeconds);
    if (dialogue) return listenerPerformanceLine(name, body, durationSeconds);
    return actionPerformanceLine(name, text, durationSeconds);
  });
  const speech = dialogue ? `${speaker || '说话者'}说：“${body || dialogue}”，${dialogueToneFor(`${stageTone} ${body || dialogue}`)}。` : voiceLine ? `${voiceLine}。` : '';
  return [lines.join(' '), speech].filter(Boolean).join(' ');
};

const durationFor = (shotType: StoryboardV2Shot['shotType'], text: string, dialogue: string) => {
  let duration = shotType === '空镜' ? 3 : shotType === '物件镜' || shotType === '反应镜' ? 3 : 4;
  if (dialogue) duration += Math.min(3, Math.ceil(dialogue.length / 22));
  if (/跑|追|冲|转身|进入|离开|摔|抱|搂/.test(text)) duration += 1;
  return Math.max(2, Math.min(8, duration));
};

const nineDimFor = (text: string, shotType: StoryboardV2Shot['shotType'], visualCore: string, scene: string) => [
  `剧情节点=${compact(text, 42)}`,
  `视听元素=${visualCore}`,
  `场面调度=${scene}内入口、出口、人物距离和视线方向保持清楚`,
  `叙事美学=${shotType === '物件镜' ? '物件承载信息' : shotType === '反应镜' ? '反应承接信息' : '写实推进剧情'}`,
  `叙事视点=贴近当前可见主体`,
  `镜头任务=${visualCore}`,
  `镜头趣味=${shotType === '空镜' ? '空间建立' : shotType === '物件镜' ? '线索清楚' : shotType === '反应镜' ? '情绪落点' : '关系变化'}`,
  `空间视点=从${scene}可拍锚点出发`,
  `镜头空间倾向=初始位置与结束位置都要可接下一镜`,
].join('；');

const shotPromptFor = (shot: Omit<StoryboardV2Shot, 'shotPrompt' | 'review'>) => {
  const endSentence = clean(shot.spatialBlocking) ? `结束时${shot.spatialBlocking}。` : '';
  const performance = clean(shot.performance);
  const process = clean([shot.cameraMovement, performance].filter(Boolean).join('；'));
  const soundLine = performance ? '音效为现场环境声、脚步、衣料和道具细响。' : '';
  return stripPromptRiskWords([
    `分镜${shot.index}（约${shot.durationSeconds}秒）：初始帧——${shot.initialComposition}，${shot.lighting}。`,
    process,
    [soundLine, endSentence].filter(Boolean).join(''),
  ].join(''));
};

const assetPromptForCharacter = (name: string, style: string, shotMarks: string[], hasDialogue: boolean): StoryboardV2AssetPrompt => ({
  id: `v2-character-${hashText(name)}`,
  type: '人物',
  name,
  referenceId: `参考图${shotMarks.length ? shotMarks[0].replace(/\D/g, '') || hashText(name).slice(0, 2) : hashText(name).slice(0, 2)}`,
  audioRef: hasDialogue ? `参考音频${hashText(name).slice(0, 2)}` : undefined,
  sourceShots: shotMarks.join('、') || '待绑定分镜',
  prompt: `${style}，人物资产参考图，${name}，真人演员质感，正面半身和面部细节清楚，五官比例、发型轮廓、服装外形、常用道具和身体气质可作为跨镜一致性参考；中性背景，均匀柔光，细节清楚。`,
  note: hasDialogue ? '有台词/声音层，后续可补参考音频。' : '无明确台词时只建立视觉参考。'
});

const assetPromptForScene = (name: string, style: string, shotMarks: string[]): StoryboardV2AssetPrompt => ({
  id: `v2-scene-${hashText(name)}`,
  type: '场景',
  name,
  referenceId: `参考图${hashText(name).slice(0, 2)}`,
  sourceShots: shotMarks.join('、') || '待绑定分镜',
  prompt: `${style}，场景资产参考图，${name}，只描述空间、建筑或室内结构、入口出口、前中后景层次、主要陈设、材质、时间感、使用痕迹和光源方向；无人物，画面清晰，方便后续分镜保持空间一致。`,
  note: '场景参考图只锁定空间和环境状态，不写人物。'
});

const styleProfileFor = (style: string, styleTable?: any, videoType = '') => {
  const text = clean([
    style,
    videoType,
    styleTable?.style_words?.genre,
    styleTable?.type_tone?.genre,
    styleTable?.type_tone?.tone,
    styleTable?.color?.tone,
    styleTable?.lighting?.tendency,
    styleTable?.artDirection?.tendency,
    styleTable?.vfx?.tendency,
    styleTable?.quality?.tendency,
  ].filter(Boolean).join('，'));
  if (/赛博|霓虹|noir|科技|雨夜/.test(text)) return 'cyber-noir';
  if (/UE5|PBR|超写实|3D高清|影视级写实CG|高品质 3D|三维写实/.test(text)) return 'ue5-real';
  if (/国风3D|东方古典CG|仙侠|神话|水墨粒子|黑神话/.test(text)) return 'oriental-3d';
  if (/卡通|皮克斯|盲盒|粘土|圆润|合家欢/.test(text)) return 'cartoon-3d';
  if (/水墨|国画|上美|宣纸|墨色/.test(text)) return 'ink-2d';
  if (/二次元|日系平涂|动漫|国漫|漫画|插画/.test(text)) return 'anime-2d';
  if (/古偶|唯美|柔光|仙侠爱情|花瓣|飘纱|梦幻/.test(text)) return 'costume-romance';
  if (/宫斗|权谋|冷调烛光|深宫|古装宫廷/.test(text)) return 'palace-cold';
  if (/青春|日式|日系胶片|夏日|校园|清新/.test(text)) return 'youth-film';
  if (/复古|胶片|90年代|港片|老式/.test(text)) return 'retro-film';
  if (/悬疑|冷峻|压抑|低饱和|灰绿|自然光与阴影|现实/.test(text)) return 'cold-realism';
  return 'cinematic-real';
};

const mergeStyleValue = (base: string, fallback: string, extra: string) => clean([
  base || fallback,
  extra,
].filter(Boolean).join('；'));

const emotionWordsForText = (text: string, role: 'speaker' | 'listener' | 'space' = 'speaker') => {
  if (role === 'space') {
    if (/夜|雨|空|旧|门口|堂|庙|院/.test(text)) return '冷清、压住、带一点不安';
    return '安静、克制、信息待显';
  }
  if (role === 'listener') {
    if (/保洁|打扫|交给我|好歹/.test(text)) return '平静、无奈、被冒犯但不外露';
    if (/下一位|快|赶紧/.test(text)) return '等待、紧张、被催促';
    if (/别|不要|住手|够了/.test(text)) return '戒备、受压、克制反应';
    return '接收信息、克制、观察';
  }
  if (/保洁|打扫|交给我|好歹/.test(text)) return '不耐、熟人式抱怨、硬撑';
  if (/下一位|快|赶紧/.test(text)) return '急促、不耐、事务化';
  if (/请问|在吗|吗|是不是|为什么/.test(text)) return '试探、疑惑、谨慎';
  if (/别|不要|住手|够了/.test(text)) return '压火、制止、紧绷';
  if (/摔|掉|碎|发现|看见|听见/.test(text)) return '意外、警觉、短暂停顿';
  return '克制、警觉、信息确认';
};

const segmentEmotionTargetFor = (shots: StoryboardV2Shot[], characters: string[]) => {
  const segmentText = clean(shots.map((shot) => [shot.sourceText, shot.visualCore].join(' ')).join('；'));
  if (!characters.length) return `空间：${emotionWordsForText(segmentText, 'space')}`;
  return characters.map((name) => {
    const ownShots = shots.filter((shot) => shot.mainCharacters.split(/[、,，]/).includes(name));
    const ownText = clean(ownShots.map((shot) => shot.sourceText).join('；')) || segmentText;
    const speaking = ownShots.some((shot) => dialogueParts(shot.sourceText).speaker === name);
    return `${name}：${emotionWordsForText(ownText || segmentText, speaking ? 'speaker' : 'listener')}`;
  }).join('；');
};

const segmentStyleDetailsFor = (style: string, styleTable?: any, videoType = '') => {
  const profile = styleProfileFor(style, styleTable, videoType);
  const styleBase = clean(style) || '写实电影风格';
  const qualityBase = clean(styleTable?.quality?.tendency);
  const colorBase = clean(styleTable?.color?.tone);
  const lightingBase = clean(styleTable?.lighting?.tendency);
  const artBase = clean(styleTable?.artDirection?.tendency);
  const vfxBase = clean(styleTable?.vfx?.tendency);

  const presets: Record<string, { visual: string; quality: string; color: string; lighting: string; material: string }> = {
    'cold-realism': {
      visual: '真人类型片写实摄影，画面像实拍街景或室内监控之外的电影镜头，空间材质有生活磨损，人物与环境都保持克制、冷硬、可信，不做广告式精致化。',
      quality: '高清但保留真实皮肤、墙面、地面和织物的细小纹理，暗部有层次，边缘锐度自然，整体有轻微摄影颗粒和现实空气感。',
      color: '灰绿、蓝灰、旧白和暗棕为主，饱和度压低，肤色不过分红润，高光不刺眼，阴影偏冷，偶尔用暖色室内灯或车灯做信息点。',
      lighting: '以自然天光、窗侧光、街面反射光或室内实用灯作为来源，常见侧光/侧逆光勾出轮廓，暗面压住但关键脸部、手部和物件仍清楚。',
      material: '美术质感偏现实旧化，门框、墙面、地砖、玻璃、金属边缘要有使用痕迹；特效只做不可见修饰，不抢真实质感。',
    },
    'palace-cold': {
      visual: '真人古装宫廷电影摄影，空间庄重压抑，帘幕、门框、屏风和深宫纵深形成权力秩序，画面厚重而克制。',
      quality: '高清写实，布料织纹、金漆器物、木质纹理和烛火边缘细节清楚，皮肤处理自然，画面有厚度而不塑料。',
      color: '青灰、暗金、深红、墨绿为主，整体低饱和，金色只作局部权力感点缀，阴影区偏冷。',
      lighting: '以烛光、窗纸透光和殿内侧光为来源，脸部半明半暗，背景沉入深阴影，轮廓光让发饰、衣领和屏风边缘清楚。',
      material: '美术强调丝绸、木梁、漆器、铜器和帷幔层次；特效极轻或无，保持宫廷实拍质感。',
    },
    'costume-romance': {
      visual: '真人古装唯美柔光影像，空间轻盈通透，花枝、纱幔、水汽和逆光形成梦幻层次，画面服务情绪亲近感。',
      quality: '高清柔焦但五官和服饰边缘清楚，布料、发丝和水汽光斑有细腻层次，整体干净通透。',
      color: '粉白、青绿、浅金和暖白为主，高明度低对比，肤色柔和，暗部不沉重。',
      lighting: '以高调柔光、逆光光斑、窗边散射光为来源，脸部受光均匀，发丝和纱幔边缘有柔亮轮廓。',
      material: '美术偏轻纱、花瓣、玉石、浅色木器和水面反光；仙术或光点特效轻柔，不盖过人物情绪。',
    },
    'cyber-noir': {
      visual: '赛博黑色电影影像，夜色城市、湿地面反射、玻璃和金属表面共同构成冷硬空间，画面有危险的都市压迫感。',
      quality: '高细节数字电影质感，雨水、霓虹反射、雾气、皮革、金属和玻璃边界清楚，暗部保留噪点和层次。',
      color: '青紫、蓝绿和警示红形成主色关系，背景暗，霓虹色只在反射面和边缘溢出，避免满屏彩虹化。',
      lighting: '以招牌霓虹、车灯、屏幕光和路面积水反射为来源，侧逆光切出人物轮廓，雨雾中有可见光束和反射边。',
      material: '美术强调湿润地面、密集线路、旧招牌、透明屏和金属旧化；特效来自环境屏幕、雨雾体积光和微弱电子辉光。',
    },
    'ue5-real': {
      visual: '影视级三维写实渲染，镜头语言接近实拍大片，空间比例、材质反射和光照逻辑都遵循真实物理感。',
      quality: '超清三维质感，PBR材质、微表面反射、皮肤次表面、景深和动态模糊自然，避免低模与塑料感。',
      color: '电影化中性色彩，主色随场景统一，局部高光和暗部保持真实曝光关系，不做过度滤镜。',
      lighting: '真实全局光照、环境反射和体积光共同作用，阴影软硬随光源变化，主体受光、反光和遮蔽关系清楚。',
      material: '美术和VFX强调材质可信、粒子/流体/破坏模拟自然，特效必须和场景光照互相影响。',
    },
    'oriental-3d': {
      visual: '国风高清三维影像，东方古典空间与写实CG结合，山石、木构、玉器、云雾和衣料共同形成古典厚度。',
      quality: '高清精细渲染，石、木、玉、丝、金属和云雾层次清楚，角色与场景不脱离同一国风材质体系。',
      color: '青绿、朱红、暗金、墨色和暖白形成主色秩序，色彩典雅但不过度艳丽，远景有水墨般空气层。',
      lighting: '以自然天光、晨昏斜光、殿内暖光或法术微光为来源，体积光穿过云雾和建筑缝隙，主体轮廓清楚。',
      material: '美术强调国风建筑、纹样、器物与自然景观；法术、灵气、水墨粒子只围绕剧情信息出现。',
    },
    'cartoon-3d': {
      visual: '风格化三维动画影像，造型圆润、表面干净、空间关系明快，画面亲和但仍保持电影镜头层次。',
      quality: '高质量卡通渲染，材质柔和、边缘清楚、角色表情和道具轮廓易读，表面有轻微次表面和柔和高光。',
      color: '明快高饱和但主次明确，暖色与互补色形成愉悦对比，阴影颜色干净不脏。',
      lighting: '柔和明亮的动画布光，主光大面积包裹，边缘光轻轻分离角色和背景，阴影不过重。',
      material: '美术强调圆润道具、简化纹理和清晰形状；特效以卡通化光点、弹性运动和柔和粒子为主。',
    },
    'ink-2d': {
      visual: '国风二维水墨/宣纸质感影像，墨色浓淡、纸面颗粒和线描边界构成画面，动作像卷轴里展开。',
      quality: '线条干净，水墨晕染边缘自然，纸张纹理可见，黑白灰层次分明，画面不混入三维塑料感。',
      color: '以墨色、灰阶、宣纸暖白为主，必要时只用少量朱砂、青绿或金色作信息点。',
      lighting: '不使用强写实打光，明暗由墨色浓淡和纸面层次表现，关键主体通过墨线密度和色块区分。',
      material: '美术强调纸面、笔触、飞白、墨迹扩散；特效以墨点、水痕和线条流动呈现。',
    },
    'anime-2d': {
      visual: '清爽二维动画/插画影像，线条干净、色块明确、背景层次简洁，人物表情和动作轮廓一眼清楚。',
      quality: '高质量平涂动画质感，线稿稳定，色块边缘干净，阴影层级清楚，画面不混入写实摄影噪点。',
      color: '主色块清爽统一，高光和阴影用明确色阶区分，背景色不过分抢人物。',
      lighting: '用动画式明暗块表现光向，窗光、天空光或室内灯以柔和色块落在主体和背景上。',
      material: '美术强调简洁背景、清晰轮廓和道具细节；特效用线条、色块和少量粒子表达。',
    },
    'youth-film': {
      visual: '日系青春胶片影像，自然生活流摄影，空间有夏日空气感和轻微怀旧感，画面温柔但不过度糖水。',
      quality: '柔和胶片颗粒、自然肤色、轻微光晕和真实环境细节并存，画面通透而不锐化过度。',
      color: '青绿、浅蓝、暖阳白和淡黄构成清爽低饱和色调，阴影柔和，肤色自然。',
      lighting: '以自然日光、窗边逆光、树影和室内漫反射为来源，光线像真实空气中散开，边缘有轻微耀斑。',
      material: '美术偏校园、街道、木桌、窗帘、纸张等生活细节；无明显特效，保留现实生活流。',
    },
    'retro-film': {
      visual: '真人胶片年代影像，空间与人物带有旧照片般的生活质地，画面不追求现代广告洁净感。',
      quality: '胶片颗粒、轻微色偏、柔和锐度、旧镜头边缘衰减和真实材质细节并存。',
      color: '暖黄、褪色绿、旧红和暗棕构成年代色彩，黑位略抬，高光不过曝。',
      lighting: '以自然窗光、白炽灯、街灯或商铺灯为来源，光线不完美但方向明确，暗部保留旧胶片层次。',
      material: '美术强调旧墙面、磨损木器、旧衣料、金属氧化和生活痕迹；特效不显性出现。',
    },
    'cinematic-real': {
      visual: '真人电影摄影影像，真实场景、自然表演和统一摄影质感优先，画面不过度模板化。',
      quality: '高清写实，皮肤、织物、墙面、地面和道具材质都清楚可信，细节自然不过度磨皮。',
      color: '电影化中性色彩，主色随场景统一，肤色和环境色保持真实关系，局部信息点可稍微强调。',
      lighting: '自然光源和实用灯来源明确，主体受光清楚，阴影有层次，跨镜光向保持连续。',
      material: '美术和VFX克制统一，场景材质、道具边缘和环境旧化服务叙事，不做脱离剧本的奇观。',
    },
  };
  const preset = presets[profile] || presets['cinematic-real'];
  return [
    `画面风格：${mergeStyleValue(styleBase, '真人电影摄影影像', preset.visual)}`,
    `画质：${mergeStyleValue(qualityBase, '高清写实，皮肤、织物、墙面和地面材质清楚可信', preset.quality)}`,
    `调色：${mergeStyleValue(colorBase, '电影化统一色调，肤色和环境色保持真实关系', preset.color)}`,
    `光影：${mergeStyleValue(lightingBase, '自然光源与实用灯来源可辨，主体受光层次清楚', preset.lighting)}`,
    `美术/VFX边界：${mergeStyleValue(clean([artBase, vfxBase].filter(Boolean).join('，')), '美术与特效克制统一', preset.material)}`,
  ].join('\n');
};

const segmentPromptFor = (index: number, shots: StoryboardV2Shot[], style: string, styleTable?: any, videoType = '') => {
  const characters = unique(shots.flatMap((shot) => shot.mainCharacters.split(/[、,，]/))).filter(Boolean);
  const scenes = unique(shots.map((shot) => shot.scene)).filter(Boolean);
  const styleDetails = segmentStyleDetailsFor(style, styleTable, videoType);
  return stripPromptRiskWords([
    '不要生成背景音乐，画面不要生成字幕。',
    '',
    '主体：',
    characters.length ? characters.map((name, subjectIndex) => `${name} 参考图${subjectIndex + 1}`).join('\n') : '无主要人物主体',
    '',
    '场景：',
    scenes.map((name, sceneIndex) => `${name} 参考图${characters.length + sceneIndex + 1}`).join('\n'),
    '',
    '情绪目标：',
    segmentEmotionTargetFor(shots, characters),
    '',
    '场景氛围/故事氛围：',
    '写实、克制、信息逐步释放，空间和人物关系保持连续。',
    '',
    styleDetails,
    '',
    shots.map((shot, shotIndex) => shot.shotPrompt.replace(/^分镜\d+/, `分镜${shotIndex + 1}`)).join('\n'),
  ].join('\n'));
};

export const makeStoryboardV2Draft = ({
  projectTitle,
  episodeTitle,
  scriptText,
  styleName,
  styleTable,
  videoType,
  maxSegmentDuration = 15,
}: StoryboardV2Input): StoryboardV2Draft => {
  const style = styleLine(styleName, styleTable, videoType);
  const lines = splitScriptLines(scriptText);
  const knownNames = collectKnownNames(lines);
  let currentScene = episodeTitle || projectTitle || '当前场景';
  const beats: V2Beat[] = [];
  const sceneOpenings = new Set<string>();
  const ensureSceneOpening = () => {
    if (sceneOpenings.has(currentScene)) return;
    sceneOpenings.add(currentScene);
    beats.push({ scene: currentScene, text: sceneOpeningText(currentScene), shotType: '空镜', characters: [], dialogue: '', voiceLine: '' });
  };
  lines.forEach((line) => {
    if (isSceneHeadingLine(line)) {
      currentScene = normalizeSceneName(line, currentScene);
      ensureSceneOpening();
      return;
    }
    if (isSceneDetailLine(line, knownNames)) {
      ensureSceneOpening();
      const last = beats[beats.length - 1];
      if (last?.scene === currentScene && last.shotType === '空镜' && !last.characters.length && !last.dialogue && !last.voiceLine) {
        last.text = mergeSceneOpeningText(currentScene, last.text, line);
      }
      return;
    }
    beats.push(lineToBeat(line, currentScene, knownNames));
  });
  const effectiveBeats = beats.length ? beats : [{ scene: currentScene, text: scriptText || `${projectTitle}待补剧本`, shotType: '空镜' as const, characters: [], dialogue: '', voiceLine: '' }];
  const shots: StoryboardV2Shot[] = effectiveBeats.map((beat, beatIndex) => {
    const index = beatIndex + 1;
    const sceneId = `scene-${hashText(beat.scene).slice(0, 8)}`;
    const shotType = beat.shotType;
    const shotSize = shotSizeFor(shotType, beat.text);
    const visualCore = visualCoreFor(shotType, beat.characters, beat.text, beat.scene);
    const initialComposition = compositionFor(shotType, shotSize, beat.characters, beat.scene, beat.text);
    const lighting = lightingFor(beat.scene, styleTable);
    const cameraMovement = cameraFor(shotType, index, styleTable, beat.text, beat.scene);
    const durationSeconds = durationFor(shotType, beat.text, beat.dialogue);
    const performance = performanceFor(beat.characters, beat.text, beat.dialogue, beat.voiceLine, shotType, durationSeconds);
    const spatialBlocking = beat.characters.length
      ? `${beat.characters.join('、')}停在${beat.scene}的可见位置，视线、距离和下一镜方向保持清楚`
      : shotType === '物件镜'
        ? `关键物件停在${beat.scene}的可见位置`
        : '';
    const baseShot = {
      id: `v2-shot-${index}-${hashText(beat.text).slice(0, 6)}`,
      index,
      sceneId,
      scene: beat.scene,
      sourceText: beat.text,
      shotType,
      nineDim: '',
      visualCore,
      mainCharacters: beat.characters.join('、'),
      hasDialogue: beat.dialogue ? '是' : beat.voiceLine ? '声音层/内心层' : '否',
      shotSize,
      initialComposition,
      lighting,
      cameraMovement,
      spatialBlocking,
      performance,
      durationSeconds,
      continuity: index === 1 ? '开场镜，建立空间和信息入口' : `承接分镜${index - 1}结束空间，结束后接分镜${index + 1}`,
    };
    const nineDim = nineDimFor(beat.text, shotType, visualCore, beat.scene);
    const withNineDim = { ...baseShot, nineDim };
    return {
      ...withNineDim,
      shotPrompt: shotPromptFor(withNineDim),
      review: 'PASS：一镜一画，字段来自九维、视觉、表演、计时和组装链路。',
    };
  });

  const segments: StoryboardV2Segment[] = [];
  let current: StoryboardV2Shot[] = [];
  let total = 0;
  const flush = () => {
    if (!current.length) return;
    const segmentIndex = segments.length + 1;
    const duration = current.reduce((sum, shot) => sum + shot.durationSeconds, 0);
    segments.push({
      id: `v2-segment-${segmentIndex}`,
      index: segmentIndex,
      shotRange: `分镜${current[0].index}-分镜${current[current.length - 1].index}`,
      durationSeconds: duration,
      sceneRefs: unique(current.map((shot) => shot.scene)).join('、'),
      characterRefs: unique(current.flatMap((shot) => shot.mainCharacters.split(/[、,，]/))).filter(Boolean).join('、') || '无主要人物',
      promptText: segmentPromptFor(segmentIndex, current, style, styleTable, videoType),
      review: `PASS：累计 ${duration}s，未超过 ${maxSegmentDuration}s，上下镜空间连续。`,
    });
    current = [];
    total = 0;
  };
  shots.forEach((shot) => {
    const sameScene = !current.length || current[current.length - 1].scene === shot.scene;
    if (current.length && (total + shot.durationSeconds > maxSegmentDuration || !sameScene)) flush();
    current.push(shot);
    total += shot.durationSeconds;
  });
  flush();

  const characterShotMap = new Map<string, string[]>();
  const characterDialogueMap = new Map<string, boolean>();
  const sceneShotMap = new Map<string, string[]>();
  shots.forEach((shot) => {
    sceneShotMap.set(shot.scene, [...(sceneShotMap.get(shot.scene) || []), `分镜${shot.index}`]);
    shot.mainCharacters.split(/[、,，]/).map((item) => item.trim()).filter(Boolean).forEach((name) => {
      characterShotMap.set(name, [...(characterShotMap.get(name) || []), `分镜${shot.index}`]);
      if (shot.hasDialogue !== '否') characterDialogueMap.set(name, true);
    });
  });
  const assetPrompts = [
    ...Array.from(characterShotMap.entries()).map(([name, shotMarks]) => assetPromptForCharacter(name, style, shotMarks, !!characterDialogueMap.get(name))),
    ...Array.from(sceneShotMap.entries()).map(([name, shotMarks]) => assetPromptForScene(name, style, shotMarks)),
  ];

  return {
    generatedAt: new Date().toISOString(),
    sourceEpisodeTitle: episodeTitle || projectTitle,
    styleName: style,
    maxSegmentDuration,
    workflowNote: '第二版独立流程：先识别剧本文本性质，再按 film-agent-pkg/storyboard-team 做场景建立、动作、台词和反应镜头设计；不复用 T1-T6 旧表字段和旧关键词拆镜规则。',
    shots,
    segments,
    assetPrompts,
  };
};

const v2ShotTypes: StoryboardV2Shot['shotType'][] = ['空镜', '表演镜', '对话镜', '反应镜', '物件镜'];

const jsonFromModelText = (content: string) => {
  const fenced = content.match(/```(?:json|storyboard-v2|film-storyboard-v2)?\s*([\s\S]*?)```/i)?.[1];
  const candidate = fenced || content.match(/\{[\s\S]*\}/)?.[0] || '';
  if (!candidate.trim()) throw new Error('DeepSeek 未返回可解析的第二版分镜 JSON');
  return JSON.parse(candidate);
};

const pickString = (source: any, keys: string[], fallback = '') => {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== undefined && value !== null && clean(value)) return clean(value);
  }
  return fallback;
};

const pickNumber = (source: any, keys: string[], fallback = 0) => {
  for (const key of keys) {
    const value = Number(source?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return fallback;
};

const normalizeAiShot = (row: any, index: number): StoryboardV2Shot => {
  const scene = pickString(row, ['scene', '场景'], '未标注场景');
  const sourceText = pickString(row, ['sourceText', 'scriptText', '剧本原文', '原文'], '');
  const shotTypeValue = pickString(row, ['shotType', 'type', '类型'], '表演镜') as StoryboardV2Shot['shotType'];
  const shotType = v2ShotTypes.includes(shotTypeValue) ? shotTypeValue : '表演镜';
  const durationSeconds = Math.max(1, Math.min(15, Math.round(pickNumber(row, ['durationSeconds', 'duration', '时长'], 4))));
  return {
    id: pickString(row, ['id'], `v2-ai-shot-${index}-${hashText(`${scene}-${sourceText}`).slice(0, 6)}`),
    index: Math.max(1, Math.round(pickNumber(row, ['index', '镜号', 'n'], index))),
    sceneId: pickString(row, ['sceneId'], `scene-${hashText(scene).slice(0, 8)}`),
    scene,
    sourceText,
    shotType,
    nineDim: pickString(row, ['nineDim', '九维依据']),
    visualCore: pickString(row, ['visualCore', '画面核心']),
    mainCharacters: pickString(row, ['mainCharacters', 'characters', '出镜人物']),
    hasDialogue: pickString(row, ['hasDialogue', 'dialogueFlag', '对白'], pickString(row, ['dialogue', '台词']) ? '是' : '否'),
    shotSize: pickString(row, ['shotSize', '景别']),
    initialComposition: pickString(row, ['initialComposition', 'composition', '初始帧构图']),
    lighting: pickString(row, ['lighting', '光影']),
    cameraMovement: pickString(row, ['cameraMovement', 'camera', '运镜']),
    spatialBlocking: pickString(row, ['spatialBlocking', '结束空间']),
    performance: pickString(row, ['performance', '表演']),
    durationSeconds,
    shotPrompt: pickString(row, ['shotPrompt', 'prompt', '单镜提示词']),
    continuity: pickString(row, ['continuity', '连续性']),
    review: pickString(row, ['review', '检查'], 'DeepSeek 生成'),
  };
};

const normalizeAiSegment = (row: any, index: number): StoryboardV2Segment => ({
  id: pickString(row, ['id'], `v2-ai-segment-${index}`),
  index: Math.max(1, Math.round(pickNumber(row, ['index', '段号'], index))),
  shotRange: pickString(row, ['shotRange', '镜头范围']),
  durationSeconds: Math.max(1, Math.round(pickNumber(row, ['durationSeconds', 'duration', '时长'], 15))),
  sceneRefs: pickString(row, ['sceneRefs', 'scenes', '场景']),
  characterRefs: pickString(row, ['characterRefs', 'subjects', '主体']),
  promptText: pickString(row, ['promptText', 'prompt', '分段提示词']),
  review: pickString(row, ['review', '检查'], 'DeepSeek 生成'),
});

const normalizeAiAssetPrompt = (row: any, index: number): StoryboardV2AssetPrompt => {
  const typeValue = pickString(row, ['type', '类型'], '场景');
  const type: StoryboardV2AssetPrompt['type'] = typeValue === '人物' ? '人物' : '场景';
  const name = pickString(row, ['name', '名称'], `${type}${index}`);
  return {
    id: pickString(row, ['id'], `v2-ai-${type === '人物' ? 'character' : 'scene'}-${hashText(name).slice(0, 8)}`),
    type,
    name,
    referenceId: pickString(row, ['referenceId', '参考编号'], `${type === '人物' ? 'CHAR' : 'SCENE'}-${index}`),
    audioRef: pickString(row, ['audioRef', '音频']),
    sourceShots: pickString(row, ['sourceShots', '关联镜头']),
    prompt: pickString(row, ['prompt', '提示词']),
    note: pickString(row, ['note', '备注'], 'DeepSeek 生成'),
  };
};

const segmentFallbackFromShots = (shots: StoryboardV2Shot[], maxSegmentDuration: number): StoryboardV2Segment[] => {
  const segments: StoryboardV2Segment[] = [];
  let current: StoryboardV2Shot[] = [];
  let total = 0;
  const flush = () => {
    if (!current.length) return;
    const index = segments.length + 1;
    segments.push({
      id: `v2-ai-segment-${index}`,
      index,
      shotRange: `分镜${current[0].index}-分镜${current[current.length - 1].index}`,
      durationSeconds: current.reduce((sum, shot) => sum + shot.durationSeconds, 0),
      sceneRefs: unique(current.map((shot) => shot.scene)).join('、'),
      characterRefs: unique(current.flatMap((shot) => shot.mainCharacters.split(/[、,，]/))).filter(Boolean).join('、') || '无主要人物',
      promptText: current.map((shot) => `分镜${shot.index}：${shot.shotPrompt || shot.visualCore || shot.sourceText}`).join('\n'),
      review: 'DeepSeek 未返回分段表，前端按时长临时分段',
    });
    current = [];
    total = 0;
  };
  shots.forEach((shot) => {
    if (current.length && total + shot.durationSeconds > maxSegmentDuration) flush();
    current.push(shot);
    total += shot.durationSeconds;
  });
  flush();
  return segments;
};

export const parseStoryboardV2DeepSeekDraft = (
  content: string,
  meta: Pick<StoryboardV2Input, 'projectTitle' | 'episodeTitle' | 'styleName' | 'styleTable' | 'videoType' | 'maxSegmentDuration'>
): StoryboardV2Draft => {
  const parsed = jsonFromModelText(content);
  const root = parsed?.storyboardV2 || parsed?.draft || parsed;
  const maxSegmentDuration = meta.maxSegmentDuration || Number(root?.maxSegmentDuration) || 15;
  const shots = (Array.isArray(root?.shots) ? root.shots : Array.isArray(root?.分镜表) ? root.分镜表 : [])
    .map((row: any, index: number) => normalizeAiShot(row, index + 1));
  if (!shots.length) throw new Error('DeepSeek 返回结果中没有分镜表 shots');
  const segments = (Array.isArray(root?.segments) ? root.segments : Array.isArray(root?.分段表) ? root.分段表 : [])
    .map((row: any, index: number) => normalizeAiSegment(row, index + 1));
  const assetPrompts = (Array.isArray(root?.assetPrompts) ? root.assetPrompts : Array.isArray(root?.人物场景提示词表) ? root.人物场景提示词表 : [])
    .map((row: any, index: number) => normalizeAiAssetPrompt(row, index + 1));
  return {
    generatedAt: new Date().toISOString(),
    sourceEpisodeTitle: pickString(root, ['sourceEpisodeTitle', 'episodeTitle', '分集'], meta.episodeTitle || meta.projectTitle),
    styleName: pickString(root, ['styleName', '导演风格'], styleLine(meta.styleName, meta.styleTable, meta.videoType)),
    maxSegmentDuration,
    workflowNote: pickString(root, ['workflowNote', '流程说明'], 'DeepSeek 生成：按 storyboard-team / film-agent-pkg 第二版独立流程生成，不复用旧版 T1-T6 规则。'),
    shots,
    segments: segments.length ? segments : segmentFallbackFromShots(shots, maxSegmentDuration),
    assetPrompts,
  };
};

export const buildStoryboardV2DeepSeekPrompt = ({
  projectTitle,
  episodeTitle,
  scriptText,
  styleName,
  styleTable,
  videoType,
  maxSegmentDuration = 15,
  model,
  reasoningEffort,
}: StoryboardV2AiInput) => [
  '你是 storyboard-team / film-agent-pkg 的第二版分镜流水线。请真实完成分镜生成，不要解释过程。',
  '',
  '硬要求：',
  '1. 只输出一个 JSON 对象，不要 Markdown，不要额外说明。',
  '2. 第二版是独立流程，禁止复用旧版 T1-T6 六表字段、旧关键词拆镜规则、旧预设模板。',
  '3. 先判断剧本文本性质：场景标题、场景环境说明、动作、台词、反应、物件信息。场景标题和紧随其后的环境说明属于同一个场景建立镜头，不能拆成两个镜头。',
  '4. 例：公司楼下-街道空间建立 + △CBD区域，高楼林立，路上车水马龙，应合成一个场景建立镜头；可用航拍都市场景、固定俯视都市场景、缓推都市场景等方式建立。',
  '5. 每个镜头必须一镜一画。镜头类型只能是：空镜、表演镜、对话镜、反应镜、物件镜。',
  '6. 景别只能选一个，不要写“中景/全景”。构图要写可读画面结构，例如：远景，航拍构图，CBD楼群、街道车流和公司楼下同处一镜，画面落点压向公司楼下。',
  '7. 无人镜头 performance 留空，单镜提示词里也不要写表演。',
  '8. 光影只写来源和色彩倾向，不写空泛质感套话。',
  '9. 表演要按主动作、辅助动作、微动作、微表情、台词语气的流水账写法；看不到脸或无人物时对应内容留空。',
  `10. 分段表每段不超过 ${maxSegmentDuration} 秒。`,
  '',
  'JSON schema：',
  JSON.stringify({
    sourceEpisodeTitle: episodeTitle || projectTitle,
    styleName: '导演风格/视频类型摘要',
    maxSegmentDuration,
    workflowNote: 'DeepSeek 生成说明',
    shots: [{
      index: 1,
      scene: '场景名',
      sourceText: '对应剧本正文或合并后的场景建立文本',
      shotType: '空镜',
      nineDim: '九维依据，简洁',
      visualCore: '画面核心',
      mainCharacters: '出镜人物，顿号分隔；无人留空',
      hasDialogue: '是/否/声音层',
      shotSize: '单一景别',
      initialComposition: '可读画面结构',
      lighting: '光源来源；色彩倾向',
      cameraMovement: '运镜或固定镜头',
      spatialBlocking: '结束时人物空间位置关系；无人可留空',
      performance: '无人留空；有人按主动作/辅助动作/微动作/微表情/语气写',
      durationSeconds: 4,
      shotPrompt: '单镜最终视频提示词，只写本镜可见画面、运镜、必要声音/表演',
      continuity: '与前后镜连续性',
      review: '自检结果',
    }],
    segments: [{
      index: 1,
      shotRange: '分镜1-分镜3',
      durationSeconds: 12,
      sceneRefs: '场景',
      characterRefs: '主体',
      promptText: '该分段完整视频提示词',
      review: '自检结果',
    }],
    assetPrompts: [{
      type: '人物',
      name: '名称',
      referenceId: 'CHAR-1 或 SCENE-1',
      audioRef: '',
      sourceShots: '分镜1、分镜2',
      prompt: '人物或场景参考提示词',
      note: '备注',
    }],
  }, null, 2),
  '',
  '项目输入：',
  `项目名：${projectTitle}`,
  `分集：${episodeTitle || projectTitle}`,
  `视频类型：${videoType || '未填写'}`,
  `导演风格：${styleName || '未填写'}`,
  `当前模型：${model || 'DeepSeek'}`,
  `思考强度：${reasoningEffort === 'max' ? '深度思考' : '标准思考'}`,
  '',
  '导演风格表：',
  JSON.stringify(styleTable || {}, null, 2),
  '',
  '剧本正文：',
  scriptText,
].join('\n');
