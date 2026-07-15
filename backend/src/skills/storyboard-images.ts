import type { Skill, SkillContext } from './types.js';
import { styleToText, type StyleLock } from './film-experts.js';

// 取主体/场景名核心 key（去括号/逗号后缀）用于匹配
function nameKey(name: string): string {
  return String(name || '').split(/[（(,，、\s]/)[0].trim();
}

// 本镜出场人物 → 资产主体参考图
function shotSubjectRefs(r: any, subjects: any[]): string {
  const names: string[] = (r?.design?.in_frame && r.design.in_frame.length
    ? r.design.in_frame
    : (r?.design?.emotions || []).map((e: any) => e?.char)
  ).filter(Boolean);
  const refs = subjects
    .filter((s: any) => {
      const k = nameKey(s.name);
      return k && names.some((n) => String(n).includes(k));
    })
    .map((s: any) => `${s.name} ${s.ref}`);
  return refs.join('、');
}

// 本镜所属场景（据初始帧/叙事文本模糊匹配；匹配不到给全部场景的第一个）
function shotSceneRef(r: any, scenes: any[]): { name: string; ref: string } | null {
  const text = `${r?.design?.initial_frame || ''}${r?.design?.narrative || ''}`;
  const hit = scenes.find((s: any) => { const k = nameKey(s.name); return k && text.includes(k); });
  return hit || scenes[0] || null;
}

const STD_COVERAGE = [
  '大远景确立', '高角度俯瞰', '低角度仰拍', '正对主墙面', '纵深引导', '角落广角', '关键道具区中景', '细节插入空镜', '入口正反打',
];

/** 分镜图：本镜静帧（**可含人物**），参考 场景图 + 本镜机位对应的九宫格格 + 人物资产图。 */
function shotImagePrompt(n: number, r: any, style: StyleLock, subjRefs: string, scene: { name: string; ref: string } | null): string {
  const d = r.design || {};
  const st = d.shot_type || '中景';
  const sceneTxt = scene ? `场景图 ${scene.ref}（${scene.name}）+ 本场景九宫格中「${st}」机位对应的那一格（锁机位与空间）` : '场景见资产';
  return (
    `分镜${n}（${st}）\n` +
    `${style.style_words}。${st}。${(d.initial_frame || r.title || '').trim()}。\n` +
    `画面含人物：${subjRefs || '见资产清单'}（引用人物资产图保形象一致）；\n` +
    `空间/机位参考：${sceneTxt}；\n` +
    `画质 ${style.quality}；调色 ${style.color}；光影 ${d.lighting || style.lighting}。电影感剧照，16:9。\n` +
    `（不要字幕、不要水印、不要文字）`
  );
}

/** 分镜线稿图：参考"分镜N图"的同一画面，黑白线稿；**人物面部只给轮廓不画五官**；**场景细节要画全**。 */
function shotLineartPrompt(n: number, r: any, subjRefs: string, scene: { name: string; ref: string } | null): string {
  const d = r.design || {};
  const st = d.shot_type || '中景';
  const sceneTxt = scene ? `场景 ${scene.ref}` : '';
  return (
    `分镜${n}（${st}）线稿\n` +
    `参考"分镜${n}图"的同一画面与构图，转成黑白分镜线稿、铅笔速写、仅线条不上色：\n` +
    `**人物面部只勾轮廓、不画五官**（face as blank outline only, no facial features）；\n` +
    `**场景细节要画全**（背景结构/道具/环境的线条都要勾出，不留空）；\n` +
    `主体 ${subjRefs || '见资产'}；${sceneTxt}。\n` +
    `（黑白线稿、no color、不要字幕水印）`
  );
}

/** 场景九宫格：用本场景分镜的实际机位（不足9用标准覆盖补），沿用场景图+俯视图、全无人物。 */
function grid9Prompt(scene: any, sceneShots: any[], allScenes: any[]): string {
  const idx = allScenes.findIndex((s) => s.ref === scene.ref);
  const floorRef = `俯视图（参考"${scene.name}场景俯视图"）`;
  // 本场景分镜的景别/机位
  const fromShots: string[] = [];
  for (const r of sceneShots) {
    const st = r.design?.shot_type;
    if (st && !fromShots.includes(st)) fromShots.push(st);
  }
  const positions: string[] = [];
  for (const p of fromShots) { if (positions.length < 9) positions.push(`${p}（取自分镜）`); }
  for (const p of STD_COVERAGE) { if (positions.length < 9) positions.push(p); }
  const grids = positions
    .slice(0, 9)
    .map((p, i) => `格${i + 1} ${p}：沿用场景图（${scene.ref}）外观与空间、${floorRef}，只换机位/景别/距离；Negative 含 no people。`)
    .join('\n');
  return `${scene.name} 场景九宫格（9 个不同机位、全部无人物）\n固定前缀：场景图 ${scene.ref}，${scene.name}场景俯视图。\n${grids}`;
}

/**
 * storyboard_images（出片后可选）：把已出完的分镜表 + 资产清单，组装成
 *  - 分镜图（每镜一张静帧图提示词）
 *  - 分镜线稿图（每镜黑白线稿）
 *  - 场景九宫格（每场景9机位、用分镜实际机位、无人物）
 * 全确定性组装（不额外烧 token），引用资产参考图保证一致性。
 */
export const storyboardImages: Skill = {
  name: 'storyboard_images',
  kind: 'code',
  description:
    '【全部分段提示词出完后再用】把分镜表+资产清单组装成可选的出图提示词：image_type=shot 出分镜图(每镜静帧)、lineart 出分镜线稿图、grid9 出场景九宫格(用分镜实际机位、无人物)、all 全出。前置：storyboard_pipeline 已全部出完。',
  parameters: {
    type: 'object',
    properties: {
      image_type: {
        type: 'string',
        enum: ['shot', 'lineart', 'grid9', 'all'],
        description: 'shot=分镜图 / lineart=分镜线稿图 / grid9=场景九宫格 / all=三者全出',
      },
    },
    required: ['image_type'],
  },
  async run(args, ctx: SkillContext) {
    const st: any = ctx.getArtifact('shot_table');
    const rows: any[] = st?.shots || [];
    if (!rows.length || !st?._done) {
      return { result: '请先用 storyboard_pipeline 把全部分镜出完，再来出这些图。', summary: '分镜未出完', final: true };
    }
    const assets: any = ctx.getArtifact('asset_list') || { subjects: [], scenes: [] };
    const subjects = assets.subjects || [];
    const scenes = assets.scenes || [];
    const slRaw: any = ctx.getArtifact('style_lock');
    const style: StyleLock = (slRaw && slRaw.camera ? slRaw : { style_words: '', type_tone: '', rhythm: '', color: '', lighting: '', composition: '', camera: '', cut: '', quality: '' }) as StyleLock;
    void styleToText; // 保留依赖（避免未用告警）

    const type = String(args?.image_type || 'shot');
    const parts: string[] = [];

    // 依赖顺序：九宫格(锁机位空间) → 分镜图(参考场景+九宫格机位+人物) → 线稿(参考分镜图)
    if (type === 'grid9' || type === 'all') {
      const blocks = scenes.map((sc: any) => {
        const sceneShots = rows.filter((r) => { const s = shotSceneRef(r, scenes); return s && s.ref === sc.ref; });
        return grid9Prompt(sc, sceneShots, scenes);
      });
      parts.push(`## 场景九宫格（每场景9机位·无人物，共 ${scenes.length} 套）\n用分镜实际机位，不足9个用标准覆盖补。\n\n${blocks.join('\n\n')}`);
    }
    if (type === 'shot' || type === 'all') {
      const blocks = rows.map((r) => shotImagePrompt(r.n, r, style, shotSubjectRefs(r, subjects), shotSceneRef(r, scenes)));
      parts.push(`## 分镜图（每镜静帧·可含人物，共 ${rows.length} 张）\n参考 场景图 + 对应机位的九宫格格 + 人物资产图，保跨镜一致。\n\n${blocks.join('\n\n')}`);
    }
    if (type === 'lineart' || type === 'all') {
      const blocks = rows.map((r) => shotLineartPrompt(r.n, r, shotSubjectRefs(r, subjects), shotSceneRef(r, scenes)));
      parts.push(`## 分镜线稿图（每镜黑白线稿，共 ${rows.length} 张）\n参考分镜图同一画面；人物面部只勾轮廓不画五官；场景细节画全。\n\n${blocks.join('\n\n')}`);
    }

    return {
      result: parts.join('\n\n──────────\n\n') || '没有可出的图。',
      summary: `已出 ${type} 图提示词`,
      final: true,
    };
  },
};
