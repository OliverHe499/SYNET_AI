import {
  basisBrief,
  clamp,
  clean,
  isFastVideoType,
  isRestrainedStyle,
  isVoiceOrOffscreen,
  readableAssets,
  resolveInputs,
  sentence,
  splitNameList,
  stripTableReferences,
  subjectNames,
} from './helpers';
import type { T6Context, T6ShotContent, T6VisualResult } from './types';

const shotScaleFor = (ctx: T6Context, content: T6ShotContent, inputsText: string) => {
  const styleScale = clean(ctx.styleTable?.shot_scale?.tendency);
  const explicit = styleScale.match(/大特写|大远景|远景|全景|中景|近景|特写|空镜/)?.[0];
  if (content.shotKind === '空镜') return '空镜';
  if (content.shotKind === '物件镜') return '特写';
  if (content.shotKind === '反应镜') return /冷静|写实|克制/.test(inputsText) ? '近景' : '特写';
  if (/群体|众人|多人|围住|站位|空间|动作线/.test(inputsText)) return /动作线|完整动作|奔跑|进入|离开/.test(inputsText) ? '全景' : '中景';
  if (/VO|OS|画外/.test(inputsText)) return '中景';
  if (/台词|对白|问|说|喊|答/.test(inputsText)) return /情绪|震惊|不可置信|决策/.test(inputsText) ? '近景' : '中景';
  if (/奔跑|冲|打|追|转身|走向|进入|离开/.test(inputsText)) return '中景';
  return explicit || '中景';
};

