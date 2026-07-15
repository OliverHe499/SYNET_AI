import {
  clean,
  isVoiceOrOffscreen,
  resolveInputs,
  sentence,
  splitNameList,
  stripTableReferences,
  subjectNames,
  truncate,
} from './helpers';
import type { T6Context, T6Performance, T6ShotContent, T6VisualResult } from './types';

const extractDialogue = (content: T6ShotContent, ctx: T6Context) => {
  const inputs = resolveInputs(ctx, content);
  const rawDialogue = clean(inputs.rawShot?.dialogue);
  const rawSpeaker = clean(inputs.rawShot?.character);
  if (rawDialogue) {
    const speaker = (splitNameList(rawSpeaker)[0] || rawSpeaker).replace(/作为声音层|声音层/g, '').trim();
    return speaker ? `${speaker}：${rawDialogue}` : rawDialogue;
  }

  const knownNames = (ctx.characters || []).map((item) => item.name).filter(Boolean);
  const match = clean(content.content).match(/^([\u4e00-\u9fa5A-Za-z0-9_·（）()]{1,12})\s*[:：]\s*(.+)$/);
  if (!match) return '';
  const speaker = clean(match[1]);
  const body = clean(match[2]);
  const sceneEstablishingText = /建立空间|建立场面|建立场景|空间、时间|时间或环境状态|环境状态|转场承担信息/.test(body);
  const sceneLikeSpeaker = /门口|街道|小院|室内|室外|公司|区域|大厅|客厅|卧室|院|楼|房|村|路|巷|店|堂|馆|场|车内|车外/.test(speaker);
  if (sceneEstablishingText || (sceneLikeSpeaker && /建立|空间|时间|环境|状态/.test(body))) return '';
  const looksLikeSpeaker = knownNames.some((name) => speaker.includes(name)) || isVoiceOrOffscreen(speaker) || /先生|小姐|爷爷|奶奶|父亲|母亲|旁白/.test(speaker);
  if (!looksLikeSpeaker) return '';
  const dialogueOnly = body
    .split(/(?<=[。！？!?])\s*(?=[\u4e00-\u9fa5]{1,8}(?:低头|抬头|看|走|站|拿|转身|突然|停|皱眉|伸手|后退|沉默|愣住))/)[0]
    .replace(/^(台词|对白)\s*[:：]/, '')
    .trim();
  return `${speaker}：${truncate(dialogueOnly, 90)}`;
};

const speakerName = (dialogue: string, fallback: string) => {
  const match = dialogue.match(/^([^:：]{1,14})[:：]/);
  return clean(match?.[1]).replace(/作为声音层|声音层/g, '').trim() || fallback;
};

const finalizePerformance = (performance: T6Performance): T6Performance => ({
  action: stripTableReferences(performance.action),
  microExpression: stripTableReferences(performance.microExpression),
  dialogue: clean(performance.dialogue),
  tone: stripTableReferences(performance.tone),
});

const faceReadable = (visual: T6VisualResult) => !/远景|全景/.test(visual.shotSize);

const hasVisibleHumanAction = (text = '') => {
  const value = clean(text);
  if (!value) return false;
  if (isVoiceOrOffscreen(value) && !/走|跑|停|看|抬|低|拿|递|伸|转|坐|站|上车|下车|亲|搂|推|拉|摔|跪|抱/.test(value)) return false;
  if (/建立空间|建立场面|建立场景|环境状态|空间、时间|时间或环境|画外声|VO|OS/.test(value) && !/走|跑|停|看|抬|低|拿|递|伸|转|坐|站|上车|下车|亲|搂|推|拉|摔|跪|抱/.test(value)) return false;
  return /走|跑|停|看|抬|低|拿|递|伸|转|坐|站|上车|下车|亲|搂|推|拉|摔|跪|抱|攥|瞥|吻|跺|踹|闪|躲|冲/.test(value);
};

const emotionBodyCue = (text: string, close = true) => {
  if (/怒|气|吼|骂|怨|恨/.test(text)) return close ? '眼神压住对方，眉心收紧，下颌咬住。' : '肩膀前顶，手指收紧，身体向对方方向压过去。';
  if (/怕|惊|慌|危险|不可能|突然|愣|震/.test(text)) return close ? '眼睛短暂睁大，嘴唇微张，呼吸断一下。' : '身体短暂收住，肩颈绷紧，脚步向后缩半步。';
  if (/伤|哭|难过|失落|绝望/.test(text)) return close ? '眼睑下垂，视线落低，嘴角下压。' : '背部向内收，头低下，手臂贴近身体。';
  if (/决|忍|压|克制|冷/.test(text)) return close ? '视线固定，嘴唇抿紧，下颌前顶。' : '站姿变稳，动作放慢，手部用力但幅度克制。';
  return close ? '视线先落到信息点，再回到对方；呼吸随停顿变浅。' : '肩颈、手部和站位出现短暂停顿。';
};

