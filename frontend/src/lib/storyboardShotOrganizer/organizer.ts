import { buildShotOrganizationPolicy } from './stylePolicy';
import { propNamesFromText, readT4Signals } from './t4Signals';
import type {
  OrganizedShotContent,
  OrganizationPlan,
  OrganizerBasis,
  OrganizerCharacter,
  OrganizerContext,
  OrganizerRawShot,
  OrganizerScene,
} from './types';

const clean = (value?: string | number | null) => String(value ?? '').replace(/\s+/g, ' ').trim();
const truncate = (value?: string, max = 60) => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};
const unique = (items: Array<string | undefined | null>) => Array.from(new Set(items.map((item) => clean(item)).filter(Boolean)));
const shotText = (shot: OrganizerRawShot) => clean([shot.content, shot.character, shot.dialogue, shot.rhythmHint].filter(Boolean).join(' '));
const shotCoreText = (shot: OrganizerRawShot) => clean([shot.content, shot.character, shot.dialogue].filter(Boolean).join(' '));

const findBasis = (shot: OrganizerRawShot, bases: OrganizerBasis[]) => bases.find((basis) => basis.rawShotId === shot.id);
const findScene = (shot: OrganizerRawShot, scenes: OrganizerScene[]) => scenes.find((scene) => scene.name && shot.sceneRef.includes(scene.name))
  || scenes.find((scene) => scene.name && shotText(shot).includes(scene.name))
  || scenes[0];
const findCharacters = (shot: OrganizerRawShot, characters: OrganizerCharacter[]) => {
  const text = shotText(shot);
  return characters.filter((item) => item.name && text.includes(item.name));
};
const assetNeedsFor = (shot: OrganizerRawShot, characters: OrganizerCharacter[], scenes: OrganizerScene[]) => {
  const scene = findScene(shot, scenes);
  return unique([
    ...findCharacters(shot, characters).map((item) => item.name),
    scene?.name,
    ...propNamesFromText(shotText(shot)),
  ]);
};

const sameSceneActionChain = (shot: OrganizerRawShot, next?: OrganizerRawShot) => {
  if (!next) return false;
  if (shot.sceneRef !== next.sceneRef) return false;
  if (shot.sourceType === '对白' || next.sourceType === '对白') return false;
  const text = [shot.content, next.content].join(' ');
  return /走|跑|冲|转身|跟|追|来到|穿过|进入|离开|推|拉|拿|递|打开|关上|停住/.test(text);
};

const mainShotKindFrom = (shot: OrganizerRawShot, basis: OrganizerBasis | undefined, signals: ReturnType<typeof readT4Signals>): OrganizedShotContent['shotKind'] => {
  const text = shotCoreText(shot);
  if (signals.objectFocus && signals.props.length && (signals.pureObjectShot || /特写|刻着|上刻着|背面|眼珠|微微转动|掉在|指节发白|泥水|血迹/.test(text))) return '物件镜';
  if (shot.sourceType === '转场') return '空镜';
  if (/艺术化|特效|光色提示|光色变化/.test([basis?.task_aesthetic, basis?.shot_interest, text].filter(Boolean).join('；'))) return '艺术化表达镜';
  return '叙事镜';
};

const needsEmptyShot = (shot: OrganizerRawShot, signals: ReturnType<typeof readT4Signals>) => {
  const text = shotCoreText(shot);
  if (shot.sourceType === '转场') return true;
  if (!signals.spaceFocus) return false;
  return signals.sceneChanged || /空镜|环境|空间|时间|段落衔接|段落收束|一天后/.test(text);
};

const needsReaction = (shot: OrganizerRawShot, basis: OrganizerBasis | undefined, signals: ReturnType<typeof readT4Signals>) => {
  const text = [shotCoreText(shot), basis?.core_information, basis?.character_goal_emotion, basis?.shot_interest].filter(Boolean).join('；');
  if (shot.sourceType === '对白') return false;
  if (signals.soundFocus || /VO|OS|画外|自言自语/.test(text)) return false;
  if (signals.nextAlreadyReaction) return false;
  if (/反应|眼神|脸色|沉默|低头不语|犹豫|坚定|不可置信|愣|怔|垂头丧气|慢慢抬头|抬头/.test(shotCoreText(shot))) return false;
  if (!(signals.relationFocus || signals.emotionFocus || signals.silenceFocus || signals.delayFocus)) return false;
  return /分手|羞辱|泄露天机|断子绝孙|凶险|不可置信|不屑|轻蔑|沉默|低头不语|拒绝|威胁|死亡|危险|眼神|犹豫|怕/.test(text);
};

const needsSplit = (shot: OrganizerRawShot, signals: ReturnType<typeof readT4Signals>) => {
  if (shot.sourceType === '对白') return false;
  if (signals.pureObjectShot) return false;
  if (!signals.hasInterest || !signals.multiBeat) return false;
  return signals.delayFocus || signals.relationFocus || signals.emotionFocus || signals.lightFocus || signals.aftermathFocus;
};