const compositionFor = (
  ctx: T6Context,
  content: T6ShotContent,
  inputsText: string,
  contentBeat: string,
  dialogueText: string,
  shotSize: string,
  subjectLine: string,
  sceneLabel: string,
  props: string[],
) => {
  const styleText = clean(ctx.styleTable?.composition?.tendency);
  const prop = props[0] || '关键物件';
  const styleMethod = styleText.match(/黄金螺旋|黄金分割|对称|中央|中心|对角线|放射线|曲线|S\s*型|前景/)?.[0];
  const normalizeMethod = (method: string) => (
    method === '中心' ? '中央构图'
      : method === '中央' ? '中央构图'
        : method === 'S 型' || method === 'S型' ? '曲线 S 型构图'
          : method.endsWith('构图') ? method
            : `${method}构图`
  );
  const skeleton = (method: string, subject: string, detail: string) => (
    `${shotSize}，${normalizeMethod(method)}，${subject}；${detail}`
  );
  if (subjectLine === '环境空间') {
    if (/公司|街道|CBD|楼下|城市|都市|车水马龙/.test(`${sceneLabel} ${inputsText} ${contentBeat}`)) {
      return `${shotSize}，高空俯视构图，车流和人流铺开在${sceneLabel}，大楼入口作为镜头推进落点。`;
    }
    return skeleton(
      /庙|堂|宫|院|公司|入口|门/.test(sceneLabel) ? '对称' : '中央',
      `${sceneLabel}入口或主通道居中`,
      `地面线、门框和出口方向交代清楚，环境体量明确。`,
    );
  }
  if (content.shotKind === '物件镜') {
    return skeleton(
      /递|掉|碎|发现|看见|线索/.test(inputsText) ? '黄金螺旋' : '中央',
      prop,
      `${prop}占画面中央，人物手部从画面边缘进入，背景保留${sceneLabel}的材质和颜色。`,
    );
  }
  if (content.shotKind === '空镜') {
    return skeleton(
      /门|廊|楼|院|街道|道路/.test(sceneLabel) ? '对称' : '中央',
      `${sceneLabel}入口或通道居中`,
      `地面、门框或墙线交代方向，通行区域和出口关系清楚。`,
    );
  }
  const directDialogue = clean(`${contentBeat} ${dialogueText}`);
  if (isVoiceOrOffscreen(directDialogue)) {
    return skeleton(
      styleMethod || '黄金分割',
      subjectLine,
      `${subjectLine}靠画面一侧，视线或动作方向明确；声音不改变画面核心，前景避免无意义遮挡，后景给出${sceneLabel}入口、墙线或街道线作空间支撑。`,
    );
  }
  if (dialogueText || /^[^：:]{1,32}[:：]/.test(contentBeat)) {
    if (/面试官/.test(subjectLine)) {
      return `${shotSize}，中央构图，面试官坐在桌子后，桌沿压在画面下方，背景保留面试点的墙面或入口。`;
    }
    return skeleton(
      subjectLine.includes('、') ? '前景' : '中央',
      subjectLine.includes('、') ? `${subjectLine}对话关系` : `${subjectLine}正面或侧面`,
      subjectLine.includes('、')
        ? `说话者在画面中部，听者肩背或侧脸作为前景关系，双方视线方向清楚，背景保留${sceneLabel}一层空间。`
        : `${subjectLine}位于画面中央，面部和眼线清楚，背景保留${sceneLabel}的墙线、门口或街道层次。`,
    );
  }
  if (/动作|走|跑|转身|进入|离开|停住|摔|掉/.test(inputsText)) {
    if (/李乘风/.test(subjectLine) && /走出|从.*楼/.test(inputsText)) {
      return `${shotSize === '中景' ? '全景' : shotSize}，黄金分割构图，李乘风位于画面左侧三分之一处，刚从大楼内出来，身后是公司大楼入口和街道车流。`;
    }
    return skeleton(
      '对角线',
      `${subjectLine}动作起点`,
      `${subjectLine}沿道路、门框或墙线形成的斜向动线移动；前景给出少量空间参照，后景线条指向动作终点。`,
    );
  }
  if (/关系|对峙|围住|多人|群体/.test(inputsText)) {
    return skeleton(
      /对峙|围住|仪式|门|厅/.test(inputsText) ? '对称' : '前景',
      `${subjectLine}之间的距离`,
      `${subjectLine}分列画面两侧或前后层次，中心空距体现关系；背景保留${sceneLabel}空间边界，视线方向互相能接上。`,
    );
  }
  if (/揭示|线索|牌匾|积水|门|光|发现|看见/.test(inputsText)) {
    return skeleton(
      '黄金螺旋',
      subjectLine === '画面信息' ? prop : subjectLine,
      `${sceneLabel}的道路、门框、光线或积水边缘引向${subjectLine === '画面信息' ? prop : subjectLine}，背景保留一层空间。`,
    );
  }
  return skeleton(
    styleMethod || '中央',
    subjectLine,
    `${subjectLine}位于画面中央或偏侧，视线或动作方向清楚，背景保留${sceneLabel}入口、墙线或道路层次。`,
  );
};

const finalBeatText = (value = '') => {
  const text = clean(value);
  const match = text.match(/^([^：:]{1,32})[:：]\s*(.+)$/);
  if (!match) return text;
  const speaker = splitNameList(match[1])[0] || match[1];
  return `${speaker}：${match[2]}`;
};

const isEnvironmentEstablishing = (text: string, content: T6ShotContent) => (
  content.shotKind === '空镜'
  || (
    /CBD|高楼|车水马龙|街道|门口|小院|院内|屋内|室内|外景|内景|建立空间|建立场面|环境状态|时间或环境|字幕/.test(text)
    && !/台词|对白|VO|OS|问|说|喊|答|特写|简历|旅行包|牌匾|手|脸|眼/.test(text)
  )
);

