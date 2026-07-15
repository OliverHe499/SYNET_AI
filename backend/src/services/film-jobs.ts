import { db } from '../db.js';
import { config } from '../config.js';
import { runFilmToolkit } from './film-toolkit.js';
import {
  runWebDynamicDescriptionAgent,
  runWebDynamicPromptReviewAgent,
  runWebStoryboardAssetPromptAgent,
  runWebStoryboardSegmentAgent,
  runWebStoryboardSegmentReviewAgent,
  runWebStoryboardShotRewriteAgent,
} from './storyboard-agents.js';

export type FilmJobType = 'script_outline' | 'script_generate' | 'script_v2_creative' | 'script_v2_rewrite' | 'script_v2_analysis' | 'storyboard_generate' | 'storyboard_segment_agent' | 'storyboard_segment_review_agent' | 'storyboard_shot_rewrite_agent' | 'storyboard_dynamic_agent' | 'storyboard_dynamic_review_agent' | 'storyboard_asset_prompt_agent' | 'asset_extract' | 'asset_generate';
export type FilmJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface FilmJobRow {
  id: number;
  user_id: number;
  project_id: number | null;
  type: FilmJobType;
  status: FilmJobStatus;
  progress: number;
  message: string;
  input: string;
  result: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
}

const runningByType = new Map<FilmJobType, number>([
  ['script_outline', 0],
  ['script_generate', 0],
  ['script_v2_creative', 0],
  ['script_v2_rewrite', 0],
  ['script_v2_analysis', 0],
  ['storyboard_generate', 0],
  ['storyboard_segment_agent', 0],
  ['storyboard_segment_review_agent', 0],
  ['storyboard_shot_rewrite_agent', 0],
  ['storyboard_dynamic_agent', 0],
  ['storyboard_dynamic_review_agent', 0],
  ['storyboard_asset_prompt_agent', 0],
  ['asset_extract', 0],
  ['asset_generate', 0],
]);
const runningControllers = new Map<number, AbortController>();

let pumpQueued = false;

function safeJson<T = any>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function concurrencyFor(type: FilmJobType): number {
  if (type === 'storyboard_generate' || type === 'storyboard_segment_agent' || type === 'storyboard_segment_review_agent' || type === 'storyboard_shot_rewrite_agent' || type === 'storyboard_dynamic_agent' || type === 'storyboard_dynamic_review_agent' || type === 'storyboard_asset_prompt_agent') return config.filmToolkit.storyboardConcurrency;
  return config.filmToolkit.scriptConcurrency;
}

function updateJob(id: number, patch: Partial<Pick<FilmJobRow, 'status' | 'progress' | 'message' | 'result' | 'error' | 'started_at' | 'finished_at'>>) {
  const fields = Object.keys(patch) as Array<keyof typeof patch>;
  if (!fields.length) return;
  const assignments = fields.map((field) => `${field} = ?`).join(', ');
  const values = fields.map((field) => patch[field] ?? null);
  db.prepare(`UPDATE film_jobs SET ${assignments}, updated_at = datetime('now') WHERE id = ?`).run(...values, id);
}

function serializeJob(row: FilmJobRow) {
  return {
    id: row.id,
    projectId: row.project_id ?? undefined,
    type: row.type,
    status: row.status,
    progress: row.progress,
    message: row.message,
    result: safeJson(row.result, undefined),
    error: row.error || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at || undefined,
    finishedAt: row.finished_at || undefined,
  };
}

export type PublicFilmJob = ReturnType<typeof serializeJob>;

export function enqueueFilmJob(userId: number, type: FilmJobType, input: unknown, projectId?: number | null): PublicFilmJob {
  const info = db
    .prepare('INSERT INTO film_jobs (user_id, project_id, type, input) VALUES (?, ?, ?, ?)')
    .run(userId, projectId ?? null, type, JSON.stringify(input ?? {}));
  schedulePump();
  return getFilmJob(userId, Number(info.lastInsertRowid))!;
}

export function getFilmJob(userId: number, id: number): PublicFilmJob | null {
  const row = db.prepare('SELECT * FROM film_jobs WHERE id = ? AND user_id = ?').get(id, userId) as FilmJobRow | undefined;
  return row ? serializeJob(row) : null;
}

