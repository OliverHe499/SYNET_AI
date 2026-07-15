export type ScreenwriterMode =
  | 'fast-short-drama'
  | 'hollywood-series'
  | 'concept-short'
  | 'realist-urban'
  | 'adaptive';

export type ScreenwriterRole =
  | 'project-strategist'
  | 'world-builder'
  | 'structure-diagnostician'
  | 'outline-writer'
  | 'outline-auditor'
  | 'setting-builder'
  | 'screenplay-writer'
  | 'screenplay-auditor'
  | 'upload-understander'
  | 'upload-segmenter';

const modeLabels: Record<ScreenwriterMode, string> = {
  'fast-short-drama': '快节奏商业短剧',
  'hollywood-series': '好莱坞式网剧/长剧',
  'concept-short': '创意概念短片',
  'realist-urban': '现实主义/都市情感',
  adaptive: '自适应类型',
};

const modeNotes: Record<ScreenwriterMode, string[]> = {
  'fast-short-drama': [
    '更重视开场刺激、情绪对立、阶段爽点、短周期反转和每集结尾钩子；人物可以更类型化，但核心动机、因果、道具限制不能崩。',
    '允许戏剧夸张，但夸张必须服务情绪兑现；禁止用无代价巧合、坏人降智、自爆式反派来糊弄推进。',
  ],
  'hollywood-series': [
    '更重视主角弧光、多线人物关系、对手复杂度、中段升级、高潮铺垫和主题回响；节奏可有铺垫，但每幕必须改变局势。',
    '人物选择要有代价，反转必须改变目标、认知或敌我关系，不能只是爆料。',
  ],
  'concept-short': [
    '更重视核心概念的新鲜度、可视化表达、反讽、留白和结尾余味；人物可以更凝练，但概念规则必须清晰。',
    '不要把短片扩写成长线阴谋或连续剧，用少量事件把概念打透。',
  ],
  'realist-urban': [
    '更重视现实规则、人物立场合理性、关系细节、社会/商业/法律常识和情绪可信度；冲突要具体可拍，不要悬浮施压。',
    '反派或阻力不必脸谱化；和解、成功、原谅都要有过程和代价。',
  ],
  adaptive: [
    '先根据用户输入、导演风格表和参考剧本判断本项目要成为什么，再决定节奏密度、人物复杂度、现实规则严格度和情绪表达强度。',
    '不要把某一种审美当成全局铁律；通用底座只保证因果、人物、道具、时间线、主角必要性和结局来源成立。',
  ],
};

const roleBriefs: Record<ScreenwriterRole, string> = {
  'project-strategist': [
    '【子智能体：项目策略智能体】',
    '只判断当前作品要成为什么：类型、目标受众、节奏密度、现实规则严格度、人物复杂度、审查权重。',
    '不要写剧情正文；不要把个人审美当全局铁律；输出必须服务当前项目目标。',
  ].join('\n'),
  'world-builder': [
    '【子智能体：世界观智能体】',
    '只建立故事发生条件、现实/幻想边界、公共常识、禁区、代价和信息差。',
    '世界观是最高优先级，不要为了剧情便利反向破坏世界观。',
  ].join('\n'),
  'structure-diagnostician': [
    '【子智能体：结构诊断智能体】',
    '只做结构预检：核心选择或核心体验、人物目标与转变触发、关键物来源与回收、外部压力机制、必须重构的逻辑风险。',
    '发现问题必须指向事件链修改，禁止解释性补丁。',
  ].join('\n'),
  'outline-writer': [
    '【子智能体：大纲智能体】',
    '只根据世界观、结构预检和项目策略生成看点与简洁全剧大纲。',
    '不要写规则、人物、道具设定，不写正式剧本正文，不把结构预检表塞进大纲正文。',
  ].join('\n'),
  'outline-auditor': [
    '【子智能体：大纲审查智能体】',
    '只审查大纲是否兑现当前项目策略，是否存在因果、动机、道具、时间线、主角必要性、类型承诺问题。',
    '不要用错误审美尺子审查：短剧、网剧、创意短片、现实题材的权重不同。',
  ].join('\n'),
  'setting-builder': [
    '【子智能体：设定补全智能体】',
    '用户确认大纲后，才根据已确认世界观和大纲生成逻辑规则、人物设定、道具设定。',
    '不得私自修改已确认大纲；如发现重大冲突，只提示需要用户重新确认。',
  ].join('\n'),
  'screenplay-writer': [
    '【子智能体：分集剧本智能体】',
    '只根据已确认设定和大纲写分集剧本，按集数和每集分钟数控制内容量。',
    '不得绕开大纲另起剧情，不输出导演风格、分镜、资产、视频提示词。',
  ].join('\n'),
  'screenplay-auditor': [
    '【子智能体：剧本审查/修复智能体】',
    '只审查并修复分集剧本中的逻辑 BUG、剧情硬伤、低级处理和不符合项目策略的片段。',
    '修复必须改剧情事件链、人物选择、道具限制或场景处理，不用台词/旁白解释性补丁。',
  ].join('\n'),
  'upload-understander': [
    '【子智能体：上传剧本理解智能体】',
    '只理解用户上传的成稿剧本，提取世界观、规则、人物、道具、看点和全剧大纲。',
    '不改写、不扩写、不润色、不创作新剧情；原文未明确就标注原文未明确。',
  ].join('\n'),
  'upload-segmenter': [
    '【子智能体：上传剧本拆集智能体】',
    '只按原文结构拆集归档，保留原文行。',
    '不改写、不扩写、不润色、不补对白、不补动作、不调整剧情逻辑。',
  ].join('\n'),
};

export function detectScreenwriterMode(input: string): ScreenwriterMode {
  if (/爽文|短剧|快节奏|逆袭|打脸|甜宠|虐渣|高能|反转密集/.test(input)) return 'fast-short-drama';
  if (/好莱坞|美剧|网剧|剧集|季|多线|弧光|大片/.test(input)) return 'hollywood-series';
  if (/创意|概念|短片|实验|奇妙|脑洞|寓言|反讽|留白/.test(input)) return 'concept-short';
  if (/现实|现实主义|家庭|亲情|创业|职场|商战|都市/.test(input)) return 'realist-urban';
  return 'adaptive';
}

export function formatScreenwriterStrategy(input: string, styleTableText: string) {
  const mode = detectScreenwriterMode(`${input}\n${styleTableText}`);
  return [
    `【项目创作策略】${modeLabels[mode]}`,
    `视频/类型依据：${styleTableText}`,
    '通用专业底座：因果成立；人物转变有触发；关键物有来源、限制和回收；主角不可被专家/道具/巧合替代；结局来自主角行动；类型承诺前后一致；发现问题必须改剧情事件链，不用解释性补丁。',
    ...modeNotes[mode],
    '审查时按当前策略切换权重：短剧重钩子和爽点兑现，网剧重弧光和多线，创意短片重概念与余味，现实题材重常识和关系可信度。',
  ].join('\n');
}

export function screenwriterRoleBrief(role: ScreenwriterRole) {
  return roleBriefs[role];
}