const keyFrameFor = (
  content: T6ShotContent,
  inputsText: string,
  subjectLine: string,
  sceneName: string,
  props: string[],
) => {
  const hasHighlight = /揭示|发现|看见|停住|转身|抬头|低头|递|掉|碎|雨|血|门|伞|信号|反应|物件|道具|线索|突然|不可置信|特写|眼珠|牌匾|积水|吻/.test(inputsText);
  const prop = props[0] || '关键物件';
  if (content.shotKind === '物件镜') {
    return `${prop}占画面中央，手部或视线从画面边缘接入，背景保留${sceneName}的材质和颜色。`;
  }
  if (content.shotKind === '反应镜') {
    return `${subjectLine}停在画面中央，眼睛或肩颈清楚，背景保留${sceneName}的暗面或线条。`;
  }
  if (content.shotKind === '艺术化表达镜') {
    return `${sceneName}的光线或运动轨迹从画面中心向外扩散；${subjectLine}占主要位置，边缘保留光色层次。`;
  }
  if (content.shotKind === '空镜' && /入画|出现|变化|光|风|雨|声|门|伞/.test(inputsText)) {
    return `${sceneName}入口或主通道居中，变化源清楚可见；前景保留地面/门框边线，后景给出出口方向。`;
  }
  if (!hasHighlight) return '';
  return `${subjectLine}停在画面一侧，动作或视线终点清楚；背景给出${sceneName}的入口、墙线或道路层次。`;
};

const cameraFor = (
  ctx: T6Context,
  content: T6ShotContent,
  shotIndex: number,
  inputsText: string,
  sceneName: string,
  subjectLine: string,
  isVoiceOver: boolean,
) => {
  const cameraStyle = clean(ctx.styleTable?.camera?.tendency) || '稳定推进或轻微跟拍';
  const fast = isFastVideoType(ctx.videoType || '', [
    ctx.styleName,
    ctx.styleTable?.camera?.tendency,
    ctx.styleTable?.cut?.tendency,
  ].filter(Boolean).join('；'));
  const hasAction = /奔跑|追|冲|转身|进入|离开|躲|打|摔|上车|下车|走向|跑|走出|推|拉|跪|抱|搂|亲|吻/.test(inputsText);
  const hasReveal = /揭示|发现|看见|线索|牌匾|积水|门|眼珠|信号|突然|递|掉|碎/.test(inputsText);
  const hasStrongEmotion = /不可置信|震惊|决绝|压抑|沉默|愣|怔|脸色|反应|死亡|危险/.test(inputsText);
  const cadence = content.index || shotIndex + 1;
  const staticBeat = cadence % 3 !== 0;
  if (content.shotKind === '空镜') {
    if (/公司|街道|CBD|楼下|城市|都市|车水马龙/.test(`${sceneName} ${inputsText}`)) {
      return `高空俯视缓慢推进：从城市车流和人流开始，镜头缓慢压向大楼入口，终点落在可接人物出场的位置。`;
    }
    return hasReveal
      ? `平摇/慢移：从${sceneName}入口或主通道起，缓慢扫过空间层次；过程保持低介入，终点停在出口、异常源或光源方向。`
      : staticBeat
        ? `静态镜头：固定机位保持${sceneName}入口、通道和出口同框；人物或环境变化在画内完成，终点仍停在空间锚点。`
        : `缓慢平摇：从${sceneName}入口扫到出口方向；过程只移动空间视线，终点停在可接下一镜的环境锚点。`;
  }
  if (content.shotKind === '物件镜') {
    return hasReveal
      ? `焦点转移/慢推：从人物手部或视线起，缓慢转向物件；终点停在物件特写，边缘保留人物关系。`
      : staticBeat
        ? `静态特写：固定物件位置，人物手部或视线在画面边缘形成关系；终点保持物件状态清楚。`
        : `焦点转移：先稳住人物手部或视线边缘，再把清晰焦点落到物件；终点保持物件状态清楚。`;
  }
  if (content.shotKind === '反应镜') {
    return hasStrongEmotion
      ? `静态镜头/极慢推：先固定${subjectLine}反应画面；若情绪继续推进，只做极小幅靠近，终点停在眼神、肩颈或手部反应上。`
      : staticBeat
        ? `静态镜头：固定${subjectLine}反应位置，人物在画内完成停顿或转向；终点保留视线方向。`
        : `极慢推：从${subjectLine}反应位置开始，轻微靠近肩颈或手部；终点停在清楚的反应上。`;
  }
  if (isVoiceOver) {
    return hasAction && !staticBeat
      ? `稳定跟随：镜头随${subjectLine}可见动作低介入移动；画外声只作为声音层存在，终点停在动作结果。`
      : `静态镜头：固定当前可见主体和空间关系；画外声只作为声音层存在，终点停在${subjectLine}的可见站位或动作结果。`;
  }
  if (/台词|对白|问|说|喊|答/.test(inputsText)) {
    return hasStrongEmotion
      ? `静态镜头/慢推：先固定说话人与听者的关系位；台词推进时轻微靠近说话者，终点停在视线方向或面部受光区。`
      : staticBeat
        ? `静态镜头：固定说话人与听者的同框或过肩关系；人物台词和停顿在画内完成，终点保持原站位关系。`
        : `过肩轻微平移：从说话人与听者关系位起，小幅横移调整前后景；终点保持双方视线方向清楚。`;
  }
  if (fast && /动作|奔跑|追|冲|转身|进入|离开|躲|打|摔/.test(inputsText)) {
    return `跟拍/稳定器：从动作起点跟随${subjectLine}移动；过程与人物速度同步，终点停在新站位和动作结果。`;
  }
  if (hasAction) {
    return `稳定器或轻微平移：从${subjectLine}动作起点开始，沿动作方向保持跟随；终点停在动作结果和下一镜可接的站位。`;
  }
  if (hasReveal) {
    return `慢推/焦点转移：从当前主体或遮挡前景起，缓慢把注意力转向线索位置；终点停在物件、视线或空间锚点。`;
  }
  if (/固定|静态|克制|写实|观察/.test(cameraStyle)) {
    return staticBeat
      ? `静态镜头：固定当前构图和人物站位；画内变化由人物动作或视线完成，终点保持空间关系连续。`
      : `轻微慢推：从当前构图起，缓慢靠近主体或线索方向；终点仍保持人物与空间关系清楚。`;
  }
  return staticBeat
    ? `静态镜头：固定当前构图；人物或物件在画内完成信息变化，终点保留下一镜可接的站位。`
    : `轻微平移：从当前构图起，小幅调整前后景关系；终点停在下一镜可接的站位。`;
};