export function listFilmJobs(
  userId: number,
  filters: { types?: FilmJobType[]; statuses?: FilmJobStatus[]; operationKey?: string; limit?: number } = {},
): PublicFilmJob[] {
  const limit = Math.max(1, Math.min(filters.limit || 20, 100));
  const types = filters.types?.length ? filters.types : undefined;
  const statuses = filters.statuses?.length ? filters.statuses : undefined;
  const clauses = ['user_id = ?'];
  const values: Array<string | number> = [userId];
  if (types) {
    clauses.push(`type IN (${types.map(() => '?').join(', ')})`);
    values.push(...types);
  }
  if (statuses) {
    clauses.push(`status IN (${statuses.map(() => '?').join(', ')})`);
    values.push(...statuses);
  }
  if (filters.operationKey) {
    clauses.push("json_extract(input, '$.operationKey') = ?");
    values.push(filters.operationKey);
  }
  const rows = db
    .prepare(`SELECT * FROM film_jobs WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT ?`)
    .all(...values, limit) as unknown as FilmJobRow[];
  return rows.map(serializeJob);
}

export function cancelFilmJob(userId: number, id: number): PublicFilmJob | null {
  const row = db.prepare('SELECT * FROM film_jobs WHERE id = ? AND user_id = ?').get(id, userId) as FilmJobRow | undefined;
  if (!row) return null;
  if (row.status === 'succeeded' || row.status === 'failed' || row.status === 'cancelled') {
    return serializeJob(row);
  }
  if (row.status === 'queued') {
    updateJob(row.id, {
      status: 'cancelled',
      progress: 100,
      message: '任务已取消',
      error: null,
      finished_at: new Date().toISOString(),
    });
    return getFilmJob(userId, id);
  }
  updateJob(row.id, {
    message: '正在取消任务',
  });
  runningControllers.get(row.id)?.abort();
  return getFilmJob(userId, id);
}

export function schedulePump() {
  if (pumpQueued) return;
  pumpQueued = true;
  setTimeout(() => {
    pumpQueued = false;
    pumpJobs();
  }, 0);
}

function pumpJobs() {
  const types: FilmJobType[] = ['script_outline', 'script_generate', 'script_v2_creative', 'script_v2_rewrite', 'script_v2_analysis', 'storyboard_generate', 'storyboard_segment_agent', 'storyboard_segment_review_agent', 'storyboard_shot_rewrite_agent', 'storyboard_dynamic_agent', 'storyboard_dynamic_review_agent', 'storyboard_asset_prompt_agent', 'asset_extract', 'asset_generate'];
  for (const type of types) {
    while ((runningByType.get(type) || 0) < concurrencyFor(type)) {
      const row = db
        .prepare('SELECT * FROM film_jobs WHERE status = ? AND type = ? ORDER BY id ASC LIMIT 1')
        .get('queued', type) as FilmJobRow | undefined;
      if (!row) break;
      runningByType.set(type, (runningByType.get(type) || 0) + 1);
      updateJob(row.id, {
        status: 'running',
        progress: 5,
        message: '任务已开始',
        started_at: new Date().toISOString(),
        error: null,
      });
      void runJob(row).finally(() => {
        runningByType.set(type, Math.max(0, (runningByType.get(type) || 1) - 1));
        schedulePump();
      });
    }
  }
}

function getText(row: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = row[key];
    if (value != null && String(value).trim()) return String(value);
  }
  return fallback;
}

