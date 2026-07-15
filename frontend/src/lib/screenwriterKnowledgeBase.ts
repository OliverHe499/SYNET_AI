export type ScreenwriterRuleCard = {
  id: string;
  title: string;
  triggers: RegExp[];
  risk: string;
  avoid: string;
  repair: string;
};

export type PendingScreenwriterRuleCard = {
  id: string;
  status: 'pending';
  source: 'project-generated';
  title: string;
  triggers: string[];
  rule: string;
  risk: string;
  repair: string;
  createdAt: string;
};

export const universalScreenwriterRules = [
  '世界观优先于剧情便利；规则、人物、道具不得反向破坏世界观。',
  '人物动机、已知信息和行为选择必须成立，不能只为推动剧情服务。',
  '道具和能力必须有边界、代价、限制、失败风险和不能做什么。',
  '信息流必须合理：谁知道什么、何时知道、通过什么代价知道，必须有来源。',
  '伏笔、关键物和关键信息必须有用途、误导功能或回收位置。',
  '冲突不能靠降智、巧合、突然新增规则、万能道具或解释性补丁推进。',
  '发现 BUG 必须修改事件链、人物选择、道具限制、铺垫和回收，不能只用台词/旁白解释。',
];

export const screenwriterRuleCards: ScreenwriterRuleCard[] = [
  {
    id: 'prop-security',
    title: '关键道具与机密信息安保',
    triggers: [/道具|物品|机密|秘密|系统|防护|护盾|防护罩|倒计时|漏洞|虹膜|义眼|芯片|钥匙|档案|核心|装置|展览|公开|大屏/],
    risk: '重要/危险/机密物品无强理由公开展示，或高风险系统信息被公开播放，会造成组织降智、廉价危机和信息安全失真。',
    avoid: '关键物品必须有保管地点、接触权限、展示理由、监控反制、失效条件和知情范围；公开展示或倒计时只有在诱饵、误导、仪式、心理战、制度强制或无法隐藏的物理现象成立时才允许。',
    repair: '不要用解释性台词补丁保留问题；改成秘密场景、内网提示、少数权限角色知情、假货/诱饵/误导，或让主角通过行动获取信息。',
  },
  {
    id: 'prop-boundary',
    title: '道具能力边界',
    triggers: [/道具|能力|超能力|科技|系统|装置|神器|芯片|药剂|算法|武器|无限|无代价|破解|扫描|控制/],
    risk: '道具或能力变成万能解法，会绕过人物选择、代价和核心冲突，削弱主角必要性。',
    avoid: '每个关键道具必须写明来源、功能、限制、代价、失败风险、冷却/次数/范围、不能做什么。',
    repair: '给道具加限制、代价和失败条件；让它只能制造局部突破或选择困境，不能直接解决核心问题。',
  },
  {
    id: 'world-rule-consistency',
    title: '世界观与规则一致性',
    triggers: [/世界观|规则|设定|科技|超自然|法则|禁区|代价|身份|制度|城市|组织|阶层|高科技|古代|未来/],
    risk: '低优先级剧情需要反向破坏世界观和规则，会让观众感觉设定随写随改。',
    avoid: '优先级固定为世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要；推进手段必须从已建立规则自然生长。',
    repair: '若冲突，改剧情事件链、人物选择或低优先级设定表现，不能临时新增规则或推翻世界观。',
  },
  {
    id: 'character-necessity',
    title: '主角必要性与人物动机',
    triggers: [/主角|人物|角色|动机|目标|选择|牺牲|配角|反派|关系|秘密|背叛|成长|必要性/],
    risk: '配角、道具或外部系统能直接绕过核心问题，会让主角失去叙事必要性；人物只为推动剧情做选择会显得降智。',
    avoid: '主要人物必须有目标、恐惧、误判、信息边界和选择代价；关键胜负要依赖主角独有处境、能力或选择。',
    repair: '把解决问题的权力收回到主角行动和选择上；强化人物动机、代价和不可替代职责。',
  },
  {
    id: 'foreshadow-payoff',
    title: '伏笔与关键物回收',
    triggers: [/伏笔|线索|油布包|包裹|信物|钥匙|照片|录音|档案|证据|秘密|开场|后续|回收|交代/],
    risk: '开场关键物、线索或信息后续无用途无回收，会形成悬空伏笔。',
    avoid: '大纲阶段就为每个关键物/信息安排来源、用途、误导或回收位置。',
    repair: '要么删掉无功能物件，要么把它改成推进事件、暴露关系、制造选择或完成反转的真实节点。',
  },
  {
    id: 'dramatic-treatment',
    title: '演出、节奏与处理手法',
    triggers: [/节奏|冲突|反转|高潮|悬疑|情绪|钩子|对白|解释|行动|选择|爆点|铺垫|处理手法/],
    risk: '只靠对白解释、巧合、重复桥段或虚假钩子推进，会导致演出低级、节奏空转。',
    avoid: '用可见行动、选择困境、递进冲突、前置铺垫和真实钩子承载信息与情绪。',
    repair: '把说明性台词改成可拍动作和场景调度；把巧合改成角色主动选择带来的代价。',
  },
];

