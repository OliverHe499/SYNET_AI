import type { T4PreAnalysis, T4ShotContext, T4ShotTask } from './types';
import { classifyShotAction, cleanText, splitNames, truncateText, uniqueList } from './utils';

const mainTaskFrom = (ctx: T4ShotContext, pre: T4PreAnalysis) => {
  const action = classifyShotAction(ctx.shot);
  const text = cleanText([ctx.shot.content, ctx.shot.dialogue].join(' '));
  if (ctx.shot.sourceType === '转场') return '完成空间/时间衔接';
  if (action === '画外信息进入') return '呈现画外信息对当前画面的介入';
  if (ctx.shot.sourceType === '对白') return '完成对话信息交换';
  if (pre.plotNode.includes('危险')) return '制造悬念';
  if (/分手|热吻|不屑|轻蔑|亲|搂/.test(text)) return '交代关系变化';
  if (/泥水|指节发白|特写|简历|玉牌|罗盘|钥匙|木盒/.test(text)) return '呈现线索/后果';
  if (action.includes('物件')) return '呈现线索/道具意义';
  if (action.includes('动作')) return '交代动作';
  if (pre.plotNode.includes('情绪')) return '呈现情绪反应';
  return '交代关系/情境';
};

const narrativeAestheticFrom = (ctx: T4ShotContext, pre: T4PreAnalysis) => {
  if (pre.plotNode.includes('危险')) return '悬念延迟';
  if (pre.plotNode.includes('情绪')) return '关系凝视';
  if (ctx.shot.sourceType === '对白') return '观察式写实';
  if (ctx.shot.sourceType === '转场') return '连续时间写实';
  return '冷静写实';
};

const videoTypeFrom = (ctx: T4ShotContext) => {
  const production = ctx.upstream.styleTable?.production;
  const tableVideoType = typeof production === 'object' && production && 'videoType' in production
    ? String((production as { videoType?: string }).videoType || '')
    : '';
  return ctx.upstream.videoType || tableVideoType || '短剧';
};

const shotLine = (ctx: T4ShotContext) => cleanText([
  ctx.shot.sceneRef,
  ctx.shot.content,
  ctx.shot.character,
  ctx.shot.dialogue,
].filter(Boolean).join(' '));

const contentLine = (ctx: T4ShotContext) => cleanText([
  ctx.shot.content,
  ctx.shot.character,
  ctx.shot.dialogue,
].filter(Boolean).join(' '));

const propFrom = (text: string) => [
  '随缘堂牌匾',
  '旅行包',
  '猪头肉',
  '祖师爷画像',
  '画中人',
  '画像',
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
].find((item) => text.includes(item)) || '';

const relationLabel = (ctx: T4ShotContext) => splitNames(ctx.shot.character).slice(0, 3).join('、') || '当前人物关系';

const primaryInterestFrom = (ctx: T4ShotContext, pre: T4PreAnalysis) => {
  const text = contentLine(ctx);
  const sceneText = cleanText(ctx.shot.sceneRef);
  if (/VO|听见|声音|身后传来|下一位|请问/.test(text)) return '声音先行';
  if (/OS/.test(text)) return '';
  if (/画外|声音|听见|传来/.test(text)) return '画外提示';
  if (/剪影|门外.*女人|一个女人|身份未明/.test(text)) return '延迟揭示';
  if (/金光|微光|五色气流|光里|阳光照进|特效/.test(text)) return '光色变化提示';
  if (ctx.shot.sourceType === '对白') {
    if (/泄露天机|阴宅|凶险|断子绝孙|天机|莲蓬抱子|枕下藏金|继承祖业|钦天令/.test(text)) return '延迟揭示';
    if (/不怕|想好了/.test(text)) return '情绪压制';
    if (/调侃|玩笑|边吃边说|喃喃/.test(text)) return '人物错位';
    if (/？|\?|问|请问|为什么|看什么看/.test(text)) return '关系凝视';
    return '';
  }
  if (/不回应|不说话|沉默|无声|没人说/.test(text)) return '沉默传递';
  if (/突然停|停住|顿住|僵住|愣住|怔住|动作中断/.test(text)) return '动作停顿';
  if (/不看|避开|别过脸|背对|错开视线/.test(text)) return '视线错位';
  if (/热吻|分手|不屑|轻蔑|亲|搂|毫不在意|前女友|富二代/.test(text)) return '关系凝视';
  if (/出神|犹豫|坚定|复杂|沉重|慌张|低头不语|叹|垂头丧气|臭脸|眼神/.test(text)) return '情绪压制';
  if (/泥水|血|破损|裤腿|指节发白|脸色难看|皱巴巴|垂头丧气/.test(text)) return '后果凝视';
  if (/攥|递|拿出|掉在|摔|放下|打开|合上|收起/.test(text) && propFrom(text)) return '道具状态变化';
  if (/特写|简历|玉牌|罗盘|钥匙|木盒|酒肉|随缘堂牌匾/.test(text)) return /再次|又|原来|回到|认出/.test(text) ? '伏笔回收' : '物件伏笔';
  if (/问号|秘密|真相|原来|忽然|突然|发现|看见/.test(text)) return '延迟揭示';
  if (/看|望|盯|视线|回头|抬头/.test(text)) return '视线引导';
  if (/换了一身|再睁眼|世界瞬间变化|状态变化/.test(text)) return '前后对照';
  if (/走出|走进|经过|离开|上车|推门|跪下|起身|回屋/.test(text) && /CBD|豪车|破旧|楼下|街道|门口/.test(`${text} ${sceneText}`)) return '空间压迫';
  if (pre.plotNode.includes('危险')) return '信息隐藏';
  return '';
};