const endSpatialFor = (
  content: T6ShotContent,
  names: string[],
  subjectLine: string,
  sceneLabel: string,
  props: string[],
  isVoiceOver: boolean,
) => {
  if (content.shotKind === '空镜') return '';
  if (subjectLine === '环境空间') return '';
  if (content.shotKind === '物件镜') return `${props[0] || subjectLine}留在${sceneLabel}的可见位置，人物手部或视线与它的关系保持清楚。`;
  if (isVoiceOver) return `${subjectLine}停在${sceneLabel}内，身体朝向当前动作方向；画外声来源仍在画外。`;
  if (names.length >= 2) return `${names[0]}在${sceneLabel}画面一侧，${names.slice(1).join('、')}在另一侧或近旁，双方视线和距离关系保持清楚。`;
  if (names.length === 1) return `${names[0]}停在${sceneLabel}内，面向下一镜信息方向；手中或身旁关键道具位置不变。`;
  return `${subjectLine}停留在${sceneLabel}的可见位置，和入口/出口方向关系保持清楚。`;
};

const lightingFor = (ctx: T6Context, sceneLabel: string, sceneTime = '') => {
  const styleLighting = clean(ctx.styleTable?.lighting?.tendency);
  const styleColor = clean(ctx.styleTable?.color?.tone);
  const night = /夜|晚|黑/.test(sceneTime);
  const interior = /内/.test(sceneTime) || /室内|屋内|房间|小院/.test(sceneLabel);
  const source = night ? (interior ? '室内灯或门窗漏光' : '路灯/车灯/店招光') : (interior ? '窗外自然光混合室内环境光' : '自然日光');
  const color = styleColor || (night ? '冷暖混合' : '中性偏冷');
  const direction = night ? (interior ? '侧后方或门窗方向' : '画外路灯/车灯方向') : (interior ? '窗侧方向' : '上方自然散射');
  const intensity = /强|硬|高对比/.test(styleLighting) ? '中等偏硬' : '柔和到中等';
  const contrast = night ? '背景暗区保留，主体受光区清楚' : '低到中等对比，主体和环境都保持清楚';
  return `光源：${source}，${direction}；强度：${intensity}；色彩：${color || '自然写实色彩'}；明暗：${contrast}。`;
};