const visibleActionBeat = (beat: string) => {
  const text = sentence(beat, 42);
  if (/走出|走着|走向|走/.test(beat)) return '从原站位起步，沿场景动线缓慢移动，终点收在下一信息方向';
  if (/跑|冲|追/.test(beat)) return '从静止或低速状态启动，身体快速前压，终点收在追逐或冲撞后的新站位';
  if (/突然停住|停住|停下/.test(beat)) return '从行进状态开始，脚步骤然收住，身体惯性向前压一下后稳住';
  if (/抬头/.test(beat)) return '从低头姿态开始，头部缓慢抬起，视线落在画内目标';
  if (/低头/.test(beat)) return '从正面姿态开始，头部向下收，视线落到手中或地面信息';
  if (/转身/.test(beat)) return '从原朝向开始，肩膀先转，身体跟随转向，终点面向新的信息方向';
  if (/拿|递|攥|握|捏/.test(beat)) return '从手部自然位置开始，手指接触道具并收紧，终点把道具状态留在清楚位置';
  if (/掉|摔|落/.test(beat)) return '从持物或站立状态开始，物件/身体向下失控，终点收在落点附近';
  if (/上车|下车/.test(beat)) return '从车旁站位开始，身体向车门方向移动，终点收在车内外交界位置';
  if (/亲|吻|搂|抱/.test(beat)) return '从相邻站位开始，身体靠近对方，终点收在亲密接触后的关系位置';
  if (/反应|愣|怔|不可置信|脸色/.test(beat)) return '从原站位接住信息，身体短暂收住，终点落在视线或肩颈的反应位置';
  return text ? `从当前站位开始，动作过程对应“${text}”，终点落在下一信息方向` : '';
};

const densityFor = (duration = 4) => ({
  actionChains: duration <= 3 ? 1 : duration <= 7 ? 2 : duration <= 12 ? 3 : 4,
  microBeats: duration <= 3 ? 1 : duration <= 7 ? 2 : duration <= 12 ? 3 : 4,
});

const focusPointFor = (text: string) => {
  if (/保洁|打扫|脏|堂内|随缘堂/.test(text)) return '堂内脏乱处';
  if (/门口|出口|离开|进门|出门/.test(text)) return '门口方向';
  if (/牌匾|旅行包|简历|木门|手机|钥匙|车|门牌|包|纸|符|香|钱/.test(text)) return '手中或地面的关键物件';
  if (/下一位|队列|排队/.test(text)) return '队列方向';
  return '对方脸';
};

const speakerActionLine = (name: string, beat: string, duration = 4) => {
  const dense = densityFor(duration);
  const focus = focusPointFor(beat);
  if (/保洁|打扫|交给我|好歹/.test(beat)) {
    return dense.actionChains <= 1
      ? `${name}初始面向听者，先扫一眼堂内脏乱处，右手把包带提紧；开口时抬手指向堂内，说到“保洁”手指停半拍，句尾手落回身侧。`
      : `${name}初始站在听者对面，先扫一眼堂内脏乱处，右手把包带往肩上提，指尖捏住包带；开口时抬手指向堂内，说到“保洁”手指停半拍，身体只向前压一点；句尾把手落回身侧，视线从听者脸上撤回堂内。`;
  }
  if (/下一位/.test(beat)) {
    if (/面试官/.test(name)) {
      return dense.actionChains <= 1
        ? `${name}坐在桌后，指尖敲一下桌面，抬眼扫向门口；说完“下一位！”后视线回到资料上。`
        : `${name}坐在桌后，先把上一份资料推到一边；指尖在桌面敲一下，抬眼扫向门口；说“下一位！”时下颌轻抬，句尾马上收回视线，手落回资料边。`;
    }
    return dense.actionChains <= 1
      ? `${name}初始朝队列方向站定，抬手向外一摆；说完扫向下一个人，手收回身侧。`
      : `${name}初始站在队列入口旁，先确认前一个人离开，手掌向外一摆；开口时视线扫到下一个人，另一只手压住桌面或门框；句尾手落回身侧，站位仍守住入口。`;
  }
  if (/请问|在吗|吗|是不是|为什么/.test(beat)) {
    return dense.actionChains <= 1
      ? `${name}初始面向听者，向前探身半步；问到重点时手指捏住衣角，句尾停在询问姿态。`
      : `${name}初始面向听者，先向前探身半步，视线锁住对方脸；开口时手指捏住衣角或包带，问到重点词时指尖收紧；句尾身体收回一点，视线仍等对方反应。`;
  }
  return dense.actionChains <= 1
    ? `${name}初始面向听者，先看一眼${focus}；开口时一只手轻抬，句尾手收回身侧。`
    : `${name}初始面向听者，先看一眼${focus}，一只手稳住衣角或道具；开口时上身轻轻向前，重点词处手指轻抬；句尾手收回身侧，视线回到自身落点。`;
};