const shouldWriteInterest = (ctx: T4ShotContext, interest: string) => {
  if (!interest) return false;
  const text = contentLine(ctx);
  if (/声音先行|画外提示|沉默传递|动作停顿|视线错位|后果凝视|伏笔回收|延迟揭示|信息隐藏|光色变化提示|空间压迫/.test(interest)) return true;
  if (interest === '道具状态变化') {
    if (/随手放下旅行包|抓起猪头肉/.test(text)) return false;
    return /攥紧|递给|拿出|掉在|摔|打开|合上|放在.*掌心|刻着|闪过/.test(text) && !!propFrom(text);
  }
  if (interest === '关系凝视') return /热吻|分手|不屑|轻蔑|亲|搂|毫不在意|不可置信|看什么看|前女友|富二代/.test(text);
  if (interest === '人物错位') return /调侃|玩笑|边吃边说|喃喃|低头不语/.test(text);
  if (interest === '情绪压制') return /出神|犹豫|复杂|慌张|低头不语|垂头丧气|攥紧|指节发白/.test(text);
  if (interest === '物件伏笔') {
    const prop = propFrom(text);
    const prevText = ctx.prev ? cleanText([ctx.prev.content, ctx.prev.character, ctx.prev.dialogue].filter(Boolean).join(' ')) : '';
    if (prop && prop === propFrom(prevText) && !/刻着|背面|三字|神龙|眼珠|转动|感应/.test(text)) return false;
    return /特写|玉牌|罗盘|钥匙|木盒|画像|随缘堂牌匾|祖师爷画像|简历/.test(text);
  }
  if (interest === '前后对照') return /换了一身|再睁眼|状态变化/.test(text);
  if (interest === '视线引导') return /一只眼盯着|目光忽被远处山势所引|回头.*门外/.test(text);
  return false;
};

const auxiliaryInterestFrom = (ctx: T4ShotContext, primary: string, pre: T4PreAnalysis) => {
  const text = contentLine(ctx);
  return uniqueList([
    /VO|OS|画外|声音|听见|传来/.test(text) ? '声音辅助' : '',
    propFrom(text) ? '道具辅助' : '',
    /看|望|盯|视线|回头|抬头/.test(text) ? '视线辅助' : '',
    /停住|顿住|僵住|沉默|不回应|不说话/.test(text) ? '静默辅助' : '',
    ctx.prev && ctx.prev.sceneRef !== ctx.shot.sceneRef ? '空间辅助' : '',
    ctx.prev && ctx.prev.sceneRef === ctx.shot.sceneRef ? '对照辅助' : '',
    pre.plotNode.includes('情绪') || primary.includes('关系') ? '反应辅助' : '',
  ]).slice(0, 3);
};

const triggerFrom = (ctx: T4ShotContext, interest: string) => {
  const text = contentLine(ctx);
  const prop = propFrom(text);
  if (/声音|画外/.test(interest)) return `声音=${truncateText(ctx.shot.dialogue || ctx.shot.content, 30)}`;
  if (/物件|道具|伏笔|后果/.test(interest) && prop) return `物件=${prop}；画面=${truncateText(ctx.shot.content, 26)}`;
  if (/关系|错位|沉默/.test(interest)) return `关系=${relationLabel(ctx)}；台词/动作=${truncateText(ctx.shot.dialogue || ctx.shot.content, 28)}`;
  if (/空间/.test(interest)) return `空间=${ctx.shot.sceneRef || '当前场景'}；主体=${relationLabel(ctx)}`;
  return `画面=${truncateText(ctx.shot.content || ctx.shot.dialogue || ctx.shot.sceneRef, 32)}`;
};