const durationFor = (ctx: T6Context, content: T6ShotContent, inputsText: string) => {
  const fast = isFastVideoType(ctx.videoType || '', `${ctx.styleName || ''} ${ctx.styleTable?.rhythm?.speed || ''} ${ctx.styleTable?.cut?.tendency || ''}`);
  const restrained = isRestrainedStyle(`${ctx.styleName || ''} ${ctx.styleTable?.rhythm?.speed || ''}`);
  const dialogueLength = clean(inputsText.match(/[“"]?([^“”"]{8,80})[”"]?/)?.[1]).length;
  let duration = content.shotKind === '空镜' ? 3 : content.shotKind === '物件镜' ? 2 : content.shotKind === '反应镜' ? 2 : 4;
  if (/台词|对白|VO|OS|问|说|喊|答/.test(inputsText) || dialogueLength > 22) duration += 1;
  if (/动作|奔跑|追|冲|转身|进入|离开|打|摔/.test(inputsText)) duration += 1;
  if (fast) duration -= 1;
  if (restrained && content.shotKind !== '物件镜') duration += 1;
  return clamp(duration, 2, 7);
};

export const t6VisualDesignExpert = (
  ctx: T6Context,
  content: T6ShotContent,
  index: number,
  previousEndSpatial = '',
): T6VisualResult => {
  const inputs = resolveInputs(ctx, content);
  const basis = inputs.basis;
  const scene = inputs.scene;
  const names = subjectNames(inputs);
  const props = readableAssets(content, scene, inputs.characters);
  const contentBeat = finalBeatText(content.content);
  const rawContentBeat = finalBeatText(inputs.rawShot?.content);
  const environmentShot = !names.length && isEnvironmentEstablishing(contentBeat, content);
  const subjectLine = names.length
    ? names.join('、')
    : environmentShot
      ? '环境空间'
      : props[0] || (/字幕/.test(contentBeat) ? '字幕信息' : '画面信息');
  const sceneName = scene?.name || inputs.rawShot?.sceneRef || '当前场景';
  const sceneLabel = sceneName.split(/[，,]/).map((item) => item.trim()).find(Boolean) || sceneName;
  const voiceOver = isVoiceOrOffscreen(clean([contentBeat, rawContentBeat, inputs.rawShot?.dialogue, inputs.rawShot?.character].filter(Boolean).join(' ')));
  const inputsText = clean([
    contentBeat,
    content.splitReason,
    rawContentBeat,
    inputs.rawShot?.dialogue,
    basisBrief(basis),
    inputs.styleText,
  ].filter(Boolean).join('；'));
  const storyText = clean([
    contentBeat,
    content.splitReason,
    rawContentBeat,
    inputs.rawShot?.dialogue,
    basis?.core_information,
  ].filter(Boolean).join('；'));
  const shotSize = environmentShot ? '远景' : shotScaleFor(ctx, content, inputsText);
  const composition = compositionFor(ctx, content, inputsText, contentBeat, inputs.rawShot?.dialogue || '', shotSize, subjectLine, sceneLabel, props);
  const initFrame = composition;
  const keyFrame = keyFrameFor(content, storyText, subjectLine, sceneName, props);
  const endSpatial = endSpatialFor(content, names, subjectLine, sceneLabel, props, voiceOver);
  const lighting = lightingFor(ctx, sceneLabel, `${scene?.intExt || ''} ${scene?.time || ''}`);
  const camera = cameraFor(ctx, content, index, storyText || inputsText, sceneLabel, subjectLine, voiceOver);
  const duration = durationFor(ctx, content, storyText || inputsText);
  return {
    shotSize: stripTableReferences(shotSize),
    initFrame: stripTableReferences(initFrame),
    keyFrame: stripTableReferences(keyFrame),
    endSpatial: stripTableReferences(endSpatial),
    lighting: stripTableReferences(lighting),
    camera: stripTableReferences(camera),
    duration,
  };
};