const listenerActionLine = (name: string, beat: string, duration = 4) => {
  const dense = densityFor(duration);
  const focus = focusPointFor(beat);
  if (/保洁|打扫|交给我|好歹/.test(beat)) {
    return dense.actionChains <= 1
      ? `${name}初始留在听者位置，先不接话；听到“保洁”时抬眼看向说话者，手停在衣袖或道具旁。`
      : `${name}初始留在听者位置，先不接话，手里的衣袖或道具保持不动；听到“保洁”时抬眼看向说话者，视线在堂内脏乱处和说话者之间走一遍；最后仍留在原位置，不急着回应。`;
  }
  if (/下一位/.test(beat)) {
    return dense.actionChains <= 1
      ? `${name}初始停在队列或门口，听到叫号后收住脚步；视线转向说话者，手部动作放小。`
      : `${name}初始停在队列或门口，听到叫号后脚步收住；手部动作放小，视线从出口转向说话者；等句尾落下后再把视线移到下一步方向。`;
  }
  return dense.actionChains <= 1
    ? `${name}初始留在听者位置，先接住对方台词；手部贴近衣角或道具，视线转向${focus}。`
    : `${name}初始留在听者位置，先接住对方台词，手部贴近衣角或道具；随后视线从说话者脸上移到${focus}，再移回说话者；最后仍在听者位置，动作幅度压低。`;
};

const objectActionLine = (name: string, beat: string) => (
  `${name}先把视线落到物件上，手从自然位置接近物件边缘；指尖接触后短暂停住，纸张、衣料或物件边角出现轻微变化，最后把物件状态留在清楚位置。`
);

const actorActionLine = (name: string, beat: string, duration = 4) => {
  const action = visibleActionBeat(beat);
  if (!action) return '';
  const dense = densityFor(duration);
  return dense.actionChains <= 1
    ? `${name}${action}；手部或道具完成一次跟随变化，视线落到${focusPointFor(beat)}。`
    : `${name}${action}；动作过程中一只手或随身道具跟着改变位置，指尖或衣角有一次细小收紧；收尾时保留下一镜能接上的站位，视线落到${focusPointFor(beat)}。`;
};

const actionLineFor = (name: string, beat: string, role: 'speaker' | 'listener' | 'actor' | 'object', duration = 4) => {
  if (role === 'listener') {
    return listenerActionLine(name, beat, duration);
  }
  if (role === 'object') {
    return objectActionLine(name, beat);
  }
  if (role === 'speaker') {
    return speakerActionLine(name, beat, duration);
  }
  const action = actorActionLine(name, beat, duration);
  return action;
};

const microLineFor = (name: string, text: string, visual: T6VisualResult) => {
  const dense = densityFor(visual.duration);
  if (!faceReadable(visual)) {
    return dense.microBeats <= 1
      ? `${name}：肩颈轻收，呼吸短停。`
      : `${name}：肩颈轻收，手指停半拍；呼吸变浅，站姿收紧。`;
  }
  if (/保洁|打扫|交给我|好歹/.test(text)) {
    return dense.microBeats <= 1
      ? `${name}：眉头皱一下，嘴角往下压。`
      : `${name}：眉头皱一下又压住，嘴角往下收；句尾下颌轻收，呼吸短住。`;
  }
  if (/下一位|冷漠|冷淡/.test(text) && /面试官/.test(name)) {
    return dense.microBeats <= 1
      ? `${name}：眼皮压低，嘴角不动。`
      : `${name}：眼皮压低，嘴角不动；下颌轻抬一下，呼吸平稳。`;
  }
  if (/怒|气|吼|骂|怨/.test(text)) {
    return dense.microBeats <= 1
      ? `${name}：眼神压住，嘴角收紧。`
      : `${name}：眼神压住，眉心收紧；嘴角收住，下颌轻顶。`;
  }
  if (/惊|怕|危险|不可能|突然|愣/.test(text)) {
    return dense.microBeats <= 1
      ? `${name}：眼睛睁大一点，呼吸断一下。`
      : `${name}：眼睛睁大一点，嘴唇微张；呼吸断一下后收浅，肩颈绷住。`;
  }
  return dense.microBeats <= 1
    ? `${name}：视线短暂停住，呼吸变浅。`
    : `${name}：视线短暂停住，眼皮轻抬；呼吸变浅，嘴唇抿住。`;
};