const focusFrom = (interest: string, ctx: T4ShotContext, pre: T4PreAnalysis) => {
  const text = contentLine(ctx);
  const prop = propFrom(text) || '关键物件';
  const subject = splitNames(ctx.shot.character)[0] || '主体';
  if (interest === '声音先行') return '先由声音打开信息，再确认画内主体是否受影响';
  if (interest === '画外提示') return '画内只给反应证据，画外来源保留到后续判断';
  if (interest === '沉默传递') return `让不回应本身推动${pre.plotNode}，沉默要影响对方或场面`;
  if (interest === '动作停顿') return '停顿前后状态形成差异，观众从中读出信息变化';
  if (interest === '视线错位') return '看与不看之间形成关系信息，避免写成普通对视';
  if (interest === '关系凝视') return `观察${relationLabel(ctx)}的距离、靠近或疏离变化`;
  if (interest === '人物错位') return '台词表面轻松或平静，真实压力从场面和反应里露出';
  if (interest === '后果凝视') return `把注意力落在${prop}的结果状态上，让后果替代解释`;
  if (interest === '道具状态变化') return `读出${prop}从持有、掉落、打开或破损中带来的信息`;
  if (interest === '物件伏笔') return `${prop}先被观众注意到，但意义不在本镜说透`;
  if (interest === '伏笔回收') return `${prop}与前文信息发生对应，变化点要可识别`;
  if (interest === '延迟揭示') return '先给不完整线索，再让观众经历确认过程';
  if (interest === '空间压迫') return `${ctx.shot.sceneRef || '当前空间'}压住人物状态，空间关系成为情绪来源`;
  if (interest === '前后对照') return '让观众意识到人物、空间或道具状态已经发生变化';
  if (interest === '光色变化提示') return '光色或可见异象只提示信息变化，不提前解释规则';
  if (interest === '动作反差') return '动作幅度克制，但与处境或台词形成反差';
  if (interest === '视线引导') return `${subject}的视线必须有起点和目标，目标改变观众信息`;
  if (interest === '信息隐藏') return '保留关键答案，只让观众拿到足够理解当前情境的线索';
  if (interest === '情绪压制') return `情绪不外放，通过${propFrom(text) || '身体状态/停顿'}承载`;
  return `服务${pre.informationType}，避免把趣味写成装饰`;
};

const riskFrom = (interest: string, ctx: T4ShotContext) => {
  if (interest === '声音先行') return '声音来源太满会抢走当前画面';
  if (interest === '画外提示') return '不可凭空补画外人物表情';
  if (interest === '沉默传递') return '沉默没有承受者会变成空镜';
  if (interest === '动作停顿') return '停顿触发点不清会像卡顿';
  if (interest === '视线错位') return '视线目标不清会误读关系';
  if (interest === '关系凝视') return '反应过多会抢主关系动作';
  if (interest === '人物错位') return '错位原因不清会像语气不一致';
  if (interest === '后果凝视') return '后果不清会变成无意义状态';
  if (interest === '道具状态变化') return '道具变化不可读会丢失线索';
  if (interest === '物件伏笔' || interest === '伏笔回收') return '物件不能消失或状态跳变';
  if (interest === '延迟揭示' || interest === '信息隐藏') return '隐藏过度会影响基础理解';
  if (interest === '空间压迫') return '空间压力不能盖过人物任务';
  if (interest === '前后对照') return '对照点不清会像普通过场';
  if (interest === '光色变化提示') return '异象过满会抢走人物选择';
  if (interest === '视线引导') return '不能把普通看向都当成趣味';
  if (ctx.shot.sourceType === '对白') return '对白镜不要自动生成对方完整反应';
  return '避免炫技盖过镜头任务';
};

const constraintFrom = (interest: string) => {
  if (/声音|画外/.test(interest)) return '后续声音设计保留方向/质感，画面不急着解释来源';
  if (/物件|道具|伏笔|后果/.test(interest)) return '后续保证物件状态可读，但不加解释性台词';
  if (/关系|错位|沉默/.test(interest)) return '后续表演保留低幅度反应，听者反应按站位决定';
  if (/空间/.test(interest)) return '后续空间视点保留边界、距离或压迫来源';
  if (/前后对照/.test(interest)) return '后续保留对应元素，突出变化点';
  if (/光色变化/.test(interest)) return '后续光影只承担提示功能，不扩写新设定';
  if (/停顿|情绪/.test(interest)) return '后续节奏给停顿载体，不写空泛心理';
  if (/隐藏|延迟/.test(interest)) return '后续不得提前暴露答案';
  return '后续视觉和表演只执行该看点，不新增剧本外信息';
};