function toStoryboardPackage(toolkitResult: any, input: any) {
  const shots = Array.isArray(toolkitResult?.shots) ? toolkitResult.shots : [];
  const now = new Date().toISOString();
  const rawShots = shots.map((shot: any, index: number) => {
    const timecode = getText(shot, ['时间码', 'timecode']);
    const camera = getText(shot, ['景别机位运镜', 'camera']);
    const prompt = getText(shot, ['终极Seedance提示词', 'prompt']);
    return {
      id: `film-toolkit-raw-${index + 1}`,
      index: index + 1,
      sceneRef: timecode ? `枢鹿分镜引擎 ${timecode}` : '枢鹿分镜',
      sourceType: '动作',
      content: camera || prompt.slice(0, 120) || `第 ${index + 1} 镜`,
      character: '',
      dialogue: '',
      rhythmHint: timecode || '按枢鹿分镜引擎时长规划',
    };
  });
  const contents = shots.map((shot: any, index: number) => {
    const camera = getText(shot, ['景别机位运镜', 'camera']);
    return {
      id: `film-toolkit-content-${index + 1}`,
      index: index + 1,
      rawShotId: rawShots[index]?.id || `film-toolkit-raw-${index + 1}`,
      basisRef: rawShots[index]?.id || `film-toolkit-raw-${index + 1}`,
      shotKind: '叙事镜',
      content: camera || `枢鹿分镜引擎第 ${index + 1} 镜`,
      splitReason: '枢鹿影元 Seedance 四段式分镜生成',
      assetNeeds: [],
      organizationDecision: '保留为视频生成镜头',
      organizationReason: '枢鹿分镜引擎已完成镜头设计、时长和提示词组装',
      organizationExpert: '镜头组织专家',
      expert: '分镜切分专家',
    };
  });
  const finalShots = shots.map((shot: any, index: number) => ({
    shotContentId: contents[index]?.id || `film-toolkit-content-${index + 1}`,
    shotSize: getText(shot, ['景别机位运镜', 'camera']),
    initFrame: getText(shot, ['时间码', 'timecode']),
    keyFrame: '',
    endSpatial: '',
    lighting: '',
    camera: getText(shot, ['景别机位运镜', 'camera']),
    duration: 0,
    performance: { action: '', microExpression: '', dialogue: '', tone: '' },
    finalPrompt: getText(shot, ['终极Seedance提示词', 'prompt']),
    visualExpert: '视觉设计专家',
    perfExpert: '表演设计专家',
  }));
  const currentDraft = input?.currentDraft || {};
  return {
    source: {
      engine: '枢鹿分镜引擎',
      styleName: input?.styleName,
      model: input?.model,
      shotCount: shots.length,
      stderr: toolkitResult?.stderr,
    },
    experts: {
      T6: {
        rules: '枢鹿影元 Seedance 2.0 四段式提示词引擎',
        inputs: ['分集剧本', '导演风格表'],
        generatedAt: now,
      },
    },
    handoff: {
      module5: finalShots.map((shot: any, index: number) => ({
        episode: '待分集确认',
        mark: `T6-${index + 1}`,
        prompt: shot.finalPrompt,
      })),
    },
    tables: {
      rawShots,
      characters: Array.isArray(currentDraft.characters) ? currentDraft.characters : [],
      scenes: Array.isArray(currentDraft.scenes) ? currentDraft.scenes : [],
      bases: Array.isArray(currentDraft.bases) ? currentDraft.bases : [],
      contents,
      finalShots,
    },
    generatedAt: now,
  };
}

function styleContextFromInput(input: any): string {
  return [
    input?.styleName ? `风格名称：${input.styleName}` : '',
    input?.styleTable ? `导演风格表 JSON：\n${JSON.stringify(input.styleTable, null, 2)}` : '',
    input?.upstream?.videoType ? `视频类型：${input.upstream.videoType}` : '',
    input?.upstream?.storyOutline ? `故事大纲：\n${input.upstream.storyOutline}` : '',
  ].filter(Boolean).join('\n\n');
}