const reactionTargetFor = (shot: OrganizerRawShot, basis: OrganizerBasis | undefined, characters: OrganizerCharacter[]) => {
  const visibleNames = unique(clean(shot.character).split(/[、，,\s/]+/));
  const shotCore = shotCoreText(shot);
  const basisText = [basis?.character_goal_emotion, basis?.blocking_consistency, basis?.core_information].filter(Boolean).join('；');
  const text = [shotCore, basisText].filter(Boolean).join('；');
  const scored = characters
    .map((item) => {
      const name = clean(item.name);
      if (!name || !text.includes(name)) return null;
      const direct = new RegExp(`${name}[^；。]*?(情绪|反应|脸色|眼神|沉默|犹豫|不可置信|压住|受压|变化|转向|被|看见|听见)`).test(text);
      const affected = new RegExp(`(对方|他|她|众人|爷爷|小雅|李乘风)[^；。]*${name}|${name}[^；。]*(被|受|承接|看见|听见)`).test(text);
      const activeSpeaker = new RegExp(`^${name}[：:]`).test(shotCore) || new RegExp(`^${name}`).test(shotCore);
      let score = 0;
      if (direct) score += 6;
      if (affected) score += 4;
      if (basis?.character_goal_emotion?.includes(name)) score += 3;
      if (basis?.blocking_consistency?.includes(name)) score += 2;
      if (shotCore.includes(name)) score += 1;
      if (visibleNames.includes(name)) score += 1;
      if (activeSpeaker && shot.dialogue) score -= 3;
      if (!shot.dialogue && new RegExp(`^${name}`).test(shotCore)) score -= 4;
      return { name, score };
    })
    .filter((item): item is { name: string; score: number } => !!item && item.score > 0)
    .sort((a, b) => b.score - a.score);
  return unique(scored.map((item) => item.name)).slice(0, 1).join('、') || visibleNames[0] || '当前受压角色';
};

const contentTextFor = (shot: OrganizerRawShot) => {
  if (shot.dialogue) return [shot.character, shot.dialogue].filter(Boolean).join('：');
  return shot.content || `${shot.character || '角色'}：${shot.dialogue || ''}`;
};

const mainSplitReasonFor = (basis: OrganizerBasis | undefined, fallback: string) => {
  const main = clean(basis?.task_main);
  if (!main) return `执行原始镜头信息：${truncate(fallback, 44)}`;
  return `执行镜头任务：${truncate(main.replace(/主任务=/g, ''), 56)}`;
};

const keepReasonFor = (shotKind: OrganizedShotContent['shotKind'], basis: OrganizerBasis | undefined, fallback: string) => {
  if (shotKind === '物件镜') return `保留物件/线索状态：${truncate(basis?.shot_interest || fallback, 44)}`;
  if (shotKind === '空镜') return `保留空间/时间交代：${truncate(basis?.space_consistency || fallback, 44)}`;
  return `不拆：${truncate(basis?.core_information || fallback, 52)}`;
};

const decide = (
  shot: OrganizerRawShot,
  index: number,
  ctx: OrganizerContext,
  skippedByMerge: Set<string>,
): OrganizationPlan => {
  const basis = findBasis(shot, ctx.bases);
  const policy = buildShotOrganizationPolicy(ctx.styleTable);
  const prev = ctx.rawShots[index - 1];
  const next = ctx.rawShots[index + 1];
  const nextBasis = next ? findBasis(next, ctx.bases) : undefined;
  const signals = readT4Signals(shot, basis, prev, next);
  const nextSignals = next ? readT4Signals(next, nextBasis, shot, ctx.rawShots[index + 2]) : undefined;
  const mainShotKind = mainShotKindFrom(shot, basis, signals);
  if (skippedByMerge.has(shot.id)) {
    return {
      rawShotId: shot.id,
      decision: '保留一镜',
      reason: '上一条已作为合并运动镜的主镜，本条只保留引用关系，不再重复输出。',
      stylePolicy: policy.note,
      outputCount: 0,
    };
  }
  if (
    policy.motionMergeBias !== '避免炫技合并'
    && sameSceneActionChain(shot, next)
    && !signals.hasInterest
    && !nextSignals?.hasInterest
  ) {
    skippedByMerge.add(next!.id);
    return {
      rawShotId: shot.id,
      decision: '合并运动镜',
      reason: `同场连续动作链，没有独立信息点，可合并为一个运动镜。`,
      stylePolicy: policy.note,
      outputCount: 1,
      mergeWithNext: true,
      mergeText: next?.content,
      mainShotKind: '艺术化表达镜',
    };
  }
  if (needsEmptyShot(shot, signals) && policy.emptyShotBias !== '少补空镜') {
    return {
      rawShotId: shot.id,
      decision: '补空镜',
      reason: `空间或转场承担信息，先补空镜建立场面。`,
      stylePolicy: policy.note,
      outputCount: 2,
      mainShotKind,
    };
  }
  if (needsReaction(shot, basis, signals) && policy.reactionBias !== '少补反应镜') {
    return {
      rawShotId: shot.id,
      decision: '补反应镜',
      reason: `关系或情绪落点需要被看见，且下一镜未承接反应，补一镜可见反应。`,
      stylePolicy: policy.note,
      outputCount: 2,
      mainShotKind,
    };
  }
  if (needsSplit(shot, signals) && policy.splitBias !== '克制拆分') {
    return {
      rawShotId: shot.id,
      decision: '拆成多镜',
      reason: `动作或信息点较多，且存在独立看点，拆出第二个注意力落点。`,
      stylePolicy: policy.note,
      outputCount: 2,
      mainShotKind,
    };
  }
  return {
    rawShotId: shot.id,
    decision: '保留一镜',
    reason: mainShotKind === '物件镜'
      ? `物件或线索是核心，作为物件镜保留，不补反应。`
      : `核心信息单一，保留一镜。`,
    stylePolicy: policy.note,
    outputCount: 1,
    mainShotKind,
  };
};

