import type { Skill, SkillContext } from './types.js';
import {
  analyzeAndSegment,
  characterCore,
  assetPrompt,
  designShot,
  reviewShot,
  redlineScan,
  reviewRubric,
  resolveStyleLock,
  styleToText,
  segmentLook,
  stripNegation,
  nineDimText,
  hashStr,
  type Shot,
  type ShotDesign,
  type StyleLock,
} from './film-experts.js';
import { computeDuration } from './shot-timer.js';

const SEG_CAP = 200; // 一镜一画拆细后的分镜总上限（安全截断，支持长剧本≤15000字）
const DIRECT_BATCH = 60; // 直出模式每批分镜上限：≤60 一次跑完，超 60 才分批续跑
const MAX_REDO = 1; // 逐镜工艺门 FAIL 当场返工次数上限
function clampBatch(n: any): number {
  const v = Math.round(Number(n) || DIRECT_BATCH);
  return Math.max(1, Math.min(DIRECT_BATCH, v));
}

function clip(s: string, n = 3500): string {
  return s && s.length > n ? s.slice(0, n) + '\n…(略)' : s || '';
}

const JINGBIE = /(大?远景|全景|中全景|中近景|中景|近景|大?特写|广角|俯[视瞰]|仰[视拍])/;
// 分镜画面散文（不标注字段名）：初始帧 + 叙事过程；分镜序号在分段时再加（每段从1重编号）
function shotBody(d: ShotDesign): string {
  let frame = (d.initial_frame || '').trim();
  // #3 初始帧必须写明景别：开头若没出现景别词，用 shot_type 补在最前
  if (d.shot_type && !JINGBIE.test(frame.slice(0, 14))) frame = `${d.shot_type}。${frame}`;
  let narr = (d.narrative || '').trim();
  // #4 结束空间关系要明确：用结构化 spatial_end 把收尾补清楚（先修掉末尾悬空逗号；已写清就不重复）
  const se = (d.spatial_end || '').trim();
  if (se) {
    narr = narr.replace(/[，、]\s*$/, '。');
    const tail = narr.slice(-36);
    if (!tail.includes(se) && !/结束[时位]|收尾时/.test(tail)) {
      narr = `${narr}${/[。！？」]$/.test(narr) ? '' : '。'}结束时，${se}。`;
    }
  }
  return [frame, narr].filter(Boolean).join('\n');
}
function bodyOf(r: any): string {
  if (r?.body) return r.body;
  if (r?.design) return shotBody(r.design);
  return r?.assembled || '';
}
// 取主体/场景名的核心 key（去掉括号/逗号后缀）用于判断它是否出现在本段
function nameKey(name: string): string {
  return String(name || '').split(/[（(,，、\s]/)[0].trim();
}
// 情绪弧线（文字、无符号）
function arcText(seq: string[]): string {
  if (seq.length === 1) return seq[0];
  if (seq.length === 2) return `由${seq[0]}转为${seq[1]}`;
  const mid = seq.slice(1, -1).map((s) => `渐转${s}`).join('，');
  return `由${seq[0]}，${mid}，最终${seq[seq.length - 1]}`;
}

/**
 * 把分镜按 ≤cap 秒切成多个**分段**；**每个分段=一条独立完整提示词**：
 * 各自带完整头部（首句+画面风格+主体+场景+情绪目标+场景氛围+画质/调色/光影/镜头调色）+
 * 本段分镜（**分镜从 1 重新编号**）。最终产出多条分段提示词，不做"单元"分组。
 */
async function renderDoc(ctx: SkillContext, style: StyleLock, assets: any, rows: any[], cap: number): Promise<{ doc: string; totalSec: number; segCount: number }> {
  // 1) 按 ≤cap 秒分段
  const groups: any[][] = [];
  let cur: any[] = [];
  let acc = 0;
  for (const r of rows) {
    if (acc + r.duration_seconds > cap && cur.length) { groups.push(cur); cur = []; acc = 0; }
    cur.push(r);
    acc += r.duration_seconds;
  }
  if (cur.length) groups.push(cur);

  const allSubjects = assets?.subjects || [];
  const allScenes = assets?.scenes || [];

  // 2) 逐段渲染成完整提示词（四块看相要素**逐段统筹、只写本段的**）
  const segDocs: string[] = [];
  for (const g of groups) {
    if (ctx.signal?.aborted) break;
    // 本段画质/调色/光影/镜头调色——据本段镜头统筹，只写这一段的
    const look = await segmentLook(ctx, g, style);
    const detailBlock = [`画质：${look.quality}`, `调色：${look.color}`, `光影：${look.lighting}`, `镜头调色：${look.lens}`].join('\n');
    // 本段用于匹配出镜主体/场景的文本（画面散文 + 出镜人物名）
    const segText =
      g.map((r) => bodyOf(r)).join('\n') + '\n' +
      g.flatMap((r) => (r.design?.emotions || []).map((e: any) => e?.char || '')).join(' ');

    // 本段出镜主体（匹配不到则退回全部主体）
    const subjMatched = allSubjects.filter((s: any) => { const k = nameKey(s.name); return k && segText.includes(k); });
    const subjLines = (subjMatched.length ? subjMatched : allSubjects)
      .map((s: any) => `${s.name} ${s.ref}${s.dialogue ? '，音色语气 参考音频' : ''}`)
      .join('\n');

    // 本段场景（匹配不到则退回全部场景）
    const sceneMatched = allScenes.filter((s: any) => { const k = nameKey(s.name); return k && segText.includes(k); });
    const sceneLines = (sceneMatched.length ? sceneMatched : allScenes).map((s: any) => `${s.name} ${s.ref}`).join('\n');

    // 本段情绪弧线（仅本段镜头内、合并相邻重复）
    const emoSeq = new Map<string, string[]>();
    for (const r of g)
      for (const e of (r.design?.emotions || []) as { char: string; words: string }[]) {
        if (!e?.char) continue;
        const stt = String(e.words || '').split(/[，,、;；]/).map((w) => w.trim()).filter(Boolean).join('、');
        if (!stt) continue;
        if (!emoSeq.has(e.char)) emoSeq.set(e.char, []);
        const arr = emoSeq.get(e.char)!;
        if (arr[arr.length - 1] !== stt) arr.push(stt);
      }
    const emoLines = [...emoSeq].map(([c, seq]) => `${c}：${arcText(seq)}`).join('\n');

    // 本段分镜（从 1 重新编号）
    let local = 0;
    const shotsText = g.map((r) => `分镜${++local}（约${r.duration_seconds}秒）\n${bodyOf(r)}`).join('\n\n');

    segDocs.push([
      '不要生成背景音乐，画面不要生成字幕。',
      `画面风格：${style.style_words}`,
      `主体：\n${subjLines || '（见资产清单）'}`,
      `场景：\n${sceneLines || '（见资产清单）'}`,
      `情绪目标：\n${emoLines || '（见各分镜）'}`,
      `场景氛围/故事氛围：${style.type_tone}`,
      detailBlock,
      shotsText,
    ].join('\n\n'));
  }

  const totalSec = rows.reduce((a, r) => a + r.duration_seconds, 0);
  // 分段之间用分隔条隔开，每段下方就是一条可直接投喂的完整提示词
  const doc = segDocs
    .map((d, i) => {
      const sec = groups[i].reduce((a: number, r: any) => a + r.duration_seconds, 0);
      const over = sec > cap + 0.1 ? '　⚠超上限' : '';
      return `══════════ 分段 ${i + 1}（约${sec.toFixed(1)}s / ≤${cap}s${over}）══════════\n\n${stripNegation(d)}`;
    })
    .join('\n\n\n');
  return { doc, totalSec, segCount: groups.length };
}

// 中间批次：只列出本批新设计的分镜，**不做分段**（全部出完后再分段）；分镜用全局序号便于看进度
function renderFlat(newRows: any[]): string {
  return stripNegation(newRows.map((r) => `分镜${r.n}（约${r.duration_seconds}秒）\n${bodyOf(r)}`).join('\n\n'));
}

const CONTINUE_BLOCK =
  '```film-options\n' +
  JSON.stringify({
    question: '还有分镜没出完，继续出下一批？',
    dimension: '续跑',
    options: [
      { key: 'A', label: '继续出下一批', recommended: true },
      { key: 'B', label: '先停在这' },
    ],
    exits: [],
    allowDescribe: false,
  }) +
  '\n```';

/**
 * storyboard_pipeline：把剧本跑成分镜提示词（容器技能，**支持分批续跑**）。
 * 每次调用设计一批（≤BATCH 个分镜），进度存进 shot_table；未出完则给"继续"按钮，
 * 用户回复继续时再调本技能从断点续跑；全部出完才打分。
 */
export const storyboardPipeline: Skill = {
  name: 'storyboard_pipeline',
  kind: 'code',
  description:
    '把剧本跑成可投喂视频模型的分镜提示词（完整流水线：九维分析→拆镜→人物内核→资产清单→逐分镜设计/表演/计时/组装→编组→打分）。前置：会话里需已有用户确认的《风格定调表》（先调 style_direction）。当用户已确认风格、要"出分镜/出提示词"时调用。',
  parameters: {
    type: 'object',
    properties: {
      script: { type: 'string', description: '剧本正文（若上文已给可重述要点）' },
      duration_cap: { type: 'integer', enum: [15, 30], description: '单段时长上限秒（默认15）' },
      style_hint: {
        type: 'string',
        description: '用户给的风格倾向/已选方案（如"冷峻悬疑、冷调硬光、固定长镜"或"方案A·纪实诗篇"）。直出模式下用它内部锁定风格，无需另调 style_direction。',
      },
      batch_size: {
        type: 'integer',
        description:
          '每批设计多少个分镜（1–60）。直出模式不传（默认60：≤60个分镜一次跑完，超60自动分批）。逐批/逐环模式传用户选的数字，按该数量分批续跑。',
      },
      step_confirm: {
        type: 'boolean',
        description: '逐环确认模式：传 true 时，拆镜完成后先把拆镜清单交用户确认、暂不设计；用户确认后再逐镜设计（配合小 batch_size 逐环推进）。',
      },
    },
    required: ['script'],
  },
  async run(args, ctx: SkillContext) {
    const setupArt: any = ctx.getArtifact('setup');
    const argScript = String(args?.script ?? '');
    const savedScript = setupArt && typeof setupArt.script === 'string' ? setupArt.script : '';
    const script = savedScript && savedScript.length >= argScript.length ? savedScript : argScript || savedScript;
    const styleHint = String(args?.style_hint ?? '');
    const cap = Number(args?.duration_cap ?? setupArt?.time_cap ?? 15) || 15;

    // 先解析/锁定风格（用户改了风格→这里按新风格重锁），据此算"输入签名"，判断已存分镜表是否还适用
    const hadStyle = !!((ctx.getArtifact('style_lock') as any)?.camera);
    if (!hadStyle) ctx.progress({ type: 'tool_call', name: 'style_direction', phase: 'start' });
    const style: StyleLock = await resolveStyleLock(ctx, script, styleHint);
    if (!hadStyle) ctx.progress({ type: 'tool_call', name: 'style_direction', phase: 'done' });
    const styleText = styleToText(style);
    const sig = `${hashStr(script)}~${cap}~${hashStr(styleText)}`;

    // ---- 续跑判定：已存分镜表 + 输入签名一致（剧本/时长/风格都没变）+ 还没出完 → 断点续跑；否则按新输入重来 ----
    const st: any = ctx.getArtifact('shot_table');
    const resuming =
      st && Array.isArray(st._segmented) && Array.isArray(st.shots) &&
      st.shots.length < st._segmented.length && !st._done && st._sig === sig;

    let charText: string;
    let assets: any;
    let segmented: Shot[];
    let rows: any[];
    let batchSize: number;

    if (resuming) {
      batchSize = clampBatch(st._batch ?? args?.batch_size);
      charText = (ctx.getArtifact('character_bible') as any)?.text || '';
      assets = ctx.getArtifact('asset_list') || { subjects: [], scenes: [] };
      segmented = st._segmented as Shot[];
      rows = st.shots;
    } else {
      batchSize = clampBatch(args?.batch_size);
      ctx.progress({ type: 'tool_call', name: 'character_core', phase: 'start' });
      charText = await characterCore(ctx, script);
      ctx.setArtifact('character_bible', { text: charText });
      ctx.progress({ type: 'tool_call', name: 'character_core', phase: 'done' });

      ctx.progress({ type: 'tool_call', name: 'shot_analyst+segmenter', phase: 'start' });
      segmented = await analyzeAndSegment(ctx, script, styleText, SEG_CAP, cap);
      ctx.progress({ type: 'tool_call', name: 'shot_analyst+segmenter', phase: 'done', summary: `拆出 ${segmented.length} 个分镜` });
      if (!segmented.length) {
        return { result: '拆镜失败：未能从剧本中解析出分镜，请补充更具体的剧情。', summary: '拆镜为空', final: true };
      }

      // 资产清单：剧本一致的已存清单直接复用（含 asset_prompt 出的资产图提示词），否则重建
      const existingAssets: any = ctx.getArtifact('asset_list');
      if (
        existingAssets && Array.isArray(existingAssets.subjects) &&
        (existingAssets.subjects.length || (existingAssets.scenes || []).length) &&
        existingAssets._scriptSig === hashStr(script)
      ) {
        assets = existingAssets;
      } else {
        ctx.progress({ type: 'tool_call', name: 'asset_prompt', phase: 'start' });
        assets = await assetPrompt(ctx, script, styleText);
        assets._scriptSig = hashStr(script);
        ctx.setArtifact('asset_list', assets);
        ctx.progress({ type: 'tool_call', name: 'asset_prompt', phase: 'done' });
      }

      rows = [];
      ctx.setArtifact('continuity', { entries: [] }); // 新输入重来：清空旧账本，避免跨任务串味
      ctx.setArtifact('shot_table', { shots: rows, _segmented: segmented, _cap: cap, _batch: batchSize, _sig: sig, _done: false });

      // 逐环确认：拆镜完成后先把拆镜清单交用户过目，暂不设计；确认("继续")后由续跑路径逐镜设计
      if (args?.step_confirm) {
        const list = segmented
          .map((s) => {
            const nd = nineDimText(s.nine_dim).slice(0, 36);
            return `分镜${s.n}　${s.title}${s.is_action ? '　[动作戏]' : ''}\n  ${s.desc}${nd ? `\n  〔九维：${nd}…〕` : ''}`;
          })
          .join('\n\n');
        const SEG_CONFIRM_BLOCK =
          '```film-options\n' +
          JSON.stringify({
            question: '拆镜方案确认？确认后开始逐镜设计（逐环确认）',
            dimension: '拆镜确认',
            options: [
              { key: 'A', label: '确认，开始逐镜设计', recommended: true },
              { key: 'B', label: '我要调整拆镜' },
            ],
            exits: [],
            allowDescribe: true,
          }) +
          '\n```';
        const result = `已据九维一镜一画拆出 **${segmented.length}** 个分镜（每段≤${cap}s，每批 ${batchSize} 镜逐环出）👇\n\n${list}\n\n──────────\n确认后我逐镜设计、当场过工艺门、逐批给你过目。\n\n${SEG_CONFIRM_BLOCK}`;
        return { result, summary: `拆镜完成 ${segmented.length} 镜，待确认`, final: true };
      }
    }

    // ---- 设计下一批（≤batchSize 个分镜）----
    const start = rows.length;
    const batch = segmented.slice(start, start + batchSize);
    // 连续性账本：逐镜更新、持久化，跨镜核对（断点续跑也能续上）
    const ledger: any[] = (ctx.getArtifact('continuity') as any)?.entries || rows.map((r) => ({
      n: r.n, spatial_end: r.design?.spatial_end || '', in_frame: r.design?.in_frame || [], anchor: r.design?.spatial_anchor || '',
    }));
    const contText = (): string => {
      const last = ledger[ledger.length - 1];
      if (!last) return '';
      return `上一镜(#${last.n})结束空间：${last.spatial_end || ''}；画框内：${(last.in_frame || []).join('、') || '—'}；锚点：${last.anchor || '—'}。运镜延续统一风格「${style.camera}」，光向/色调沿用定调；一镜到底段间位置须连续。`;
    };
    let prevContinuity = contText();
    for (const shot of batch) {
      if (ctx.signal?.aborted) break;
      ctx.progress({ type: 'tool_call', name: `design_shot#${shot.n}`, phase: 'start' });
      let d = await designShot(ctx, shot, style, charText, prevContinuity);
      // 逐分镜工艺门：代码红线 + LLM 审；FAIL 当场返工，**返工结果再复审**，最多返工 MAX_REDO 次
      let redos = 0;
      while (!ctx.signal?.aborted) {
        ctx.progress({ type: 'tool_call', name: `review#${shot.n}`, phase: 'start' });
        const issues = [...redlineScan(shotBody(d)), ...(await reviewShot(ctx, shot, d, style, prevContinuity)).issues];
        if (!issues.length) {
          ctx.progress({ type: 'tool_call', name: `review#${shot.n}`, phase: 'done', summary: redos ? `返工后 PASS` : 'PASS' });
          break;
        }
        if (redos >= MAX_REDO) {
          ctx.progress({ type: 'tool_call', name: `review#${shot.n}`, phase: 'done', summary: `返工${redos}次仍有${issues.length}项，采用当前版` });
          break;
        }
        redos++;
        ctx.progress({ type: 'tool_call', name: `review#${shot.n}`, phase: 'done', summary: `FAIL→返工${redos}：${issues.slice(0, 2).join('；')}` });
        d = await designShot(ctx, shot, style, charText, prevContinuity, issues.join('；'));
      }
      const { seconds } = computeDuration({ dialogue: d.dialogue, action_beats: d.action_beats, camera_move: d.camera_move_key, empty: d.is_empty });
      const body = shotBody(d);
      rows.push({ n: shot.n, title: shot.title, design: d, duration_seconds: seconds, body });
      ledger.push({ n: shot.n, spatial_end: d.spatial_end || '', in_frame: d.in_frame || [], anchor: d.spatial_anchor || '' });
      ctx.setArtifact('continuity', { entries: ledger });
      prevContinuity = contText();
      // 每镜存盘，可断点续跑
      ctx.setArtifact('shot_table', { shots: rows, _segmented: segmented, _cap: cap, _batch: batchSize, _sig: sig, _done: rows.length >= segmented.length });
      ctx.progress({ type: 'tool_call', name: `design_shot#${shot.n}`, phase: 'done', summary: `约${seconds}s` });
    }

    const done = rows.length >= segmented.length;

    // 未出完：只展示本批新分镜，**先不分段**（全部分镜出完后再统一按≤cap分段）
    if (!done) {
      const remaining = segmented.length - rows.length;
      const flat = renderFlat(rows.slice(start));
      const result =
        `本批分镜（第 ${start + 1}–${rows.length} 镜）：\n\n${flat}\n\n──────────\n📋 已出 **${rows.length}/${segmented.length}** 镜，还有 **${remaining}** 镜未出。\n（全部分镜出完后，再统一按≤${cap}s 切成多个分段提示词并打分。）回复「继续」出下一批。\n\n${CONTINUE_BLOCK}`;
      return { result, summary: `批次完成 ${rows.length}/${segmented.length}（还有${remaining}镜）`, final: true };
    }

    // 全部分镜出完 → 此时才切分段（每段一条完整提示词、四块看相逐段统筹）+ 红线硬卡 + 打分
    const { doc } = await renderDoc(ctx, style, assets, rows, cap);
    // 成片红线自检（确定性）：首句/分镜标号/全文红线
    const docRl = [...redlineScan(doc)];
    if (!/不要生成背景音乐，画面不要生成字幕。/.test(doc)) docRl.unshift('首句红线：缺固定首句');
    if (!/分镜1（/.test(doc)) docRl.unshift('分镜标号红线：缺"分镜N"标号');
    const rlText = docRl.length
      ? `⚠ 成片红线命中（需修正）：\n- ${[...new Set(docRl)].join('\n- ')}`
      : '✅ 成片红线自检通过（首句/标号/否定句/比喻/定格/精确数值/一镜一画）';
    ctx.progress({ type: 'tool_call', name: 'review_rubric', phase: 'start' });
    const score = await reviewRubric(ctx, doc, styleToText(style));
    ctx.progress({ type: 'tool_call', name: 'review_rubric', phase: 'done' });
    const totalSec = rows.reduce((a, r) => a + r.duration_seconds, 0);
    // 全部分段出完 → 询问要不要再出 分镜图/线稿/九宫格（确定性、不烧 token）
    const IMAGES_BLOCK =
      '```film-options\n' +
      JSON.stringify({
        question: '分段提示词已全部出完，要不要再出图？（可多次点）',
        dimension: '出图',
        options: [
          { key: 'A', label: '分镜图（每镜静帧）' },
          { key: 'B', label: '分镜线稿图' },
          { key: 'C', label: '场景九宫格' },
          { key: 'D', label: '都要' },
          { key: 'E', label: '不用了' },
        ],
        exits: [],
        allowDescribe: false,
      }) +
      '\n```';
    const result = `${doc}\n\n──────────\n${rlText}\n\n【审片打分】\n${score}\n\n──────────\n📐 需要的话我还能据此出图：\n\n${IMAGES_BLOCK}`;
    return { result, summary: `全部 ${rows.length} 个分镜 + 红线自检 + 打分（约${Math.round(totalSec)}s）`, final: true };
  },
};