const joinLines = (items: string[]) => items.map((item) => clean(item)).filter(Boolean).join(' ');

const voiceDirection = (dialogue: string, text: string) => {
  if (!dialogue) return '无';
  if (isVoiceOrOffscreen(dialogue)) {
    return /喊|急|！|!/.test(dialogue)
      ? '画外声偏急，音量略高，句尾收住。'
      : '画外声平稳偏低，语速放慢。';
  }
  if (/保洁|打扫|交给我|好歹/.test(`${dialogue} ${text}`)) return '熟人式抱怨，语速偏快，音量正常，句尾泄气。';
  if (/下一位/.test(`${dialogue} ${text}`)) return /冷漠|冷淡|面试官/.test(`${dialogue} ${text}`) ? '冷淡短促，音量正常，语速偏快，句尾干脆。' : '短促叫号，语速偏快，音量略抬。';
  if (/请问|在吗|吗|是不是|为什么/.test(dialogue)) return '克制询问，语速中等，尾音压低。';
  if (/喊|！|!/.test(dialogue)) return '音量抬高，语速偏急，句尾收住。';
  return '自然口语，语速中等，音量正常。';
};

export const t6PerformanceDesignExpert = (
  ctx: T6Context,
  content: T6ShotContent,
  visual: T6VisualResult,
): T6Performance => {
  const inputs = resolveInputs(ctx, content);
  const names = subjectNames(inputs);
  const subject = names[0] || '当前主体';
  const dialogue = extractDialogue(content, ctx);
  const combinedText = clean([
    content.content,
    inputs.rawShot?.content,
    inputs.rawShot?.dialogue,
    inputs.basis?.character_goal_emotion,
    inputs.basis?.character_core,
    inputs.basis?.core_information,
  ].filter(Boolean).join('；'));
  const isOffscreen = isVoiceOrOffscreen(`${dialogue} ${combinedText}`);

  if (content.shotKind === '空镜') {
    return finalizePerformance({
      action: '',
      microExpression: '',
      dialogue: '',
      tone: '无',
    });
  }

  if (content.shotKind === '物件镜') {
    return finalizePerformance({
      action: names.length
        ? joinLines(names.map((name) => actionLineFor(name, content.content, 'object', visual.duration)))
        : '',
      microExpression: names.length ? joinLines(names.map((name) => microLineFor(name, combinedText, visual))) : '',
      dialogue,
      tone: dialogue ? voiceDirection(dialogue, combinedText) : '无',
    });
  }

  if (!names.length && !dialogue) {
    return finalizePerformance({
      action: '',
      microExpression: '',
      dialogue: '',
      tone: '无',
    });
  }

  if (dialogue && isOffscreen) {
    const visibleBeat = [inputs.rawShot?.content, content.content].map((item) => clean(item)).find(hasVisibleHumanAction) || '';
    return finalizePerformance({
      action: visibleBeat && names.length ? actionLineFor(subject, visibleBeat, 'actor', visual.duration) : '',
      microExpression: visual.shotSize.includes('近') || visual.shotSize.includes('特写')
        ? microLineFor(subject, combinedText, visual)
        : '',
      dialogue,
      tone: voiceDirection(dialogue, combinedText),
    });
  }

  if (dialogue) {
    const speaker = speakerName(dialogue, subject);
    const listeners = names.filter((name) => !speaker.includes(name));
    const dialogueBeat = clean([dialogue, content.content, combinedText].join('；'));
    return finalizePerformance({
      action: listeners.length
        ? joinLines([actionLineFor(speaker, dialogueBeat, 'speaker', visual.duration), ...listeners.map((name) => actionLineFor(name, dialogueBeat, 'listener', visual.duration))])
        : actionLineFor(speaker, dialogueBeat, 'speaker', visual.duration),
      microExpression: joinLines([speaker, ...listeners].map((name) => microLineFor(name, combinedText, visual))),
      dialogue,
      tone: voiceDirection(dialogue, `${combinedText} ${ctx.styleTable?.performance?.tendency || ''}`),
    });
  }

  return finalizePerformance({
    action: names.length > 1
      ? joinLines(names.map((name) => actionLineFor(name, content.content, 'actor', visual.duration)))
      : actionLineFor(subject, content.content, 'actor', visual.duration),
    microExpression: joinLines((names.length ? names : [subject]).map((name) => microLineFor(name, combinedText, visual))),
    dialogue: '',
    tone: '无',
  });
};