async function runJob(row: FilmJobRow) {
  const input = safeJson<any>(row.input, {});
  const controller = new AbortController();
  runningControllers.set(row.id, controller);
  try {
    if (row.type === 'script_outline') {
      updateJob(row.id, { progress: 15, message: '枢鹿大纲架构师正在生成大纲' });
      const result = await runFilmToolkit('outline', {
        ...input,
        script_format: input.scriptFormat || input.script_format,
      }, { signal: controller.signal });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '大纲生成完成',
        result: JSON.stringify(result),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'script_generate') {
      updateJob(row.id, { progress: 15, message: '枢鹿分集编剧与连贯校准官正在生成分集剧本' });
      const result = await runFilmToolkit('scripts', {
        ...input,
        script_format: input.scriptFormat || input.script_format,
        total_episodes: input.totalEpisodes || input.total_episodes,
        harness_run_key: input.harnessRunKey || input.harness_run_key || `project-${row.project_id || 'local'}-script-working`,
        project_id: row.project_id,
        job_id: row.id,
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, {
          progress: Math.max(15, Math.min(95, progress)),
          message,
        }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '剧本生成完成',
        result: JSON.stringify(result),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'script_v2_creative' || row.type === 'script_v2_rewrite' || row.type === 'script_v2_analysis') {
      const command = row.type === 'script_v2_creative'
        ? 'script_v2_creative'
        : row.type === 'script_v2_rewrite'
          ? 'script_v2_rewrite'
          : 'script_v2_analysis';
      const startMessage = row.type === 'script_v2_creative'
        ? '第二版灵感捕手正在建立创作蓝图'
        : row.type === 'script_v2_rewrite'
          ? '第二版原稿解构师正在诊断原稿'
          : '第二版片型识别官正在选择分析轨道';
      const doneMessage = row.type === 'script_v2_creative'
        ? '第二版创意、大纲与审校流程完成'
        : row.type === 'script_v2_rewrite'
          ? '第二版剧本改编与连贯性复核完成'
          : '第二版剧本分析与评估汇总完成';
      updateJob(row.id, { progress: 10, message: startMessage });
      const result = await runFilmToolkit(command, {
        ...input,
        script_format: input.scriptFormat || input.script_format,
        total_episodes: input.totalEpisodes || input.total_episodes,
        script_content: input.script || input.script_content,
        harness_run_key: `project-${row.project_id || 'local'}-job-${row.id}`,
        project_id: row.project_id,
        job_id: row.id,
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, {
          progress: Math.max(10, Math.min(95, progress)),
          message,
        }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: doneMessage,
        result: JSON.stringify(result),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_asset_prompt_agent') {
      updateJob(row.id, { progress: 5, message: '本集资产智能体正在读取分段提示词表' });
      const result = await runWebStoryboardAssetPromptAgent({
        ...input,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: `本集资产提示词完成：复用 ${result.summary?.reused || 0} 项，新生成 ${result.summary?.generated || 0} 项`,
        result: JSON.stringify({
          assetAgent: result,
          extractedAssets: result.extracted_assets || [],
          reusedAssets: result.reused_assets || [],
          generatedAssets: result.generated_assets || result.assets || [],
          summary: result.summary || {},
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'asset_extract') {
      updateJob(row.id, { progress: 15, message: '枢鹿资产引擎正在按分集提取人物、场景、道具' });
      const result = await runFilmToolkit('asset_extract', {
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
      }, { signal: controller.signal });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '资产拆解与择优提示词完成',
        result: JSON.stringify({ assets: result.assets || [], summary: result.summary || {}, logs: result.logs || [] }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'asset_generate') {
      updateJob(row.id, { progress: 15, message: '枢鹿资产引擎正在补齐资产卡与生图提示词' });
      const result = await runFilmToolkit('assets', {
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
      }, { signal: controller.signal });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '资产库提示词生成完成',
        result: JSON.stringify({ assets: result.assets || [], logs: result.logs || [] }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_segment_agent') {
      updateJob(row.id, { progress: 15, message: '拆境分镜智能体正在读取剧本与规则' });
      const result = await runWebStoryboardSegmentAgent({
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '拆境分镜智能体完成',
        result: JSON.stringify({
          segmentAgent: result,
          segments: result.segments || [],
          storyboardContentTable: result.storyboard_content_table || result.segments || [],
          sceneDefinitions: result.scene_definitions || {},
          toolkitStoryboard: result.toolkit_storyboard || result.internal_storyboard || null,
          logs: result.logs || [],
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_segment_review_agent') {
      updateJob(row.id, { progress: 10, message: '分镜审核智能体正在读取分镜内容表' });
      const result = await runWebStoryboardSegmentReviewAgent({
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '分镜审核完成',
        result: JSON.stringify({
          segmentAgent: result,
          segments: result.segments || [],
          storyboardContentTable: result.storyboard_content_table || result.segments || [],
          sceneDefinitions: result.scene_definitions || {},
          toolkitStoryboard: result.toolkit_storyboard || result.internal_storyboard || null,
          logs: result.logs || [],
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_shot_rewrite_agent') {
      const rowIndex = Number(input.rowIndex ?? input.shotIndex ?? 0);
      updateJob(row.id, { progress: 10, message: `单镜修改智能体正在读取第 ${Number.isFinite(rowIndex) ? rowIndex + 1 : 1} 镜` });
      const result = await runWebStoryboardShotRewriteAgent({
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: `第 ${Number.isFinite(rowIndex) ? rowIndex + 1 : 1} 镜单镜修改完成`,
        result: JSON.stringify({
          row: result.row || result.segment || result.shot,
          segment: result.segment || result.row || result.shot,
          shot: result.shot || result.row || result.segment,
          rowIndex: Number.isFinite(rowIndex) ? rowIndex : 0,
          shotIndex: Number.isFinite(rowIndex) ? rowIndex : 0,
          logs: result.logs || [],
          qualityChecks: result.quality_checks || [],
          qualityIssues: result.quality_issues || [],
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_dynamic_agent') {
      updateJob(row.id, { progress: 15, message: '分段智能体正在生成分段提示词' });
      const result = await runWebDynamicDescriptionAgent({
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '分段智能体完成',
        result: JSON.stringify({
          dynamicAgent: result,
          dynamicShots: result.dynamic_shots || [],
          promptSegments: result.prompt_segments || [],
          segments15s: result.segments_15s || [],
          segments30s: result.segments_30s || [],
          segmentDuration: result.segment_duration || input.segmentDuration || input.segment_duration || 15,
          logs: result.logs || [],
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    if (row.type === 'storyboard_dynamic_review_agent') {
      updateJob(row.id, { progress: 10, message: '动态提示词审核智能体正在读取分段提示词表' });
      const result = await runWebDynamicPromptReviewAgent({
        ...input,
        script_content: input.script || input.script_content,
        style_context: styleContextFromInput(input),
        model: input.model,
        reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
        thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      }, {
        signal: controller.signal,
        onProgress: (progress, message) => updateJob(row.id, { progress, message }),
      });
      updateJob(row.id, {
        status: 'succeeded',
        progress: 100,
        message: '动态提示词审核完成',
        result: JSON.stringify({
          dynamicAgent: result,
          dynamicShots: result.dynamic_shots || [],
          promptSegments: result.prompt_segments || [],
          segments15s: result.segments_15s || [],
          segments30s: result.segments_30s || [],
          segmentDuration: result.segment_duration || input.segmentDuration || input.segment_duration || 15,
          logs: result.logs || [],
        }),
        finished_at: new Date().toISOString(),
      });
      return;
    }

    updateJob(row.id, { progress: 15, message: '枢鹿分镜提示词引擎正在生成' });
    const toolkitResult = await runFilmToolkit('storyboard', {
      script_content: input.script,
      style_context: styleContextFromInput(input),
      model: input.model,
      reasoning_effort: input.reasoningEffort || input.reasoning_effort || 'high',
      thinking: (input.reasoningEffort || input.reasoning_effort) === 'max',
      parallel: true,
    }, { signal: controller.signal });
    const storyboard = toStoryboardPackage(toolkitResult, input);
    updateJob(row.id, {
      status: 'succeeded',
      progress: 100,
      message: '分镜提示词生成完成',
      result: JSON.stringify({ storyboard }),
      finished_at: new Date().toISOString(),
    });
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      updateJob(row.id, {
        status: 'cancelled',
        progress: 100,
        message: '任务已取消',
        error: null,
        finished_at: new Date().toISOString(),
      });
      return;
    }
    updateJob(row.id, {
      status: 'failed',
      progress: 100,
      message: '任务失败',
      error: error?.message || String(error),
      finished_at: new Date().toISOString(),
    });
  } finally {
    runningControllers.delete(row.id);
  }
}

// Pick up jobs left queued/running after a local dev restart.
db.prepare("UPDATE film_jobs SET status = 'queued', message = '服务重启后重新排队', updated_at = datetime('now') WHERE status = 'running'").run();
schedulePump();