export const selectScreenwriterRuleCards = (...parts: string[]) => {
  const text = parts.filter(Boolean).join('\n');
  return screenwriterRuleCards.filter((card) => card.triggers.some((pattern) => pattern.test(text)));
};

export const createPendingScreenwriterRuleCard = (...parts: string[]): PendingScreenwriterRuleCard => {
  const text = parts.filter(Boolean).join('\n').replace(/\s+/g, ' ').trim();
  const title =
    /记忆|人格|意识|梦境/.test(text) ? '记忆/意识类故事临时规则'
      : /时间|循环|穿越|重生|预知/.test(text) ? '时间机制类故事临时规则'
        : /契约|诅咒|献祭|神明|灵异|超自然/.test(text) ? '超自然代价类故事临时规则'
          : /赛博|芯片|算法|AI|人工智能|仿生|义体/.test(text) ? '高科技系统类故事临时规则'
            : /权谋|宫廷|家族|公司|组织|帮派/.test(text) ? '组织权力结构类故事临时规则'
              : '本项目题材临时规则';
  return {
    id: `pending-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    status: 'pending',
    source: 'project-generated',
    title,
    triggers: Array.from(new Set((text.match(/[\u4e00-\u9fa5A-Za-z0-9]{2,12}/g) || []).slice(0, 10))),
    rule: '根据本项目题材、世界观、人物关系和关键道具，先推导本故事专属限制：能力/道具边界、信息流、代价、权限、不可逆后果、人物责任和禁用捷径必须明确。',
    risk: '正式规则库暂未命中专门规则，若不建立项目临时规则，容易出现题材机制随写随改、人物选择失真、关键风险被轻易绕过。',
    repair: '生成前先补齐本项目临时规则；生成和修复时按临时规则改事件链、人物选择和道具限制，不用解释性补丁。',
    createdAt: new Date().toISOString(),
  };
};

export const formatPendingRuleGuide = (rules: PendingScreenwriterRuleCard[]) => rules.length
  ? [
    '本项目待审核临时规则卡（只参与当前项目，不自动进入正式知识库）：',
    ...rules.map((rule, index) => [
      `${index + 1}. ${rule.title}`,
      `触发词：${rule.triggers.join('、') || '本项目语境'}`,
      `临时规则：${rule.rule}`,
      `风险：${rule.risk}`,
      `修复方式：${rule.repair}`,
    ].join('\n')),
  ].join('\n\n')
  : '';

export const formatScreenwriterRuleGuide = (
  cards: ScreenwriterRuleCard[],
  pendingRules: PendingScreenwriterRuleCard[] = [],
  hasRuleGap = false
) => [
  cards.length ? [
    '本次从剧本知识库检索到的正式规则卡摘要：',
    ...cards.map((card, index) => [
      `${index + 1}. ${card.title}`,
      `风险：${card.risk}`,
      `生成时规避：${card.avoid}`,
      `修复方式：${card.repair}`,
    ].join('\n')),
  ].join('\n\n') : '',
  hasRuleGap ? [
    '规则库缺口处理：本次没有命中足够专门的正式规则卡，禁止裸跑。',
    '通用编剧安全底线：',
    ...universalScreenwriterRules.map((rule, index) => `${index + 1}. ${rule}`),
    '同时必须使用下方项目临时规则参与生成和自检；临时规则保持待审核状态，不写入正式知识库。',
  ].join('\n') : '',
  formatPendingRuleGuide(pendingRules),
].filter(Boolean).join('\n\n');