const contentForDecision = (
  shot: OrganizerRawShot,
  basis: OrganizerBasis | undefined,
  plan: OrganizationPlan,
  characters: OrganizerCharacter[],
  scenes: OrganizerScene[],
): OrganizedShotContent[] => {
  const text = contentTextFor(shot);
  const scene = findScene(shot, scenes);
  const assets = assetNeedsFor(shot, characters, scenes);
  const signals = readT4Signals(shot, basis);
  const mainShotKind = plan.mainShotKind || mainShotKindFrom(shot, basis, signals);
  const base = {
    rawShotId: shot.id,
    basisRef: basis?.rawShotId || shot.id,
    assetNeeds: assets,
    organizationDecision: plan.decision,
    organizationReason: plan.reason,
    organizationExpert: '镜头组织专家' as const,
    expert: '分镜切分专家' as const,
  };
  const make = (suffix: string, shotKind: OrganizedShotContent['shotKind'], content: string, splitReason: string): OrganizedShotContent => ({
    id: `shot-${shot.index}-${suffix}`,
    index: 0,
    shotKind,
    content,
    splitReason,
    ...base,
  });
  if (plan.decision === '补空镜') {
    return [
      make('empty', '空镜', `${scene?.name || shot.sceneRef}：建立空间、时间或环境状态`, plan.reason),
      make('main', mainShotKind === '空镜' ? '叙事镜' : mainShotKind, text, `承接空镜，${mainSplitReasonFor(basis, plan.reason)}`),
    ];
  }
  if (plan.decision === '补反应镜') {
    const target = reactionTargetFor(shot, basis, characters);
    return [
      make('dialogue', mainShotKind === '物件镜' ? '叙事镜' : mainShotKind, text, mainSplitReasonFor(basis, plan.reason)),
      make('reaction', '反应镜', `${target}承接上一镜信息后的可见反应`, `补${target}的可见反应，不新增对白`),
    ];
  }
  if (plan.decision === '拆成多镜') {
    const secondKind: OrganizedShotContent['shotKind'] = signals.lightFocus
      ? '艺术化表达镜'
      : signals.objectFocus
        ? '物件镜'
        : signals.relationFocus || signals.emotionFocus
          ? '反应镜'
          : '叙事镜';
    return [
      make('info', mainShotKind === '物件镜' ? '叙事镜' : mainShotKind, text, `先完成主要信息：${truncate(basis?.core_information || basis?.task_main || plan.reason, 56)}`),
      make('beat', secondKind, `围绕“${truncate(basis?.shot_interest || basis?.plot_node || text, 32)}”形成第二个注意力落点`, `拆出第二注意点：${truncate(basis?.shot_interest || plan.reason, 48)}`),
    ];
  }
  if (plan.decision === '合并运动镜') {
    return [make('motion', '艺术化表达镜', `${text}${plan.mergeText ? `；顺接：${plan.mergeText}` : ''}`, plan.reason)];
  }
  return [make('main', mainShotKind, text, keepReasonFor(mainShotKind, basis, plan.reason))];
};

export const makeOrganizedShotContents = (ctx: OrganizerContext): OrganizedShotContent[] => {
  const skippedByMerge = new Set<string>();
  const rows = ctx.rawShots.flatMap((shot, index) => {
    const plan = decide(shot, index, ctx, skippedByMerge);
    if (plan.outputCount <= 0) return [];
    return contentForDecision(shot, findBasis(shot, ctx.bases), plan, ctx.characters, ctx.scenes);
  });
  return rows.map((row, index) => ({ ...row, index: index + 1 }));
};