const intensityFrom = (ctx: T4ShotContext, interest: string) => {
  const videoType = videoTypeFrom(ctx);
  if (/预告片|MV/.test(videoType) && /隐藏|延迟|伏笔|声音/.test(interest)) return '强度=中高';
  if (/隐藏|延迟|空间压迫|关系凝视|后果凝视|光色变化/.test(interest)) return '强度=中';
  return '强度=低介入';
};

const emotionCarrierFrom = (text: string) => {
  if (/低头不语/.test(text)) return '低头不语';
  if (/眼神[^，。；]*/.test(text)) return text.match(/眼神[^，。；]*/)?.[0] || '眼神';
  if (/面露慌张/.test(text)) return '面露慌张';
  if (/出神/.test(text)) return '出神';
  if (/垂头丧气/.test(text)) return '垂头丧气';
  if (/攥紧|指节发白/.test(text)) return propFrom(text) || '手部状态';
  return propFrom(text) || '身体状态';
};

const conciseInterestFrom = (ctx: T4ShotContext, interest: string) => {
  const text = contentLine(ctx);
  const prop = propFrom(text) || '关键物件';
  const subject = splitNames(ctx.shot.character)[0] || '主体';
  if (interest === '声音先行') return `声音先行：先听见，再看反应。`;
  if (interest === '画外提示') return `画外提示：只给画内证据，来源后续再揭。`;
  if (interest === '沉默传递') return `沉默传递：不回应本身改变场面关系。`;
  if (interest === '动作停顿') return `动作停顿：停住前后形成信息差。`;
  if (interest === '视线错位') return `视线错位：看与不看暴露关系。`;
  if (interest === '关系凝视') return `关系凝视：看${relationLabel(ctx)}的距离变化。`;
  if (interest === '人物错位') return `人物错位：表面轻松，压力藏在反应里。`;
  if (interest === '后果凝视') return `后果凝视：让${prop}状态替代解释。`;
  if (interest === '道具状态变化') return `道具变化：突出${prop}的持有/放下/损坏。`;
  if (interest === '物件伏笔') return `物件伏笔：${prop}可读但不解释。`;
  if (interest === '伏笔回收') return `伏笔回收：${prop}与前文形成对应。`;
  if (interest === '延迟揭示') return `延迟揭示：先给线索，不立刻给答案。`;
  if (interest === '空间压迫') return `空间压迫：环境压住${subject}状态。`;
  if (interest === '前后对照') return `前后对照：保留对应元素，突出变化点。`;
  if (interest === '光色变化提示') return `光色提示：只提示变化，不解释规则。`;
  if (interest === '信息隐藏') return `信息隐藏：保留答案，只露必要线索。`;
  if (interest === '情绪压制') return `情绪压制：压在${emotionCarrierFrom(text)}上。`;
  if (interest === '视线引导') return `视线引导：${subject}视线指向新信息。`;
  return '';
};

const shotInterestFrom = (ctx: T4ShotContext, pre: T4PreAnalysis, mainTask: string) => {
  const interest = primaryInterestFrom(ctx, pre);
  if (!shouldWriteInterest(ctx, interest)) return '';
  return conciseInterestFrom(ctx, interest);
};

export const t4ShotTaskExpert = (ctx: T4ShotContext, pre: T4PreAnalysis): T4ShotTask => {
  const mainTask = mainTaskFrom(ctx, pre);
  const sceneChanged = !!ctx.prev && ctx.prev.sceneRef !== ctx.shot.sceneRef;
  const secondaryTasks = [
    pre.informationType !== '空间时间信息' && !mainTask.includes(pre.informationType.slice(0, 2)) ? `补充${pre.informationType}` : '',
    sceneChanged && ctx.shot.sceneRef ? `场景转入${ctx.shot.sceneRef}` : '',
  ].filter(Boolean).slice(0, 3);
  const narrativeAesthetic = narrativeAestheticFrom(ctx, pre);
  const subject = splitNames(ctx.shot.character)[0];
  const narrativeViewpoint = ctx.shot.sourceType === '对白' && subject
    ? `限制视点：以${subject}的台词信息为入口，听者反应按站位决定`
    : ctx.shot.sourceType === '转场'
      ? '全知/客观视点：让观众确认空间或时间变化'
      : /特写|泥水|简历|玉牌|罗盘|钥匙|木盒/.test(cleanText(ctx.shot.content))
        ? '客观物件视点：让观众先读物件/身体状态'
        : subject
          ? `限制视点：跟随${subject}发现或完成当前动作`
          : '限制视点：贴近当前动作落点';
  return {
    narrativeAesthetic,
    mainTask,
    secondaryTasks,
    narrativeViewpoint,
    shotInterest: shotInterestFrom(ctx, pre, mainTask),
    shotSpaceTendency: '',
  };
};
