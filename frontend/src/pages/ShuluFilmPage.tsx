import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import JSZip from 'jszip';
import { ArrowLeft, ArrowUpRight, Check, Circle, Clock3, Image as ImageIcon, LibraryBig, MapPin, Minus, MoreHorizontal, Paintbrush, Pause, Play, Plus, Search, Square, Trash2, Undo2, Upload, Video, Volume2, X } from 'lucide-react';
import { api, streamApi, streamChat } from '../api/client';
import LineIcon, { type LineIconName } from '../components/LineIcon';
import DirectorDeskEmbedded from '../directorDesk/DirectorDeskEmbedded';
import type { DirectorDeskCanvasCapture } from '../directorDesk/editor/io/hostBridge';
import type { DirectorProject } from '../directorDesk/editor/schema/directorProject';
import {
  createPendingScreenwriterRuleCard,
  formatScreenwriterRuleGuide,
  selectScreenwriterRuleCards,
  type PendingScreenwriterRuleCard,
} from '../lib/screenwriterKnowledgeBase';
import { formatScreenwriterStrategy, screenwriterRoleBrief, type ScreenwriterRole } from '../lib/screenwriterSkills';
import { useAuth } from '../store/auth';

type ViewKey = 'projects' | 'script' | 'style' | 'storyboard' | 'assets' | 'episodes';

type ImageAnnotationTool = 'pin' | 'brush' | 'line' | 'arrow' | 'ellipse' | 'rectangle';
type ImageAnnotationPoint = { x: number; y: number };
type ImageAnnotation = {
  id: string;
  tool: ImageAnnotationTool;
  color: string;
  number?: number;
  x: number;
  y: number;
  endX?: number;
  endY?: number;
  points?: ImageAnnotationPoint[];
  text?: string;
};
type AnnotationPinDragState = {
  id: string;
  pointerId: number;
  offsetX: number;
  offsetY: number;
};
const BLANK_CANVAS_IMAGE_URL = 'data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%221600%22%20height%3D%22900%22%20viewBox%3D%220%200%201600%20900%22%3E%3Crect%20width%3D%221600%22%20height%3D%22900%22%20fill%3D%22%23ffffff%22%2F%3E%3C%2Fsvg%3E';

function createCanvasImagePreviewUrl(prompt: string, params: CanvasNodeParams): string {
  const [ratioWidth, ratioHeight] = String(params.ratio || '16:9').split(':').map(Number);
  const safeRatioWidth = Number.isFinite(ratioWidth) && ratioWidth > 0 ? ratioWidth : 16;
  const safeRatioHeight = Number.isFinite(ratioHeight) && ratioHeight > 0 ? ratioHeight : 9;
  const width = safeRatioWidth >= safeRatioHeight ? 1280 : Math.round(1280 * safeRatioWidth / safeRatioHeight);
  const height = safeRatioHeight >= safeRatioWidth ? 1280 : Math.round(1280 * safeRatioHeight / safeRatioWidth);
  const escapeText = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[character] || character));
  const promptLines = String(prompt).replace(/\s+/g, ' ').trim().slice(0, 96).match(/.{1,24}/g) || ['图片生成预览'];
  const lineHeight = Math.max(34, Math.round(height * 0.045));
  const textY = height - lineHeight * (promptLines.length + 1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#e9edf5"/>
    <rect x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.1)}" width="${Math.round(width * 0.84)}" height="${Math.round(height * 0.48)}" rx="18" fill="#cfd7e6"/>
    <circle cx="${Math.round(width * 0.28)}" cy="${Math.round(height * 0.34)}" r="${Math.round(Math.min(width, height) * 0.12)}" fill="#95a6c4"/>
    <rect x="${Math.round(width * 0.46)}" y="${Math.round(height * 0.23)}" width="${Math.round(width * 0.34)}" height="${Math.round(height * 0.08)}" rx="10" fill="#64748b"/>
    <rect x="${Math.round(width * 0.46)}" y="${Math.round(height * 0.36)}" width="${Math.round(width * 0.25)}" height="${Math.round(height * 0.06)}" rx="8" fill="#94a3b8"/>
    <text x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.68)}" fill="#334155" font-family="Arial, sans-serif" font-size="${Math.max(22, Math.round(height * 0.032))}" font-weight="700">画布生成预览</text>
    <text x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.74)}" fill="#64748b" font-family="Arial, sans-serif" font-size="${Math.max(16, Math.round(height * 0.023))}">${escapeText(`${params.model || '图片模型'} · ${params.ratio || '16:9'} · ${params.quality || '高清'}`)}</text>
    ${promptLines.map((line, index) => `<text x="${Math.round(width * 0.08)}" y="${textY + index * lineHeight}" fill="#1f2937" font-family="Arial, sans-serif" font-size="${Math.max(18, Math.round(height * 0.027))}">${escapeText(line)}</text>`).join('')}
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const views: { key: ViewKey; label: string; step: string }[] = [
  { key: 'projects', label: '项目', step: '入口' },
  { key: 'script', label: '剧本大纲', step: '①' },
  { key: 'style', label: '导演风格', step: '②' },
  { key: 'storyboard', label: '分镜表', step: '③' },
  { key: 'assets', label: '资产库', step: '④' },
  { key: 'episodes', label: '分集视频', step: '⑤' },
];

const workflowSteps: { key: ViewKey; label: string; step: string }[] = [
  { key: 'script', label: '剧本大纲', step: '①' },
  { key: 'style', label: '导演风格', step: '②' },
  { key: 'storyboard', label: '分镜表', step: '③' },
  { key: 'assets', label: '资产库', step: '④' },
  { key: 'episodes', label: '分集视频', step: '⑤' },
];
const projectViewKeys = workflowSteps.map((step) => step.key);
const isProjectViewKey = (value?: string): value is ViewKey => !!value && projectViewKeys.includes(value as ViewKey);
const STORYBOARD_AGENT_LOCAL_TIMER_INTERVAL_MS = 1_000;
const STORYBOARD_AGENT_TIMER_SYNC_INTERVAL_MS = 60_000;
// 第一版仍保留在代码中用于回退，但不再向用户展示。
const SCRIPT_STUDIO_V1_VISIBLE = false;

type ScriptEpisode = {
  title: string;
  scene: string;
  shots: [string, string[]][];
  scriptLines?: string[];
  agentNotes?: string[];
};
type StoryboardTableKey = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6';
type RawShot = {
  id: string;
  index: number;
  sceneRef: string;
  sourceType: '动作' | '对白' | '转场';
  content: string;
  character?: string;
  dialogue?: string;
  rhythmHint: string;
  visualUnit?: string;
  visualCore?: string;
  segmentationReason?: string;
};
type CharacterProfile = {
  id: string;
  name: string;
  appearance: string;
  anchors: string;
  note?: string;
  linkedAssetId?: string;
  expert: '人物形象专家';
};
type SceneSetup = {
  id: string;
  name: string;
  intExt: '内景' | '外景' | '内外景';
  time: string;
  layout: string;
  anchors: string;
  linkedAssetId?: string;
  expert: '场景布置专家';
};
type ShotBasis = {
  rawShotId: string;
  task_aesthetic: string;
  task_main: string;
  character_core: string;
  character_goal_emotion: string;
  space_consistency: string;
  blocking_consistency: string;
  plot_node: string;
  core_information: string;
  elements: string;
  narrative_viewpoint: string;
  shot_interest: string;
  expert: '分镜依据专家';
};
type ShotContent = {
  id: string;
  index: number;
  rawShotId: string;
  basisRef: string;
  shotKind: '叙事镜' | '空镜' | '反应镜' | '艺术化表达镜' | '其他';
  content: string;
  splitReason: string;
  assetNeeds: string[];
  expert: '分镜切分专家';
};
type FinalStoryboardShot = {
  shotContentId: string;
  shotSize: string;
  initFrame: string;
  keyFrame?: string;
  endSpatial: string;
  lighting: string;
  camera: string;
  duration: number;
  performance: {
    action: string;
    microExpression: string;
    dialogue: string;
    tone: string;
  };
  visualExpert: '视觉设计专家';
  perfExpert: '表演设计专家';
};
type StoryboardDraft = {
  step: number;
  activeTable: StoryboardTableKey;
  v3?: StoryboardDraft;
  v3Agents?: {
    segment?: any;
    dynamic?: any;
    dynamicByDuration?: Record<string, any>;
    asset?: any;
    assetByDuration?: Record<string, any>;
  };
  source?: Record<string, unknown>;
  experts?: Record<string, unknown>;
  handoff?: Record<string, unknown>;
  textModel?: string;
  reasoningEffort?: 'high' | 'max';
  rawShots: RawShot[];
  characters: CharacterProfile[];
  scenes: SceneSetup[];
  bases: ShotBasis[];
  contents: ShotContent[];
  finalShots: FinalStoryboardShot[];
  updatedAt?: string;
};
type StoryboardGenerationProgress = {
  active: boolean;
  targetStep: number;
  targetTable?: StoryboardTableKey;
  phaseIndex: number;
  message: string;
  error?: string;
  startedAt?: string;
  updatedAt?: string;
  restored?: boolean;
};
type FilmJob = {
  id: number;
  type?: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  message?: string;
  result?: string | Record<string, unknown> | null;
  error?: string | null;
  createdAt?: string;
  updatedAt?: string;
  startedAt?: string;
  finishedAt?: string;
};
type StoryboardAgentRunKind = 'segment' | 'segmentReview' | 'rewriteShot' | 'dynamic' | 'dynamicReview' | 'asset';
type StoryboardAgentProgressItem = {
  id: string;
  kind: 'segment' | 'dynamic' | 'asset';
  progress: number;
  message: string;
  status?: FilmJob['status'];
  at: string;
};
type StoryboardAgentTimerSnapshot = {
  startedAt?: number | null;
  finishedAt?: number | null;
  elapsedMs?: number | null;
  updatedAt?: number;
};
type StoryboardVersion = {
  id: string;
  name: string;
  episodeKey?: string;
  episodeTitle?: string;
  storyboard: StoryboardDraft;
  createdAt: string;
  updatedAt: string;
};
type CascadePreviewItem = {
  id: string;
  table: string;
  row: string;
  field: string;
  mode: 'manual' | 'ai' | 'ignore';
};
type Choice = string;
type StyleTable = {
  style_words: {
    genre: Choice;
    era: Choice;
    textures: Choice[];
    reference?: Choice;
  };
  type_tone: {
    genre: Choice;
    tone: Choice;
    targetEmotion: Choice;
    voice?: Choice;
    theme?: Choice;
    reference?: Choice;
  };
  composition: { tendency: Choice };
  shot_scale: { tendency: Choice };
  color: { tone: Choice };
  lighting: { tendency: Choice };
  artDirection: { tendency: Choice };
  vfx: { tendency: Choice };
  quality: { tendency: Choice };
  rhythm: { speed: Choice; beat?: Choice; keyPoint?: Choice; turn?: Choice };
  camera: { tendency: Choice };
  cut: { tendency: Choice };
  sound: { tendency: Choice };
  performance: { tendency: Choice };
  production?: { videoType?: Choice; aspectRatio?: Choice };
  redlines?: Choice[];
};
type StyleCard = {
  id: string;
  title: string;
  tag: '真人' | '2D' | '3D';
  desc: string;
  thumbnail?: string;
  table: StyleTable;
  builtin: boolean;
};
type AssetCategory = '角色' | '场景' | '道具' | '素材';
type AssetImageSlotType = '面部特写图' | '发型图' | '服装资产图' | '拼接角色图' | '场景资产图' | '道具资产图' | '衍生图';
type FilmAssetImage = {
  id: string;
  url?: string;
  source: 'AI生成' | '导入' | '画布';
  isPrimary: boolean;
  slotType?: AssetImageSlotType;
  name?: string;
};
const assetImagePreviewUrl = (image?: FilmAssetImage) => {
  const url = image?.url?.trim() || '';
  return url && !url.startsWith('asset://') ? url : '';
};
type FilmAssetPromptSet = {
  faceCloseupPrompt?: string;
  hairstylePrompt?: string;
  costumePrompt?: string;
  stitchedCharacterPrompt?: string;
  scenePrompt?: string;
  propPrompt?: string;
  negativePrompt?: string;
  generatedBy: '资产生成智能体' | '用户';
  updatedAt: string;
};
type FilmAsset = {
  id: string;
  projectId: string;
  category: AssetCategory;
  cardType: '角色卡' | '场景卡' | '道具卡' | '素材卡';
  name: string;
  aliases?: string[];
  categoryL1?: string;
  categoryL2?: string;
  episodeRefs?: string[];
  voiceConfig?: string;
  voiceSampleIds?: string[];
  status: '待补充' | '已生成';
  images: FilmAssetImage[];
  anchors: string;
  promptDraft?: string;
  promptSet?: FilmAssetPromptSet;
  mjPrompt?: {
    chinese: string;
    english: string;
    parameters: string;
    negative?: string;
    includeParameters?: boolean;
    includeNegative?: boolean;
    sourceSegmentIds?: string[];
    sourceShotNumbers?: number[];
    profileKey?: string;
    profileTitle?: string;
    profileCode?: string;
    profileVibe?: string;
  };
  characterRoleType?: '主角' | '配角' | '反派' | '路人';
  linkedRef?: string;
  prerequisiteAssetIds?: string[];
  groupId?: string;
  expert: '人物形象专家' | '场景布置专家' | '道具专家' | '-';
};
type AssetPromptLanguage = 'zh' | 'en';
const defaultAssetPromptParameters = (category: AssetCategory) => (
  category === '角色' ? '--ar 9:16' : category === '场景' ? '--ar 16:9 --no human' : '--ar 1:1'
);
const assetPromptEditorValue = (asset: FilmAsset, language: AssetPromptLanguage) => {
  if (language === 'en') return asset.mjPrompt?.english || '';
  return asset.mjPrompt?.chinese
    || asset.promptDraft
    || (asset.category === '角色' ? asset.promptSet?.faceCloseupPrompt : asset.promptSet?.scenePrompt)
    || '';
};
const composeAssetPrompt = (asset: FilmAsset, language: AssetPromptLanguage) => {
  const prompt = assetPromptEditorValue(asset, language).trim();
  const parameters = asset.mjPrompt?.includeParameters ? asset.mjPrompt.parameters.trim() : '';
  const negative = asset.mjPrompt?.includeNegative ? asset.mjPrompt.negative?.trim() : '';
  return [
    prompt,
    parameters,
    negative ? `${language === 'zh' ? '排除项' : 'Negative prompt'}：${negative}` : '',
  ].filter(Boolean).join('\n').trim();
};
type StoryboardAssetPromptRow = {
  id: string;
  category: '角色' | '场景' | '道具';
  name: string;
  aliases: string[];
  anchors: string;
  prompt_cn: string;
  prompt_en: string;
  parameters: string;
  negative_prompt: string;
  variants?: Record<string, string>;
  character_role_type?: string;
  source_segment_ids: string[];
  source_shot_numbers: number[];
  profile_key?: string;
  profile_title?: string;
  profile_code?: string;
  profile_vibe?: string;
  existing_asset_id?: string;
  existing_asset_name?: string;
  library_action: 'reuse' | 'create' | 'manual';
};
type CanvasNodeKind = '角色' | '场景' | '道具' | '素材' | '文本' | '图片' | '视频' | '音频' | '3D导演台' | '图片宫格组装' | '输出型宫格卡';
type CanvasNodeParams = {
  model?: string;
  mode?: string;
  duration?: string;
  durationSec?: number;
  quality?: string;
  ratio?: string;
  styleId?: string;
  presetPrompt?: string;
  referenceSource?: string;
  cameraMove?: string;
  audioType?: string;
  voiceSource?: string;
  emotion?: string;
  soundStyle?: string;
  speed?: number;
  volume?: number;
  loop?: boolean;
  text?: string;
  fontSize?: number;
  textColor?: string;
  textAlign?: string;
  focal?: number;
  height?: string;
  light?: string;
  lightIntensity?: number;
  x?: number;
  y?: number;
  z?: number;
  distance?: number;
  rows?: number;
  columns?: number;
  gap?: number;
  padding?: number;
  backgroundColor?: string;
  fit?: string;
  gridOrder?: number[];
  vertical?: number;
  horizontal?: number;
  mjParameters?: string;
  mjNegative?: string;
  mjProfileKey?: string;
  mjProfileTitle?: string;
  mjProfileCode?: string;
  mjProfileVibe?: string;
};
type MjStyleGroup = 'char' | 'scene' | 'juwu';
type MjStylePreset = {
  key: string;
  group: MjStyleGroup;
  category: string;
  title: string;
  type: string;
  image: string;
  vibe: string;
  codes: string;
  profileCode: string;
  parameters: string;
  negative: string;
};
type MjStyleTarget = { kind: 'asset'; assetId: string } | { kind: 'image-node'; nodeId: string };
const parseTsv = (source: string) => {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const headers = (lines.shift() || '').split('\t');
  return lines.map((line) => {
    const values = line.split('\t');
    return headers.reduce<Record<string, string>>((row, header, index) => ({ ...row, [header]: values[index] || '' }), {});
  });
};
const mjStyleGroupLabel = (group: MjStyleGroup) => group === 'char' ? '人物' : group === 'scene' ? '场景' : '巨物';
const mjStyleNegative = (group: MjStyleGroup) => group === 'char'
  ? 'extra people, duplicate face, deformed hands, extra limbs, text, watermark, logo'
  : group === 'scene'
    ? 'people, text, watermark, logo, low detail, distorted architecture'
    : 'tiny subject, cropped body, duplicate creature, text, watermark, logo';
const loadMjStylePresets = async (): Promise<MjStylePreset[]> => {
  const [stylesSource, parametersSource] = await Promise.all([
    fetch('/mj-style-library/styles.tsv').then((response) => response.text()),
    fetch('/mj-style-library/parameters.tsv').then((response) => response.text()),
  ]);
  const parameterMap = new Map(parseTsv(parametersSource).map((row) => [row.key, row.codeparam]));
  return parseTsv(stylesSource).map((row) => {
    const group = (['char', 'scene', 'juwu'].includes(row.group) ? row.group : 'scene') as MjStyleGroup;
    const filename = row.image.split('/').pop() || `${row.key}.jpg`;
    const folder = group === 'char' ? 'char' : group === 'scene' ? 'scene' : 'giant';
    const profileCode = row.codes.match(/--profile\s+(.+?)(?=\s+--|$)/)?.[1]?.trim() || '';
    return {
      key: row.key,
      group,
      category: row.category.replace(/\s*·\s*\d+\s*图\s*$/, ''),
      title: row.title,
      type: row.type,
      image: `/mj-style-library/images/${folder}/${filename}`,
      vibe: row.vibe,
      codes: row.codes,
      profileCode,
      parameters: parameterMap.get(row.key) || row.codes,
      negative: mjStyleNegative(group),
    };
  });
};
type AssetCanvasNode = {
  id: string;
  type: CanvasNodeKind;
  title: string;
  assetId?: string;
  x: number;
  y: number;
  groupId?: string;
  prompt?: string;
  params?: CanvasNodeParams;
  runStatus?: 'idle' | 'running' | 'done' | 'error';
  runMessage?: string;
  result?: any;
  directorDeskProject?: DirectorProject;
};
type AssetCanvasGroup = {
  id: string;
  name: string;
  color: string;
  layout: '自由' | '横向排列' | '纵向排列' | '网格排列';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
};
type AssetCanvasState = {
  nodes: AssetCanvasNode[];
  edges: { id: string; from: string; to: string }[];
  groups: AssetCanvasGroup[];
};
type CanvasPanState = { x: number; y: number };
type CanvasGroupResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type CanvasConnectionDraft = {
  sourceId: string;
  side: 'left' | 'right';
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
};
type AssetCanvasListKind = '角色画布' | '分集场景道具画布' | '自由画布';
type AssetCanvasListItem = {
  id: string;
  title: string;
  kind: AssetCanvasListKind;
  category?: AssetCategory;
  episode?: string;
  assetIds: string[];
  nodeIds?: string[];
  updatedAt: string;
};
type EpisodeVideoReference = {
  id: string;
  sourceId: string;
  name: string;
  category: '人物' | '场景' | '道具' | '分镜' | '图片' | '音频' | '视频';
  mediaKind: 'image' | 'audio' | 'video';
  previewUrl?: string;
  source: '自动导入' | '资产库' | '画布';
};
type EpisodeVideoSegment = {
  id: string;
  segmentNo: number;
  sourceSegmentId?: string;
  prompt: string;
  durationSec: number;
  model: string;
  ratio: string;
  resolution: '720P' | '1080P' | '4K';
  status: '待生成' | '生成中' | '已生成' | '生成失败' | '待接入模型';
  references: EpisodeVideoReference[];
  videoUrl?: string;
  videoName?: string;
  thumbnailUrl?: string;
  volume: number;
};
type EpisodeVideoDraft = {
  id: string;
  episodeNo: number;
  title: string;
  status: '待导入提示词' | '待生成' | '制作中' | '已生成';
  segments: EpisodeVideoSegment[];
  updatedAt: string;
};
type EpisodeVideoWorkspace = {
  episodes: EpisodeVideoDraft[];
  revision: number;
  updatedAt: string;
};
type FilmProject = {
  localId: string;
  code?: string;
  serverId?: number;
  title: string;
  autoNamed?: boolean;
  style: string;
  ratio: string;
  progress: string;
  updated: string;
  draft?: {
    idea?: string;
    episodes?: ScriptEpisode[];
    expertStatus?: string;
    sessionId?: number;
    agentId?: number;
    episodeCount?: string;
    episodeDuration?: string;
    textModel?: string;
    reasoningEffort?: 'high' | 'max';
    referenceFileName?: string;
    referenceScriptText?: string;
    styleTable?: StyleTable;
    styleLocked?: boolean;
    worldview?: string;
    outlinePreflight?: string;
    logicRules?: string;
    propsSetting?: string;
    characterSetting?: string;
    storyOutline?: string;
    storyHighlights?: string[];
    foundationConfirmed?: boolean;
    pendingRuleCards?: PendingScreenwriterRuleCard[];
    contextBlocks?: ProjectContextBlock[];
    generationLock?: GenerationLock;
    videoType?: string;
    storyboard?: StoryboardDraft;
    storyboardsByEpisode?: Record<string, StoryboardDraft>;
    storyboardVersions?: StoryboardVersion[];
    assetLibrary?: FilmAsset[];
    assetCanvas?: AssetCanvasState;
    assetCanvasLists?: AssetCanvasListItem[];
    scriptMode?: 'upload' | 'ai' | 'canvas';
    uploadedScript?: { name: string; size: number; text: string } | null;
    scriptV2?: ScriptV2State;
    scriptArchives?: ScriptArchive[];
    activeScriptArchiveId?: string;
    scriptArchiveRevision?: number;
    episodeProductionSettings?: EpisodeProductionSetting[];
    episodeVideoWorkspace?: EpisodeVideoWorkspace;
  };
};
type KnowledgeEntry = {
  type: string;
  score: number;
  methods: string[];
};
type UploadedScriptFile = {
  name: string;
  size: number;
  text: string;
};
type TextModelOption = {
  id: string;
  name: string;
};
type ScriptSettingKey = 'worldview' | 'outlinePreflight' | 'logicRules' | 'propsSetting' | 'characterSetting' | 'storyOutline';
type ScriptFoundation = Partial<Record<ScriptSettingKey, string>> & { outline?: string; highlights?: string[] };
type ScriptGenerationStart = 'settings' | 'outline' | 'script';
type ScriptV2Workflow = 'creative' | 'rewrite' | 'analysis';
type ScriptV2AgentTrace = { agent: string; status?: string; summary?: string };
type ScriptV2State = {
  activeWorkflow: ScriptV2Workflow;
  rewriteInstruction: string;
  analysisTrack: 'auto' | 'emotion' | 'structure' | 'movie';
  sourceMode: 'current' | 'uploaded';
  lastResult?: Record<string, any>;
  lastRunAt?: string;
  generationBatchCount?: number;
  harnessRunKey?: string;
};
type EpisodeProductionSetting = {
  episodeNumber: number;
  episodeTitle: string;
  characterSetting: string;
  propsSetting: string;
  generatedAt: string;
  source: 'generated' | 'copied' | 'edited';
};
type ScriptArchiveSnapshot = {
  idea: string;
  episodes: ScriptEpisode[];
  expertStatus: string;
  sessionId?: number;
  agentId?: number;
  episodeCount: string;
  episodeDuration: string;
  textModel: string;
  reasoningEffort: 'high' | 'max';
  referenceFileName: string;
  referenceScriptText: string;
  worldview: string;
  outlinePreflight: string;
  logicRules: string;
  propsSetting: string;
  characterSetting: string;
  storyOutline: string;
  storyHighlights: string[];
  foundationConfirmed: boolean;
  pendingRuleCards: PendingScreenwriterRuleCard[];
  contextBlocks: ProjectContextBlock[];
  scriptMode: 'upload' | 'ai' | 'canvas';
  uploadedScript: UploadedScriptFile | null;
  scriptV2: ScriptV2State;
  episodeProductionSettings: EpisodeProductionSetting[];
};
type ScriptArchive = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  snapshot: ScriptArchiveSnapshot;
};
type ProjectExportOptions = {
  script: boolean;
  style: boolean;
  storyboard: boolean;
  assets: boolean;
  videos: boolean;
};
type ProjectContextBlock = {
  key: string;
  title: string;
  hash: string;
  version: number;
  content: string;
  index?: string;
  updatedAt: string;
  submittedSessions?: Record<string, string>;
};
type GenerationLock = {
  active: boolean;
  label: string;
  startedAt: number;
};
type GenerationProgress = {
  phase: string;
  detail?: string;
  chars?: number;
  startedAt: number;
  updatedAt: number;
};
const tableStepForKey = (table: StoryboardTableKey) => {
  if (table === 'T1') return 1;
  if (table === 'T2' || table === 'T3') return 2;
  if (table === 'T4') return 3;
  if (table === 'T5') return 4;
  return 5;
};

const SHULU_PROJECTS_PREFIX = 'shulu-film-projects-v1';
const SHULU_DRAFT_BACKUP_PREFIX = 'shulu-film-draft-backup-v1';
const SHULU_STORYBOARD_BACKUP_PREFIX = 'shulu-film-storyboard-backup-v1';
const SHULU_STORYBOARD_RUN_PREFIX = 'shulu-film-storyboard-run-v1';
const SHULU_USER_STYLES_PREFIX = 'shulu-film-user-styles-v1';
const MAX_AUDIT_REPAIR_PASSES = 5;
const SCREENWRITER_CONTEXT_INLINE_LIMIT = 5200;
const SCREENWRITER_CONTEXT_CHUNK_SIZE = 7000;
const OUTPUT_EXHAUSTED_PATTERN = /输出额度|深度思考耗尽|尚未产出正文|没有返回剧本内容|没有返回补全内容/;
const OBJECT_OBJECT_PATTERN = /\[object Object\]/;
const chineseEpisodeNumber = (value: string) => {
  const clean = value.replace(/\s+/g, '');
  if (/^\d+$/.test(clean)) return Number.parseInt(clean, 10);
  const map: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (clean === '十') return 10;
  const tenIndex = clean.indexOf('十');
  if (tenIndex >= 0) {
    const left = clean.slice(0, tenIndex);
    const right = clean.slice(tenIndex + 1);
    return (left ? map[left] || 0 : 1) * 10 + (right ? map[right] || 0 : 0);
  }
  return map[clean] || 0;
};
const episodeNumberFromTitle = (title = '') => {
  const match = title.match(/(?:第\s*([一二两三四五六七八九十\d]+)\s*集|Episode\s*(\d+))/i);
  if (!match) return 0;
  return chineseEpisodeNumber(match[1] || match[2] || '');
};
const explicitEpisodeCountFromText = (text = '') => {
  const numbers = Array.from(text.matchAll(/(?:第\s*)?([一二两三四五六七八九十\d]+)\s*集/g))
    .map((match) => chineseEpisodeNumber(match[1] || ''))
    .filter(Boolean);
  return numbers.length ? Math.max(...Array.from(new Set(numbers))) : 0;
};
const parseFilmJobTimestamp = (value?: string | null) => {
  if (!value) return null;
  const text = String(value).trim();
  const time = Date.parse(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isFinite(time) ? time : null;
};
const formatRunDuration = (milliseconds: number) => {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
};
const formatRunClock = (timestamp?: number | null) => (
  timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : ''
);
const hashText = (text: string) => {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};
const upsertContextBlock = (
  blocks: ProjectContextBlock[],
  key: string,
  title: string,
  content: string,
  index?: string
) => {
  const clean = content.trim();
  if (!clean) return blocks.filter((block) => block.key !== key);
  const hash = hashText(clean);
  const existing = blocks.find((block) => block.key === key);
  if (existing?.hash === hash && existing.index === index) return blocks;
  const nextBlock: ProjectContextBlock = {
    key,
    title,
    content: clean,
    hash,
    index,
    version: existing ? existing.version + 1 : 1,
    updatedAt: new Date().toISOString(),
    submittedSessions: existing?.hash === hash ? existing.submittedSessions : {},
  };
  return [...blocks.filter((block) => block.key !== key), nextBlock];
};
const cleanObjectObjectText = (value?: string) => (
  value && !OBJECT_OBJECT_PATTERN.test(value) ? value : ''
);
const episodeBodyTextFromDraft = (episode: ScriptEpisode) => [
  ...(episode.scriptLines || []),
  ...episode.shots.flatMap(([shotTitle, lines]) => [shotTitle, ...lines]),
].join('\n').trim();
const repairCrossProjectEpisodes = (draft?: FilmProject['draft'], projectTitle = ''): FilmProject['draft'] => {
  if (!draft?.idea || !draft.episodes?.length) return draft;
  const idea = draft.idea.trim();
  if (idea.length < 200) return draft;
  const titleMatch = idea.match(/《([^》]{2,30})》\s*(?:第\s*[一二两三四五六七八九十百\d]+\s*集)?/);
  const scriptTitle = titleMatch?.[1]?.trim();
  if (!scriptTitle) return draft;
  const projectName = projectTitle.trim();
  if (projectName && projectName !== '未命名项目' && !projectName.includes(scriptTitle) && !scriptTitle.includes(projectName)) return draft;
  const episodeText = draft.episodes.map(episodeBodyTextFromDraft).join('\n').slice(0, 3000);
  if (episodeText.includes(scriptTitle)) return draft;
  return {
    ...draft,
    episodes: [{
      title: '第1集',
      scene: `《${scriptTitle}》原始剧本正文`,
      scriptLines: idea.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean),
      agentNotes: ['检测到分集正文与本项目原始剧本不一致，已从本项目原文恢复'],
      shots: [],
    }],
    expertStatus: '已从本项目原始剧本恢复为 1 集',
  };
};
const sourceScriptLinesFromText = (text = '') => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  const firstBodyIndex = lines.findIndex((line) => (
    /^\d+\s*-\s*\d+\s*场景/.test(line)
    || /^△/.test(line)
    || (/^[\u4e00-\u9fa5A-Za-z0-9]{1,12}(?:（[^）]*）)?[:：]/.test(line) && !/^(人物|角色|世界观|逻辑规则|道具设定|故事大纲|剧情大纲|分集大纲|剧本来源)[:：]/.test(line))
  ));
  return firstBodyIndex >= 0 ? lines.slice(firstBodyIndex) : lines;
};
const alignEpisodesWithSourceText = (draft?: FilmProject['draft']): FilmProject['draft'] => {
  if (!draft) return draft;
  const sourceText = draft.idea || draft.referenceScriptText || '';
  if (!sourceText || explicitEpisodeCountFromText(sourceText) !== 1 || (draft.episodes?.length || 0) <= 1) return draft;
  return {
    ...draft,
    episodes: [{
      title: '第1集',
      scene: '原始剧本正文',
      shots: [],
      scriptLines: sourceScriptLinesFromText(sourceText),
      agentNotes: ['检测到原始剧本只有一集，已按原文恢复为单集，避免分镜表影响分集结构'],
    }],
  };
};
const clearKnownCrossProjectUpstream = (draft?: FilmProject['draft'], projectTitle = ''): FilmProject['draft'] => {
  if (!draft?.idea) return draft;
  const titleMatch = draft.idea.match(/《([^》]{2,30})》/);
  const scriptTitle = titleMatch?.[1]?.trim();
  if (!scriptTitle || (projectTitle && projectTitle !== '未命名项目' && !projectTitle.includes(scriptTitle) && !scriptTitle.includes(projectTitle))) return draft;
  const upstreamText = [
    draft.worldview,
    draft.outlinePreflight,
    draft.logicRules,
    draft.propsSetting,
    draft.characterSetting,
    draft.storyOutline,
    ...(draft.storyHighlights || []),
    ...(draft.contextBlocks || []).map((block) => `${block.title}\n${block.content}`),
  ].filter(Boolean).join('\n');
  const unrelatedMarkers = ['成长相册', '家门钥匙', '父母', '孩子', '亲子', '空巢', '玩家'];
  const markerCount = unrelatedMarkers.filter((marker) => upstreamText.includes(marker)).length;
  if (!scriptTitle.includes('天师') || markerCount < 3) return draft;
  return {
    ...draft,
    worldview: '',
    outlinePreflight: '',
    logicRules: '',
    propsSetting: '',
    characterSetting: '',
    storyOutline: '',
    storyHighlights: [],
    pendingRuleCards: [],
    contextBlocks: (draft.contextBlocks || []).filter((block) => (
      !unrelatedMarkers.some((marker) => block.content.includes(marker) || block.title.includes(marker))
    )),
  };
};
const splitHighlightItems = (text = '') => text
  .replace(/\r\n?/g, '\n')
  .split(/\n(?=\s*(?:[-*]\s*|\d+[\.、)]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*))/)
  .map((item) => item.replace(/^\s*(?:[-*]\s*|\d+[\.、)]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/, '').trim())
  .filter(Boolean);
const normalizeOutlineAndHighlights = (outline = '', incomingHighlights: string[] = []) => {
  const normalized = formatStructuredText(outline).replace(/\r\n?/g, '\n').trim();
  const highlights = incomingHighlights.map((item) => formatStructuredText(item)).filter(Boolean);
  const sectionMatch = normalized.match(/(?:^|\n)\s*(?:#{1,4}\s*)?(?:【)?(?:核心看点|故事看点|看点)(?:】)?\s*[:：]?\s*\n([\s\S]*?)(?=\n\s*(?:#{1,4}\s*)?(?:【)?(?:全剧大纲|故事大纲|剧情大纲|大纲)(?:】)?\s*[:：]?\s*\n|$)/i);
  if (sectionMatch?.[1]) highlights.push(...splitHighlightItems(sectionMatch[1]));
  const outlineOnly = normalized
    .replace(/(?:^|\n)\s*(?:#{1,4}\s*)?(?:【)?(?:核心看点|故事看点|看点)(?:】)?\s*[:：]?\s*\n[\s\S]*?(?=\n\s*(?:#{1,4}\s*)?(?:【)?(?:全剧大纲|故事大纲|剧情大纲|大纲)(?:】)?\s*[:：]?\s*\n|$)/i, '\n')
    .replace(/(?:^|\n)\s*(?:#{1,4}\s*)?(?:【)?(?:全剧大纲|故事大纲|剧情大纲|大纲)(?:】)?\s*[:：]?\s*\n/i, '\n')
    .trim();
  return {
    outline: outlineOnly || normalized,
    highlights: Array.from(new Set(highlights)).slice(0, 12),
  };
};
const sanitizeProjectDraft = (draft?: FilmProject['draft'], projectTitle = ''): FilmProject['draft'] => {
  const repairedDraft = clearKnownCrossProjectUpstream(alignEpisodesWithSourceText(repairCrossProjectEpisodes(draft, projectTitle)), projectTitle);
  if (!repairedDraft) return repairedDraft;
  return {
    ...repairedDraft,
    propsSetting: cleanObjectObjectText(repairedDraft.propsSetting),
    characterSetting: cleanObjectObjectText(repairedDraft.characterSetting),
    outlinePreflight: cleanObjectObjectText(repairedDraft.outlinePreflight),
    storyOutline: cleanObjectObjectText(repairedDraft.storyOutline),
    storyHighlights: repairedDraft.storyHighlights?.map(cleanObjectObjectText).filter(Boolean),
    contextBlocks: repairedDraft.contextBlocks?.filter((block) => (
      !OBJECT_OBJECT_PATTERN.test(block.content || '')
      && !OBJECT_OBJECT_PATTERN.test(block.index || '')
    )),
  };
};
const sanitizeFilmProject = (project: FilmProject): FilmProject => ({
  ...project,
  draft: sanitizeProjectDraft(project.draft, project.title),
});
const episodeIndexText = (items: ScriptEpisode[]) => items.map((episode, index) => {
  const text = [
    episode.title,
    episode.scene,
    ...(episode.scriptLines || []),
    ...episode.shots.flatMap(([shotTitle, lines]) => [shotTitle, ...lines]),
  ].join('\n');
  const keywords = Array.from(new Set((text.match(/[\u4e00-\u9fa5A-Za-z0-9]{2,12}/g) || [])
    .filter((word) => /道具|线索|秘密|系统|人物|冲突|伏笔|目标|反转|钥匙|芯片|记忆|规则|风险|选择/.test(word))
    .slice(0, 12)));
  return [
    `第 ${index + 1} 集：${episode.title || '未命名'}`,
    episode.scene ? `场景：${episode.scene}` : '',
    keywords.length ? `索引词：${keywords.join('、')}` : '',
    `原文 hash：${hashText(text)}`,
  ].filter(Boolean).join('\n');
}).join('\n\n');
const scriptSettingTabs: { key: ScriptSettingKey; label: string; title: string; placeholder: string }[] = [
  {
    key: 'worldview',
    label: '世界观',
    title: '世界观设定',
    placeholder: '先明确故事发生的时代、社会结构、超自然/科技边界、公共常识、禁区与代价。世界观是最高优先级，后续大纲、规则、人物、道具都必须服从它。',
  },
  {
    key: 'outlinePreflight',
    label: '结构',
    title: '结构校验表',
    placeholder: '大纲生成前的结构预检：核心选择题、关键人物目标/利益/转变触发点、关键道具来源/用途/限制/回收、外部压力来源与边界、必须重构的逻辑风险。',
  },
  {
    key: 'storyOutline',
    label: '大纲',
    title: '故事大纲',
    placeholder: '只写全剧大纲。大纲必须从世界观自然生长，明确主线起因、发展、升级、高潮、收束、核心看点、关键伏笔和道具回收；暂不生成逐集大纲。',
  },
  {
    key: 'logicRules',
    label: '规则',
    title: '逻辑规则',
    placeholder: '根据世界观和全剧大纲写下硬规则和限制：技术能做到什么、做不到什么，角色知道什么，不允许出现哪些低级解决方案或逻辑漏洞。',
  },
  {
    key: 'characterSetting',
    label: '人物',
    title: '人物设定',
    placeholder: '根据世界观、全剧大纲和规则写清主要人物身份、目标、秘密、能力边界、关系、说话方式和行为准则。',
  },
  {
    key: 'propsSetting',
    label: '道具',
    title: '道具设定',
    placeholder: '根据世界观、全剧大纲、规则和人物列出关键道具、来源、功能、限制、代价、误用风险和叙事用途。禁止万能道具、强行解决问题的道具、无限推进节奏的道具。',
  },
];

const projects: FilmProject[] = [
  { localId: 'demo-fog-harbor', title: '雾港倒影', style: '复古科幻原子朋克', ratio: '16:9', progress: '分镜确认中', updated: '今天 21:40' },
  { localId: 'demo-seventh-wake', title: '第七次醒来', style: '冷峻现实悬疑', ratio: '9:16', progress: '资产待补齐', updated: '昨天 18:12' },
  { localId: 'demo-glass-city', title: '玻璃城来信', style: '柔光近未来', ratio: '2.39:1', progress: '剧本草稿', updated: '7月2日 09:30' },
];

const createLocalProjectId = () => `shulu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const createProjectCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
};
const ensureProjectCode = (project: FilmProject): FilmProject => ({
  ...project,
  code: project.code || createProjectCode(),
});
const nowLabel = () => new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const defaultExportOptions: ProjectExportOptions = { script: true, style: true, storyboard: true, assets: true, videos: true };
const safeFileName = (name: string) => name
  .replace(/[\\/:*?"<>|]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 80) || '未命名项目';
const accountStorageKey = (prefix: string, accountKey: string) => `${prefix}:${accountKey || 'guest'}`;
const readLocalProjects = (accountKey: string) => {
  try {
    const raw = localStorage.getItem(accountStorageKey(SHULU_PROJECTS_PREFIX, accountKey));
    if (!raw) return projects;
    const parsed = JSON.parse(raw) as FilmProject[];
    if (!Array.isArray(parsed) || !parsed.length) return projects;
    return parsed.map(ensureProjectCode).map(sanitizeFilmProject).map(withDraftBackup).map((project) => (
      project.localId.startsWith('shulu-') && !project.draft
        ? { ...project, draft: { idea: '', episodes: [], expertStatus: '待填写' } }
        : project
    ));
  } catch {
    return projects;
  }
};
const writeLocalProjects = (accountKey: string, list: FilmProject[]) => {
  try {
    localStorage.setItem(accountStorageKey(SHULU_PROJECTS_PREFIX, accountKey), JSON.stringify(list.map(sanitizeFilmProject)));
  } catch {
    /* localStorage may be unavailable or full; server/project state is still kept in memory. */
  }
};

const cloneStyleTable = (table: StyleTable): StyleTable => JSON.parse(JSON.stringify(table));
const makeStyleTable = (overrides: Partial<StyleTable> = {}): StyleTable => ({
  style_words: {
    genre: '写实电影感',
    era: '当代',
    textures: ['低饱和', '胶片颗粒'],
    reference: '用户后续提供',
    ...(overrides.style_words || {}),
  },
  type_tone: {
    genre: '悬疑短剧',
    tone: '冷峻克制',
    targetEmotion: '紧张与好奇',
    voice: '克制旁观',
    theme: '秘密与代价',
    reference: '用户后续提供',
    ...(overrides.type_tone || {}),
  },
  composition: { tendency: '中心稳定构图', ...(overrides.composition || {}) },
  shot_scale: { tendency: '中近景推进，关键处特写', ...(overrides.shot_scale || {}) },
  color: { tone: '低饱和冷调', ...(overrides.color || {}) },
  lighting: { tendency: '低调硬光与侧逆光', ...(overrides.lighting || {}) },
  artDirection: { tendency: '真实场景，关键道具强化叙事', ...(overrides.artDirection || {}) },
  vfx: { tendency: '克制不可见特效', ...(overrides.vfx || {}) },
  quality: { tendency: '电影级质感，避免塑料感', ...(overrides.quality || {}) },
  rhythm: {
    speed: '中速推进',
    beat: '铺垫后连续加压',
    keyPoint: '关键线索留停顿',
    turn: '结尾钩子反转',
    ...(overrides.rhythm || {}),
  },
  camera: { tendency: '克制推拉与轻微手持', ...(overrides.camera || {}) },
  cut: { tendency: '反应镜头承接，关键处快切', ...(overrides.cut || {}) },
  sound: { tendency: '环境声优先，低频弱配乐', ...(overrides.sound || {}) },
  performance: { tendency: '克制表演，对白短促', ...(overrides.performance || {}) },
  redlines: overrides.redlines || ['不使用炫技空镜替代叙事', '不生成脱离剧本情绪的视觉奇观', '不改变项目级画幅比例'],
});

type StyleSeed = { id: string; title: string; tag: '真人' | '2D' | '3D' };
const styleThumbPath = (id: string) => `/style-thumbs/${id}.jpg`;
const includesAny = (text: string, words: string[]) => words.some((word) => text.includes(word));
const autoVisualGenre = (title: string, tag: StyleCard['tag']) => {
  const core = title.replace(/风格$/, '').trim();
  if (tag === '3D') {
    if (includesAny(title, ['UE5', 'PBR', '真实', '高清'])) return `${core}：影视级三维写实渲染，PBR材质、真实光照和电影镜头质感统一`;
    if (includesAny(title, ['卡通', '盲盒', '粘土', '定格', '果冻'])) return `${core}：风格化三维动画，圆润造型、明快材质和角色可爱度优先`;
    if (includesAny(title, ['国风', '中国', '魔幻', '奇幻', '神话'])) return `${core}：东方奇幻三维动画，古典造型、体积光和法术特效统一`;
    return `${core}：高质量三维风格化影像，模型、材质、灯光和镜头语言保持同一渲染体系`;
  }
  if (tag === '2D') {
    if (includesAny(title, ['水墨', '上美', '中国神话'])) return `${core}：国风二维美术，宣纸/水墨/线描质感与东方留白构图统一`;
    if (includesAny(title, ['漫画', '二次元', '国漫', '日系', '热血'])) return `${core}：二维动画漫画画风，线条、色块、角色表演和镜头节奏统一`;
    if (includesAny(title, ['厚涂', '概念', '插画', '蒸汽波', '达利'])) return `${core}：数字插画概念艺术，笔触、色彩、构成和氛围设计高度风格化`;
    return `${core}：二维插画动画画风，线条、色块、背景和动态表达保持统一`;
  }
  if (includesAny(title, ['古偶', '宫斗', '武侠', '古'])) return `${core}：真人古装电影摄影，服化道、布光、镜头和调色服务古典叙事`;
  if (includesAny(title, ['90年代', '胶片', '港片', '复古', '黑白'])) return `${core}：真人胶片电影摄影，颗粒、年代色彩、自然光和生活质感统一`;
  if (includesAny(title, ['悬疑', '恐怖', '冷', '荒野', '工业'])) return `${core}：真人类型片写实摄影，低饱和调色、压迫构图和环境光影统一`;
  if (includesAny(title, ['赛博', '科技', '霓虹', '蓝橙'])) return `${core}：真人风格化电影摄影，霓虹/科技光源、强对比色彩和类型化美术统一`;
  return `${core}：真人电影摄影画风，自然表演、真实场景、统一调色和镜头质感优先`;
};
const rewriteStyleVisualGenre = (table: StyleTable, title: string, tag: StyleCard['tag']) => {
  const next = cloneStyleTable(table);
  next.style_words.genre = autoVisualGenre(title, tag);
  return next;
};
const buildSeedStyleTable = (seed: StyleSeed): StyleTable => {
  const title = seed.title;
  const isLive = seed.tag === '真人';
  const is2d = seed.tag === '2D';
  const is3d = seed.tag === '3D';
  const dark = includesAny(title, ['冷', '黑白', '暗', '恐怖', '悬疑', '荒野', '赛博', '霓虹', '战争', '工业']);
  const warm = includesAny(title, ['橙黄', '柔光', '青春', '生活', '韩剧', '上行', '农村', '宫斗', '复古', '粘土']);
  const epic = includesAny(title, ['战争', '武侠', '神话', '奇幻', '魔幻', '国风', '中国', '电影', '大友克洋']);
  const cute = includesAny(title, ['卡通', '盲盒', '粘土', '果冻', '儿童', '定格', '皮克斯']);
  const cyber = includesAny(title, ['赛博', '霓虹', '科技', 'Y2K']);
  const ink = includesAny(title, ['水墨', '黑白']);
  const retro = includesAny(title, ['复古', '90年代', '老式', '港片', '黑白', '胶片']);
  const realistic = isLive || includesAny(title, ['写实', '真实', 'PBR', 'UE5', '高清3D']);
  const genre = isLive ? `${title}影像` : is2d ? `${title}插画动画` : `${title}三维影像`;
  const era = includesAny(title, ['古', '宫斗', '武侠', '神话', '国风', '中国']) ? '古典/架空东方'
    : includesAny(title, ['90年代', '港片']) ? '20世纪90年代'
    : cyber ? '近未来'
    : retro ? '复古年代感'
    : '当代/依剧本设定';
  const textures = [
    isLive ? (retro ? '胶片颗粒' : '摄影质感') : is2d ? (ink ? '纸张墨迹' : '笔触线条') : '材质渲染',
    dark ? '低调阴影' : warm ? '柔和暖光' : '清晰层次',
    cyber ? '霓虹辉光' : cute ? '圆润造型' : epic ? '史诗细节' : '风格化细节',
  ];
  const tone = dark ? '冷峻压抑、危险感强' : warm ? '温暖柔和、情绪亲近' : epic ? '宏大张力、仪式感强' : '鲜明统一、类型化明确';
  const color = ink ? '黑白灰水墨层次，极简克制'
    : cyber ? '高饱和霓虹青紫蓝，暗背景强对比'
    : dark ? '低饱和冷调，阴影占比高'
    : warm ? '暖调柔和，肤色和环境光自然'
    : cute ? '明快高饱和，色块清晰讨喜'
    : '电影化中性调色，随剧情做局部强调';
  const lighting = cyber ? '霓虹自发光与侧逆光，湿面反射'
    : ink ? '以墨色浓淡替代明确光源'
    : dark ? '低调硬光、侧逆光、强明暗对比'
    : warm ? '柔光、自然光、低反差包裹'
    : '主光清晰，轮廓光强化主体';
  const camera = is2d ? '稳定构图与有限动态，靠层次和转场制造运动'
    : is3d ? (epic ? '大幅度环绕、推拉和航拍感展示空间' : '平稳推拉与角色跟随，保持模型可读')
    : dark ? '克制推近、长焦压缩、少量手持呼吸感'
    : '稳定中速运镜，适度推拉和跟拍';
  const cut = includesAny(title, ['预告', '广告', '热血', '动作', '赛博']) ? '节奏明快，硬切和音乐点剪辑'
    : dark ? '克制硬切，关键处反应镜头承接'
    : warm ? '柔和转场，情绪段落留呼吸'
    : '类型化硬切，保持叙事连贯';
  return makeStyleTable({
    style_words: { genre, era, textures, reference: title },
    type_tone: {
      genre: title.replace(/风格$/, ''),
      tone,
      targetEmotion: dark ? '紧张、疏离、压迫' : warm ? '亲近、沉浸、怀旧' : epic ? '震撼、浪漫、昂扬' : '清晰的类型沉浸',
      voice: isLive ? '电影摄影叙事' : is2d ? '插画动画叙事' : '三维动画/游戏过场叙事',
      theme: epic ? '命运、冒险与世界观' : dark ? '危机、秘密与心理压力' : '人物关系与情绪表达',
      reference: title,
    },
    composition: { tendency: ink ? '大量留白，疏密对比，画面如卷轴展开' : epic ? '纵深大景与主体居中并用，强调仪式感' : '主体清晰，前中后景层次明确' },
    shot_scale: { tendency: epic ? '远景建立世界观，中近景承接人物情绪' : cute ? '中近景为主，突出造型表情' : '中景推进叙事，关键情绪用特写' },
    color: { tone: color },
    lighting: { tendency: lighting },
    artDirection: { tendency: isLive ? '服化道与场景贴合题材，避免廉价棚拍感' : is2d ? '笔触、线条、色块和背景统一风格' : '模型、材质、贴图和场景资产统一渲染语言' },
    vfx: { tendency: cyber || epic ? '中到重度风格化特效，服务世界观和动作重点' : cute ? '轻中度卡通化特效' : '克制使用，不压过叙事主体' },
    quality: { tendency: realistic ? '高清写实，材质可信，镜头质感完整' : is2d ? '线条干净，画面统一，避免混合画风' : '高质量三维渲染，避免塑料感和低模感' },
    rhythm: {
      speed: includesAny(title, ['广告', '预告', '热血', '动作', '赛博']) ? '快节奏' : dark || retro ? '中慢速' : '中速',
      beat: dark ? '铺垫、停顿、突然加压' : cute ? '动作和表情点清晰明快' : '张弛有度，情绪点明确',
      keyPoint: epic ? '大场面、招式、视觉奇观留足展示' : '关键情绪和信息点留反应镜头',
      turn: dark ? '冷硬反转' : warm ? '柔化转折' : '明确转折',
    },
    camera: { tendency: camera },
    cut: { tendency: cut },
    sound: { tendency: cyber ? '电子合成器与低频氛围' : ink ? '古琴箫笛与大量留白' : epic ? '管弦/民乐/鼓点增强史诗感' : '环境声与配乐共同服务情绪' },
    performance: { tendency: cute ? '表情动作夸张，姿态清晰' : is2d ? '二维表演符号化，情绪轮廓明确' : '表演贴合类型，关键情绪可读' },
    redlines: [
      `不可偏离「${title}」的核心视觉语言`,
      '不可混入冲突画风或廉价素材感',
      '不可为了炫技牺牲叙事清晰度',
    ],
  });
};
const buildSeedStyleCard = (seed: StyleSeed): StyleCard => ({
  ...seed,
  desc: `${seed.title}。已根据截图风格名推导完整导演风格表，可作为项目风格基准继续微调。`,
  thumbnail: styleThumbPath(seed.id),
  builtin: true,
  table: rewriteStyleVisualGenre(buildSeedStyleTable(seed), seed.title, seed.tag),
});

const baseStyleCards: StyleCard[] = [
  {
    id: 'retro-atomic',
    title: '复古科幻原子朋克',
    tag: '真人',
    desc: '硬边几何、金属玻璃、冷暖对撞。适合悬疑、近未来和短剧强钩子。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '原子朋克', era: '复古近未来', textures: ['金属', '玻璃', '低饱和', '胶片颗粒'], reference: '用户后续提供' },
      type_tone: { genre: '科幻悬疑', tone: '冷峻紧张', targetEmotion: '不安与好奇', voice: '机械时代浪漫', theme: '秩序裂缝', reference: '用户后续提供' },
      composition: { tendency: '硬边几何构图' },
      shot_scale: { tendency: '中景建立空间，特写锁定异常物' },
      color: { tone: '青灰冷调与钨丝暖光对撞' },
      lighting: { tendency: '强轮廓光与低调侧逆光' },
      artDirection: { tendency: '金属、玻璃、旧机械道具' },
      rhythm: { speed: '中速推进', beat: '线索停顿后加压', keyPoint: '异常物出现留反应镜头', turn: '科学感反转' },
    }),
  },
  {
    id: 'realistic-suspense',
    title: '冷峻现实悬疑',
    tag: '真人',
    desc: '自然光、长焦压缩、弱配乐与环境声，强调人物关系压力。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '写实电影', era: '当代城市', textures: ['自然光', '低饱和', '粗粝现实'], reference: '用户后续提供' },
      type_tone: { genre: '现实悬疑', tone: '压抑克制', targetEmotion: '危险逐渐靠近', voice: '冷静观察', theme: '关系压力', reference: '用户后续提供' },
      composition: { tendency: '压缩空间构图' },
      shot_scale: { tendency: '长焦中近景压迫人物' },
      color: { tone: '灰绿低饱和' },
      lighting: { tendency: '自然光与阴影压迫' },
      camera: { tendency: '手持微晃，避免炫技' },
      cut: { tendency: '慢热铺垫，中段连续加压' },
      sound: { tendency: '脚步、呼吸、门锁等现实声优先' },
    }),
  },
  {
    id: 'cyber-noir',
    title: '赛博雨夜 noir',
    tag: '3D',
    desc: '霓虹反射、湿地面、强轮廓光。适合城市追踪、迷离危险和反转。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '赛博朋克黑色电影', era: '未来都市', textures: ['霓虹', '雨夜反射', '高反差'], reference: '用户后续提供' },
      type_tone: { genre: '城市 noir', tone: '迷离危险', targetEmotion: '疏离与紧张', voice: '冷硬独白感', theme: '追踪与真相', reference: '用户后续提供' },
      color: { tone: '紫青冷色与红色警示点缀' },
      lighting: { tendency: '霓虹侧逆光，高反差轮廓' },
      artDirection: { tendency: '湿地面、密集招牌、未来城市装置' },
      vfx: { tendency: '环境屏幕与雨雾体积光' },
      quality: { tendency: '高品质 3D 电影渲染' },
      rhythm: { speed: '快慢交替', beat: '追踪快切，揭示长镜头', keyPoint: '雨声中压住停顿', turn: '身份反转' },
    }),
  },
  {
    id: 'watercolor-journey',
    title: '手绘水彩奇旅',
    tag: '2D',
    desc: '柔边线稿、透明色层、轻节奏运动。适合奇幻、童话和轻冒险。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '手绘水彩', era: '童话化当代', textures: ['纸张纹理', '透明叠色', '柔边线稿'], reference: '用户后续提供' },
      type_tone: { genre: '奇幻冒险', tone: '温柔轻盈', targetEmotion: '惊奇与治愈', voice: '童话式讲述', theme: '发现未知', reference: '用户后续提供' },
      composition: { tendency: '留白与轻盈纵深' },
      shot_scale: { tendency: '远景呈现奇观，中近景承接情绪' },
      color: { tone: '暖色晨光与淡蓝阴影' },
      lighting: { tendency: '柔光漫反射' },
      artDirection: { tendency: '纸面质感、手绘道具和自然元素' },
      vfx: { tendency: '水彩扩散式特效' },
      quality: { tendency: '高质量 2D 插画动画' },
      performance: { tendency: '表演外放，语气明亮' },
    }),
  },
  {
    id: 'palace-power-cold',
    title: '宫斗权谋冷峻风格',
    tag: '真人',
    desc: '深宫权力、冷调烛光、对称框景与眼神博弈，适合宫斗权谋。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '古装宫廷写实·冷峻厚重', era: '古代宫廷/架空王朝', textures: ['丝绸锦缎', '烛光', '深宫阴影', '金漆器物'], reference: '《甄嬛传》《延禧攻略》冷调' },
      type_tone: { genre: '古装宫斗权谋', tone: '冷峻压抑、暗流涌动', targetEmotion: '紧绷算计的寒意', voice: '客观冷静', theme: '深宫权力与人性', reference: '《甄嬛传》' },
      composition: { tendency: '对称庄重，宫廷回廊纵深，门框帘幕框景' },
      shot_scale: { tendency: '中近景眼神博弈，偶用大远景显宫闱森严' },
      color: { tone: '低饱和青灰冷调，暗金点缀' },
      lighting: { tendency: '低调侧光与烛光，强明暗对比，大量阴影' },
      artDirection: { tendency: '繁复华贵宫廷，丝绸金漆厚重陈设' },
      vfx: { tendency: '无/极轻，不破坏写实宫廷质感' },
      quality: { tendency: '高清写实，细腻布料与器物质感，电影感' },
      rhythm: { speed: '舒缓', beat: '沉稳克制，对话暗藏机锋', keyPoint: '停顿和眼神特写放大张力', turn: '冷不防反转' },
      camera: { tendency: '沉稳缓慢，克制推近，少运动' },
      cut: { tendency: '硬切与匹配剪辑，节制不炫技' },
      sound: { tendency: '低沉古风弦乐、留白、器物声点缀' },
      performance: { tendency: '内敛克制，眼神戏为主，暗劲' },
      redlines: ['不可明亮高饱和欢快', '不可手持晃动或炫技', '必须守住冷峻压抑'],
    }),
  },
  {
    id: 'costume-romance-soft',
    title: '古偶唯美柔光风格',
    tag: '真人',
    desc: '古装仙侠爱情、柔光梦幻、飘纱花瓣与高颜值情绪特写。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '古装仙侠唯美·柔光梦幻', era: '架空古代仙侠', textures: ['飘纱', '花瓣', '光斑', '水汽柔焦'], reference: '《苍兰诀》《香蜜》柔光' },
      type_tone: { genre: '古偶仙侠爱情', tone: '唯美浪漫、轻盈梦幻', targetEmotion: '心动沉醉的甜', voice: '主观代入', theme: '缱绻仙缘', reference: '古偶仙侠剧' },
      composition: { tendency: '人物居中，唯美留白，前景花枝纱幔虚化' },
      shot_scale: { tendency: '中近景与特写多，突出颜值与情绪' },
      color: { tone: '高明度低对比，粉白青绿柔和' },
      lighting: { tendency: '高调柔光、逆光光斑、几乎无硬阴影' },
      artDirection: { tendency: '飘逸华美仙侠服饰，缥缈仙境置景' },
      vfx: { tendency: '中度仙术光效、飞花、灵气' },
      quality: { tendency: '柔焦通透，轻磨皮唯美，光晕明显' },
      rhythm: { speed: '舒缓', beat: '缱绻拖曳，情绪铺陈', keyPoint: '慢镜心动瞬间', turn: '柔化处理' },
      camera: { tendency: '唯美环绕、柔顺升格慢镜' },
      cut: { tendency: '叠化较多，柔和转场' },
      sound: { tendency: '空灵仙气配乐、古风人声' },
      performance: { tendency: '细腻含情，柔美略戏剧化' },
      redlines: ['不可暗沉冷硬写实', '不可粗粝手持', '必须守住柔光唯美'],
    }),
  },
  {
    id: 'japanese-youth-film',
    title: '日式青春胶片风格',
    tag: '真人',
    desc: '夏日校园、胶片颗粒、自然光与淡淡忧伤的青春空气感。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '日系胶片·清新自然', era: '当代日本校园/夏日', textures: ['胶片颗粒', '空气感', '阳光尘埃', '通透'], reference: '岩井俊二《情书》' },
      type_tone: { genre: '青春爱情/成长', tone: '清新、淡淡忧伤', targetEmotion: '怀念悸动的清爽', voice: '主观代入', theme: '青春与错过', reference: '《情书》' },
      composition: { tendency: '自然随性，留白呼吸感，日常框景' },
      shot_scale: { tendency: '中景生活化为主，穿插空镜' },
      color: { tone: '清新低饱和，青绿与暖阳通透' },
      lighting: { tendency: '高调柔和自然光，逆光耀斑，阳光穿透' },
      artDirection: { tendency: '校园、夏日、日常质朴空间' },
      vfx: { tendency: '无，保留现实生活流' },
      quality: { tendency: '胶片颗粒，通透柔和，轻微光晕' },
      rhythm: { speed: '舒缓', beat: '生活流，留白多', keyPoint: '空镜与静默', turn: '淡处理' },
      camera: { tendency: '轻微手持呼吸感或固定长镜' },
      cut: { tendency: '舒缓叠化，空镜转场' },
      sound: { tendency: '钢琴清新配乐，蝉鸣风声等自然环境声' },
      performance: { tendency: '自然生活化，不着痕迹' },
      redlines: ['不可浓艳高对比数字感', '不可炫技快剪', '必须守住胶片空气感'],
    }),
  },
  {
    id: 'ue5-real-render',
    title: 'UE5写实渲染风格',
    tag: '3D',
    desc: '影视级写实CG、PBR材质、真实光照与沉浸大片质感。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: 'UE5影视级写实CG·超写实', era: '通用现代/科幻', textures: ['PBR物理材质', '真实光照', '次表面散射', '高细节'], reference: 'UE5《黑客帝国觉醒》Demo' },
      type_tone: { genre: '科幻/现实大片向', tone: '厚重真实、电影感', targetEmotion: '震撼沉浸', voice: '客观', theme: '依题材而定', reference: '3A游戏过场' },
      composition: { tendency: '电影化构图，真实透视，纵深层次' },
      shot_scale: { tendency: '全景大场面与近景细节并重' },
      color: { tone: '电影调色，自然真实略风格化' },
      lighting: { tendency: '物理级全局光照、真实阴影、体积光' },
      artDirection: { tendency: '高精度真实场景与资产' },
      vfx: { tendency: '重度粒子、流体、破坏真实模拟' },
      quality: { tendency: '超写实4K、PBR材质、景深动态模糊' },
      rhythm: { speed: '中速', beat: '电影化张弛', keyPoint: '大场面和慢镜强调沉浸', turn: '硬转折' },
      camera: { tendency: '电影级自由运镜，斯坦尼康/航拍感' },
      cut: { tendency: '电影化剪辑，动作清晰' },
      sound: { tendency: '电影级管弦与大片音效' },
      performance: { tendency: '动捕写实，微表情可信' },
      redlines: ['不可卡通塑料感', '材质必须物理真实', '必须守住影视级质感'],
    }),
  },
  {
    id: 'pixar-3d-cartoon',
    title: '3D卡通渲染风格',
    tag: '3D',
    desc: '圆润讨喜、明快高饱和、适合合家欢动画和轻冒险。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '3D卡通·皮克斯式风格化', era: '现代动画', textures: ['圆润造型', '干净表面', '柔和材质', '轻卡通'], reference: '皮克斯迪士尼《寻梦环游记》' },
      type_tone: { genre: '合家欢动画/冒险', tone: '温暖明快、幽默', targetEmotion: '快乐温馨', voice: '全知讲述', theme: '亲情/成长', reference: '皮克斯动画' },
      composition: { tendency: '主体清晰，活泼动感，引导视线' },
      shot_scale: { tendency: '中景为主，丰富景别切换' },
      color: { tone: '明快高饱和，温暖鲜亮' },
      lighting: { tendency: '柔和明亮，卡通化布光，暖调' },
      artDirection: { tendency: '风格化圆润场景道具' },
      vfx: { tendency: '中度卡通化特效' },
      quality: { tendency: '干净渲染、圆润造型、轻次表面' },
      rhythm: { speed: '中速偏快', beat: '活泼', keyPoint: '夸张动作与表情', turn: '明快' },
      camera: { tendency: '灵活活泼，动画式自由运镜' },
      cut: { tendency: '明快硬切' },
      sound: { tendency: '欢快管弦配乐' },
      performance: { tendency: '夸张生动的卡通表演' },
      redlines: ['不可写实暗黑', '造型必须圆润讨喜', '必须守住温暖明快'],
    }),
  },
  {
    id: 'oriental-3d-hd',
    title: '国风3D高清渲染风格',
    tag: '3D',
    desc: '东方古典CG、青绿朱金、山河大景与国风法术特效。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '国风3D高清·东方古典CG', era: '古代中国/仙侠', textures: ['玉', '丝', '木', '写实写意结合'], reference: '《黑神话悟空》' },
      type_tone: { genre: '国风仙侠/神话', tone: '大气磅礴、古典华丽', targetEmotion: '震撼、自豪、意境', voice: '全知', theme: '东方神话', reference: '黑神话悟空' },
      composition: { tendency: '东方美学，大气纵深，留白与繁复结合' },
      shot_scale: { tendency: '大远景显山河，近景显精细材质' },
      color: { tone: '青绿山水与朱金点缀，中高饱和典雅国风' },
      lighting: { tendency: '大气自然光与氛围光，体积光丁达尔' },
      artDirection: { tendency: '精细国风建筑、服饰、器物' },
      vfx: { tendency: '重度法术、灵气、水墨粒子' },
      quality: { tendency: '高清写实精细，国风材质，影视级' },
      rhythm: { speed: '中速', beat: '大气张弛', keyPoint: '大场面与招式慢镜', turn: '有力' },
      camera: { tendency: '大气环绕与航拍显山河' },
      cut: { tendency: '大气硬切，偶用水墨转场' },
      sound: { tendency: '国风管弦与民乐大气铺陈' },
      performance: { tendency: '写实动捕加戏曲身段韵味' },
      redlines: ['不可廉价塑料卡通', '不可西式风格', '必须守住国风高清大气'],
    }),
  },
  {
    id: 'anime-flat-clean',
    title: '日系平涂插画风格',
    tag: '2D',
    desc: '清爽二次元、平涂色块、干净线条和明快日常感。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '日系平涂·清爽二次元', era: '现代动漫', textures: ['平涂色块', '干净线条', '扁平阴影'], reference: '京阿尼日常番/轻小说插画' },
      type_tone: { genre: '日常/青春动漫向', tone: '清爽明快', targetEmotion: '轻松治愈', voice: '主观代入', theme: '日常美好', reference: '京阿尼日常番' },
      composition: { tendency: '干净留白，人物居中，简洁背景' },
      shot_scale: { tendency: '中近景为主' },
      color: { tone: '明快中高饱和，清爽通透' },
      lighting: { tendency: '扁平柔和、简化阴影、明亮' },
      artDirection: { tendency: '简洁现代日常场景' },
      vfx: { tendency: '无/风格化点缀' },
      quality: { tendency: '平涂干净，线条清晰，无写实材质' },
      rhythm: { speed: '中速', beat: '明快', keyPoint: '表情夸张定格', turn: '轻' },
      camera: { tendency: '稳定简洁，2D动态有限' },
      cut: { tendency: '明快硬切' },
      sound: { tendency: '轻快日系配乐' },
      performance: { tendency: '动漫式夸张表情' },
      redlines: ['不可写实厚涂', '不可暗沉', '必须守住平涂清爽'],
    }),
  },
  {
    id: 'cyberpunk-digital-illustration',
    title: '赛博朋克数字插画风格',
    tag: '2D',
    desc: '霓虹未来、雨夜湿滑、强透视都市和数字绘细节。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '赛博朋克数字绘·霓虹未来', era: '近未来反乌托邦', textures: ['霓虹辉光', '雨夜湿滑', '金属机械', '数字噪点'], reference: '《赛博朋克2077》《银翼杀手》' },
      type_tone: { genre: '科幻赛博朋克', tone: '冷硬迷离、颓废未来', targetEmotion: '沉浸疏离的酷炫', voice: '客观冷静', theme: '高科技低生活', reference: '银翼杀手' },
      composition: { tendency: '纵深街景，密集信息，强透视俯仰' },
      shot_scale: { tendency: '全景建立世界观，近景压人物状态' },
      color: { tone: '高饱和霓虹青紫粉，暗背景强对比' },
      lighting: { tendency: '低调霓虹自发光，湿面反光，强明暗对比' },
      artDirection: { tendency: '高密度未来都市、机械义体、招牌广告' },
      vfx: { tendency: '重度全息、霓虹、粒子' },
      quality: { tendency: '数字精细，辉光明显，细节繁复' },
      rhythm: { speed: '中速偏快', beat: '冷峻', keyPoint: '霓虹定格与反差画面', turn: '硬' },
      camera: { tendency: '缓移展示都市，必要时俯冲' },
      cut: { tendency: '硬切，快节奏' },
      sound: { tendency: 'synthwave电子暗潮' },
      performance: { tendency: '冷酷疏离' },
      redlines: ['不可明亮暖阳日常', '必须霓虹强对比', '必须守住赛博颓废'],
    }),
  },
  {
    id: 'ink-wash-black-white',
    title: '黑白水墨风格',
    tag: '2D',
    desc: '中国水墨、宣纸肌理、计白当黑与空灵禅意。',
    builtin: true,
    table: makeStyleTable({
      style_words: { genre: '中国水墨·写意留白', era: '古典中国', textures: ['墨色浓淡', '宣纸肌理', '飞白', '晕染'], reference: '上海美影《山水情》' },
      type_tone: { genre: '古典写意/国风', tone: '空灵悠远、禅意', targetEmotion: '静、远、意境', voice: '客观留白', theme: '天人合一', reference: '《山水情》' },
      composition: { tendency: '大量留白，疏密对比，计白当黑' },
      shot_scale: { tendency: '远景山水为主，以景写意' },
      color: { tone: '黑白水墨，墨分五色，极简' },
      lighting: { tendency: '靠墨色浓淡而非明确光源塑形' },
      artDirection: { tendency: '山水、竹石、亭台写意' },
      vfx: { tendency: '墨迹晕染动态，不使用现代特效' },
      quality: { tendency: '宣纸肌理，水墨晕染，飞白' },
      rhythm: { speed: '舒缓', beat: '悠缓写意', keyPoint: '留白静止', turn: '淡出墨散' },
      camera: { tendency: '缓移如卷轴展开，静观' },
      cut: { tendency: '墨迹晕化转场、叠化' },
      sound: { tendency: '古琴箫笛，留白' },
      performance: { tendency: '写意含蓄' },
      redlines: ['不可彩色写实', '不可繁满无留白', '必须守住水墨写意'],
    }),
  },
];

const screenshotStyleSeeds: StyleSeed[] = [
  // 图1、图2：真人
  { id: 'img-real-cn-suspense-cold', title: '国产悬疑冷调', tag: '真人' },
  { id: 'img-real-jp-life-natural', title: '日式生活自然', tag: '真人' },
  { id: 'img-real-kdrama-urban-soft', title: '韩剧都市柔光', tag: '真人' },
  { id: 'img-real-cn-urban-realism', title: '国产都市写实', tag: '真人' },
  { id: 'img-real-wuxia-photo', title: '武侠江湖写实摄影风格', tag: '真人' },
  { id: 'img-real-90s-film', title: '90年代写实电影风格', tag: '真人' },
  { id: 'img-real-retro-narrative', title: '复古叙事电影风格', tag: '真人' },
  { id: 'img-real-hollywood-retro', title: '美式复古好莱坞', tag: '真人' },
  { id: 'img-real-neon-cyber-film', title: '霓虹赛博电影风格', tag: '真人' },
  { id: 'img-real-90s-cn-rural', title: '90年代中国农村电影风格', tag: '真人' },
  { id: 'img-real-chinese-blue-night', title: '中式暗调蓝辉风格', tag: '真人' },
  { id: 'img-real-old-industrial', title: '老式工业影视风格', tag: '真人' },
  { id: 'img-real-jp-bw-film', title: '日本黑白胶片摄影风格', tag: '真人' },
  { id: 'img-real-kr-cold-film', title: '韩国冷淡风电影风格', tag: '真人' },
  { id: 'img-real-wilderness', title: '荒野电影风格', tag: '真人' },
  { id: 'img-real-orange-film', title: '橙黄色电影风格', tag: '真人' },
  { id: 'img-real-war-retro', title: '复古战争电影风格', tag: '真人' },
  { id: 'img-real-horror', title: '恐怖电影风格', tag: '真人' },
  { id: 'img-real-cinema-photo-retro', title: '复古电影摄影风格', tag: '真人' },
  { id: 'img-real-us-weird-retro', title: '美式复古怪异影视风格', tag: '真人' },
  { id: 'img-real-absurd-bright-white', title: '荒诞高明白色色调电影风格', tag: '真人' },
  { id: 'img-real-blue-orange', title: '蓝橙色调影视风格', tag: '真人' },
  { id: 'img-real-industrial-film', title: '工业电影风格', tag: '真人' },
  { id: 'img-real-us-economic-up', title: '美式经济上行风格', tag: '真人' },
  { id: 'img-real-90s-hk', title: '90年代港片风格', tag: '真人' },
  { id: 'img-real-tech-film', title: '科技感电影风格', tag: '真人' },
  { id: 'img-real-suspense-film', title: '悬疑电影风格', tag: '真人' },
  { id: 'img-real-greek-myth', title: '希腊神话电影风格', tag: '真人' },
  { id: 'img-real-us-retro-film', title: '美式复古影视风格', tag: '真人' },
  { id: 'img-real-hollywood-bw', title: '好莱坞黑白电影风格', tag: '真人' },
  { id: 'img-real-purple-tone', title: '紫色色调电影风格', tag: '真人' },
  // 图3：2D
  { id: 'img-2d-concept-anime', title: '二次元概念艺术风格', tag: '2D' },
  { id: 'img-2d-us-game-concept', title: '美国游戏概念艺术风格', tag: '2D' },
  { id: 'img-2d-vaporwave', title: '插画蒸汽波风格', tag: '2D' },
  { id: 'img-2d-game-concept', title: '游戏概念艺术风格', tag: '2D' },
  { id: 'img-2d-cn-anime-common', title: '国漫二次元常用风格', tag: '2D' },
  { id: 'img-2d-dali', title: '达利风格', tag: '2D' },
  { id: 'img-2d-us-comic-animation', title: '美国漫画动画插画风格', tag: '2D' },
  { id: 'img-2d-retro-texture-fantasy', title: '复古肌理淡幻插画风格', tag: '2D' },
  { id: 'img-2d-child-crayon', title: '儿童蜡笔手绘插画风格', tag: '2D' },
  { id: 'img-2d-bw-cartoon', title: '黑白二维漫画动画风格', tag: '2D' },
  { id: 'img-2d-hotblood-manga', title: '高质量2D热血漫画风格', tag: '2D' },
  { id: 'img-2d-otomo', title: '大友克洋风格', tag: '2D' },
  { id: 'img-2d-dark-painterly', title: '暗色调厚涂风格插画', tag: '2D' },
  { id: 'img-2d-tezuka', title: '手冢治虫时代卡通画风', tag: '2D' },
  { id: 'img-2d-shanghai-animation', title: '上美画风', tag: '2D' },
  { id: 'img-2d-cn-myth', title: '中国神话风格', tag: '2D' },
  { id: 'img-2d-cartoon-illustration', title: '二维卡通插画风格', tag: '2D' },
  // 图4、图5：3D
  { id: 'img-3d-high-quality-animation', title: '高品质动画渲染风格', tag: '3D' },
  { id: 'img-3d-stylized-render', title: '3D风格化渲染', tag: '3D' },
  { id: 'img-3d-miniature-scene', title: '3D卡通微缩景观', tag: '3D' },
  { id: 'img-3d-western-cartoon-paint', title: '3D西方卡通风格的绘制', tag: '3D' },
  { id: 'img-3d-euro-us-stylized', title: '欧美风格化3D渲染', tag: '3D' },
  { id: 'img-3d-digital-sculpt', title: '3D数字雕刻风格', tag: '3D' },
  { id: 'img-3d-us-cartoon-game-art', title: '3D美式卡通游戏美术', tag: '3D' },
  { id: 'img-3d-blindbox-coating', title: '3D盲盒涂装风', tag: '3D' },
  { id: 'img-3d-anime-cel', title: '动漫三渲二风格', tag: '3D' },
  { id: 'img-3d-surreal-render', title: '超现实3D渲染风格', tag: '3D' },
  { id: 'img-3d-cartoon-art', title: '3D卡通艺术风格', tag: '3D' },
  { id: 'img-3d-us-cartoon-render', title: '美国卡通3D渲染风格', tag: '3D' },
  { id: 'img-3d-painterly', title: '3D厚涂风格', tag: '3D' },
  { id: 'img-3d-pbr-realistic', title: '3D真实感PBR渲染风格', tag: '3D' },
  { id: 'img-3d-game-render', title: '3D游戏渲染风格', tag: '3D' },
  { id: 'img-3d-simple-character', title: '3D人物简约卡通风', tag: '3D' },
  { id: 'img-3d-cartoon-animation', title: '3D卡通动画风格', tag: '3D' },
  { id: 'img-3d-y2k-fantasy', title: '复古Y2K奇幻风格', tag: '3D' },
  { id: 'img-3d-fantasy-rpg', title: '3D魔幻角色扮演游戏', tag: '3D' },
  { id: 'img-3d-clay-animation', title: '粘土动画风格', tag: '3D' },
  { id: 'img-3d-enhanced-cartoon', title: '3D加强版卡通渲染风格', tag: '3D' },
  { id: 'img-3d-cn-fantasy-animation', title: '3D中国奇幻动画', tag: '3D' },
  { id: 'img-3d-glossy-latex', title: '3D光泽乳胶渲染风格', tag: '3D' },
  { id: 'img-3d-jelly-plastic', title: '3D果冻光塑料风格', tag: '3D' },
  { id: 'img-3d-stop-motion', title: '定格动画风格', tag: '3D' },
  { id: 'img-3d-western-cartoon', title: '3D西方卡通风格', tag: '3D' },
  { id: 'img-3d-hd-real', title: '高清3D真实渲染风格', tag: '3D' },
];
const seedStyleCards = screenshotStyleSeeds.map(buildSeedStyleCard);
const styleCards: StyleCard[] = [
  ...baseStyleCards,
  ...seedStyleCards.filter((seed) => !baseStyleCards.some((card) => card.title === seed.title)),
].map((card) => ({ ...card, thumbnail: card.thumbnail || styleThumbPath(card.id), table: rewriteStyleVisualGenre(card.table, card.title, card.tag) }));
const styleOptions = styleCards.map((card) => card.title);
const styleIdFromTitle = (title: string) => `user-style-${title.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\w\u4e00-\u9fa5-]/g, '') || Date.now()}`;
const inferStyleTag = (title: string, table: StyleTable): StyleCard['tag'] => {
  const text = `${title} ${formatStyleTableForPrompt(title, table)}`;
  if (/3D|三维|渲染|卡通/.test(text)) return '3D';
  if (/2D|二维|插画|漫画|动画|赛璐璐|国漫|日漫/.test(text)) return '2D';
  return '真人';
};
const normalizeUserStyleCard = (card: Partial<StyleCard>, index: number): StyleCard | null => {
  if (!card.title || !card.table) return null;
  const table = makeStyleTable(card.table);
  const tag = card.tag === '真人' || card.tag === '2D' || card.tag === '3D' ? card.tag : inferStyleTag(card.title, table);
  return {
    id: card.id || `${styleIdFromTitle(card.title)}-${index}`,
    title: card.title,
    tag,
    desc: card.desc || '当前账号下保存的自定义导演风格。',
    thumbnail: card.thumbnail,
    table: rewriteStyleVisualGenre(table, card.title, tag),
    builtin: false,
  };
};
const readUserStyleCards = (accountKey: string): StyleCard[] => {
  try {
    const raw = localStorage.getItem(accountStorageKey(SHULU_USER_STYLES_PREFIX, accountKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeUserStyleCard).filter(Boolean) as StyleCard[];
  } catch {
    return [];
  }
};
const writeUserStyleCards = (accountKey: string, cards: StyleCard[]) => {
  localStorage.setItem(accountStorageKey(SHULU_USER_STYLES_PREFIX, accountKey), JSON.stringify(cards.map((card) => ({
    id: card.id,
    title: card.title,
    tag: card.tag,
    desc: card.desc,
    thumbnail: card.thumbnail,
    table: card.table,
    builtin: false,
  }))));
};
const styleCardBackgroundStyle = (card: StyleCard): CSSProperties => (
  card.thumbnail ? ({ '--style-thumb': `url("${card.thumbnail}")` } as CSSProperties) : {}
);
const videoTypeOptions = ['短剧', '网剧', '创意短片', '广告', '网络大电影', '电影', '预告片', '纪录片', 'MV'];
const ratioOptions = ['16:9', '9:16', '1:1', '4:3', '2.39:1'];
const styleDirectionGroups = [
  { key: 'A_风格类型', title: 'A · 风格 / 类型基调', desc: '整体是什么调性、什么类型', dimensions: ['style_words', 'type_tone'] },
  { key: 'B_画面', title: 'B · 画面', desc: '画面怎么看，包含构图、景别、色彩、光影等', dimensions: ['composition', 'shot_scale', 'color', 'lighting', 'artDirection', 'vfx', 'quality'] },
  { key: 'C_节奏', title: 'C · 节奏', desc: '怎么动、怎么剪、怎么推进情绪', dimensions: ['rhythm', 'camera', 'cut'] },
  { key: 'D_声音表演', title: 'D · 声音表演', desc: '怎么听、怎么演', dimensions: ['sound', 'performance'] },
] as const;
const styleDimensions: Record<string, { number: string; title: string; fields: { path: string; label: string; multi?: boolean }[] }> = {
  style_words: {
    number: '①',
    title: '风格词',
    fields: [
      { path: 'style_words.genre', label: '视觉画风 / 流派' },
      { path: 'style_words.era', label: '视觉年代感' },
      { path: 'style_words.textures', label: '质感词', multi: true },
      { path: 'style_words.reference', label: '视觉参考' },
    ],
  },
  rhythm: {
    number: '②',
    title: '节奏',
    fields: [
      { path: 'rhythm.speed', label: '速度' },
      { path: 'rhythm.beat', label: '节拍' },
      { path: 'rhythm.keyPoint', label: '关键点处理' },
      { path: 'rhythm.turn', label: '转折处理' },
    ],
  },
  composition: { number: '③', title: '构图', fields: [{ path: 'composition.tendency', label: '风格趋向' }] },
  shot_scale: { number: '④', title: '景别', fields: [{ path: 'shot_scale.tendency', label: '风格趋向' }] },
  camera: { number: '⑤', title: '运镜', fields: [{ path: 'camera.tendency', label: '风格趋向' }] },
  color: { number: '⑥', title: '色彩', fields: [{ path: 'color.tone', label: '整体色调' }] },
  lighting: { number: '⑦', title: '光影', fields: [{ path: 'lighting.tendency', label: '风格趋向' }] },
  sound: { number: '⑧', title: '声音 / 音乐', fields: [{ path: 'sound.tendency', label: '风格趋向' }] },
  artDirection: { number: '⑨', title: '美术·服化道·置景', fields: [{ path: 'artDirection.tendency', label: '风格趋向' }] },
  performance: { number: '⑩', title: '表演风格', fields: [{ path: 'performance.tendency', label: '风格趋向' }] },
  vfx: { number: '⑪', title: 'VFX 特效', fields: [{ path: 'vfx.tendency', label: '风格趋向' }] },
  quality: { number: '⑫', title: '画质', fields: [{ path: 'quality.tendency', label: '风格趋向' }] },
  type_tone: {
    number: '⑭',
    title: '类型与基调',
    fields: [
      { path: 'type_tone.genre', label: '叙事类型' },
      { path: 'type_tone.tone', label: '情绪基调' },
      { path: 'type_tone.targetEmotion', label: '目标观众情绪' },
      { path: 'type_tone.voice', label: '叙事口吻' },
      { path: 'type_tone.theme', label: '主题母题' },
      { path: 'type_tone.reference', label: '对标影片' },
    ],
  },
  cut: { number: '⑮', title: '切镜·剪辑', fields: [{ path: 'cut.tendency', label: '风格趋向' }] },
};

const getStyleValue = (table: StyleTable, path: string) => {
  const value = path.split('.').reduce<any>((current, key) => current?.[key], table);
  return Array.isArray(value) ? value.join('、') : (value || '');
};
const setStyleValue = (table: StyleTable, path: string, rawValue: string, multi?: boolean) => {
  const next = cloneStyleTable(table);
  const parts = path.split('.');
  const last = parts.pop()!;
  const target = parts.reduce<any>((current, key) => current[key], next);
  target[last] = multi ? rawValue.split(/[、,，]/).map((item) => item.trim()).filter(Boolean) : rawValue;
  return next;
};
const extractJsonObject = <T,>(text: string): T | null => {
  if (!text) return null;
  let source = text.trim();
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) source = fenced[1].trim();
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(source.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
};
const formatStructuredText = (value: unknown, indent = 0): string => {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      const text = formatStructuredText(item, indent + 1);
      return text.includes('\n') ? `${pad}${index + 1}. ${text.replace(/\n/g, `\n${pad}   `)}` : `${pad}${index + 1}. ${text}`;
    }).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => {
        const text = formatStructuredText(item, indent + 1);
        if (!text) return '';
        return text.includes('\n') ? `${pad}${key}：\n${text}` : `${pad}${key}：${text}`;
      })
      .filter(Boolean)
      .join('\n');
  }
  return String(value);
};
const normalizeScriptFoundation = (value: unknown): ScriptFoundation => {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const highlightSource = source.highlights ?? source.storyHighlights ?? source.coreHighlights;
  const highlights = Array.isArray(highlightSource)
    ? highlightSource.map((item) => formatStructuredText(item)).filter(Boolean)
    : splitHighlightItems(formatStructuredText(highlightSource));
  return {
    worldview: formatStructuredText(source.worldview ?? source.world_view),
    outlinePreflight: formatStructuredText(source.outlinePreflight ?? source.outline_preflight ?? source.preflight),
    logicRules: formatStructuredText(source.logicRules ?? source.logic_rules ?? source.rules),
    propsSetting: formatStructuredText(source.propsSetting ?? source.props_setting ?? source.props),
    characterSetting: formatStructuredText(source.characterSetting ?? source.character_setting ?? source.characters),
    outline: formatStructuredText(source.outline ?? source.storyOutline ?? source.story_outline),
    highlights,
  };
};
const localizeScriptUiText = (value: unknown) => String(value ?? '')
  .replace(/Writer\s*\/\s*Doctor\s*\+\s*Harness/gi, '分集编剧、剧本校准与长剧记忆')
  .replace(/Writer\s*\/\s*Doctor/gi, '分集编剧与剧本校准')
  .replace(/\bHarness\b/gi, '长剧记忆引擎')
  .replace(/\bJIT\b/gi, '按需上下文')
  .replace(/\bWriter\b/gi, '分集编剧')
  .replace(/\bDoctor\b/gi, '剧本校准')
  .replace(/\bV2\b/gi, '第二版')
  .replace(/\bAI\b/gi, '智能')
  .replace(/\bBUG\b/gi, '逻辑错误');
const scriptTaskErrorMessage = (error: unknown, fallback: string) => {
  const raw = error instanceof Error
    ? error.message.trim()
    : typeof error === 'string' ? error.trim() : '';
  if (!raw) return fallback;
  if (/trim is not a function/i.test(raw)) return `${fallback}：智能体返回的设定格式异常，系统已阻止写入，请重新运行`;
  if (/is not a function|cannot read propert|unexpected token|typeerror|syntaxerror/i.test(raw)) {
    return `${fallback}：返回数据格式异常，系统已阻止写入，请重新运行`;
  }
  if (/^[\x00-\x7F\s\p{P}]+$/u.test(raw)) return `${fallback}：系统返回异常，请稍后重试`;
  return localizeScriptUiText(raw);
};
const formatStyleTableForPrompt = (style: string, table?: StyleTable) => {
  if (!table) return style;
  return [
    `风格名：${style}`,
    `视频类型：${table.production?.videoType || '短剧'}；画面比例：${table.production?.aspectRatio || '16:9'}`,
    `① 风格词：${table.style_words.genre}；${table.style_words.era}；${table.style_words.textures.join('、')}；参考：${table.style_words.reference || '未指定'}`,
    `⑭ 类型与基调：${table.type_tone.genre}；${table.type_tone.tone}；目标情绪：${table.type_tone.targetEmotion}；口吻：${table.type_tone.voice || '未指定'}；主题：${table.type_tone.theme || '未指定'}；对标：${table.type_tone.reference || '未指定'}`,
    `③ 构图：${table.composition.tendency}`,
    `④ 景别：${table.shot_scale.tendency}`,
    `⑥ 色彩：${table.color.tone}`,
    `⑦ 光影：${table.lighting.tendency}`,
    `⑨ 美术·服化道·置景：${table.artDirection.tendency}`,
    `⑪ VFX：${table.vfx.tendency}`,
    `⑫ 画质：${table.quality.tendency}`,
    `② 节奏：${table.rhythm.speed}；${table.rhythm.beat || ''}；${table.rhythm.keyPoint || ''}；${table.rhythm.turn || ''}`,
    `⑤ 运镜：${table.camera.tendency}`,
    `⑮ 切镜·剪辑：${table.cut.tendency}`,
    `⑧ 声音/音乐：${table.sound.tendency}`,
    `⑩ 表演风格：${table.performance.tendency}`,
    `风格红线：${table.redlines?.join('、') || '未指定'}`,
  ].join('\n');
};
const episodeToStyleSource = (episode: ScriptEpisode, index: number) => {
  const lines = episode.scriptLines?.length
    ? episode.scriptLines.join('\n')
    : episode.shots.map(([title, shotLines]) => `${title}\n${shotLines.join('\n')}`).join('\n');
  return [`第 ${index + 1} 集：${episode.title}`, episode.scene, lines].filter(Boolean).join('\n');
};
const draftToStyleSource = (draft?: FilmProject['draft']) => {
  if (!draft) return '';
  return [
    draft.idea ? `创作想法：\n${draft.idea}` : '',
    draft.worldview ? `世界观：\n${draft.worldview}` : '',
    draft.outlinePreflight ? `结构校验表：\n${draft.outlinePreflight}` : '',
    draft.logicRules ? `逻辑规则：\n${draft.logicRules}` : '',
    draft.characterSetting ? `人物设定：\n${draft.characterSetting}` : '',
    draft.propsSetting ? `道具设定：\n${draft.propsSetting}` : '',
    draft.storyHighlights?.length ? `故事看点：\n${draft.storyHighlights.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
    draft.storyOutline ? `故事大纲：\n${draft.storyOutline}` : '',
    draft.episodes?.length ? `分集剧本：\n${draft.episodes.map(episodeToStyleSource).join('\n\n')}` : '',
  ].filter(Boolean).join('\n\n');
};
const projectEpisodeToText = (episode: ScriptEpisode, index: number) => {
  const lines = episode.scriptLines?.length
    ? episode.scriptLines
    : episode.shots.flatMap(([shotTitle, shotLines]) => [shotTitle, ...shotLines, '']);
  return [
    `第 ${index + 1} 集：${episode.title}`,
    episode.scene ? `剧本来源：${episode.scene}` : '',
    '',
    ...lines,
  ].filter((line, lineIndex) => lineIndex < 3 || line !== '').join('\n').trim();
};
const hasExplicitEpisodeMarkers = (text: string) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.some((line) => /^\s*(?:#{1,6}\s*)?(?:第\s*[一二两三四五六七八九十百\d]+\s*[集章]|Episode\s*\d+|EP\s*\d+)(?:\s|$|[：:、.-])/i.test(line.trim()));
};
const episodeFromSingleScript = (text: string, label: string): ScriptEpisode => ({
  title: '第1集',
  scene: label,
  scriptLines: text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean),
  agentNotes: ['原文无明确分集标记，按单集剧本归档'],
  shots: [],
});
const projectSettingsText = (project: FilmProject) => {
  const draft = project.draft || {};
  return [
    `项目名称：${project.title}`,
    `导出时间：${new Date().toLocaleString('zh-CN')}`,
    `视频比例：${project.ratio}`,
    '',
    `世界观设定：\n${draft.worldview || '暂无'}`,
    `结构校验表：\n${draft.outlinePreflight || '暂无'}`,
    `逻辑规则：\n${draft.logicRules || '暂无'}`,
    `道具设定：\n${draft.propsSetting || '暂无'}`,
    `人物设定：\n${draft.characterSetting || '暂无'}`,
    `故事看点：\n${draft.storyHighlights?.length ? draft.storyHighlights.map((item, index) => `${index + 1}. ${item}`).join('\n') : '暂无'}`,
    `故事大纲：\n${draft.storyOutline || '暂无'}`,
  ].join('\n\n');
};
const projectScriptText = (project: FilmProject) => {
  const draft = project.draft || {};
  return [
    projectSettingsText(project),
    '',
    '分集剧本',
    '',
    ...(draft.episodes?.length ? draft.episodes.map(projectEpisodeToText) : ['暂无分集剧本']),
  ].join('\n\n');
};
const projectEpisodeScriptText = (project: FilmProject) => {
  const episodes = project.draft?.episodes || [];
  return episodes
    .map(projectEpisodeToText)
    .filter(Boolean)
    .join('\n\n');
};
const projectStyleText = (project: FilmProject) => [
  `项目名称：${project.title}`,
  `风格名称：${project.style}`,
  `视频比例：${project.ratio}`,
  '',
  formatStyleTableForPrompt(project.style, project.draft?.styleTable),
].join('\n\n');
const projectStoryboardText = (project: FilmProject) => [
  `项目名称：${project.title}`,
  '分镜表',
  '',
  project.draft?.storyboard?.finalShots?.length
    ? project.draft.storyboard.finalShots.map((shot, index) => [
      `镜头 ${index + 1}`,
      `景别：${shot.shotSize || '待填'}`,
      `初始帧：${shot.initFrame || '待填'}`,
      shot.keyFrame ? `关键帧：${shot.keyFrame}` : '',
      `结束空间：${shot.endSpatial || '待填'}`,
      `光影：${shot.lighting || '待填'}`,
      `运镜：${shot.camera || '待填'}`,
      `时长：${shot.duration || 0}s`,
      `表演：${shot.performance.action || '待填'}；${shot.performance.microExpression || '待填'}；${shot.performance.dialogue || '待填'}；${shot.performance.tone || '待填'}`,
    ].filter(Boolean).join('\n')).join('\n\n')
    : project.draft?.episodes?.length
      ? project.draft.episodes.map((episode, index) => `第 ${index + 1} 集：${episode.title}\n待生成正式分镜表`).join('\n\n')
      : '暂无分镜表',
].join('\n\n');
const projectAssetsText = (project: FilmProject) => [
  `项目名称：${project.title}`,
  '资产清单',
  '',
  ...(project.draft?.assetLibrary?.length ? project.draft.assetLibrary : buildAssetsFromStoryboard(project))
    .map((asset) => `${asset.category}｜${asset.name}｜${asset.categoryL2 || asset.categoryL1 || '-'}｜${asset.status}｜${asset.anchors}`),
].join('\n');
const projectVideosText = (project: FilmProject) => [
  `项目名称：${project.title}`,
  '已生成视频',
  '',
  ...(project.draft?.episodeVideoWorkspace?.episodes?.length
    ? project.draft.episodeVideoWorkspace.episodes.map((episode) => `第 ${String(episode.episodeNo).padStart(2, '0')} 集｜${episode.title}｜${episode.status}｜片段 ${episode.segments.length}｜已生成 ${episode.segments.filter((segment) => segment.status === '已生成').length}`)
    : (project.draft?.episodes || []).map((episode, index) => `第 ${String(index + 1).padStart(2, '0')} 集｜${episode.title}｜待导入提示词｜片段 0`)),
  '',
  '注：当前浏览器端没有可读取的视频二进制文件时，仅导出视频清单；后续接入生成文件后可一并打包实际视频文件。',
].join('\n');

const assetCategories: AssetCategory[] = ['角色', '场景', '道具', '素材'];
const demoAssetRows = [
  { type: '角色', name: '林澈', meta: '主角 · 面部/发型/服装已生成', ok: true },
  { type: '角色', name: '许岚', meta: '配角 · 缺参考音色', ok: false },
  { type: '场景', name: '雾港码头', meta: '前置场景 · 空间锚点已锁定', ok: true },
  { type: '道具', name: '裂纹银盒', meta: '关键道具 · 待生成', ok: false },
];
const assetId = (prefix: string, value: string) => `${prefix}-${hashText(value).slice(0, 8)}`;
const assetLibraryMatchKey = (value: unknown, category?: AssetCategory) => {
  let text = String(value ?? '')
    .toLowerCase()
    .replace(/[“”"'`《》【】\[\]]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/(?:角色|人物|场景|道具|资产图|资产)$/g, '');
  if (category === '场景') text = text.replace(/[·｜|/](?:日|夜|白天|夜晚|黄昏|傍晚|清晨|黎明|凌晨|午后)$/g, '');
  return text.replace(/[，,。.!！?？:：;；、_\-—]/g, '');
};
const assetLibraryNamesMatch = (asset: FilmAsset, category: AssetCategory, name: string, aliases: string[] = []) => {
  if (asset.category !== category) return false;
  const incomingKeys = [name, ...aliases].map((item) => assetLibraryMatchKey(item, category)).filter(Boolean);
  const existingKeys = [asset.name, ...(asset.aliases || [])].map((item) => assetLibraryMatchKey(item, category)).filter(Boolean);
  return incomingKeys.some((incoming) => existingKeys.some((existing) => (
    incoming === existing
    || (incoming.length >= 3 && existing.length >= 3 && (incoming.includes(existing) || existing.includes(incoming)))
  )));
};
const stylePrefixForAsset = (styleTable?: StyleTable) => [
  styleTable?.quality?.tendency,
  styleTable?.color?.tone,
  styleTable?.lighting?.tendency,
  styleTable?.artDirection?.tendency,
  styleTable?.vfx?.tendency,
].filter(Boolean).join('，') || '电影级清晰质感，统一导演风格，光影和色彩保持项目一致';
const characterFacePrompt = (name: string, anchors: string, role: FilmAsset['characterRoleType']) => (
  `角色面部资产图，${name}，${role || '配角'}。同一张图内包含两个视图：正面脸部特写和45°侧面脸部特写。只展示五官和脸型轮廓，不要生成发型和头皮。详细描绘${anchors || '脸型、额头轮廓、眉骨、眼睛形状、眼距、鼻梁、鼻尖、嘴唇厚度、下颌线、颧骨、下巴、面部比例、皮肤质感'}。背景为中性纯色，均匀柔光，清晰、正交、可作为角色一致性参考。`
);
const characterHairPrompt = (name: string, anchors: string) => (
  `角色发型资产图，${name}。同一张图内包含发型正面、侧面、背面三视图。只展示头发结构，不强调五官，不展示服装。结合角色锚点：${anchors || '自然生活化轮廓'}。详细描绘发量、发际线可见程度、刘海或分缝、头顶蓬松度、两侧轮廓、后脑勺轮廓、长度、层次、发尾走向、发色、发丝质感、整洁程度。背景为中性纯色，均匀柔光，清晰、正交。`
);
const characterCostumePrompt = (name: string, anchors: string, role: FilmAsset['characterRoleType']) => (
  `角色服装资产图，${name}，${role || '配角'}。同一张图内展示衣服正面、衣服侧面、衣服背面，以及鞋子正面、鞋子侧面、鞋子背面。结合角色身份和锚点：${anchors || '可复用的服装识别点'}。详细描绘上装、下装、外套、内搭、腰部结构、袖口、领口、口袋、扣件、拉链、纹理、材质、磨损痕迹、颜色组合、配饰位置。鞋子需描绘鞋型、鞋面材质、鞋带或扣具、鞋底厚度、鞋头形状、侧面线条和背面结构。背景为中性纯色，均匀柔光，正交展示。`
);
const sceneAssetPrompt = (name: string, anchors: string, layout?: string) => (
  `场景资产图，${name}。详细描绘${layout || '场景地点、时间、天气、空间结构'}，前景/中景/远景层次，地面材质，墙面或天际线，主要物件位置，道路或通道方向，光源方向，阴影形态，色彩气氛，材质纹理，旧化痕迹，损坏痕迹，生活痕迹，可复用空间锚点：${anchors || '稳定空间关系和关键视觉锚点'}。画面清晰，空间关系稳定，适合作为后续分镜和视频生成的场景参考图。`
);
const propAssetPrompt = (name: string) => (
  `道具资产图，${name}，单个道具居中展示。详细描绘道具整体轮廓、尺寸感、正面结构、侧面结构、背面结构、材质、颜色、纹理、边缘磨损、使用痕迹、污渍、刻痕、连接件、开合结构、可活动部件。若道具具有剧情功能，将功能线索转化为可见外观细节。背景为中性纯色，均匀柔光，清晰展示。`
);
const buildAssetsFromStoryboard = (project: FilmProject): FilmAsset[] => {
  const storyboard = project.draft?.storyboard;
  const stylePrefix = stylePrefixForAsset(project.draft?.styleTable);
  const characters = storyboard?.characters?.length ? storyboard.characters : [
    { id: 'demo-char-lin', name: '林澈', appearance: '二十多岁，警觉克制', anchors: '窄长脸、冷静眼神、深灰外套与磨损皮鞋', expert: '人物形象专家' as const },
    { id: 'demo-char-xu', name: '许岚', appearance: '三十岁左右，港口档案员', anchors: '圆脸、短发、卡其风衣、蓝灰围巾', expert: '人物形象专家' as const },
  ];
  const scenes = storyboard?.scenes?.length ? storyboard.scenes : [
    { id: 'demo-scene-harbor', name: '雾港码头', intExt: '外景' as const, time: '夜晚', layout: '潮湿码头、灯塔、雾气和旧仓库形成纵深', anchors: '灯塔侧逆光、湿漉漉木栈道、远处货船剪影', expert: '场景布置专家' as const },
  ];
  const props = Array.from(new Set((storyboard?.contents || []).flatMap((shot) => shot.assetNeeds || [])))
    .filter((item) => !characters.some((char) => item.includes(char.name)) && !scenes.some((scene) => item.includes(scene.name)))
    .slice(0, 8);
  const characterAssets: FilmAsset[] = characters.map((character, index) => {
    const role = index === 0 ? '主角' : '配角';
    const anchors = character.anchors || character.appearance || '';
    return {
      id: character.linkedAssetId || assetId('asset-char', character.id || character.name),
      projectId: project.localId,
      category: '角色',
      cardType: '角色卡',
      name: character.name || `未命名角色${index + 1}`,
      categoryL1: '人物',
      categoryL2: role,
      episodeRefs: ['第1集'],
      status: '待补充',
      images: [],
      anchors,
      promptDraft: `${stylePrefix}。${characterFacePrompt(character.name, anchors, role)}`,
      promptSet: {
        faceCloseupPrompt: `${stylePrefix}。${characterFacePrompt(character.name, anchors, role)}`,
        hairstylePrompt: `${stylePrefix}。${characterHairPrompt(character.name, anchors)}`,
        costumePrompt: `${stylePrefix}。${characterCostumePrompt(character.name, anchors, role)}`,
        generatedBy: '资产生成智能体',
        updatedAt: new Date().toISOString(),
      },
      mjPrompt: {
        chinese: `${stylePrefix}。${characterFacePrompt(character.name, anchors, role)}`,
        english: '',
        parameters: defaultAssetPromptParameters('角色'),
        includeParameters: false,
        includeNegative: false,
      },
      characterRoleType: role,
      linkedRef: character.id,
      groupId: 'group-main',
      expert: '人物形象专家',
    };
  });
  const sceneAssets: FilmAsset[] = scenes.map((scene, index) => ({
    id: scene.linkedAssetId || assetId('asset-scene', scene.id || scene.name),
    projectId: project.localId,
    category: '场景',
    cardType: '场景卡',
    name: scene.name || `未命名场景${index + 1}`,
    categoryL1: '空间',
    categoryL2: scene.intExt,
    episodeRefs: ['第1集'],
    status: '待补充',
    images: [],
    anchors: scene.anchors || scene.layout || '',
    promptDraft: `${stylePrefix}。${sceneAssetPrompt(scene.name, scene.anchors, scene.layout)}`,
    promptSet: { scenePrompt: `${stylePrefix}。${sceneAssetPrompt(scene.name, scene.anchors, scene.layout)}`, generatedBy: '资产生成智能体', updatedAt: new Date().toISOString() },
    mjPrompt: {
      chinese: `${stylePrefix}。${sceneAssetPrompt(scene.name, scene.anchors, scene.layout)}`,
      english: '',
      parameters: defaultAssetPromptParameters('场景'),
      includeParameters: false,
      includeNegative: false,
    },
    linkedRef: scene.id,
    prerequisiteAssetIds: index > 0 ? [sceneAssetsDependencyId(scenes[index - 1])] : [],
    groupId: 'group-main',
    expert: '场景布置专家',
  }));
  const propAssets: FilmAsset[] = (props.length ? props : ['裂纹银盒']).map((name) => ({
    id: assetId('asset-prop', name),
    projectId: project.localId,
    category: '道具',
    cardType: '道具卡',
    name,
    categoryL1: '关键道具',
    status: '待补充',
    images: [],
    anchors: `${name}的外形、材质、使用痕迹和剧情功能线索`,
    promptDraft: `${stylePrefix}。${propAssetPrompt(name)}`,
    promptSet: { propPrompt: `${stylePrefix}。${propAssetPrompt(name)}`, generatedBy: '资产生成智能体', updatedAt: new Date().toISOString() },
    groupId: 'group-main',
    expert: '道具专家',
  }));
  return [...characterAssets, ...sceneAssets, ...propAssets, {
    id: 'asset-material-board',
    projectId: project.localId,
    category: '素材',
    cardType: '素材卡',
    name: '参考素材收纳',
    categoryL1: '素材',
    status: '待补充',
    images: [],
    anchors: '图片、视频、音频参考素材统一沉淀',
    promptDraft: '用于收纳画布产出的自由素材。',
    expert: '-',
  }];
};
const sceneAssetsDependencyId = (scene: SceneSetup) => scene.linkedAssetId || assetId('asset-scene', scene.id || scene.name);
const buildDefaultCanvas = (assets: FilmAsset[]): AssetCanvasState => ({
  nodes: assets.slice(0, 6).map((asset, index) => ({
    id: `node-${asset.id}`,
    type: asset.category,
    title: asset.name,
    assetId: asset.id,
    x: 120 + (index % 3) * 250,
    y: 115 + Math.floor(index / 3) * 150,
    groupId: asset.groupId,
    prompt: asset.promptDraft,
  })),
  edges: assets.slice(0, 5).map((asset, index) => ({ id: `edge-${index}`, from: `node-${asset.id}`, to: `node-${assets[index + 1]?.id}` })).filter((edge) => edge.to !== 'node-undefined'),
  groups: [
    { id: 'group-main', name: '模块3 自动资产组', color: '#eef7f5', layout: '自由', x: 88, y: 70, width: 820, height: 330 },
    ...(assets.some((asset) => asset.groupId === 'group-storyboard-v3')
      ? [{ id: 'group-storyboard-v3', name: 'V3 网页智能体资产组', color: '#e8f6f1', layout: '自由' as const, x: 118, y: 96, width: 920, height: 380 }]
      : []),
  ],
});
const buildDefaultCanvasLists = (assets: FilmAsset[]): AssetCanvasListItem[] => {
  const updatedAt = new Date().toISOString();
  return [
    {
      id: 'canvas-roles',
      title: '角色画布',
      kind: '角色画布',
      category: '角色',
      assetIds: assets.filter((asset) => asset.category === '角色').map((asset) => asset.id),
      nodeIds: [],
      updatedAt,
    },
    {
      id: 'canvas-episode-1-scene-props',
      title: '第1集 · 场景道具画布',
      kind: '分集场景道具画布',
      episode: '第1集',
      assetIds: assets.filter((asset) => asset.category === '场景' || asset.category === '道具').map((asset) => asset.id),
      nodeIds: [],
      updatedAt,
    },
    {
      id: 'canvas-free',
      title: '自由画布',
      kind: '自由画布',
      assetIds: assets.filter((asset) => asset.category === '素材').map((asset) => asset.id),
      nodeIds: [],
      updatedAt,
    },
  ];
};

const storyboardExperts: Record<StoryboardTableKey, string> = {
  T1: '分镜拆分专家',
  T2: '人物形象专家',
  T3: '场景布置专家',
  T4: '分镜依据专家',
  T5: '分镜切分专家',
  T6: '视觉设计专家 + 表演设计专家',
};
const storyboardTableNames: Record<StoryboardTableKey, string> = {
  T1: '原始分镜表',
  T2: '简单人物形象表',
  T3: '简单场景布置表',
  T4: '分镜依据表',
  T5: '分镜内容表',
  T6: '最终分镜表',
};
const storyboardTableColumns: Record<StoryboardTableKey, [string, string][]> = {
  T1: [['index', '序号'], ['sceneRef', '剧本场景'], ['sourceType', '类型'], ['content', '原始段落'], ['character', '角色'], ['dialogue', '台词'], ['visualCore', '画面核心'], ['segmentationReason', '拆分理由'], ['rhythmHint', '节奏倾向']],
  T2: [['name', '角色名'], ['appearance', '简单外形'], ['anchors', '一致性锚点'], ['note', '备注'], ['linkedAssetId', '资产ID']],
  T3: [['name', '场景名'], ['intExt', '内外景'], ['time', '时间'], ['layout', '空间布置'], ['anchors', '一致性锚点'], ['linkedAssetId', '资产ID']],
  T4: [['task_aesthetic', '任务/美学'], ['task_main', '主任务'], ['character_core', '人物内核'], ['character_goal_emotion', '目的/情绪'], ['space_consistency', '空间一致性'], ['blocking_consistency', '站位一致性'], ['plot_node', '剧情节点'], ['core_information', '核心信息'], ['elements', '视听元素'], ['narrative_viewpoint', '叙事视点'], ['shot_interest', '镜头趣味']],
  T5: [['index', '镜头序号'], ['rawShotId', '源分镜'], ['shotKind', '镜头类型'], ['content', '镜头内容'], ['splitReason', '切分理由'], ['assetNeeds', '资产需求']],
  T6: [['shotContentId', '镜头内容'], ['shotSize', '景别'], ['initFrame', '初始画面'], ['keyFrame', '关键帧'], ['endSpatial', '结束空间'], ['lighting', '光影'], ['camera', '运镜'], ['duration', '时长'], ['performance.action', '动作'], ['performance.microExpression', '微表情'], ['performance.dialogue', '台词'], ['performance.tone', '语气']],
};
const emptyStoryboardDraft = (): StoryboardDraft => ({
  step: 0,
  activeTable: 'T6',
  rawShots: [],
  characters: [],
  scenes: [],
  bases: [],
  contents: [],
  finalShots: [],
});
const storyboardBackupKeys = (project: FilmProject, scope = 'project') => [
  `${SHULU_STORYBOARD_BACKUP_PREFIX}:${scope}:${project.localId}`,
  project.code ? `${SHULU_STORYBOARD_BACKUP_PREFIX}:${scope}:code:${project.code}` : '',
  ...(scope === 'project' ? [
    `${SHULU_STORYBOARD_BACKUP_PREFIX}:${project.localId}`,
    project.code ? `${SHULU_STORYBOARD_BACKUP_PREFIX}:code:${project.code}` : '',
  ] : []),
].filter(Boolean);
const storyboardRunKeys = (project: FilmProject) => [
  `${SHULU_STORYBOARD_RUN_PREFIX}:${project.localId}`,
  project.code ? `${SHULU_STORYBOARD_RUN_PREFIX}:code:${project.code}` : '',
].filter(Boolean);
const storyboardV3SegmentRows = (storyboard?: StoryboardDraft) => {
  const segment = storyboard?.v3Agents?.segment;
  if (Array.isArray(segment?.storyboard_content_table)) return segment.storyboard_content_table;
  if (Array.isArray(segment?.segments)) return segment.segments;
  return [];
};
const storyboardV3PromptRows = (storyboard?: StoryboardDraft) => {
  const dynamicByDuration = storyboard?.v3Agents?.dynamicByDuration || {};
  const durationRows = Object.values(dynamicByDuration).flatMap((agent: any) => (
    Array.isArray(agent?.prompt_segments) ? agent.prompt_segments : []
  ));
  const dynamic = storyboard?.v3Agents?.dynamic;
  const fallbackRows = Array.isArray(dynamic?.prompt_segments) ? dynamic.prompt_segments : [];
  return durationRows.length ? durationRows : fallbackRows;
};
const storyboardV3AssetRows = (storyboard?: StoryboardDraft) => {
  const assetByDuration = storyboard?.v3Agents?.assetByDuration || {};
  const durationRows = Object.values(assetByDuration).flatMap((agent: any) => (
    Array.isArray(agent?.table_rows) ? agent.table_rows : []
  ));
  const asset = storyboard?.v3Agents?.asset;
  const fallbackRows = Array.isArray(asset?.table_rows) ? asset.table_rows : [];
  return durationRows.length ? durationRows : fallbackRows;
};
const storyboardTotalRowCount = (storyboard?: StoryboardDraft): number => {
  if (!storyboard) return 0;
  return storyboard.rawShots.length
    + storyboard.characters.length
    + storyboard.scenes.length
    + storyboard.bases.length
    + storyboard.contents.length
    + storyboard.finalShots.length
    + storyboardV3SegmentRows(storyboard).length
    + storyboardV3PromptRows(storyboard).length
    + storyboardV3AssetRows(storyboard).length
    + storyboardTotalRowCount(storyboard.v3);
};
const storyboardHasRows = (storyboard?: StoryboardDraft) => storyboardTotalRowCount(storyboard) > 0;
const readStoryboardBackup = (project: FilmProject, scope = 'project'): StoryboardDraft | null => {
  try {
    for (const key of storyboardBackupKeys(project, scope)) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoryboardDraft;
      if (storyboardHasRows(parsed)) return normalizeStoryboardDraft(parsed);
    }
  } catch {
    return null;
  }
  return null;
};
const writeStoryboardBackup = (project: FilmProject, storyboard: StoryboardDraft, scope = 'project') => {
  if (!storyboardHasRows(storyboard)) return;
  try {
    storyboardBackupKeys(project, scope).forEach((key) => localStorage.setItem(key, JSON.stringify(storyboard)));
  } catch {
    // localStorage may be unavailable or full; project draft saving still proceeds.
  }
};
const readStoryboardRunBackup = (project: FilmProject): StoryboardGenerationProgress | null => {
  try {
    for (const key of storyboardRunKeys(project)) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoryboardGenerationProgress;
      if (typeof parsed?.message === 'string' && Number.isFinite(parsed.targetStep)) return parsed;
    }
  } catch {
    return null;
  }
  return null;
};
const writeStoryboardRunBackup = (project: FilmProject, progress: StoryboardGenerationProgress | null) => {
  try {
    storyboardRunKeys(project).forEach((key) => {
      if (progress) localStorage.setItem(key, JSON.stringify(progress));
      else localStorage.removeItem(key);
    });
  } catch {
    // Progress backup is best effort only.
  }
};
const parseFilmJobResult = <T,>(job: FilmJob): T => {
  if (job.result && typeof job.result === 'object') return job.result as T;
  if (typeof job.result === 'string' && job.result.trim()) return JSON.parse(job.result) as T;
  return {} as T;
};
const friendlyFilmJobError = (value: unknown, fallback = '任务生成失败') => {
  const message = String(value || '').trim();
  if (/402|insufficient\s+balance/i.test(message)) return '模型 API 余额不足，请充值后重新生成';
  return message || fallback;
};
const pollFilmJob = async <T,>(
  initialJob: FilmJob,
  onUpdate: (job: FilmJob) => void,
  signal?: AbortSignal,
): Promise<T> => {
  let job = initialJob;
  onUpdate(job);
  while (job.status === 'queued' || job.status === 'running') {
    if (signal?.aborted) {
      const error = new Error('已停止生成');
      error.name = 'AbortError';
      throw error;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1200));
    const response = await api.get<{ job: FilmJob }>(`/jobs/${job.id}`);
    job = response.job;
    onUpdate(job);
  }
  if (job.status === 'succeeded') return parseFilmJobResult<T>(job);
  throw new Error(friendlyFilmJobError(job.error || job.message));
};
const STORYBOARD_META_LINE_RE = /^(镜头|分镜)\s*[\d一二三四五六七八九十百]+|^(景别|机位|运镜|画面|时长|光影|构图|提示词)\s*[:：]?|^(远景|全景|中景|近景|特写|大特写|俯拍|仰拍|航拍|固定镜头|推镜头|拉镜头|摇镜头|移镜头)$/;
const EPISODE_HEADING_LINE_RE = /^(第\s*[\d一二三四五六七八九十百]+\s*集|[一二三四五六七八九十百]+集)(\s*[:：].*)?$/;
const SCRIPT_SOURCE_LINE_RE = /^(剧本来源|来源|集数|集标题|标题)\s*[:：].*$/;
const STRUCTURE_ONLY_LINE_RE = /^(正文|剧本正文|分集剧本|本集剧本|第\s*[\d一二三四五六七八九十百]+\s*集\s*剧本)\s*[:：]?$/;
const SOURCE_NOTE_LINE_RE = /^(剧本智能体原格式|按剧本智能体原格式展示|剧本内容已编辑|剧本已下载为 TXT 文件)$/;
const PROJECT_TITLE_LINE_RE = /^《[^》]{1,80}》\s*(?:第\s*[\d一二三四五六七八九十百]+\s*集|[一二三四五六七八九十百]+集)?\s*$/;
const SCENE_CARD_LINE_RE = /(?:^|[\s、，,])(?:\d+[-－]\d+\s*)?(?:场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]/i;
const CAST_LIST_LABEL_RE = /^(?:出场人物|人物|角色|主要人物|本场人物|人物表)\s*[:：]/;
const ACTION_VERB_RE = /走|跑|冲|看|望|抬|低|转|站|坐|停|撞|递|拿|放|说|问|喊|答|笑|哭|皱眉|沉默|出现|消失|响起|切至|淡入|淡出/;
const isStoryboardMetaLine = (line = '') => STORYBOARD_META_LINE_RE.test(line.trim());
const isNonScriptSourceLine = (line = '') => {
  const clean = line.trim();
  return !clean
    || isStoryboardMetaLine(clean)
    || SOURCE_NOTE_LINE_RE.test(clean)
    || PROJECT_TITLE_LINE_RE.test(clean)
    || EPISODE_HEADING_LINE_RE.test(clean)
    || SCRIPT_SOURCE_LINE_RE.test(clean)
    || STRUCTURE_ONLY_LINE_RE.test(clean);
};
const isCastListLine = (line = '') => {
  const clean = line.trim();
  if (!clean) return false;
  if (CAST_LIST_LABEL_RE.test(clean)) return true;
  const punctuationCount = (clean.match(/[、，,]/g) || []).length;
  return punctuationCount >= 2 && clean.length <= 80 && !ACTION_VERB_RE.test(clean) && !/[。！？!?；;]/.test(clean);
};
const sceneRefFromSceneCardLine = (line = '') => {
  const clean = line.trim();
  const match = clean.match(/(?:^|[\s、，,])(?:\d+[-－]\d+\s*)?(?:场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]\s*([^。！？!?；;\n]{2,60})/i);
  if (!match) return '';
  const value = match[1]
    .replace(/[\s、，,]*(?:日|夜|晨|晚)[\s、，,]*(?:内|外|内景|外景)?\s*$/i, '')
    .replace(/[\s、，,]*(?:内|外|内景|外景)\s*$/i, '')
    .trim();
  return value || match[1].trim();
};
const cleanScriptBodyText = (text = '') => text
  .trim()
  .replace(/^△\s*/, '')
  .replace(/^【\s*(?:特写|近景|远景|中景|全景|闪出|记忆闪回|字幕|特效)\s*】\s*/, (match) => (match.includes('字幕') || match.includes('闪出') || match.includes('记忆闪回') ? '' : match.replace(/\s+/g, '')))
  .trim();
const cleanT1ScriptLine = (line = ''): { text: string; sceneRef?: string } | null => {
  const clean = line.trim();
  if (!clean || isNonScriptSourceLine(clean)) return null;
  if (SCENE_CARD_LINE_RE.test(clean)) {
    const sceneRef = sceneRefFromSceneCardLine(clean);
    return sceneRef ? { text: '', sceneRef } : null;
  }
  if (isCastListLine(clean)) return null;
  const text = stripNonScriptSourceLines(clean).trim();
  const body = cleanScriptBodyText(text);
  return body ? { text: body } : null;
};
const isInvalidRawShot = (shot: Partial<RawShot>) => {
  const content = (shot.content || '').trim();
  const dialogue = (shot.dialogue || '').trim();
  const visualCore = (shot.visualCore || '').trim();
  const combined = [content, dialogue, visualCore].filter(Boolean).join('\n');
  if (!combined) return true;
  if (SOURCE_NOTE_LINE_RE.test(combined)) return true;
  if (!/[\u4e00-\u9fa5]{2,}/.test(combined)) return true;
  if (/^[\s\dA-Za-z_\-－?？:：/\\.,，。！!；;（）()]+$/.test(combined)) return true;
  if (PROJECT_TITLE_LINE_RE.test(combined)) return true;
  if (isNonScriptSourceLine(combined) || isCastListLine(content) || isCastListLine(visualCore)) return true;
  if (SCENE_CARD_LINE_RE.test(content) || SCENE_CARD_LINE_RE.test(visualCore)) return true;
  return false;
};
const stripNonScriptSourceLines = (text = '') => text
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !isNonScriptSourceLine(line) && !isCastListLine(line) && !SCENE_CARD_LINE_RE.test(line))
  .join('\n')
  .trim();
const sourceLinesFromEpisodes = (items: ScriptEpisode[]) => items.flatMap((episode, episodeIndex) => {
  let scene = episode.scene || `第 ${episodeIndex + 1} 集`;
  const scriptLines = episode.scriptLines?.length
    ? episode.scriptLines
    : episode.shots.flatMap(([, lines]) => lines);
  const result: Array<{ scene: string; text: string }> = [];
  scriptLines.forEach((line) => {
    const cleaned = cleanT1ScriptLine(line);
    if (!cleaned) return;
    if (cleaned.sceneRef) scene = cleaned.sceneRef;
    if (cleaned.text) result.push({ scene, text: cleaned.text });
  });
  return result;
});
const uniqueChineseNames = (text: string) => {
  const candidates = text.match(/[\u4e00-\u9fa5]{2,4}(?=[:：]|说|问|喊|低声|看向|走向|站在)/g) || [];
  return Array.from(new Set(candidates)).filter((name) => !/第[一二三四五六七八九十\d]+集|内景|外景/.test(name)).slice(0, 8);
};
const NON_DIALOGUE_PREFIX_RE = /^(剧本来源|场景|地点|时间|内景|外景|内外景|INT\.?|EXT\.?|镜头|分镜|画面|动作|转场|景别|机位|运镜|光影|构图|提示词|道具|人物设定|世界观|故事大纲|备注)$/i;
const SCENE_DESCRIPTION_RE = /街|商业街|天台|楼顶|屋顶|室内|房间|办公室|走廊|大厅|广场|码头|车站|地铁|机场|学校|医院|餐厅|仓库|实验室|光柱|飞行器|停车场|空地|镜头|画面|出现|走出|看见|切至|转场/;
const NON_CHARACTER_SPEAKER_RE = /^(旁白|画外音|字幕|音效|环境声|内心|镜头|画面|动作|场景|地点|时间|备注|转场)$/;
const ACTION_AS_DIALOGUE_RE = /镜头|画面|出现|走出|走向|看见|看向|抬手|低头|转身|站起|坐下|停住|冲进|离开|递给|拿起|放下|光|街|门|窗|人群|飞行器|车辆|爆炸|闪回|切至|淡入|淡出/;
const SPEECH_SIGNAL_RE = /[？?！!…]|^(我|你|他|她|我们|你们|他们|别|不|是|这|那|快|等|为什么|怎么|谁|什么|好|嗯|啊|喂|听着|告诉|看|走|回来|停|不要|可以|必须|真的|不是)/;
const QUOTED_DIALOGUE_RE = /^[“"']([^”"']{1,80})[”"']\s*(.*)$/;
const FIRST_DIALOGUE_SENTENCE_RE = /^(.{1,80}?[。！？!?…])\s*(.*)$/;
const splitDialoguePayload = (payload: string) => {
  const clean = payload.trim();
  const quoted = clean.match(QUOTED_DIALOGUE_RE);
  if (quoted) return { dialogue: quoted[1].trim(), remainder: quoted[2].trim() };
  if (clean.length <= 140) return { dialogue: clean, remainder: '' };
  const firstSentence = clean.match(FIRST_DIALOGUE_SENTENCE_RE);
  if (firstSentence) return { dialogue: firstSentence[1].trim(), remainder: firstSentence[2].trim() };
  return { dialogue: clean.slice(0, 80).trim(), remainder: clean.slice(80).trim() };
};
const parseDialogueLine = (text: string) => {
  const clean = text.trim();
  if (clean.includes('\n')) return null;
  const match = clean.match(/^([\u4e00-\u9fa5A-Za-z0-9_·]{1,8})(\s*[（(][^）)]{1,12}[）)])?\s*[:：]\s*(.+)$/);
  if (!match) return null;
  const speaker = match[1].trim();
  const { dialogue, remainder } = splitDialoguePayload(`${match[2] ? match[2].trim() : ''}${match[3] || ''}`);
  if (!speaker || !dialogue || NON_DIALOGUE_PREFIX_RE.test(speaker) || NON_CHARACTER_SPEAKER_RE.test(speaker)) return null;
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_·]{1,8}$/.test(speaker)) return null;
  if (!/[“”"']/.test(clean) && ACTION_AS_DIALOGUE_RE.test(dialogue) && !SPEECH_SIGNAL_RE.test(dialogue)) return null;
  if (!/[“”"']/.test(clean) && SCENE_DESCRIPTION_RE.test(dialogue) && dialogue.length > 18) return null;
  if (!/[“”"']/.test(clean) && dialogue.length > 70) return null;
  return { speaker, dialogue, remainder };
};
const normalizeRawShotDialogue = (shot: RawShot): RawShot => {
  const character = (shot.character || '').trim();
  const dialogue = (shot.dialogue || '').trim();
  const content = stripNonScriptSourceLines(shot.content || '');
  if (!dialogue) {
    const contentDialogue = parseDialogueLine(content);
    if (!contentDialogue) return { ...shot, content, dialogue: '', character, sourceType: shot.sourceType === '对白' ? '动作' : shot.sourceType };
    return {
      ...shot,
      sourceType: '对白',
      content: contentDialogue.remainder,
      character: contentDialogue.speaker,
      dialogue: contentDialogue.dialogue,
    };
  }
  const cleanedDialogue = splitDialoguePayload(dialogue);
  const shouldMoveToContent = !character
    || NON_DIALOGUE_PREFIX_RE.test(character)
    || NON_CHARACTER_SPEAKER_RE.test(character)
    || (ACTION_AS_DIALOGUE_RE.test(cleanedDialogue.dialogue) && !SPEECH_SIGNAL_RE.test(cleanedDialogue.dialogue) && !/[“”"']/.test(dialogue))
    || (SCENE_DESCRIPTION_RE.test(cleanedDialogue.dialogue) && cleanedDialogue.dialogue.length > 18 && !/[“”"']/.test(dialogue))
    || (cleanedDialogue.dialogue.length > 70 && !/[“”"']/.test(dialogue));
  if (!shouldMoveToContent) return { ...shot, content: [content, cleanedDialogue.remainder].filter(Boolean).join('\n'), character, dialogue: cleanedDialogue.dialogue };
  const prefix = character && NON_DIALOGUE_PREFIX_RE.test(character) ? `${character}：` : '';
  return {
    ...shot,
    sourceType: shot.sourceType === '对白' ? '动作' : shot.sourceType,
    content: [content, `${prefix}${dialogue}`].filter(Boolean).join('\n'),
    character: '',
    dialogue: '',
  };
};
const buildRhythmHint = (sourceType: RawShot['sourceType'], text = '', styleTable?: StyleTable) => {
  const styleRhythm = styleTable?.rhythm?.speed || styleTable?.rhythm?.beat || '按剧情信息密度控制';
  const clean = text.trim();
  const urgent = /突然|立刻|冲|跑|爆|强光|刺眼|坠落|追|枪|撞|尖叫|切至|闪/.test(clean);
  const quiet = /沉默|停住|凝视|看着|低声|犹豫|缓慢|安静|呼吸|空荡|夜/.test(clean);
  const infoDense = clean.length > 55;
  if (sourceType === '对白') {
    return [
      `节奏：${urgent ? '短促追问' : quiet ? '低速留白' : '中速对话'}`,
      `停顿：台词前后各留 ${quiet ? '1.0-1.5 秒' : '0.4-0.8 秒'} 反应`,
      `镜头：以近景/反应镜承接，时长 ${infoDense ? '4-6 秒' : '2-4 秒'}`,
      `剪辑：${urgent ? '可硬切到对方反应' : '保持情绪连续，不抢台词'}`,
      `风格：${styleRhythm}`,
    ].join('；');
  }
  if (sourceType === '转场') {
    return [
      '节奏：过渡镜短促明确',
      '停顿：不额外延长',
      `镜头：${urgent ? '0.8-1.5 秒快速转场' : '1-2 秒承上启下'}`,
      '剪辑：硬切/淡入淡出按上下文选择，避免新增剧情信息',
      `风格：${styleRhythm}`,
    ].join('；');
  }
  return [
    `节奏：${urgent ? '快速推进' : quiet ? '慢速观察' : infoDense ? '中速展开' : '常速行动'}`,
    `停顿：${urgent ? '动作结束即切' : quiet ? '动作后留 0.8-1.2 秒余韵' : '关键动作点留 0.3-0.6 秒'}`,
    `镜头：${urgent ? '1.5-3 秒' : quiet ? '3-5 秒' : infoDense ? '4-6 秒' : '2-4 秒'}`,
    `剪辑：${urgent ? '硬切增强冲击' : quiet ? '延迟切换保留情绪' : '按动作完成点切'}`,
    `风格：${styleRhythm}`,
  ].join('；');
};
const normalizeRawShotRhythm = (shot: RawShot, styleTable?: StyleTable): RawShot => {
  const text = [shot.content, shot.dialogue].filter(Boolean).join(' ');
  const current = (shot.rhythmHint || '').trim();
  const tooGeneric = !current || /按上下文|按动作复杂度|保留反应停顿|短促过渡|手动新增/.test(current) || current.length < 18;
  return tooGeneric ? { ...shot, rhythmHint: buildRhythmHint(shot.sourceType, text, styleTable) } : shot;
};
const normalizeRawShotSegmentFields = (shot: RawShot, previousShot?: RawShot): RawShot => {
  const text = [shot.content, shot.dialogue].filter(Boolean).join(' ');
  const currentCore = shot.visualCore || '';
  const visualCore = shot.sourceType === '对白' && (!currentCore || isAbstractDialogueCore(currentCore))
    ? dialogueVisualCoreFromShot(shot.character, shot.dialogue, shot.content, previousShot?.content || previousShot?.visualCore || '')
    : currentCore || visualCoreFromText(text);
  return {
    ...shot,
    visualUnit: shot.visualUnit || shot.content || (shot.dialogue ? `${shot.character || '角色'}说出台词` : ''),
    visualCore,
    segmentationReason: shot.sourceType === '对白' && (!shot.segmentationReason || isOutdatedDialogueReason(shot.segmentationReason))
      ? 'agent拆镜：对白信息独立记录；单人对白可切角色镜头，群体对话先看同框站位再决定是否切单独镜头。'
      : shot.segmentationReason || (
        shot.sourceType === '转场'
          ? 'agent拆镜：转场/信息切换独立成镜。'
          : 'agent拆镜：按唯一画面核心拆分，主体动作或信息重点独立。'
      ),
  };
};
const visualCoreFromText = (text = '') => {
  const clean = text.trim();
  if (!clean) return '待补画面核心';
  if (/转场|切至|淡入|淡出|字幕/.test(clean)) return '转场信息切换';
  if (/强光|白光|光柱|反光|刺眼/.test(clean)) return '异常光源改变现场可见状态';
  if (/飞行器|机群|天空|低空/.test(clean)) return '空中目标进入角色视线';
  if (/抬手|低头|转身|站起|坐下|停住|走向|冲进|离开|递给|拿起|放下/.test(clean)) return clean.replace(/[。！？!?；;].*$/, '').slice(0, 36);
  if (/看见|看向|凝视|回头|望向/.test(clean)) return '角色视线落点改变';
  if (/沉默|犹豫|停顿|呼吸/.test(clean)) return '角色反应形成情绪节点';
  return clean.replace(/[。！？!?；;].*$/, '').slice(0, 36);
};
const dialogueVisualCoreFromShot = (character = '', dialogue = '', content = '', previousVisual = '') => {
  const speaker = character.trim() || '角色';
  const cleanDialogue = dialogue.trim();
  const cleanContent = content.trim();
  const previous = previousVisual.trim();
  const isVoiceOnly = /OS|VO|旁白|画外|内心/.test(`${speaker} ${cleanDialogue}`);
  if (cleanContent) return visualCoreFromText(cleanContent);
  const emotion = cleanDialogue.match(/冷漠|不屑|得意|沉重|不可置信|低声|怒|喊|哭|笑/)?.[0] || '';
  if (isVoiceOnly) return previous ? visualCoreFromText(previous) : `${speaker}画外声不改变当前可见画面`;
  const groupContext = /两人|三人|众人|大家|人群|围着|同桌|对坐|站在|跪地|旁边|身边|面前|看着|看向|搂着|和|与|、/.test(previous);
  const selfTalk = /自言自语|吐槽|OS|内心/.test(cleanDialogue);
  if (groupContext && !selfTalk) return emotion ? `${speaker}在同框站位中${emotion}开口` : `${speaker}在同框站位中开口`;
  if (selfTalk) return emotion ? `${speaker}${emotion}自语近景` : `${speaker}自语近景`;
  return emotion ? `${speaker}${emotion}开口近景` : `${speaker}开口近景`;
};
const isAbstractDialogueCore = (text = '') => /台词信息|反应入口|信息重点|画外声覆盖当前可见画面|画外声不改变当前可见画面|对方表情反应承接|表情和语气成为画面重点|表情成为画面重点/.test(text);
const isOutdatedDialogueReason = (text = '') => /台词信息成为独立信息重点|反应入口成镜|只保留同一句台词|人物反应拆出/.test(text);
const isVoiceOnlyDialogue = (shot: Pick<RawShot, 'character' | 'dialogue'>) => /OS|VO|旁白|画外|内心/.test(`${shot.character || ''} ${shot.dialogue || ''}`);
const isSelfTalkDialogue = (shot: Pick<RawShot, 'character' | 'dialogue'>) => /自言自语|自语|吐槽|OS|内心/.test(`${shot.character || ''} ${shot.dialogue || ''}`);
const isGroupActionContext = (text = '') => /两人|三人|众人|大家|人群|围着|同桌|对坐|站在|跪地|旁边|身边|面前|看着|看向|搂着|同行|相对|一起|和|与|、/.test(text);
const hasStandaloneDialogueTrigger = (dialogue = '') => /冷漠|不屑|得意|沉重|坚定|急切|不可置信|低声|怒|喊|哭|笑|质问|追问|打断|沉默|停顿|[？！!?]/.test(dialogue);
const hasActionContinuity = (shot?: RawShot, anchor?: RawShot) => {
  if (!shot || !anchor) return false;
  const text = `${shot.content || ''}${shot.visualCore || ''}${shot.sceneRef || ''}`;
  const anchorText = `${anchor.content || ''}${anchor.visualCore || ''}${anchor.sceneRef || ''}`;
  if (shot.sceneRef && anchor.sceneRef && shot.sceneRef === anchor.sceneRef) return true;
  return /抬手|低头|转身|站起|坐下|停住|走向|冲进|离开|递给|拿起|放下|看见|看向|回头|望向|沉默|停顿|站位|表情/.test(`${text}${anchorText}`);
};
const canVisualCarrySpeaker = (shot: RawShot | undefined, speaker = '') => {
  if (!shot) return false;
  const text = `${shot.content || ''}${shot.visualCore || ''}`;
  const cleanSpeaker = speaker.replace(/(?:VO|OS|旁白|画外|内心).*$/, '').trim();
  if (cleanSpeaker && text.includes(cleanSpeaker)) return true;
  return isGroupActionContext(text) && /同框|对坐|站位|两人|三人|众人|大家|人群|围着|同桌|相对/.test(text);
};
const canCarryDialogue = (shot?: RawShot) => !!shot && shot.sourceType !== '对白' && !shot.dialogue;
const withMergedDialogue = (target: RawShot, dialogueShot: RawShot, reason: string): RawShot => {
  const speakerLine = `${dialogueShot.character || '角色'}：${dialogueShot.dialogue || ''}`.trim();
  return {
    ...target,
    character: target.character || dialogueShot.character,
    dialogue: target.dialogue ? [target.dialogue, speakerLine].filter(Boolean).join('\n') : dialogueShot.dialogue,
    visualUnit: target.visualUnit || target.content || target.visualCore,
    visualCore: target.visualCore || visualCoreFromText(target.content || dialogueShot.visualCore || ''),
    segmentationReason: `${target.segmentationReason || 'agent拆镜：按唯一画面核心拆分。'}；${reason}`,
  };
};
const applyDialogueCutDecisions = (shots: RawShot[]) => {
  const result: RawShot[] = [];
  const consumed = new Set<number>();
  shots.forEach((shot, index) => {
    if (consumed.has(index)) return;
    if (shot.sourceType !== '对白') {
      result.push(shot);
      return;
    }
    const previous = result[result.length - 1];
    const nextIndex = shots.findIndex((item, itemIndex) => itemIndex > index && item.sourceType !== '对白' && (item.content || item.visualCore));
    const next = nextIndex >= 0 ? shots[nextIndex] : undefined;
    const contextText = `${previous?.content || ''}${previous?.visualCore || ''}${next?.content || ''}${next?.visualCore || ''}`;
    const voiceOnly = isVoiceOnlyDialogue(shot);
    const selfTalk = isSelfTalkDialogue(shot);
    const groupContext = isGroupActionContext(contextText);
    const strongTrigger = hasStandaloneDialogueTrigger(shot.dialogue || '');
    const continuousWithPrev = hasActionContinuity(previous, shot);
    const continuousWithNext = hasActionContinuity(next, shot);

    if (voiceOnly && canCarryDialogue(previous)) {
      result[result.length - 1] = withMergedDialogue(previous, shot, '对白分类为画外声/旁白，沿用上一可见动作，不单独切镜');
      return;
    }
    if (voiceOnly && next && canCarryDialogue(next)) {
      const merged = withMergedDialogue(next, shot, '对白分类为画外声/旁白，挂接到下一可见画面，不单独切镜');
      result.push({ ...merged, id: shot.id, index: shot.index });
      if (nextIndex >= 0) consumed.add(nextIndex);
      return;
    }
    if (groupContext && !selfTalk && !strongTrigger && continuousWithPrev && canCarryDialogue(previous) && canVisualCarrySpeaker(previous, shot.character)) {
      result[result.length - 1] = withMergedDialogue(previous, shot, '对白分类为群体站位内普通交流，前后动作连续，保留同镜');
      return;
    }
    if (groupContext && !selfTalk && !strongTrigger && continuousWithNext && next && canCarryDialogue(next) && canVisualCarrySpeaker(next, shot.character)) {
      const merged = withMergedDialogue(next, shot, '对白分类为群体站位内普通交流，承接下一动作，保留同镜');
      result.push({ ...merged, id: shot.id, index: shot.index });
      if (nextIndex >= 0) consumed.add(nextIndex);
      return;
    }
    result.push({
      ...shot,
      visualCore: dialogueVisualCoreFromShot(shot.character, shot.dialogue, shot.content, previous?.content || previous?.visualCore || next?.content || next?.visualCore || ''),
      segmentationReason: selfTalk
        ? 'agent拆镜：对白分类为自言自语/吐槽，画面核心锁定说话角色本人，不写对方反应。'
        : groupContext
          ? 'agent拆镜：对白分类为群体对话；因情绪/问答/停顿触发或动作不连续，切成说话角色镜头。'
          : 'agent拆镜：对白分类为单人对白，画面核心锁定说话角色本人。'
    });
  });
  return result;
};
const splitVisualSentences = (text = '') => text
  .split(/(?<=[。！？!?；;])\s*/)
  .map((item) => stripNonScriptSourceLines(item).trim())
  .filter(Boolean);
const segmentLineToRawShots = (
  line: { scene: string; text: string },
  startIndex: number,
  styleTable?: StyleTable
): RawShot[] => {
  const text = stripNonScriptSourceLines(line.text);
  if (!text) return [];
  const dialogueMatch = parseDialogueLine(text);
  const rows: RawShot[] = [];
  const pushRow = (partial: Omit<RawShot, 'id' | 'index' | 'sceneRef' | 'rhythmHint'> & { rhythmHint?: string }) => {
    const rowIndex = startIndex + rows.length + 1;
    const textForRhythm = [partial.content, partial.dialogue].filter(Boolean).join(' ');
    rows.push(normalizeRawShotSegmentFields(normalizeRawShotRhythm(normalizeRawShotDialogue({
      id: `raw-${rowIndex}`,
      index: rowIndex,
      sceneRef: line.scene,
      rhythmHint: partial.rhythmHint || buildRhythmHint(partial.sourceType, textForRhythm || text, styleTable),
      ...partial,
    }), styleTable)));
  };
  if (dialogueMatch) {
    pushRow({
      sourceType: '对白',
      content: '',
      character: dialogueMatch.speaker,
      dialogue: dialogueMatch.dialogue,
      visualUnit: `${dialogueMatch.speaker}说出台词`,
      visualCore: dialogueVisualCoreFromShot(
        dialogueMatch.speaker,
        dialogueMatch.dialogue,
        '',
        rows[rows.length - 1]?.content || rows[rows.length - 1]?.visualCore || ''
      ),
      segmentationReason: 'agent拆镜：对白信息独立记录；单人对白可切角色镜头，群体对话先看同框站位再决定是否切单独镜头。',
    });
    splitVisualSentences(dialogueMatch.remainder).forEach((sentence) => {
      pushRow({
        sourceType: /转场|切至|淡入|淡出|字幕/.test(sentence) ? '转场' : '动作',
        content: sentence,
        character: '',
        dialogue: '',
        visualUnit: sentence,
        visualCore: visualCoreFromText(sentence),
        segmentationReason: 'agent拆镜：台词后的动作/环境变化已脱离台词信息，按画面核心另成镜。',
      });
    });
    return rows;
  }
  splitVisualSentences(text).forEach((sentence) => {
    const sourceType: RawShot['sourceType'] = /转场|切至|淡入|淡出|字幕/.test(sentence) ? '转场' : '动作';
    pushRow({
      sourceType,
      content: sentence,
      character: '',
      dialogue: '',
      visualUnit: sentence,
      visualCore: visualCoreFromText(sentence),
      segmentationReason: sourceType === '转场'
        ? 'agent拆镜：转场/信息切换独立成镜。'
        : 'agent拆镜：按唯一画面核心拆分，主体动作或信息重点独立。',
    });
  });
  return rows;
};
const inferSceneCandidatesFromText = (text: string) => {
  const candidates: string[] = [];
  const push = (name: string) => {
    const clean = normalizeSceneCandidateName(name);
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };
  extractSceneNamesFromText(text).forEach(push);
  if (/商业街|柏油路|玻璃幕墙|行人稀少|空荡的街|撑黑伞|黑伞的行人/.test(text)) push('夏日都市商业街');
  if (/强光|白光|刺眼|反光|玻璃幕墙|光斑/.test(text) && /街|路|商业街|玻璃幕墙/.test(text)) push('商业街强光玻璃幕墙区');
  if (/天台|楼顶|屋顶/.test(text)) push('楼顶天台');
  if (/光柱|阳光里走出|银色轮廓|脉冲亮点/.test(text)) push(/天台|楼顶|屋顶/.test(text) ? '天台光柱落点' : '异常光源落点');
  if (/天空出现|低空盘旋|飞行器|机群|空中/.test(text)) push('城市上空飞行器区域');
  if (/停车场|空地|纸屑|尘土|护盾|折射/.test(text)) push('城市停车场护盾空地');
  if (/街口|路口|城市恢复平静|行人重新出现|昨天消失的路人/.test(text)) push('恢复平静的街口');
  if (/伞柄|黑伞|递给她|递过来/.test(text)) push('黑伞与光斑交接点');
  if (/室内|房间|办公室|走廊|大厅/.test(text)) push('室内空间');
  return candidates;
};
const normalizeSceneCandidateName = (name = '') => {
  const clean = name
    .replace(/^(?:镜头)?(?:切至|来到|走进|进入|回到|走到|站在|坐在|抬头看向|看向)/, '')
    .replace(/^第\s*[\d一二三四五六七八九十百]+\s*集\s*[:：]?/, '')
    .replace(/^(?:\d+[-－]\d+\s*)?(?:场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]?/i, '')
    .replace(/\s*(?:日|夜|晨|午|黄昏|清晨|傍晚|内|外|内景|外景|内外景)\s*$/g, '')
    .replace(/[。；;，,：:、\s]+$/g, '')
    .trim();
  if (!clean || clean.length < 2 || clean.length > 32) return '';
  if (/陈廷海.*厅堂|陈府|厅堂|太师椅/.test(clean)) return '陈府厅堂';
  if (/陈家阴宅|祖坟|坟冢|墓碑|莲蓬/.test(clean)) return '陈氏祖坟';
  if (/马厩|干草|木栅栏/.test(clean)) return '马厩';
  if (/随缘堂.*(?:内部|堂内)|祖师爷|阳光照进屋/.test(clean)) return '随缘堂内部';
  if (/随缘堂.*(?:门口|牌匾|木门|石阶)|随缘堂门口/.test(clean)) return '随缘堂门口';
  if (/公司楼下|CBD|写字楼/.test(clean)) return '公司楼下-街道';
  if (/爷爷家.*小院|老旧小院|平房院落|院子.*爷爷|爷爷.*竹椅/.test(clean)) return '爷爷家小院';
  if (/爷爷家.*屋内|老屋/.test(clean)) return '爷爷家屋内';
  if (/^(垂头|打理|我要|与|那是|年轻时|被关|你把|阳光|多谢|从今天|请问|忽然|突然)/.test(clean)) return '';
  if (/^(第\s*[\d一二三四五六七八九十百]+\s*集|剧本正文|出场人物|人物|角色|备注|看点|故事大纲)$/.test(clean)) return '';
  if (/随缘堂/.test(clean)) return '';
  if (!/(商业街|街道|街口|路口|堂口|厅堂|小院|阴宅|祖坟|马厩|门口|店内|屋内|内部|室内|房间|大厅|走廊|楼下|楼顶|天台|屋顶|停车场|空地|码头|车站|地铁站|机场|学校|医院|餐厅|仓库|实验室|宅邸)/.test(clean)) return '';
  return clean;
};
const extractSceneNamesFromText = (text = '') => {
  const names = new Set<string>();
  const add = (name = '') => {
    const clean = normalizeSceneCandidateName(name);
    if (clean) names.add(clean);
  };
  String(text || '').split(/\r?\n/).forEach((line) => {
    const clean = line.trim();
    if (!clean || isNonScriptSourceLine(clean) || isCastListLine(clean)) return;
    const card = clean.match(/(?:^|[\s、，,])(?:\d+[-－]\d+\s*)?(?:场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]\s*([^\n。；;]+)/i);
    if (card?.[1]) add(card[1]);
    const heading = clean.match(/^(?:场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]?\s*(.+)$/i);
    if (heading?.[1]) add(heading[1]);
    const sceneNo = clean.match(/^\s*\d+[-－]\d+\s*场景\s*[:：]\s*([^\n。；;]+)/i);
    if (sceneNo?.[1]) add(sceneNo[1]);
  });
  String(text || '').split(/[\r\n。！？!?；;]/).forEach((part) => add(part));
  return Array.from(names);
};
const inferSceneFromShotText = (text: string, index: number) => {
  const candidates = inferSceneCandidatesFromText(text);
  if (candidates.length) return candidates[candidates.length - 1];
  if (/天台|楼顶|屋顶/.test(text)) return '楼顶天台';
  if (/街|商业街|柏油路|行人|路人/.test(text)) return '夏日都市街景';
  if (/室内|房间|办公室|走廊|大厅/.test(text)) return '室内空间';
  return `场景-${Math.floor(index / 6) + 1}`;
};
const normalizeSceneRef = (sceneRef: string | undefined, fallback: string) => {
  const clean = (sceneRef || '').trim();
  if (!clean || /^剧本段落-\d+$/.test(clean) || /^人工插入/.test(clean)) return fallback;
  return clean.replace(/^第\s*[\d一二三四五六七八九十百]+\s*集\s*[:：]?\s*/, '').trim() || fallback;
};
const sceneBlocksFromEpisodes = (items: ScriptEpisode[]) => {
  const blocks = new Map<string, string[]>();
  const addLine = (name: string, line: string) => {
    const clean = line.trim();
    if (!clean || isStoryboardMetaLine(clean)) return;
    blocks.set(name, [...(blocks.get(name) || []), clean]);
  };
  items.forEach((episode, episodeIndex) => {
    let scene = normalizeSceneRef(episode.scene, episode.title || `第 ${episodeIndex + 1} 集核心场景`);
    if (!blocks.has(scene)) blocks.set(scene, []);
    const lines = episode.scriptLines?.length
      ? episode.scriptLines
      : episode.shots.flatMap(([shotTitle, shotLines]) => [shotTitle, ...shotLines]);
    lines.forEach((rawLine, lineIndex) => {
      const line = rawLine.trim();
      const explicit = line.match(/^(?:剧本来源|场景|地点|内景|外景|内外景|INT\.?|EXT\.?)\s*[:：]\s*(.+)$/i);
      if (explicit?.[1]) {
        scene = explicit[1].trim();
        if (!blocks.has(scene)) blocks.set(scene, []);
        return;
      }
      if (!episode.scene && lineIndex === 0 && /街|商业街|天台|楼顶|屋顶|室内|房间|办公室|走廊|大厅|广场|码头|车站|地铁|机场|学校|医院|餐厅|仓库|实验室/.test(line) && line.length <= 36) {
        scene = line.replace(/[。；;]$/, '');
        if (!blocks.has(scene)) blocks.set(scene, []);
        return;
      }
      const inferredScenes = inferSceneCandidatesFromText(line);
      if (inferredScenes.length) {
        inferredScenes.forEach((name) => addLine(name, line));
        scene = inferredScenes[inferredScenes.length - 1];
        return;
      }
      addLine(scene, line);
    });
  });
  return blocks;
};
const makeRawShots = (items: ScriptEpisode[], styleTable?: StyleTable): RawShot[] => {
  const rows: RawShot[] = [];
  sourceLinesFromEpisodes(items).forEach((line) => {
    rows.push(...segmentLineToRawShots(line, rows.length, styleTable));
  });
  return normalizeRawShotList(rows);
};
const makeCharacters = (items: ScriptEpisode[]): CharacterProfile[] => {
  const text = items.map(projectEpisodeToText).join('\n');
  const names = uniqueChineseNames(text);
  return (names.length ? names : ['主角', '关键配角']).slice(0, 6).map((name, index) => ({
    id: `char-${index + 1}`,
    name,
    appearance: `${name}的年龄、发型、服装和关键特征待专家细化`,
    anchors: `${name}固定面部轮廓、发型、主色服装、身份标识`,
    note: '由剧本自动识别，可同步到模块4资产库',
    expert: '人物形象专家',
  }));
};
const makeScenes = (items: ScriptEpisode[], rawShots: RawShot[]): SceneSetup[] => {
  const scriptBlocks = sceneBlocksFromEpisodes(items);
  const grouped = new Map<string, RawShot[]>();
  rawShots.forEach((shot, index) => {
    const text = `${shot.content || ''}${shot.dialogue || ''}`;
    const name = normalizeSceneRef(shot.sceneRef, inferSceneFromShotText(text, index));
    grouped.set(name, [...(grouped.get(name) || []), shot]);
    inferSceneCandidatesFromText(`${shot.sceneRef || ''}\n${text}`).forEach((candidate) => {
      grouped.set(candidate, [...(grouped.get(candidate) || []), shot]);
    });
  });
  const names = Array.from(new Set([...scriptBlocks.keys(), ...grouped.keys()]))
    .filter((name) => !/^第\s*\d+\s*集核心场景$/.test(name))
    .slice(0, 18);
  return names.map((name, index) => {
    const shotSample = (grouped.get(name) || []).map((shot) => shot.content || shot.dialogue).filter(Boolean);
    const scriptSample = scriptBlocks.get(name) || [];
    const sample = [...scriptSample, ...shotSample].filter(Boolean).slice(0, 3).join('；');
    return {
      id: `scene-${index + 1}`,
      name,
      intExt: /街|港|林|山|海|广场|天台|楼顶|屋顶|外/.test(name) ? '外景' : '内景',
      time: /夜|晚|黑/.test(name) ? '夜' : /午|正午|阳光|白光/.test(`${name}${sample}`) ? '日' : '日/黄昏待定',
      layout: `${name}的主要陈设、前中后景、入口出口、角色动线和氛围待专家细化；剧本依据：${sample || '按完整剧本上下文补齐'}`,
      anchors: `${name}固定空间方位、主色光源、关键陈设和角色动线`,
      expert: '场景布置专家',
    };
  });
};
const scenesFromRawShots = (rawShots: RawShot[]): SceneSetup[] => {
  const names = new Set<string>();
  rawShots.forEach((shot) => {
    if (shot.sceneRef && !/^剧本段落-\d+$/.test(shot.sceneRef)) {
      const clean = normalizeSceneCandidateName(shot.sceneRef);
      if (clean) names.add(clean);
    }
    extractSceneNamesFromText([shot.sceneRef, shot.content, shot.visualCore, shot.dialogue].filter(Boolean).join('\n'))
      .forEach((name) => names.add(name));
  });
  return Array.from(names).slice(0, 40).map((name, index) => ({
    id: `scene-required-${index + 1}`,
    name,
    intExt: /街|港|林|山|海|广场|天台|楼顶|屋顶|外|门口|楼下|祖坟|阴宅|停车场|空地/.test(name) ? '外景' : '内景',
    time: /夜|晚|黑|马厩/.test(name) ? '夜' : '日/黄昏待定',
    layout: `${name}由 T1/剧本场景信息补入；需细化空间布置、入口出口、角色动线和光源方向。`,
    anchors: `${name}固定空间方位、主光源、关键陈设和可复用资产锚点`,
    linkedAssetId: '',
    expert: '场景布置专家',
  }));
};
const mergeSceneRows = (primary: SceneSetup[], required: SceneSetup[], scopeToRequired = false): SceneSetup[] => {
  const seen = new Set<string>();
  const requiredNames = new Set(required.map((scene) => normalizeSceneCandidateName(scene.name)).filter(Boolean));
  const rows: SceneSetup[] = [];
  [...primary, ...required].forEach((scene) => {
    const name = normalizeSceneCandidateName(scene.name);
    if (!name || seen.has(name)) return;
    if (scopeToRequired && requiredNames.size && !requiredNames.has(name)) return;
    seen.add(name);
    rows.push({ ...scene, name, id: scene.id || `scene-${rows.length + 1}` });
  });
  return rows.map((scene, index) => ({ ...scene, id: scene.id || `scene-${index + 1}` }));
};
const appendMissingScenesFromFinalShots = (draft: StoryboardDraft) => {
  const existingNames = new Set(draft.scenes.map((scene) => scene.name));
  const missingNames = Array.from(new Set(draft.finalShots.flatMap((shot) => (
    inferSceneCandidatesFromText([
      shot.initFrame,
      shot.keyFrame,
      shot.endSpatial,
      shot.lighting,
      shot.camera,
      shot.performance?.action,
    ].filter(Boolean).join('\n'))
  )))).filter((name) => !existingNames.has(name));
  if (!missingNames.length) return { draft, added: 0 };
  const scenes: SceneSetup[] = [
    ...draft.scenes,
    ...missingNames.map((name, index) => ({
      id: `scene-auto-${Date.now()}-${index + 1}`,
      name,
      intExt: (/街|路|天台|楼顶|屋顶|停车场|空地|天空|飞行器|外/.test(name) ? '外景' : '内景') as SceneSetup['intExt'],
      time: /夜|晚|黑/.test(name) ? '夜' : /光|日|街|天台/.test(name) ? '日' : '日/夜待定',
      layout: `${name}由 T6 反向检查补入，请根据最终分镜中的初始帧、结束空间和光影描述细化空间布置。`,
      anchors: `${name}需补齐固定方位、主光源、角色动线和可复用资产锚点`,
      linkedAssetId: '',
      expert: '场景布置专家' as const,
    })),
  ];
  return { draft: { ...draft, scenes }, added: missingNames.length };
};
const makeBases = (rawShots: RawShot[]): ShotBasis[] => rawShots.map((shot) => ({
  rawShotId: shot.id,
  task_aesthetic: '将剧情信息转化为清晰可拍的叙事画面，保持导演风格统一',
  task_main: shot.sourceType === '对白' ? '突出人物关系和潜台词' : '交代行动、空间或情绪推进',
  character_core: shot.character ? `${shot.character}此刻的欲望、顾虑和防御姿态` : '人物内核随出场角色确定',
  character_goal_emotion: shot.sourceType === '对白' ? '表达目标与压抑情绪并存' : '用动作推进目标，情绪随环境累积',
  space_consistency: `延续 ${shot.sceneRef} 的空间方位、前后景和视线方向`,
  blocking_consistency: '人物站位、朝向、视线和走位需与前后镜自然衔接',
  plot_node: shot.content || shot.dialogue || '剧情节点待补',
  core_information: '本镜必须让观众获得一个明确剧情信息或情绪变化',
  elements: '人物、关键道具、环境声、光色变化',
  narrative_viewpoint: '限制视点，优先贴近当前角色感受',
  shot_interest: '通过构图层次、动作落点或反应停顿形成记忆点',
  expert: '分镜依据专家',
}));
const makeContents = (rawShots: RawShot[], characters: CharacterProfile[], scenes: SceneSetup[]): ShotContent[] => rawShots.flatMap((shot, index) => {
  const text = shot.content || `${shot.character || '角色'}：${shot.dialogue || ''}`;
  const characterNeeds = characters.filter((item) => text.includes(item.name)).map((item) => item.name);
  const scene = scenes.find((item) => shot.sceneRef.includes(item.name)) || scenes[0];
  const base: ShotContent = {
    id: `shot-${index + 1}`,
    index: index + 1,
    rawShotId: shot.id,
    basisRef: shot.id,
    shotKind: shot.sourceType === '对白' ? '反应镜' : '叙事镜',
    content: text,
    splitReason: shot.sourceType === '对白' ? '对白块按说话角色或同框站位生成可拍镜头，不默认拆成对方反应镜' : '按原始段落形成主叙事镜头',
    assetNeeds: Array.from(new Set([...characterNeeds, scene?.name].filter(Boolean) as string[])),
    expert: '分镜切分专家',
  };
  if (index === 0) {
    return [{
      ...base,
      id: 'shot-0',
      index: 1,
      shotKind: '空镜',
      content: `${shot.sceneRef}建立镜头，交代空间、光线和氛围`,
      splitReason: '开场补一个空间建立镜，帮助模块4锁定场景资产',
      assetNeeds: scene ? [scene.name] : [],
    }, { ...base, index: 2, id: 'shot-1' }];
  }
  return [{ ...base, index: index + 2, id: `shot-${index + 1}` }];
});
const makeFinalShots = (contents: ShotContent[], styleTable?: StyleTable): FinalStoryboardShot[] => contents.map((shot, index) => ({
  shotContentId: shot.id,
  shotSize: shot.shotKind === '空镜' ? '远景/全景' : shot.shotKind === '反应镜' ? '近景' : styleTable?.shot_scale?.tendency || '中景',
  initFrame: `${index === 0 ? '空间关系从场景建立镜开始' : '衔接上一镜结束位置'}；${shot.content} 的起始构图，明确人物/物件相对位置`,
  keyFrame: shot.shotKind === '叙事镜' ? `动作或信息抵达时形成画面高光帧：${shot.content.slice(0, 48)}` : '',
  endSpatial: `镜头结束时保留下一镜可衔接的站位落点：${shot.assetNeeds.join('、') || '主体位置待定'}`,
  lighting: styleTable?.lighting?.tendency || '按导演风格表光影倾向处理，主光方向保持连续',
  camera: styleTable?.camera?.tendency || '稳定推进或轻微跟拍，服务叙事清晰度',
  duration: shot.shotKind === '空镜' ? 3 : shot.shotKind === '反应镜' ? 2 : 4,
  performance: {
    action: shot.shotKind === '空镜' ? '无人物动作，强调环境状态' : '按镜头任务执行明确动作',
    microExpression: shot.shotKind === '空镜' ? '无' : '情绪变化控制在一个细微可见节点',
    dialogue: parseDialogueLine(shot.content)?.dialogue || '',
    tone: parseDialogueLine(shot.content) ? '贴合人物目的，避免平铺直叙' : '无对白或环境声承接',
  },
  visualExpert: '视觉设计专家',
  perfExpert: '表演设计专家',
}));
const generateStoryboardDraft = (items: ScriptEpisode[] = [], styleTable?: StyleTable, maxStep = 5): StoryboardDraft => {
  const rawShots = maxStep >= 1 ? makeRawShots(items, styleTable) : [];
  const characters = maxStep >= 2 ? makeCharacters(items) : [];
  const scenes = maxStep >= 2 ? makeScenes(items, rawShots) : [];
  const bases = maxStep >= 3 ? makeBases(rawShots) : [];
  const contents = maxStep >= 4 ? makeContents(rawShots, characters, scenes) : [];
  const finalShots = maxStep >= 5 ? makeFinalShots(contents, styleTable) : [];
  return {
    step: maxStep,
    activeTable: maxStep >= 5 ? 'T6' : (`T${Math.max(1, maxStep)}` as StoryboardTableKey),
    rawShots,
    characters,
    scenes,
    bases,
    contents,
    finalShots,
    updatedAt: new Date().toISOString(),
  };
};
const normalizeRawShotList = (rawShots: RawShot[]) => {
  const normalized: RawShot[] = [];
  rawShots.forEach((shot, sourceIndex) => {
    const nextVisual = rawShots.slice(sourceIndex + 1).find((item) => item.sourceType !== '对白' && (item.content || item.visualCore));
    const current = normalizeRawShotSegmentFields(
      normalizeRawShotRhythm(normalizeRawShotDialogue(shot)),
      normalized[normalized.length - 1] || nextVisual
    );
    if (!isInvalidRawShot(current)) normalized.push(current);
  });
  return applyDialogueCutDecisions(normalized)
    .filter((shot) => !isInvalidRawShot(shot))
    .map((shot, index) => ({ ...shot, index: index + 1, id: `raw-${index + 1}` }));
};
const storyboardDraftFromPackage = (pkg: any, step = 5): StoryboardDraft => {
  const rawShots = Array.isArray(pkg?.tables?.rawShots) ? normalizeRawShotList(pkg.tables.rawShots) : [];
  const scenes = Array.isArray(pkg?.tables?.scenes) ? mergeSceneRows(pkg.tables.scenes, scenesFromRawShots(rawShots)) : scenesFromRawShots(rawShots);
  return {
    step,
    activeTable: step >= 5 ? 'T6' : (`T${Math.max(1, step)}` as StoryboardTableKey),
    source: pkg?.source || {},
    experts: pkg?.experts || {},
    handoff: pkg?.handoff,
    rawShots,
    characters: Array.isArray(pkg?.tables?.characters) ? pkg.tables.characters : [],
    scenes,
    bases: Array.isArray(pkg?.tables?.bases) ? pkg.tables.bases : [],
    contents: Array.isArray(pkg?.tables?.contents) ? pkg.tables.contents : [],
    finalShots: Array.isArray(pkg?.tables?.finalShots) ? pkg.tables.finalShots : [],
    updatedAt: pkg?.generatedAt || new Date().toISOString(),
  };
};
const v3StoryboardBeatIds = (row: any): number[] => {
  const value = row?.source_beat_ids ?? row?.sourceBeatIds ?? row?.['剧本事件ID'] ?? row?.['源事件ID'];
  const values = Array.isArray(value) ? value : String(value ?? '').split(/[、,，\s]+/);
  return Array.from(new Set(values.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0)))
    .sort((a, b) => a - b);
};
const normalizeV3StoryboardAgentOrder = (v3Agents: StoryboardDraft['v3Agents']): StoryboardDraft['v3Agents'] => {
  const segmentAgent = v3Agents?.segment;
  const rows: any[] = Array.isArray(segmentAgent?.storyboard_content_table)
    ? segmentAgent.storyboard_content_table
    : Array.isArray(segmentAgent?.segments)
      ? segmentAgent.segments
      : [];
  if (!rows.length) return v3Agents;
  const rowsWithIds = rows.filter((row) => v3StoryboardBeatIds(row).length).length;
  if (rowsWithIds < Math.ceil(rows.length * 0.6)) return v3Agents;

  type OrderedV3StoryboardRow = { row: any; originalIndex: number; ids: number[] };
  const ordered: OrderedV3StoryboardRow[] = rows
    .map((row: any, originalIndex: number) => ({ row, originalIndex, ids: v3StoryboardBeatIds(row) }))
    .sort((left: OrderedV3StoryboardRow, right: OrderedV3StoryboardRow) => {
      const leftId = left.ids[0] ?? Number.MAX_SAFE_INTEGER;
      const rightId = right.ids[0] ?? Number.MAX_SAFE_INTEGER;
      return leftId - rightId || left.originalIndex - right.originalIndex;
    });
  const orderChanged = ordered.some((item, index) => item.originalIndex !== index);
  const numberingChanged = ordered.some((item, index) => Number(item.row?.shot_number) !== index + 1);
  if (!orderChanged && !numberingChanged) return v3Agents;

  const normalizedRows = ordered.map((item, index) => ({
    ...item.row,
    shot_number: index + 1,
  }));
  const staleReason = '分镜已按剧本事件 ID 重新排序，请重新生成分段提示词。';
  const markStale = (agent: any) => agent && typeof agent === 'object'
    ? { ...agent, audit_status: 'stale', stale_reason: staleReason }
    : agent;
  const dynamicByDuration = Object.fromEntries(
    Object.entries(v3Agents?.dynamicByDuration || {}).map(([key, agent]) => [key, markStale(agent)]),
  );
  return {
    ...v3Agents,
    segment: {
      ...segmentAgent,
      segments: normalizedRows,
      storyboard_content_table: normalizedRows,
    },
    dynamic: markStale(v3Agents?.dynamic),
    dynamicByDuration,
  };
};
const normalizeStoryboardDraft = (storyboard: StoryboardDraft, scopeScenes?: SceneSetup[]): StoryboardDraft => {
  const rawShots = normalizeRawShotList(storyboard.rawShots);
  const requiredScenes = scopeScenes || scenesFromRawShots(rawShots);
  return {
    ...storyboard,
    rawShots,
    scenes: mergeSceneRows(storyboard.scenes, requiredScenes, Boolean(scopeScenes)),
    v3: storyboard.v3 ? normalizeStoryboardDraft({ ...storyboard.v3, v3: undefined }) : undefined,
    v3Agents: normalizeV3StoryboardAgentOrder(storyboard.v3Agents),
  };
};
const mergeGeneratedDraft = (generated: StoryboardDraft, current: StoryboardDraft, lockThroughStep: number): StoryboardDraft => ({
  ...generated,
  rawShots: lockThroughStep >= 1 && current.rawShots.length ? current.rawShots : generated.rawShots,
  characters: lockThroughStep >= 2 && current.characters.length ? current.characters : generated.characters,
  scenes: lockThroughStep >= 2 && current.scenes.length ? current.scenes : generated.scenes,
  bases: lockThroughStep >= 3 && current.bases.length ? current.bases : generated.bases,
  contents: lockThroughStep >= 4 && current.contents.length ? current.contents : generated.contents,
  finalShots: lockThroughStep >= 5 && current.finalShots.length ? current.finalShots : generated.finalShots,
  handoff: generated.handoff || current.handoff,
  updatedAt: new Date().toISOString(),
});
const mergeTargetTableDraft = (generated: StoryboardDraft, current: StoryboardDraft, targetTable?: StoryboardTableKey): StoryboardDraft => {
  if (!targetTable) return generated;
  const next: StoryboardDraft = {
    ...current,
    source: generated.source || current.source,
    experts: generated.experts || current.experts,
    handoff: generated.handoff || current.handoff,
    activeTable: targetTable,
    step: Math.max(current.step || 0, tableStepForKey(targetTable)),
    updatedAt: generated.updatedAt || new Date().toISOString(),
  };
  if (targetTable === 'T1') {
    return { ...next, rawShots: generated.rawShots, step: Math.max(next.step, 1) };
  }
  if (targetTable === 'T2') {
    return { ...next, characters: generated.characters, step: Math.max(next.step, 2) };
  }
  if (targetTable === 'T3') {
    return { ...next, scenes: mergeSceneRows(generated.scenes, scenesFromRawShots(current.rawShots.length ? current.rawShots : generated.rawShots)), step: Math.max(next.step, 2) };
  }
  if (targetTable === 'T4') {
    return { ...next, bases: generated.bases, step: Math.max(next.step, 3) };
  }
  if (targetTable === 'T5') {
    return { ...next, contents: generated.contents, step: Math.max(next.step, 4) };
  }
  return appendMissingScenesFromFinalShots({ ...next, finalShots: generated.finalShots, step: Math.max(next.step, 5) }).draft;
};

const storyboardDraftWeight = (storyboard?: StoryboardDraft): number => {
  return storyboardTotalRowCount(storyboard);
};

const storyboardDraftTime = (storyboard?: StoryboardDraft): number => (
  storyboard?.updatedAt ? Date.parse(storyboard.updatedAt) || 0 : 0
);

const preferStoryboardDraftSnapshot = (base?: StoryboardDraft, candidate?: StoryboardDraft): StoryboardDraft | undefined => {
  if (!base) return candidate;
  if (!candidate) return base;
  const baseWeight = storyboardDraftWeight(base);
  const candidateWeight = storyboardDraftWeight(candidate);
  if (candidateWeight !== baseWeight) return candidateWeight > baseWeight ? candidate : base;
  const baseTime = storyboardDraftTime(base);
  const candidateTime = storyboardDraftTime(candidate);
  if (baseTime || candidateTime) return candidateTime > baseTime ? candidate : base;
  return base;
};

const mergeStoryboardsByEpisode = (
  base?: Record<string, StoryboardDraft>,
  candidate?: Record<string, StoryboardDraft>,
) => {
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(candidate || {})]);
  const next: Record<string, StoryboardDraft> = {};
  keys.forEach((key) => {
    const picked = preferStoryboardDraftSnapshot(base?.[key], candidate?.[key]);
    if (picked) next[key] = picked;
  });
  return next;
};

const sameProjectIdentity = (a: FilmProject, b: FilmProject): boolean => (
  a.localId === b.localId
  || (!!a.serverId && a.serverId === b.serverId)
  || (!!a.code && a.code === b.code)
);

const textWeight = (value?: string) => (value || '').trim().length;

const arrayWeight = (value?: unknown[]) => value?.length || 0;

const episodeDraftWeight = (episodes?: ScriptEpisode[]) => (
  (episodes || []).reduce((total, episode) => (
    total
    + 100
    + textWeight(episode.title)
    + textWeight(episode.scene)
    + (episode.scriptLines || []).reduce((sum, line) => sum + textWeight(line), 0)
    + (episode.shots || []).reduce((sum, [title, lines]) => (
      sum + textWeight(title) + lines.reduce((lineSum, line) => lineSum + textWeight(line), 0)
    ), 0)
  ), 0)
);

const preferText = (base?: string, candidate?: string) => (
  textWeight(candidate) > textWeight(base) ? candidate : base
);

const preferArray = <T,>(base?: T[], candidate?: T[]) => (
  arrayWeight(candidate) > arrayWeight(base) ? candidate : base
);

const scriptArchiveControlledKeys: (keyof NonNullable<FilmProject['draft']>)[] = [
  'idea',
  'episodes',
  'expertStatus',
  'sessionId',
  'agentId',
  'episodeCount',
  'episodeDuration',
  'textModel',
  'reasoningEffort',
  'referenceFileName',
  'referenceScriptText',
  'worldview',
  'outlinePreflight',
  'logicRules',
  'propsSetting',
  'characterSetting',
  'storyOutline',
  'storyHighlights',
  'foundationConfirmed',
  'pendingRuleCards',
  'contextBlocks',
  'generationLock',
  'scriptMode',
  'uploadedScript',
  'scriptV2',
  'scriptArchives',
  'activeScriptArchiveId',
  'scriptArchiveRevision',
  'episodeProductionSettings',
];

const mergeProjectDraftSnapshots = (base?: FilmProject['draft'], candidate?: FilmProject['draft']): FilmProject['draft'] => {
  if (!base) return candidate;
  if (!candidate) return base;
  const next: FilmProject['draft'] = { ...candidate, ...base };
  next.idea = preferText(base.idea, candidate.idea);
  next.expertStatus = base.expertStatus || candidate.expertStatus;
  next.referenceFileName = base.referenceFileName || candidate.referenceFileName;
  next.referenceScriptText = preferText(base.referenceScriptText, candidate.referenceScriptText);
  next.worldview = preferText(base.worldview, candidate.worldview);
  next.outlinePreflight = preferText(base.outlinePreflight, candidate.outlinePreflight);
  next.logicRules = preferText(base.logicRules, candidate.logicRules);
  next.propsSetting = preferText(base.propsSetting, candidate.propsSetting);
  next.characterSetting = preferText(base.characterSetting, candidate.characterSetting);
  next.storyOutline = preferText(base.storyOutline, candidate.storyOutline);
  next.storyHighlights = preferArray(base.storyHighlights, candidate.storyHighlights);
  next.pendingRuleCards = preferArray(base.pendingRuleCards, candidate.pendingRuleCards);
  next.contextBlocks = preferArray(base.contextBlocks, candidate.contextBlocks);
  next.storyboardsByEpisode = mergeStoryboardsByEpisode(base.storyboardsByEpisode, candidate.storyboardsByEpisode);
  next.storyboardVersions = preferArray(base.storyboardVersions, candidate.storyboardVersions);
  next.assetLibrary = preferArray(base.assetLibrary, candidate.assetLibrary);
  next.episodeProductionSettings = preferArray(base.episodeProductionSettings, candidate.episodeProductionSettings);
  if (base.episodeVideoWorkspace || candidate.episodeVideoWorkspace) {
    const baseWorkspace = base.episodeVideoWorkspace;
    const candidateWorkspace = candidate.episodeVideoWorkspace;
    const baseRevision = Number(baseWorkspace?.revision || 0);
    const candidateRevision = Number(candidateWorkspace?.revision || 0);
    const baseUpdatedAt = Date.parse(String(baseWorkspace?.updatedAt || '')) || 0;
    const candidateUpdatedAt = Date.parse(String(candidateWorkspace?.updatedAt || '')) || 0;
    next.episodeVideoWorkspace = candidateRevision > baseRevision || (candidateRevision === baseRevision && candidateUpdatedAt > baseUpdatedAt)
      ? candidateWorkspace
      : baseWorkspace;
  }
  if (episodeDraftWeight(candidate.episodes) > episodeDraftWeight(base.episodes)) next.episodes = candidate.episodes;
  else next.episodes = base.episodes;
  const baseArchiveRevision = Number(base.scriptArchiveRevision || 0);
  const candidateArchiveRevision = Number(candidate.scriptArchiveRevision || 0);
  if (baseArchiveRevision !== candidateArchiveRevision) {
    const archiveWinner = candidateArchiveRevision > baseArchiveRevision ? candidate : base;
    scriptArchiveControlledKeys.forEach((key) => {
      (next as any)[key] = archiveWinner[key];
    });
  }
  return next;
};

const projectDraftBackupKeys = (projectCode?: string, projectLocalId?: string) => (
  Array.from(new Set([projectCode, projectLocalId].filter(Boolean).map((key) => `${SHULU_DRAFT_BACKUP_PREFIX}:${key}`)))
);

const readProjectDraftBackup = (projectCode?: string, projectLocalId?: string): FilmProject['draft'] | undefined => {
  try {
    return projectDraftBackupKeys(projectCode, projectLocalId)
      .map((key) => {
        try { return JSON.parse(localStorage.getItem(key) || 'null') as FilmProject['draft'] | null; } catch { return null; }
      })
      .filter(Boolean)
      .reduce<FilmProject['draft'] | undefined>((best, draft) => mergeProjectDraftSnapshots(best, draft || undefined), undefined);
  } catch {
    return undefined;
  }
};

const writeProjectDraftBackup = (projectCode: string | undefined, projectLocalId: string | undefined, draft?: FilmProject['draft']) => {
  if (!draft) return;
  try {
    projectDraftBackupKeys(projectCode, projectLocalId).forEach((key) => localStorage.setItem(key, JSON.stringify(sanitizeProjectDraft(draft))));
  } catch {
    // localStorage may be unavailable or full; parent project saving still proceeds.
  }
};

const withDraftBackup = (project: FilmProject): FilmProject => sanitizeFilmProject({
  ...project,
  draft: mergeProjectDraftSnapshots(project.draft, readProjectDraftBackup(project.code, project.localId)),
});

const preferFreshProjectSnapshot = (base: FilmProject, candidate: FilmProject): FilmProject => {
  if (!sameProjectIdentity(base, candidate)) return base;
  const baseStoryboard = base.draft?.storyboard;
  const candidateStoryboard = candidate.draft?.storyboard;
  const mergedDraft = mergeProjectDraftSnapshots(base.draft, candidate.draft);
  const withCandidateStoryboard = (): FilmProject => sanitizeFilmProject({
    ...base,
    progress: candidate.progress || base.progress,
    updated: candidate.updated || base.updated,
    draft: {
      ...(mergedDraft || {}),
      storyboard: candidateStoryboard,
    },
  });
  const baseTime = storyboardDraftTime(baseStoryboard);
  const candidateTime = storyboardDraftTime(candidateStoryboard);
  if (candidateTime && baseTime && candidateTime !== baseTime) return candidateTime > baseTime ? withCandidateStoryboard() : base;
  if (candidateTime && !baseTime) return withCandidateStoryboard();
  if (!candidateTime && baseTime) return sanitizeFilmProject({ ...base, draft: mergedDraft });
  return storyboardDraftWeight(candidateStoryboard) >= storyboardDraftWeight(baseStoryboard)
    ? withCandidateStoryboard()
    : sanitizeFilmProject({ ...base, draft: mergedDraft });
};

const withAuthoritativeAssetWorkspace = (project: FilmProject, remote: FilmProject): FilmProject => {
  const remoteDraft = remote.draft || {};
  const nextDraft = { ...(project.draft || {}) };
  (['assetLibrary', 'assetCanvas', 'assetCanvasLists'] as const).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(remoteDraft, key)) {
      (nextDraft as any)[key] = remoteDraft[key];
    }
  });
  return sanitizeFilmProject({ ...project, serverId: remote.serverId, draft: nextDraft });
};

export default function ShuluFilmPage() {
  const navigate = useNavigate();
  const { projectCode, projectView, canvasId } = useParams<{ projectCode?: string; projectView?: string; canvasId?: string }>();
  const { user } = useAuth();
  const accountKey = user?.id ? `user-${user.id}` : 'guest';
  const initialProjects = useMemo(() => readLocalProjects(accountKey), [accountKey]);
  const [view, setView] = useState<ViewKey>(projectCode ? (canvasId ? 'assets' : isProjectViewKey(projectView) ? projectView : 'script') : 'projects');
  const [activeProject, setActiveProject] = useState<FilmProject>(initialProjects[0]);
  const [projectList, setProjectList] = useState<FilmProject[]>(initialProjects);
  const [remoteProjectSyncDone, setRemoteProjectSyncDone] = useState(false);
  const [toast, setToast] = useState('');
  const [styleLibraryOpen, setStyleLibraryOpen] = useState(false);
  const [ratioMenuOpen, setRatioMenuOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FilmProject | null>(null);
  const [deleteLocalCopy, setDeleteLocalCopy] = useState(true);
  const [exportTarget, setExportTarget] = useState<FilmProject | null>(null);
  const [exportOptions, setExportOptions] = useState<ProjectExportOptions>(defaultExportOptions);
  const projectSyncRef = useRef<Partial<Record<string, Promise<number | undefined>>>>({});
  const projectSaveQueueRef = useRef<Partial<Record<string, Promise<number | undefined>>>>({});
  const activeProjectRef = useRef<FilmProject>(initialProjects[0]);
  const projectListRef = useRef<FilmProject[]>(initialProjects);
  const projectAccountRef = useRef(accountKey);
  const routeProjectLookupRef = useRef<Record<string, 'loading' | 'missing'>>({});
  const [routeProjectLookupVersion, setRouteProjectLookupVersion] = useState(0);
  const importProjectInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = '枢鹿影元 · AI影视预制作工作台';
    return () => { document.title = prevTitle; };
  }, []);

  useEffect(() => {
    if (projectAccountRef.current !== accountKey) return;
    writeLocalProjects(accountKey, projectList);
  }, [accountKey, projectList]);

  useEffect(() => {
    activeProjectRef.current = activeProject;
  }, [activeProject]);

  useEffect(() => {
    projectListRef.current = projectList;
  }, [projectList]);

  useEffect(() => {
    projectAccountRef.current = accountKey;
    setRemoteProjectSyncDone(false);
    const nextProjects = readLocalProjects(accountKey);
    projectListRef.current = nextProjects;
    activeProjectRef.current = nextProjects[0];
    setProjectList(nextProjects);
    setActiveProject(nextProjects[0]);
  }, [accountKey]);

  useEffect(() => {
    setProjectList((list) => {
      if (list.every((project) => project.code)) return list;
      return list.map(ensureProjectCode);
    });
  }, []);

  const encodeProjectMetadata = (project: FilmProject) => {
    const cleanProject = sanitizeFilmProject(project);
    return ({
    source: 'shulu-film',
    accountKey,
    userId: user?.id,
    localId: cleanProject.localId,
    code: cleanProject.code,
    autoNamed: cleanProject.autoNamed ?? true,
    style: cleanProject.style,
    ratio: cleanProject.ratio,
    progress: cleanProject.progress,
    updated: cleanProject.updated,
    draft: cleanProject.draft || {},
  });
  };

  const saveProjectToServer = async (project: FilmProject) => {
    const runSave = async () => {
      try {
        const payload = { name: project.title, metadata: encodeProjectMetadata(project) };
        const latestProject = sameProjectIdentity(activeProjectRef.current, project)
          ? activeProjectRef.current
          : projectListRef.current.find((item) => sameProjectIdentity(item, project));
        const knownServerId = project.serverId || latestProject?.serverId;
        if (knownServerId) {
          await api.patch(`/projects/${knownServerId}`, payload);
          return knownServerId;
        }
        if (projectSyncRef.current[project.localId]) {
          const serverId = await projectSyncRef.current[project.localId];
          if (serverId) await api.patch(`/projects/${serverId}`, payload);
          return serverId;
        }
        const request = api.post<{ project: { id: number } }>('/projects', payload)
          .then((response) => {
            const serverId = response.project.id;
            projectListRef.current = projectListRef.current.map((item) => (item.localId === project.localId ? { ...item, serverId } : item));
            if (activeProjectRef.current.localId === project.localId) activeProjectRef.current = { ...activeProjectRef.current, serverId };
            setProjectList((list) => list.map((item) => (item.localId === project.localId ? { ...item, serverId } : item)));
            setActiveProject((item) => (item.localId === project.localId ? { ...item, serverId } : item));
            return serverId;
          })
          .finally(() => {
            delete projectSyncRef.current[project.localId];
          });
        projectSyncRef.current[project.localId] = request;
        return await request;
      } catch (error) {
        console.error('项目服务器保存失败', error);
        return undefined;
      }
    };
    const previous = projectSaveQueueRef.current[project.localId] || Promise.resolve(undefined);
    const queued = previous.catch(() => undefined).then(runSave);
    projectSaveQueueRef.current[project.localId] = queued;
    queued.finally(() => {
      if (projectSaveQueueRef.current[project.localId] === queued) delete projectSaveQueueRef.current[project.localId];
    });
    return queued;
  };

  const normalizeRemoteProject = (project: { id: number; name: string; metadata?: string }) => {
    let metadata: any = {};
    try { metadata = project.metadata ? JSON.parse(project.metadata) : {}; } catch { metadata = {}; }
    if (metadata.source !== 'shulu-film') return null;
    return sanitizeFilmProject({
      localId: metadata.localId || `server-${project.id}`,
      code: metadata.code || createProjectCode(),
      serverId: project.id,
      title: project.name,
      autoNamed: metadata.autoNamed ?? true,
      style: metadata.style || '未锁定导演风格',
      ratio: metadata.ratio || '16:9',
      progress: metadata.progress || '待填写剧本',
      updated: metadata.updated || '服务器同步',
      draft: metadata.draft || {},
    } as FilmProject);
  };

  useEffect(() => {
    let cancelled = false;
    api.get<{ projects: { id: number; name: string; metadata?: string }[] }>('/projects')
      .then((response) => {
        if (cancelled) return;
        const remoteProjects = response.projects
          .map((project) => {
            let metadata: any = {};
            try { metadata = project.metadata ? JSON.parse(project.metadata) : {}; } catch { metadata = {}; }
            if (metadata.source !== 'shulu-film') return null;
            if ((metadata.accountKey || (metadata.userId ? `user-${metadata.userId}` : 'guest')) !== accountKey) return null;
            return normalizeRemoteProject(project);
          })
          .filter(Boolean) as FilmProject[];
        if (!remoteProjects.length) return;
        const merged = [...projectListRef.current];
        remoteProjects.forEach((remote) => {
          const index = merged.findIndex((item) => item.localId === remote.localId || item.serverId === remote.serverId);
          if (index >= 0) {
            const preferred = preferFreshProjectSnapshot({ ...merged[index], ...remote }, merged[index]);
            merged[index] = withAuthoritativeAssetWorkspace(preferred, remote);
          } else {
            merged.unshift(remote);
          }
        });
        const currentProject = activeProjectRef.current;
        const matched = merged.find((item) => (
          item.localId === currentProject.localId
          || (currentProject.serverId && item.serverId === currentProject.serverId)
          || (currentProject.code && item.code === currentProject.code)
        ));
        const nextProject = matched
          ? withAuthoritativeAssetWorkspace(preferFreshProjectSnapshot(matched, currentProject), matched)
          : currentProject;
        projectListRef.current = merged;
        activeProjectRef.current = nextProject;
        setProjectList(merged);
        setActiveProject(nextProject);
      })
      .catch(() => {
        showToast('服务器暂不可用，项目已保存在本地');
      })
      .finally(() => {
        if (!cancelled) setRemoteProjectSyncDone(true);
      });
    return () => { cancelled = true; };
  }, [accountKey]);

  const current = useMemo(() => views.find((item) => item.key === view)!, [view]);
  const activeStepIndex = workflowSteps.findIndex((item) => item.key === view);
  const routeProjectReady = !projectCode || activeProject.code === projectCode;

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2200);
  };

  const goProjectList = () => {
    setView('projects');
    navigate('/shulu-film');
  };

  const goProjectPage = (project: FilmProject, nextView: ViewKey = 'script') => {
    const nextProject = ensureProjectCode(project);
    activeProjectRef.current = nextProject;
    projectListRef.current = projectListRef.current.map((item) => (item.localId === nextProject.localId ? nextProject : item));
    setActiveProject(nextProject);
    setView(nextView);
    setProjectList((list) => list.map((item) => (item.localId === nextProject.localId ? nextProject : item)));
    navigate(`/shulu-film/${nextProject.code}/${nextView}`);
  };

  const goProjectView = (nextView: ViewKey) => {
    if (nextView === 'projects') {
      goProjectList();
      return;
    }
    const latestProject = activeProjectRef.current;
    projectListRef.current = projectListRef.current.map((item) => (sameProjectIdentity(item, latestProject) ? preferFreshProjectSnapshot(item, latestProject) : item));
    setProjectList(projectListRef.current);
    setActiveProject(latestProject);
    setView(nextView);
    navigate(`/shulu-film/${latestProject.code}/${nextView}`);
  };

  useEffect(() => {
    if (view === 'projects' && projectCode) {
      setView(canvasId ? 'assets' : isProjectViewKey(projectView) ? projectView : 'script');
    }
  }, [view, projectCode, projectView, canvasId]);

  useEffect(() => {
    if (!projectCode) {
      setView('projects');
      return;
    }
    const matchedFromList = projectList.find((project) => project.code === projectCode);
    const activeSnapshot = activeProjectRef.current;
    const matched = matchedFromList && sameProjectIdentity(matchedFromList, activeSnapshot)
      ? preferFreshProjectSnapshot(matchedFromList, activeSnapshot)
      : matchedFromList;
    if (matched) {
      activeProjectRef.current = matched;
      setActiveProject(matched);
      const nextView = canvasId ? 'assets' : isProjectViewKey(projectView) ? projectView : 'script';
      if (view !== nextView) setView(nextView);
      if (!canvasId && !isProjectViewKey(projectView)) navigate(`/shulu-film/${matched.code}/${nextView}`, { replace: true });
      return;
    }
    if (remoteProjectSyncDone && projectCode) {
      const lookupStatus = routeProjectLookupRef.current[projectCode];
      if (!lookupStatus) {
        routeProjectLookupRef.current[projectCode] = 'loading';
        api.get<{ project: { id: number; name: string; metadata?: string } }>(`/projects/code/${encodeURIComponent(projectCode)}`)
          .then((response) => {
            const remoteProject = normalizeRemoteProject(response.project);
            if (!remoteProject) throw new Error('项目编码无效');
            const nextView = canvasId ? 'assets' : isProjectViewKey(projectView) ? projectView : 'script';
            setProjectList((list) => {
              const index = list.findIndex((project) => sameProjectIdentity(project, remoteProject));
              const nextProject = index >= 0 ? preferFreshProjectSnapshot(remoteProject, list[index]) : remoteProject;
              const nextList = [...list];
              if (index >= 0) nextList[index] = nextProject;
              else nextList.unshift(nextProject);
              projectListRef.current = nextList;
              activeProjectRef.current = nextProject;
              setActiveProject(nextProject);
              return nextList;
            });
            setView(nextView);
            if (!canvasId && !isProjectViewKey(projectView)) navigate(`/shulu-film/${remoteProject.code}/${nextView}`, { replace: true });
            delete routeProjectLookupRef.current[projectCode];
          })
          .catch(() => {
            routeProjectLookupRef.current[projectCode] = 'missing';
          })
          .finally(() => setRouteProjectLookupVersion((version) => version + 1));
        return;
      }
      if (lookupStatus === 'loading') return;
    }
    if (remoteProjectSyncDone && projectList.length) {
      navigate('/shulu-film', { replace: true });
      setView('projects');
      showToast('未找到该项目，已返回项目列表');
    }
  }, [projectCode, projectView, canvasId, projectList, remoteProjectSyncDone, routeProjectLookupVersion, navigate]);

  const openProject = (project: FilmProject) => {
    goProjectPage(project);
    showToast(`已打开项目「${project.title}」`);
  };

  const createProject = () => {
    const next: FilmProject = {
      localId: createLocalProjectId(),
      code: createProjectCode(),
      title: '未命名项目',
      autoNamed: false,
      style: '未锁定导演风格',
      ratio: '16:9',
      progress: '待填写剧本',
      updated: '刚刚',
      draft: { idea: '', episodes: [], expertStatus: '待填写' },
    };
    projectListRef.current = [next, ...projectListRef.current];
    setProjectList((list) => [next, ...list]);
    goProjectPage(next);
    void saveProjectToServer(next).then((serverId) => {
      showToast(serverId ? '已创建未命名项目，本地和服务器已保存' : '已创建未命名项目，服务器离线时已本地保存');
    });
  };

  const handleAction = (action: 'import' | 'ai') => {
    if (action === 'import') {
      if (view === 'projects') importProjectInputRef.current?.click();
      else showToast(`${current.label}导入入口已打开`);
    }
    else showToast(`智能体已整理「${activeProject.title}」的${current.label}`);
  };

  const normalizeImportedProject = (raw: any, fileName: string, index: number): FilmProject => {
    const project = raw?.project || raw;
    const metadata = project?.metadata && typeof project.metadata === 'string'
      ? (() => { try { return JSON.parse(project.metadata); } catch { return {}; } })()
      : project?.metadata || {};
    return sanitizeFilmProject({
      localId: createLocalProjectId(),
      title: (project?.title || project?.name || metadata.title || `${fileName.replace(/\.[^.]+$/, '') || '导入项目'}${index ? ` ${index + 1}` : ''}`).toString().slice(0, 100),
      autoNamed: project?.autoNamed ?? metadata.autoNamed ?? true,
      style: project?.style || metadata.style || '未锁定导演风格',
      ratio: project?.ratio || metadata.ratio || '16:9',
      progress: project?.progress || metadata.progress || '导入项目',
      updated: '刚刚导入',
      draft: project?.draft || metadata.draft || { idea: '', episodes: [], expertStatus: '待填写' },
    });
  };

  const importLocalProject = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = (Array.isArray(parsed) ? parsed : [parsed])
        .map((item, index) => normalizeImportedProject(item, file.name, index));
      if (!imported.length) {
        showToast('没有找到可导入的项目');
        return;
      }
      projectListRef.current = [...imported, ...projectListRef.current];
      setProjectList((list) => [...imported, ...list]);
      goProjectPage(imported[0]);
      void Promise.all(imported.map((project) => saveProjectToServer(project))).then((ids) => {
        const synced = ids.filter(Boolean).length;
        showToast(synced ? `已导入 ${imported.length} 个项目，并同步 ${synced} 个到服务器` : `已导入 ${imported.length} 个本地项目`);
      });
    } catch {
      showToast('导入失败，请选择有效的项目 JSON 文件');
    }
  };

  const updateProject = (patch: Partial<FilmProject>) => {
    setActiveProject((project) => {
      const targetProject = projectCode
        ? (activeProjectRef.current.code === projectCode
            ? activeProjectRef.current
            : projectListRef.current.find((item) => item.code === projectCode) || project)
        : project;
      const next = sanitizeFilmProject({ ...targetProject, ...patch, updated: patch.updated || '刚刚' });
      activeProjectRef.current = next;
      projectListRef.current = projectListRef.current.map((item) => (sameProjectIdentity(item, targetProject) ? next : item));
      setProjectList((list) => list.map((item) => (sameProjectIdentity(item, targetProject) ? next : item)));
      writeProjectDraftBackup(next.code, next.localId, next.draft);
      void saveProjectToServer(next);
      return next;
    });
  };

  const updateAssetWorkspace = (
    draftPatch: Pick<NonNullable<FilmProject['draft']>, 'assetLibrary' | 'assetCanvas' | 'assetCanvasLists'>,
    options?: { deletedNodeIds?: string[] },
  ) => {
    const currentProject = activeProjectRef.current;
    const currentCanvas = currentProject.draft?.assetCanvas;
    const incomingCanvas = draftPatch.assetCanvas || currentCanvas || { nodes: [], edges: [], groups: [] };
    const incomingCanvasLists = draftPatch.assetCanvasLists || currentProject.draft?.assetCanvasLists || [];
    const deletedNodeIds = new Set(options?.deletedNodeIds || []);
    const protectedCaptureNodes = (currentCanvas?.nodes || []).filter((node) => (
      node.result?.directorDeskCaptureKey && !deletedNodeIds.has(node.id)
    ));
    const protectedCaptureNodeIds = new Set(protectedCaptureNodes.map((node) => node.id));
    const mergedNodes = [...incomingCanvas.nodes];
    protectedCaptureNodes.forEach((node) => {
      if (!mergedNodes.some((item) => item.id === node.id)) mergedNodes.push(node);
    });
    const currentDirectorProjects = new Map((currentCanvas?.nodes || [])
      .filter((node) => node.type === '3D导演台' && node.directorDeskProject)
      .map((node) => [node.id, node.directorDeskProject!]));
    const nextNodes = mergedNodes.map((node) => {
      const currentDirectorProject = currentDirectorProjects.get(node.id);
      if (!currentDirectorProject || node.type !== '3D导演台') return node;
      const currentCaptureCount = currentDirectorProject.cameras.reduce((total, camera) => total + (camera.captures?.length || 0), 0);
      const incomingCaptureCount = node.directorDeskProject?.cameras.reduce((total, camera) => total + (camera.captures?.length || 0), 0) || 0;
      return currentCaptureCount > incomingCaptureCount ? { ...node, directorDeskProject: currentDirectorProject } : node;
    });
    const nextEdges = [...incomingCanvas.edges];
    (currentCanvas?.edges || []).forEach((edge) => {
      if ((protectedCaptureNodeIds.has(edge.from) || protectedCaptureNodeIds.has(edge.to)) && !nextEdges.some((item) => item.id === edge.id)) {
        nextEdges.push(edge);
      }
    });
    const nextCanvas: AssetCanvasState = { ...incomingCanvas, nodes: nextNodes, edges: nextEdges, groups: incomingCanvas.groups || [] };
    const nextCanvasLists = incomingCanvasLists.map((list) => {
      const currentList = currentProject.draft?.assetCanvasLists?.find((item) => item.id === list.id);
      const protectedNodeIds = (currentList?.nodeIds || []).filter((id) => protectedCaptureNodeIds.has(id));
      return protectedNodeIds.length
        ? { ...list, nodeIds: Array.from(new Set([...(list.nodeIds || []), ...protectedNodeIds])) }
        : list;
    });
    const protectedDraftPatch = { ...draftPatch, assetCanvas: nextCanvas, assetCanvasLists: nextCanvasLists };
    const nextProject = sanitizeFilmProject({
      ...currentProject,
      draft: { ...(currentProject.draft || {}), ...protectedDraftPatch },
      progress: '资产库制作中',
      updated: '刚刚',
    });
    activeProjectRef.current = nextProject;
    projectListRef.current = projectListRef.current.map((item) => (sameProjectIdentity(item, currentProject) ? nextProject : item));
    setActiveProject(nextProject);
    setProjectList(projectListRef.current);
    writeProjectDraftBackup(nextProject.code, nextProject.localId, nextProject.draft);
    void saveProjectToServer(nextProject);
  };

  const chooseStyle = (style: string) => {
    updateProject({ style });
    setStyleLibraryOpen(false);
    goProjectView('style');
    showToast(`已切换风格库：${style}`);
  };

  const chooseRatio = (ratio: string) => {
    updateProject({ ratio });
    setRatioMenuOpen(false);
    showToast(`视频比例已切换为 ${ratio}`);
  };

  const renameActiveProject = (title: string, autoNamed = false) => {
    const nextTitle = title.trim() || '未命名项目';
    updateProject({ title: nextTitle, autoNamed });
    showToast(`项目已命名为「${nextTitle}」`);
  };

  const requestDeleteProject = (project: FilmProject) => {
    setDeleteTarget(project);
    setDeleteLocalCopy(true);
  };
  const requestExportProject = (project: FilmProject) => {
    setExportTarget(project);
    setExportOptions(defaultExportOptions);
  };
  const toggleExportOption = (key: keyof ProjectExportOptions) => {
    setExportOptions((current) => ({ ...current, [key]: !current[key] }));
  };
  const exportProjectZip = async () => {
    if (!exportTarget) return;
    if (!Object.values(exportOptions).some(Boolean)) {
      showToast('请至少选择一个导出内容');
      return;
    }
    const zip = new JSZip();
    const root = zip.folder(safeFileName(exportTarget.title)) || zip;
    root.file('项目元信息.json', JSON.stringify(exportTarget, null, 2));
    if (exportOptions.script) root.folder('01-剧本')?.file('剧本_含设定和大纲.txt', projectScriptText(exportTarget));
    if (exportOptions.style) {
      const styleFolder = root.folder('02-风格表');
      styleFolder?.file('导演风格表.txt', projectStyleText(exportTarget));
      styleFolder?.file('导演风格表.json', JSON.stringify(exportTarget.draft?.styleTable || null, null, 2));
    }
    if (exportOptions.storyboard) root.folder('03-分镜表')?.file('分镜表.txt', projectStoryboardText(exportTarget));
    if (exportOptions.assets) root.folder('04-资产')?.file('资产清单.txt', projectAssetsText(exportTarget));
    if (exportOptions.videos) root.folder('05-已生成视频')?.file('视频清单.txt', projectVideosText(exportTarget));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFileName(exportTarget.title)}_项目导出.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
    setExportTarget(null);
    showToast(`已导出「${exportTarget.title}」项目 zip`);
  };

  const confirmDeleteProject = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    if (target.serverId) {
      try {
        await api.del(`/projects/${target.serverId}`);
      } catch {
        showToast('服务器项目删除失败，请稍后重试');
        return;
      }
    }
    setProjectList((list) => {
      const nextList = deleteLocalCopy
        ? list.filter((item) => item.localId !== target.localId)
        : list.map((item) => (
          item.localId === target.localId
            ? { ...item, serverId: undefined, updated: '仅本地保留' }
            : item
        ));
      if (activeProject.localId === target.localId) {
        const nextActive = nextList[0] || projects[0];
        setActiveProject(nextActive);
        goProjectList();
      }
      return nextList;
    });
    setDeleteTarget(null);
    showToast(deleteLocalCopy ? '已删除服务器项目和本地文件' : '已删除服务器项目，本地文件已保留');
  };

  return (
    <main className="filmapp">
      <input
        ref={importProjectInputRef}
        className="script-hidden-file"
        type="file"
        accept=".json,application/json"
        onChange={(event) => {
          void importLocalProject(event.target.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      <header className={`filmapp-top${view === 'projects' ? ' project-list-top' : ''}`}>
        <div className="filmapp-left">
          <button className="filmapp-brand" onClick={() => navigate('/')}>
            <img src="/logo-light.png" alt="公司 logo" />
            <span>枢鹿影元</span>
          </button>
          <button className="filmapp-new top" onClick={createProject}>新建项目</button>
          {view === 'projects' ? (
            <button className="filmapp-back" onClick={() => importProjectInputRef.current?.click()}>导入项目</button>
          ) : (
            <>
              <button className="filmapp-back" onClick={goProjectList}>返回项目列表</button>
              <input
                className="filmapp-title-input"
                aria-label="项目名称"
                value={activeProject.title}
                onChange={(event) => updateProject({ title: event.target.value, autoNamed: true })}
                onBlur={(event) => renameActiveProject(event.currentTarget.value, true)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </>
          )}
        </div>
        {view !== 'projects' && <div className="filmapp-steps" aria-label="工作流导航">
          {workflowSteps.map((step, index) => (
            <button
              key={step.key}
              className={`${view === step.key ? 'active' : ''}${activeStepIndex > index ? ' done' : ''}`}
              onClick={() => goProjectView(step.key)}
            >
              <i />{step.step} {step.label}
            </button>
          ))}
        </div>}
        {view !== 'projects' && <div className="filmapp-meta">
          <div className="filmapp-picker">
            <button
              className={styleLibraryOpen ? 'open' : ''}
              onClick={() => {
                setStyleLibraryOpen(true);
                setRatioMenuOpen(false);
                goProjectView('style');
              }}
            >
              <span>选择风格：{activeProject.style}</span>
            </button>
          </div>
          <div className="filmapp-picker ratio">
            <button
              className={ratioMenuOpen ? 'open' : ''}
              onClick={() => {
                setRatioMenuOpen((open) => !open);
                setStyleLibraryOpen(false);
              }}
            >
              <span>{activeProject.ratio}</span>
            </button>
            {ratioMenuOpen && (
              <div className="filmapp-menu">
                {ratioOptions.map((ratio) => (
                  <button key={ratio} className={activeProject.ratio === ratio ? 'active' : ''} onClick={() => chooseRatio(ratio)}>
                    {ratio}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>}
      </header>

      <div className="filmapp-shell no-side">
        <section className="filmapp-main">
          {view === 'projects' && (
          <div className="filmapp-pagehead project-list-head">
            <div>
              <p>项目列表</p>
              <h1>枢鹿影元项目</h1>
            </div>
            <div className="filmapp-actions">
              <button onClick={() => importProjectInputRef.current?.click()}>导入项目</button>
              <button className="primary" onClick={createProject}>新建项目</button>
            </div>
          </div>
          )}
          {view !== 'projects' && view !== 'script' && (
          <div className="filmapp-pagehead">
            <div>
              <p>{current.step} · 当前页面</p>
              <h1>{current.label}</h1>
            </div>
            {view !== 'storyboard' && (
              <div className="filmapp-actions">
                <button onClick={() => handleAction('import')}>导入</button>
                <button className="primary" onClick={() => handleAction('ai')}>智能整理</button>
              </div>
            )}
          </div>
          )}

          {view === 'projects' && <ProjectsView projects={projectList} activeTitle={activeProject.title} onOpen={openProject} onDelete={requestDeleteProject} onExport={requestExportProject} />}
          {view !== 'projects' && !routeProjectReady && (
            <section className="filmapp-panel">
              <div className="filmapp-panel-head">
                <h2>正在定位项目</h2>
                <span>{projectCode}</span>
              </div>
              <p>正在按项目编号读取对应项目，暂不加载剧本、分镜和资产模块。</p>
            </section>
          )}
          {view === 'script' && routeProjectReady && (
            <ScriptView
              key={activeProject.localId}
              projectLocalId={activeProject.localId}
              projectCode={activeProject.code}
              projectServerId={activeProject.serverId}
              projectTitle={activeProject.title}
              style={activeProject.style}
              styleTable={activeProject.draft?.styleTable}
              ratio={activeProject.ratio}
              draft={activeProject.draft}
              styleOptions={styleOptions}
              ratioOptions={ratioOptions}
              onStyleChange={(style) => updateProject({ style })}
              onRatioChange={(ratio) => updateProject({ ratio })}
              onDraftChange={(draft) => updateProject({
                draft: { ...(activeProjectRef.current.draft || {}), ...draft },
                progress: '剧本草稿',
              })}
              onAutoName={(title) => {
                if (!activeProject.autoNamed && activeProject.title === '未命名项目') renameActiveProject(title, true);
              }}
            />
          )}
          {view === 'style' && routeProjectReady && <StyleView
            selectedStyle={activeProject.style}
            styleTable={activeProject.draft?.styleTable}
            draft={activeProject.draft}
            accountKey={accountKey}
            libraryOpen={styleLibraryOpen}
            onLibraryOpenChange={setStyleLibraryOpen}
            ratio={activeProject.ratio}
            onRatioChange={(ratio) => updateProject({ ratio })}
            locked={activeProject.draft?.styleLocked}
            onSave={(title, table, locked) => {
              updateProject({
                style: title,
                ratio: table.production?.aspectRatio || activeProject.ratio,
                draft: { ...(activeProject.draft || {}), styleTable: table, styleLocked: locked, videoType: table.production?.videoType },
              });
              showToast(locked ? `已锁定导演风格「${title}」` : `已保存导演风格「${title}」`);
            }}
          />}
          {view !== 'projects' && routeProjectReady && (
            <div style={{ display: view === 'storyboard' ? 'contents' : 'none' }}>
              <StoryboardView
                project={activeProject}
                onStoryboardChange={(storyboard, episodeIndex) => {
                  const currentProject = activeProjectRef.current;
                  const episodeKey = `episode-${episodeIndex + 1}`;
                  updateProject({
                    progress: storyboard.finalShots.length ? '分镜确认中' : '分镜草稿',
                    draft: {
                      ...(currentProject.draft || {}),
                      storyboardsByEpisode: {
                        ...(currentProject.draft?.storyboardsByEpisode || {}),
                        [episodeKey]: storyboard,
                      },
                    },
                  });
                }}
                onStoryboardVersionsChange={(storyboardVersions, storyboard, episodeIndex) => {
                  const currentProject = activeProjectRef.current;
                  const episodeKey = `episode-${episodeIndex + 1}`;
                  updateProject({
                    draft: {
                      ...(currentProject.draft || {}),
                      storyboardsByEpisode: {
                        ...(currentProject.draft?.storyboardsByEpisode || {}),
                        [episodeKey]: storyboard,
                      },
                      storyboardVersions,
                    },
                  });
                }}
                onDraftPatch={(draftPatch) => {
                  const currentProject = activeProjectRef.current;
                  updateProject({ draft: { ...(currentProject.draft || {}), ...draftPatch } });
                }}
                onAction={showToast}
              />
            </div>
          )}
          {view === 'assets' && routeProjectReady && !remoteProjectSyncDone && (
            <div className="filmapp-route-loading">正在同步资产画布...</div>
          )}
          {view === 'assets' && routeProjectReady && remoteProjectSyncDone && <AssetsView
            project={activeProject}
            serverSyncReady={remoteProjectSyncDone}
            routeCanvasId={canvasId}
            onCanvasRouteChange={(nextCanvasId) => navigate(`/shulu-film/${projectCode || activeProject.code}/assets/canvas/${encodeURIComponent(nextCanvasId)}`)}
            onCanvasListRoute={() => navigate(`/shulu-film/${projectCode || activeProject.code}/assets`)}
            onProjectPatch={updateAssetWorkspace}
            onAction={(message) => showToast(message)}
          />}
          {view === 'episodes' && routeProjectReady && <EpisodesView
            key={activeProject.localId}
            project={activeProject}
            onProjectPatch={(draftPatch) => {
              const currentProject = activeProjectRef.current;
              updateProject({
                draft: { ...(currentProject.draft || {}), ...draftPatch },
                progress: '分集视频制作中',
              });
            }}
            onAction={(message) => showToast(message)}
          />}
        </section>
      </div>

      {view !== 'projects' && <footer className="filmapp-next">
        <span>{nextCopy(view)}</span>
        <button onClick={() => {
          const next = nextView(view);
          goProjectView(next);
          showToast(`已进入「${views.find((item) => item.key === next)?.label}」`);
        }}>下一步 →</button>
      </footer>}
      {toast && <div className="filmapp-toast">{toast}</div>}
      {deleteTarget && (
        <div className="filmapp-delete-mask" role="dialog" aria-modal="true" aria-label="删除项目确认">
          <section className="filmapp-delete-dialog">
            <h2>删除项目</h2>
            <p>将删除服务器上的「{deleteTarget.title}」项目及其关联文件。这个操作不可恢复。</p>
            <label>
              <input
                type="checkbox"
                checked={deleteLocalCopy}
                onChange={(event) => setDeleteLocalCopy(event.target.checked)}
              />
              同时删除本地文件
            </label>
            <div>
              <button onClick={() => setDeleteTarget(null)}>取消</button>
              <button className="danger" onClick={() => { void confirmDeleteProject(); }}>确认删除</button>
            </div>
          </section>
        </div>
      )}
      {exportTarget && (
        <div className="filmapp-delete-mask" role="dialog" aria-modal="true" aria-label="导出项目">
          <section className="filmapp-delete-dialog filmapp-export-dialog">
            <h2>导出项目</h2>
            <p>选择要打包导出的「{exportTarget.title}」内容，系统会生成 zip 文件。</p>
            <div className="filmapp-export-options">
              {[
                ['script', '剧本', '包含设定、大纲和分集剧本'],
                ['style', '风格表', '导演风格表 txt/json'],
                ['storyboard', '分镜表', '已生成或占位分镜表'],
                ['assets', '资产', '资产清单与状态'],
                ['videos', '已生成视频', '视频清单，后续可接入实际视频文件'],
              ].map(([key, label, desc]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={exportOptions[key as keyof ProjectExportOptions]}
                    onChange={() => toggleExportOption(key as keyof ProjectExportOptions)}
                  />
                  <span>
                    <b>{label}</b>
                    <em>{desc}</em>
                  </span>
                </label>
              ))}
            </div>
            <div>
              <button onClick={() => setExportTarget(null)}>取消</button>
              <button className="primary" onClick={() => { void exportProjectZip(); }}>导出 zip</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function ProjectsView({
  projects,
  activeTitle,
  onOpen,
  onDelete,
  onExport,
}: {
  projects: FilmProject[];
  activeTitle: string;
  onOpen: (project: FilmProject) => void;
  onDelete: (project: FilmProject) => void;
  onExport: (project: FilmProject) => void;
}) {
  return (
    <div className="filmapp-project-grid">
      {projects.map((project, index) => (
        <article className={`filmapp-project-card${activeTitle === project.title ? ' active' : ''}`} key={project.localId}>
          <div className={`filmapp-cover c${index + 1}`}>
            <LineIcon name="film" size={32} />
          </div>
          <div className="filmapp-card-body">
            <h2>{project.title}</h2>
            <p>{project.style} · {project.ratio}</p>
            <div className="filmapp-card-row">
              <span>{project.progress}</span>
              <em>{project.updated}</em>
            </div>
            <div className="filmapp-card-actions">
              <button onClick={() => onOpen(project)}>打开项目</button>
              <button onClick={() => onExport(project)}>导出</button>
              <button className="danger" onClick={() => onDelete(project)}>删除</button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function ScriptView({
  projectLocalId,
  projectCode,
  projectServerId,
  projectTitle,
  style,
  styleTable,
  ratio,
  draft,
  styleOptions,
  ratioOptions,
  onStyleChange,
  onRatioChange,
  onDraftChange,
  onAutoName,
}: {
  projectLocalId: string;
  projectCode?: string;
  projectServerId?: number;
  projectTitle: string;
  style: string;
  styleTable?: StyleTable;
  ratio: string;
  draft?: FilmProject['draft'];
  styleOptions: string[];
  ratioOptions: string[];
  onStyleChange: (style: string) => void;
  onRatioChange: (ratio: string) => void;
  onDraftChange: (draft: NonNullable<FilmProject['draft']>) => void;
  onAutoName: (title: string) => void;
}) {
  const baseEpisodes: ScriptEpisode[] = [
    {
      title: '消失的瞬间',
      scene: '夏日都市街景，正午时分',
      shots: [
        ['镜头1：远景', ['繁华商业街，柏油路面被晒得发白，热浪扭曲空气。', '远处高楼玻璃幕墙反射刺眼阳光。', '行人稀少，都撑着伞或躲在阴影里。']],
        ['镜头2：中景', ['女生自信走在阳光下，穿浅色吊带裙和防晒衫。', '步伐轻盈，与躲闪阳光的路人形成对比。', '额头微汗但神情舒适，像在享受日光浴。']],
        ['镜头3：过肩镜头', ['女生身后，一个撑黑伞的行人正在快步走。']],
        ['镜头4：特写-极速拉伸', ['一道刺目白光从正上方垂直打下。', '黑伞行人在光柱中轮廓迅速模糊、消失。', '伞“啪嗒”落地，衣服飘落在地面。', '路人惊叫四散。']],
        ['镜头5：特写', ['女生回头看了一眼地上的空衣服。', '她只是短暂停顿，随后重新抬头迎着阳光往前走。']],
      ],
    },
    {
      title: '光柱沐浴神秘访客',
      scene: '楼顶天台，午后阳光猛烈',
      shots: [
        ['镜头1：俯拍', ['城市被白光切成明暗分明的几何块。', '女生站在天台边缘，像在等待某个信号。']],
        ['镜头2：中近景', ['一束更细的光柱落在她面前。', '光柱里慢慢浮现出银色轮廓，像一位从阳光里走出的访客。']],
        ['镜头3：特写', ['访客没有五官，胸口有微弱的脉冲亮点。', '女生伸手触碰光斑，空气发出短促震动。']],
        ['镜头4：反打', ['天台门被风吹开，远处传来人群惊呼。', '访客转身看向城市，光柱瞬间扩大。']],
      ],
    },
    {
      title: '喷雾凝盾御UFO',
      scene: '废弃停车场，傍晚',
      shots: [
        ['镜头1：大全景', ['天空出现低空盘旋的黑色飞行器。', '停车场地面被强风卷起纸屑和尘土。']],
        ['镜头2：道具特写', ['女生从包里拿出一支透明喷雾。', '瓶身内的液体像玻璃碎片一样发光。']],
        ['镜头3：动作镜头', ['她向空中喷出雾气，雾气迅速凝成半透明护盾。', '飞行器射出的光束撞上护盾，被折射到空地另一侧。']],
        ['镜头4：低角度', ['护盾映出女生平静的表情。', '她第一次意识到自己并不是普通目击者。']],
      ],
    },
    {
      title: '反转与笑容',
      scene: '清晨街口，阳光重新变柔',
      shots: [
        ['镜头1：静态远景', ['城市恢复平静，街口行人重新出现。', '昨天地上的空衣服不见了，只剩一把黑伞。']],
        ['镜头2：近景', ['女生拾起黑伞，伞柄上浮现出自己的名字。']],
        ['镜头3：反转镜头', ['她抬头，看见昨天消失的路人站在阳光下。', '对方微笑着把一枚光斑递给她。']],
        ['镜头4：收束特写', ['女生终于笑了。', '镜头推近她眼中的光点，光点里是一座尚未出现的城市。']],
      ],
    },
  ];
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const studioTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const episodeSectionRefs = useRef<(HTMLElement | null)[]>([]);
  const activeStreamAbortsRef = useRef<Set<() => void>>(new Set());
  const hasDraft = draft !== undefined;
  const [episodes, setEpisodes] = useState<ScriptEpisode[]>(hasDraft ? (draft?.episodes || []) : baseEpisodes);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [activeEpisode, setActiveEpisode] = useState(0);
  const [scriptMode, setScriptMode] = useState<'upload' | 'ai' | 'canvas'>(draft?.scriptMode || 'ai');
  const [scriptV2, setScriptV2] = useState<ScriptV2State>(draft?.scriptV2 || {
    activeWorkflow: 'creative',
    rewriteInstruction: '保留故事核心与人物关系，强化开场钩子、因果链、人物弧光和集末悬念。',
    analysisTrack: 'auto',
    sourceMode: 'current',
    generationBatchCount: 3,
  });
  const [scriptArchives, setScriptArchives] = useState<ScriptArchive[]>(draft?.scriptArchives || []);
  const [activeScriptArchiveId, setActiveScriptArchiveId] = useState(draft?.activeScriptArchiveId || '');
  const [scriptArchiveRevision, setScriptArchiveRevision] = useState(Number(draft?.scriptArchiveRevision || 0));
  const [archiveNameDialogOpen, setArchiveNameDialogOpen] = useState(false);
  const [archiveNameDraft, setArchiveNameDraft] = useState('');
  const [archiveNotice, setArchiveNotice] = useState('');
  const [idea, setIdea] = useState(hasDraft ? (draft?.idea || '') : '夏日正午，一个不怕阳光的女生目击撑伞路人在白光中消失。');
  const [expertStatus, setExpertStatus] = useState(hasDraft
    ? (draft?.expertStatus ? scriptTaskErrorMessage(draft.expertStatus, '上次剧本任务失败') : '待填写')
    : '待生成');
  const [sessionId, setSessionId] = useState<number | undefined>(draft?.sessionId);
  const [sessionAgentId, setSessionAgentId] = useState<number | undefined>(draft?.agentId);
  const [generating, setGenerating] = useState(false);
  const [referenceFileName, setReferenceFileName] = useState(draft?.referenceFileName || '');
  const [referenceScriptText, setReferenceScriptText] = useState(draft?.referenceScriptText || '');
  const [uploadedScript, setUploadedScript] = useState<UploadedScriptFile | null>(draft?.uploadedScript || null);
  const [pasteDialogOpen, setPasteDialogOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [currentScriptMentioned, setCurrentScriptMentioned] = useState((draft?.idea || '').includes('@当前剧本'));
  const [activeStudioMenu, setActiveStudioMenu] = useState<'style' | 'ratio' | 'count' | 'duration' | 'model' | 'effort' | null>(null);
  const [customStyleMode, setCustomStyleMode] = useState(() => Boolean(style.trim()) && !styleOptions.includes(style));
  const [customStyleDraft, setCustomStyleDraft] = useState(() => (!styleOptions.includes(style) ? style : ''));
  const [episodeCount, setEpisodeCount] = useState(draft?.episodeCount || '10 集');
  const [episodeDuration, setEpisodeDuration] = useState(draft?.episodeDuration || '2 分钟/集');
  const [textModels, setTextModels] = useState<TextModelOption[]>([]);
  const [textModel, setTextModel] = useState(draft?.textModel || 'deepseek-v4-flash');
  const [reasoningEffort, setReasoningEffort] = useState<'high' | 'max'>(draft?.reasoningEffort || 'max');
  const [activeSettingKey, setActiveSettingKey] = useState<ScriptSettingKey | null>(null);
  const [outlineExpanded, setOutlineExpanded] = useState(false);
  const [activeHighlightIndex, setActiveHighlightIndex] = useState<number | null>(null);
  const [worldview, setWorldview] = useState(draft?.worldview || '');
  const [outlinePreflight, setOutlinePreflight] = useState(draft?.outlinePreflight || '');
  const [logicRules, setLogicRules] = useState(draft?.logicRules || '');
  const [propsSetting, setPropsSetting] = useState(draft?.propsSetting || '');
  const [characterSetting, setCharacterSetting] = useState(draft?.characterSetting || '');
  const initialOutlineData = normalizeOutlineAndHighlights(draft?.storyOutline || '', draft?.storyHighlights || []);
  const [storyOutline, setStoryOutline] = useState(initialOutlineData.outline);
  const [storyHighlights, setStoryHighlights] = useState<string[]>(initialOutlineData.highlights);
  const [episodeProductionSettings, setEpisodeProductionSettings] = useState<EpisodeProductionSetting[]>(draft?.episodeProductionSettings || []);
  const [settingViewScope, setSettingViewScope] = useState<'episode' | 'global'>('episode');
  const [settingEpisodeNumber, setSettingEpisodeNumber] = useState(1);
  const styleIsCustom = Boolean(style.trim()) && !styleOptions.includes(style);
  useEffect(() => {
    if (styleIsCustom) {
      setCustomStyleMode(true);
      setCustomStyleDraft(style);
    } else {
      setCustomStyleMode(false);
    }
  }, [style, styleIsCustom]);
  const [foundationConfirmed, setFoundationConfirmed] = useState(draft?.foundationConfirmed ?? Boolean(draft?.episodes?.length));
  const [pendingRuleCards, setPendingRuleCards] = useState<PendingScreenwriterRuleCard[]>(draft?.pendingRuleCards || []);
  const [contextBlocks, setContextBlocks] = useState<ProjectContextBlock[]>(draft?.contextBlocks || []);
  const [generationLock, setGenerationLock] = useState<GenerationLock | undefined>(draft?.generationLock?.active ? draft.generationLock : undefined);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);
  const [progressNow, setProgressNow] = useState(Date.now());
  const episodeCounts = ['4 集', '6 集', '8 集', '10 集', '12 集'];
  const episodeDurations = ['1 分钟/集', '2 分钟/集', '3 分钟/集', '5 分钟/集'];
  const modelOptions = textModels.length ? textModels : [
    { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  ];
  const textModelLabel = (id: string) => {
    if (/pro/i.test(id)) return 'DeepSeek Pro';
    if (/flash/i.test(id)) return 'DeepSeek Flash';
    return modelOptions.find((item) => item.id === id)?.name || id;
  };
  const isGeneratingLocked = generating || Boolean(generationLock?.active);
  useEffect(() => {
    if (!isGeneratingLocked) return undefined;
    const timer = window.setInterval(() => setProgressNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isGeneratingLocked]);
  const elapsedLabel = (start?: number) => {
    if (!start) return '0秒';
    const totalSeconds = Math.max(0, Math.floor((progressNow - start) / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes ? `${minutes}分${seconds.toString().padStart(2, '0')}秒` : `${seconds}秒`;
  };
  const progressLabel = () => {
    if (!isGeneratingLocked) return localizeScriptUiText(expertStatus);
    const progress = generationProgress;
    const elapsed = elapsedLabel(progress?.startedAt || generationLock?.startedAt);
    const silentSeconds = progress?.updatedAt ? Math.floor((progressNow - progress.updatedAt) / 1000) : 0;
    const state = progress?.chars
      ? `已返回 ${progress.chars} 字`
      : silentSeconds >= 8
        ? `深度思考中 ${silentSeconds} 秒`
        : '等待模型输出';
    return localizeScriptUiText([
      progress?.phase || generationLock?.label || expertStatus,
      progress?.detail,
      state,
      `已用时 ${elapsed}`,
    ].filter(Boolean).join(' · '));
  };
  const updateProgress = (phase: string, detail?: string, chars?: number) => {
    setGenerationProgress((previous) => ({
      phase,
      detail,
      chars,
      startedAt: previous?.startedAt || generationLock?.startedAt || Date.now(),
      updatedAt: Date.now(),
    }));
  };
  const startGenerationTask = (label: string) => {
    const startedAt = Date.now();
    setGenerationLock({ active: true, label, startedAt });
    setGenerationProgress({ phase: label, startedAt, updatedAt: startedAt });
    setGenerating(true);
  };
  const finishGenerationTask = () => {
    setGenerating(false);
    setGenerationLock(undefined);
    setGenerationProgress(null);
    activeStreamAbortsRef.current.clear();
  };
  const stopGenerationTask = () => {
    activeStreamAbortsRef.current.forEach((abort) => abort());
    activeStreamAbortsRef.current.clear();
    setGenerating(false);
    setGenerationLock(undefined);
    setGenerationProgress(null);
    setExpertStatus('已停止生成，当前已有内容已保留');
  };
  const durationMinutes = () => {
    const value = Number.parseFloat(episodeDuration.replace(/[^\d.]/g, ''));
    return Number.isFinite(value) && value > 0 ? value : 2;
  };
  const durationTargetText = () => {
    const minutes = durationMinutes();
    const minChars = Math.round(minutes * 450);
    const maxChars = Math.round(minutes * 650);
    return `${minutes} 分钟/集，约 ${minChars}-${maxChars} 个中文剧本文字/集`;
  };
  const applyCustomEpisodeCount = (value: string) => {
    const normalized = value.replace(/[^\d]/g, '');
    if (!normalized) {
      setEpisodeCount('');
      return;
    }
    const count = Math.max(1, Math.min(200, Number.parseInt(normalized, 10)));
    if (Number.isFinite(count)) setEpisodeCount(`${count} 集`);
  };
  const applyCustomDuration = (value: string) => {
    const normalized = value.replace(/[^\d.]/g, '');
    if (!normalized) {
      setEpisodeDuration('');
      return;
    }
    const minutes = Math.max(0.5, Math.min(120, Number.parseFloat(normalized)));
    if (Number.isFinite(minutes)) setEpisodeDuration(`${minutes} 分钟/集`);
  };
  const activateCustomStyle = () => {
    setCustomStyleMode(true);
    const savedCustomStyle = customStyleDraft.trim();
    if (savedCustomStyle) onStyleChange(savedCustomStyle);
  };
  const applyCustomStyle = (value: string) => {
    setCustomStyleMode(true);
    setCustomStyleDraft(value);
    if (value.trim()) onStyleChange(value);
  };
  const finishCustomStyle = () => {
    const normalized = customStyleDraft.trim();
    if (normalized) {
      setCustomStyleDraft(normalized);
      onStyleChange(normalized);
      return;
    }
    setCustomStyleDraft(styleIsCustom ? style : '');
    setCustomStyleMode(styleIsCustom);
  };
  const choosePresetStyle = (value: string) => {
    setCustomStyleMode(false);
    onStyleChange(value);
  };
  const effortLabel = reasoningEffort === 'max' ? '深度思考' : '标准思考';
  const episodeDurationLabel = episodeDuration || '自定义分钟/集';
  const targetEpisodeCount = () => {
    const value = Number.parseInt(episodeCount.replace(/[^\d]/g, ''), 10);
    return Number.isFinite(value) && value > 0 ? value : 1;
  };
  const targetEpisodeMinutes = () => {
    const value = Number.parseFloat(episodeDuration.replace(/[^\d.]/g, ''));
    return Number.isFinite(value) && value > 0 ? value : 3;
  };
  const scriptBatchSize = () => (targetEpisodeMinutes() > 3.5 ? 1 : 2);
  const isLikelyIncompleteEpisode = (episode?: ScriptEpisode) => {
    if (!episode) return true;
    const text = [
      episode.title,
      episode.scene,
      ...(episode.scriptLines || []),
      ...episode.shots.flatMap(([shotTitle, lines]) => [shotTitle, ...lines]),
    ].join('\n').trim();
    return /(?:切至|转至|未完|继续|待续|下一集)[:：]?\s*$/i.test(text) || text.length < 320;
  };
  const episodeBodyText = (episode: ScriptEpisode) => [
    ...(episode.scriptLines || []),
    ...episode.shots.flatMap(([shotTitle, lines]) => [shotTitle, ...lines]),
  ].join('\n').trim();
  const assertEpisodeStructure = (
    result: { title?: string; episodes: ScriptEpisode[] },
    rawContent: string,
    options: { expectedCount?: number; batchRange?: { from: number; to: number }; label?: string; minBodyLength?: number } = {}
  ) => {
    const label = options.label || '剧本';
    const minBodyLength = options.minBodyLength ?? 320;
    const expectedCount = options.expectedCount ?? (options.batchRange ? options.batchRange.to - options.batchRange.from + 1 : undefined);
    const episodesInRange = options.batchRange
      ? result.episodes.filter((episode, index) => {
        const number = episodeNumberFromTitle(episode.title) || index + 1;
        return number >= options.batchRange!.from && number <= options.batchRange!.to;
      })
      : result.episodes;
    if (!episodesInRange.length) throw new Error(`${label}解析失败：没有识别到有效分集，已保留原有内容。`);
    if (expectedCount && episodesInRange.length < expectedCount) {
      throw new Error(`${label}解析不完整：目标 ${expectedCount} 集，识别到 ${episodesInRange.length} 集，已停止覆盖保存。`);
    }
    const seen = new Set<number>();
    episodesInRange.forEach((episode, index) => {
      const number = episodeNumberFromTitle(episode.title) || (options.batchRange ? options.batchRange.from + index : index + 1);
      if (seen.has(number)) throw new Error(`${label}解析异常：第 ${number} 集重复，已停止覆盖保存。`);
      seen.add(number);
      const body = episodeBodyText(episode);
      if (body.length < minBodyLength) throw new Error(`${label}解析异常：第 ${number} 集正文过短或为空，已停止覆盖保存。`);
    });
    const bodies = episodesInRange.map(episodeBodyText);
    const bodyHashes = new Set(bodies.map((text) => hashText(text)));
    if (bodyHashes.size < bodies.length) throw new Error(`${label}解析异常：存在重复分集正文，已停止覆盖保存。`);
    const parsedLength = bodies.join('\n').length;
    const rawLength = rawContent.replace(/```(?:text|markdown|json)?/gi, '').replace(/```/g, '').trim().length || rawContent.trim().length;
    if (rawLength > 1500 && parsedLength < rawLength * 0.55) {
      throw new Error(`${label}解析异常：解析后正文明显少于模型原始输出，已停止覆盖保存。`);
    }
    return { ...result, episodes: episodesInRange };
  };
  const mergeEpisodesByTitle = (base: ScriptEpisode[], patch: ScriptEpisode[]) => {
    const merged = [...base];
    patch.forEach((episode) => {
      const episodeNumber = episodeNumberFromTitle(episode.title);
      const index = episodeNumber ? episodeNumber - 1 : -1;
      if (index >= 0) merged[index] = episode;
      else merged.push(episode);
    });
    return merged.filter(Boolean);
  };
  const settingValues: Record<ScriptSettingKey, string> = { worldview, outlinePreflight, logicRules, propsSetting, characterSetting, storyOutline };
  const settingHasContent = (key: ScriptSettingKey) => Boolean(
    settingValues[key].trim()
    || (key === 'characterSetting' && episodeProductionSettings.some((item) => item.characterSetting.trim()))
    || (key === 'propsSetting' && episodeProductionSettings.some((item) => item.propsSetting.trim()))
  );
  const isEpisodeProductionSettingKey = (key: ScriptSettingKey | null): key is 'characterSetting' | 'propsSetting' => (
    key === 'characterSetting' || key === 'propsSetting'
  );
  const selectedEpisodeProductionSetting = episodeProductionSettings.find((item) => item.episodeNumber === settingEpisodeNumber);
  const episodeProductionSettingValue = (key: 'characterSetting' | 'propsSetting') => (
    selectedEpisodeProductionSetting?.[key] || ''
  );
  const updateEpisodeProductionSetting = (key: 'characterSetting' | 'propsSetting', value: string, source: EpisodeProductionSetting['source'] = 'edited') => {
    setEpisodeProductionSettings((items) => {
      const existing = items.find((item) => item.episodeNumber === settingEpisodeNumber);
      const nextItem: EpisodeProductionSetting = {
        episodeNumber: settingEpisodeNumber,
        episodeTitle: episodes[settingEpisodeNumber - 1]?.title || existing?.episodeTitle || `第 ${settingEpisodeNumber} 集`,
        characterSetting: key === 'characterSetting' ? value : existing?.characterSetting || '',
        propsSetting: key === 'propsSetting' ? value : existing?.propsSetting || '',
        generatedAt: new Date().toISOString(),
        source,
      };
      return [...items.filter((item) => item.episodeNumber !== settingEpisodeNumber), nextItem]
        .sort((a, b) => a.episodeNumber - b.episodeNumber);
    });
    setExpertStatus(`第 ${settingEpisodeNumber} 集${key === 'characterSetting' ? '人物' : '道具'}设定已更新`);
  };
  const copyGlobalSettingToEpisode = (key: 'characterSetting' | 'propsSetting') => {
    const source = settingValues[key].trim();
    if (!source) return;
    updateEpisodeProductionSetting(key, source, 'copied');
  };
  const updateSettingValue = (key: ScriptSettingKey, value: string) => {
    if (key === 'worldview') setWorldview(value);
    if (key === 'outlinePreflight') {
      setOutlinePreflight(value);
      setFoundationConfirmed(false);
    }
    if (key === 'logicRules') setLogicRules(value);
    if (key === 'propsSetting') setPropsSetting(value);
    if (key === 'characterSetting') setCharacterSetting(value);
    if (key === 'storyOutline') {
      setStoryOutline(value);
      setLogicRules('');
      setCharacterSetting('');
      setPropsSetting('');
    }
    setFoundationConfirmed(false);
    setExpertStatus('前置设定已更新');
  };
  const formatCreativeSettings = () => [
    `世界观设定：\n${worldview.trim() || '未填写。请在创作前先根据用户想法建立严谨世界观，并保持全剧一致。'}`,
    `结构校验表：\n${outlinePreflight.trim() || '未生成。请先在大纲生成前完成结构预检，明确核心选择题、人物转变、道具回收和外部压力来源。'}`,
    `故事大纲：\n${storyOutline.trim() || '未生成。请先输出完整全剧大纲，并通过逻辑错误检测后再写剧本。'}`,
    `逻辑规则：\n${logicRules.trim() || '未填写。请根据世界观和全剧大纲明确技术/能力边界、信息差和禁用解法，避免高科技世界使用落后手段或逻辑自相矛盾。'}`,
    `人物设定：\n${characterSetting.trim() || '未填写。请根据世界观、全剧大纲和规则明确主要人物身份、目标、秘密、能力边界、关系和语言/行为准则。'}`,
    `道具设定：\n${propsSetting.trim() || '未填写。请根据世界观、全剧大纲、规则和人物建立关键道具清单、功能、限制、代价和误用风险，后续不得前后矛盾。'}`,
  ].join('\n\n');
  const draftSnapshot = (overrides: Partial<NonNullable<FilmProject['draft']>> = {}): NonNullable<FilmProject['draft']> => ({
    idea,
    episodes,
    expertStatus,
    sessionId,
    agentId: sessionAgentId,
    episodeCount,
    episodeDuration,
    textModel,
    reasoningEffort,
    referenceFileName,
    referenceScriptText,
    worldview,
    outlinePreflight,
    logicRules,
    propsSetting,
    characterSetting,
    storyOutline,
    storyHighlights,
    foundationConfirmed,
    pendingRuleCards,
    contextBlocks,
    generationLock,
    scriptMode,
    uploadedScript,
    scriptV2,
    episodeProductionSettings,
    scriptArchives,
    activeScriptArchiveId: activeScriptArchiveId || undefined,
    scriptArchiveRevision,
    ...overrides,
  });
  const commitDraftSnapshot = (overrides: Partial<NonNullable<FilmProject['draft']>> = {}) => {
    const snapshot = draftSnapshot(overrides);
    writeProjectDraftBackup(projectCode, projectLocalId, snapshot);
    onDraftChange(snapshot);
  };
  const currentScriptArchiveSnapshot = (): ScriptArchiveSnapshot => ({
    idea,
    episodes,
    expertStatus,
    sessionId,
    agentId: sessionAgentId,
    episodeCount,
    episodeDuration,
    textModel,
    reasoningEffort,
    referenceFileName,
    referenceScriptText,
    worldview,
    outlinePreflight,
    logicRules,
    propsSetting,
    characterSetting,
    storyOutline,
    storyHighlights,
    foundationConfirmed,
    pendingRuleCards,
    contextBlocks,
    scriptMode,
    uploadedScript,
    scriptV2,
    episodeProductionSettings,
  });
  const cloneScriptArchiveSnapshot = (snapshot: ScriptArchiveSnapshot): ScriptArchiveSnapshot => (
    JSON.parse(JSON.stringify(snapshot)) as ScriptArchiveSnapshot
  );
  const scriptArchiveFingerprint = (snapshot: ScriptArchiveSnapshot) => hashText(JSON.stringify({
    idea: snapshot.idea,
    episodes: snapshot.episodes,
    episodeCount: snapshot.episodeCount,
    episodeDuration: snapshot.episodeDuration,
    textModel: snapshot.textModel,
    reasoningEffort: snapshot.reasoningEffort,
    referenceFileName: snapshot.referenceFileName,
    referenceScriptText: snapshot.referenceScriptText,
    worldview: snapshot.worldview,
    outlinePreflight: snapshot.outlinePreflight,
    logicRules: snapshot.logicRules,
    propsSetting: snapshot.propsSetting,
    characterSetting: snapshot.characterSetting,
    storyOutline: snapshot.storyOutline,
    storyHighlights: snapshot.storyHighlights,
    foundationConfirmed: snapshot.foundationConfirmed,
    pendingRuleCards: snapshot.pendingRuleCards,
    scriptMode: snapshot.scriptMode,
    uploadedScript: snapshot.uploadedScript,
    scriptV2: snapshot.scriptV2,
    episodeProductionSettings: snapshot.episodeProductionSettings,
  }));
  const hasArchiveableScriptContent = () => Boolean(
    idea.trim()
    || episodes.length
    || worldview.trim()
    || outlinePreflight.trim()
    || logicRules.trim()
    || propsSetting.trim()
    || characterSetting.trim()
    || storyOutline.trim()
    || storyHighlights.length
    || uploadedScript
  );
  const bumpScriptArchiveRevision = () => Math.max(Date.now(), scriptArchiveRevision + 1);
  const showArchiveFeedback = (message: string) => {
    setArchiveNotice(message);
    window.setTimeout(() => setArchiveNotice((current) => (current === message ? '' : current)), 2600);
  };
  const nextScriptArchiveName = () => {
    let index = scriptArchives.length + 1;
    while (scriptArchives.some((archive) => archive.name === `剧本版本 ${index}`)) index += 1;
    return `剧本版本 ${index}`;
  };
  const openScriptArchiveNameDialog = () => {
    if (isGeneratingLocked) return;
    setArchiveNameDraft(nextScriptArchiveName());
    setArchiveNameDialogOpen(true);
  };
  const createScriptArchive = () => {
    const name = archiveNameDraft.trim().slice(0, 60);
    if (!name) return;
    const timestamp = new Date().toISOString();
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `script-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const archive: ScriptArchive = {
      id,
      name,
      createdAt: timestamp,
      updatedAt: timestamp,
      snapshot: cloneScriptArchiveSnapshot(currentScriptArchiveSnapshot()),
    };
    setScriptArchives((items) => [...items, archive]);
    setActiveScriptArchiveId(id);
    setScriptArchiveRevision(bumpScriptArchiveRevision());
    setArchiveNameDialogOpen(false);
    showArchiveFeedback(`已保存「${name}」，大纲、设定和 ${episodes.length} 集剧本均已归档`);
  };
  const saveCurrentScriptArchive = () => {
    if (isGeneratingLocked) return;
    const activeArchive = scriptArchives.find((archive) => archive.id === activeScriptArchiveId);
    if (!activeArchive) {
      openScriptArchiveNameDialog();
      return;
    }
    const timestamp = new Date().toISOString();
    const snapshot = cloneScriptArchiveSnapshot(currentScriptArchiveSnapshot());
    setScriptArchives((items) => items.map((archive) => (
      archive.id === activeArchive.id ? { ...archive, updatedAt: timestamp, snapshot } : archive
    )));
    setScriptArchiveRevision(bumpScriptArchiveRevision());
    showArchiveFeedback(`已更新「${activeArchive.name}」`);
  };
  const applyScriptArchiveSnapshot = (archive: ScriptArchive) => {
    const snapshot = cloneScriptArchiveSnapshot(archive.snapshot);
    const outlineData = normalizeOutlineAndHighlights(snapshot.storyOutline || '', snapshot.storyHighlights || []);
    setIdea(snapshot.idea || '');
    setEpisodes(snapshot.episodes || []);
    setExpertStatus(snapshot.expertStatus
      ? scriptTaskErrorMessage(snapshot.expertStatus, '该档案上次剧本任务失败')
      : '已切换剧本档案');
    setSessionId(snapshot.sessionId);
    setSessionAgentId(snapshot.agentId);
    setEpisodeCount(snapshot.episodeCount || '10 集');
    setEpisodeDuration(snapshot.episodeDuration || '2 分钟/集');
    setTextModel(snapshot.textModel || 'deepseek-v4-flash');
    setReasoningEffort(snapshot.reasoningEffort || 'max');
    setReferenceFileName(snapshot.referenceFileName || '');
    setReferenceScriptText(snapshot.referenceScriptText || '');
    setWorldview(snapshot.worldview || '');
    setOutlinePreflight(snapshot.outlinePreflight || '');
    setLogicRules(snapshot.logicRules || '');
    setPropsSetting(snapshot.propsSetting || '');
    setCharacterSetting(snapshot.characterSetting || '');
    setStoryOutline(outlineData.outline);
    setStoryHighlights(outlineData.highlights);
    setFoundationConfirmed(Boolean(snapshot.foundationConfirmed));
    setPendingRuleCards(snapshot.pendingRuleCards || []);
    setContextBlocks(snapshot.contextBlocks || []);
    setScriptMode(snapshot.scriptMode || 'ai');
    setUploadedScript(snapshot.uploadedScript || null);
    setScriptV2(snapshot.scriptV2 || {
      activeWorkflow: 'creative',
      rewriteInstruction: '保留故事核心与人物关系，强化开场钩子、因果链、人物弧光和集末悬念。',
      analysisTrack: 'auto',
      sourceMode: 'current',
      generationBatchCount: 3,
    });
    setEpisodeProductionSettings(snapshot.episodeProductionSettings || []);
    setActiveEpisode(0);
    setActiveSettingKey(null);
    setActiveHighlightIndex(null);
    setGenerationLock(undefined);
    setGenerationProgress(null);
    setActiveScriptArchiveId(archive.id);
    setScriptArchiveRevision(bumpScriptArchiveRevision());
    showArchiveFeedback(`已切换到「${archive.name}」`);
  };
  const switchScriptArchive = (archiveId: string) => {
    if (!archiveId || archiveId === activeScriptArchiveId || isGeneratingLocked) return;
    const target = scriptArchives.find((archive) => archive.id === archiveId);
    if (!target) return;
    const activeArchive = scriptArchives.find((archive) => archive.id === activeScriptArchiveId);
    const hasUnsavedChanges = activeArchive
      ? scriptArchiveFingerprint(currentScriptArchiveSnapshot()) !== scriptArchiveFingerprint(activeArchive.snapshot)
      : hasArchiveableScriptContent();
    if (hasUnsavedChanges && !window.confirm('当前内容尚未保存到剧本档案。继续切换会用目标档案覆盖当前剧本和全部前置设定，是否继续？')) return;
    applyScriptArchiveSnapshot(target);
  };
  const deleteCurrentScriptArchive = () => {
    if (isGeneratingLocked) return;
    const activeArchive = scriptArchives.find((archive) => archive.id === activeScriptArchiveId);
    if (!activeArchive) return;
    if (!window.confirm(`确认删除剧本档案「${activeArchive.name}」？当前页面内容会保留为未归档工作稿。`)) return;
    setScriptArchives((items) => items.filter((archive) => archive.id !== activeArchive.id));
    setActiveScriptArchiveId('');
    setScriptArchiveRevision(bumpScriptArchiveRevision());
    showArchiveFeedback(`已删除「${activeArchive.name}」，当前内容仍保留在工作稿`);
  };
  useEffect(() => {
    commitDraftSnapshot();
  }, [projectCode, projectLocalId, idea, episodes, expertStatus, sessionId, sessionAgentId, episodeCount, episodeDuration, textModel, reasoningEffort, referenceFileName, referenceScriptText, worldview, outlinePreflight, logicRules, propsSetting, characterSetting, storyOutline, storyHighlights, foundationConfirmed, pendingRuleCards, contextBlocks, generationLock, scriptMode, uploadedScript, scriptV2, episodeProductionSettings, scriptArchives, activeScriptArchiveId, scriptArchiveRevision]);
  useEffect(() => {
    const foundationContent = [
      worldview ? `世界观：\n${worldview}` : '',
      outlinePreflight ? `结构校验表：\n${outlinePreflight}` : '',
      storyOutline ? `故事大纲：\n${storyOutline}` : '',
      storyHighlights.length ? `故事看点：\n${storyHighlights.map((item, index) => `${index + 1}. ${item}`).join('\n')}` : '',
      logicRules ? `逻辑规则：\n${logicRules}` : '',
      characterSetting ? `人物设定：\n${characterSetting}` : '',
      propsSetting ? `道具设定：\n${propsSetting}` : '',
      episodeProductionSettings.length ? `分集人物与道具设定：\n${episodeProductionSettings.map((item) => [
        `第 ${item.episodeNumber} 集${item.episodeTitle ? `《${item.episodeTitle}》` : ''}`,
        item.characterSetting ? `人物：\n${item.characterSetting}` : '',
        item.propsSetting ? `道具：\n${item.propsSetting}` : '',
      ].filter(Boolean).join('\n')).join('\n\n')}` : '',
    ].filter(Boolean).join('\n\n');
    const scriptText = episodes.map(projectEpisodeToText).join('\n\n');
    setContextBlocks((blocks) => {
      let next = blocks;
      next = upsertContextBlock(next, 'user-idea', '用户想法/剧本要求', idea);
      next = upsertContextBlock(next, 'foundation', '创作前置设定与大纲', foundationContent);
      next = upsertContextBlock(next, 'reference-script', referenceFileName ? `参考剧本《${referenceFileName}》` : '参考剧本', referenceScriptText);
      next = upsertContextBlock(next, 'current-script', '当前分集剧本', scriptText, episodeIndexText(episodes));
      return next === blocks ? blocks : next;
    });
  }, [idea, worldview, outlinePreflight, logicRules, propsSetting, characterSetting, storyOutline, storyHighlights, referenceFileName, referenceScriptText, episodes, episodeProductionSettings]);
  useEffect(() => {
    let cancelled = false;
    api.get<{ models: TextModelOption[]; default?: string }>('/models')
      .then((response) => {
        if (cancelled) return;
        setTextModels(response.models || []);
        if (!draft?.textModel && response.default) setTextModel(response.default);
      })
      .catch(() => setTextModels([]));
    return () => { cancelled = true; };
  }, [draft?.textModel]);
  useEffect(() => {
    const target = episodeSectionRefs.current[activeEpisode];
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [activeEpisode]);
  const classifyScript = (text: string) => {
    if (/悬疑|失踪|消失|真相|反转|异常/.test(text)) return '奇幻悬疑短剧';
    if (/爱情|分手|重逢|婚|暗恋/.test(text)) return '都市情感短剧';
    if (/复仇|豪门|背叛|交易|权力/.test(text)) return '强情节爽剧';
    if (/科幻|未来|AI|机器|宇宙|时间/.test(text)) return '近未来科幻剧';
    return `${style} 原创剧集`;
  };
  const scoreScript = (text: string) => Math.min(98, 82 + Math.floor(Math.min(text.trim().length, 1600) / 160));
  const buildKnowledgeEntry = (text: string): KnowledgeEntry => ({
    type: classifyScript(text),
    score: scoreScript(text),
    methods: ['可见动作叙事', '三步铺垫后爆发', '对白带角色立场', '段落结尾留气口'],
  });
  const suggestProjectTitle = (text: string) => {
    const clean = text.replace(/[《》"'“”]/g, '').replace(/\s+/g, '');
    const match = clean.match(/([^。！？；，,.]{2,10})(消失|重逢|复仇|来信|醒来|倒影|秘密|光|雨|梦|城|岛|伞|门)/);
    if (match) return match[0].slice(0, 10);
    if (/阳光|光柱|黑伞|消失/.test(clean)) return '黑伞白光';
    if (/未来|AI|时间/.test(clean)) return '时间回声';
    return `${classifyScript(text).replace(/短剧|剧集|原创/g, '')}计划`.slice(0, 10);
  };
  const saveKnowledgeFromScript = (text: string, label: string) => {
    const entry = buildKnowledgeEntry(text);
    console.debug('[screenwriter-knowledge]', { label, entry });
    return entry;
  };
  const parseAgentEpisodes = (content: string): { title?: string; episodes: ScriptEpisode[] } => {
    const parsed = extractJsonObject<any>(content);
    if (parsed) {
      const rawEpisodes = Array.isArray(parsed?.episodes) ? parsed.episodes : [];
      const parsedEpisodes = rawEpisodes.map((episode: any, index: number) => ({
        title: (episode?.title || `第 ${index + 1} 集`).toString(),
        scene: (episode?.scene || '智能体生成').toString(),
        scriptLines: Array.isArray(episode?.scriptLines)
          ? episode.scriptLines.map((line: unknown) => String(line))
          : String(episode?.content || episode?.script || episode?.text || '').split('\n').map((line) => line.trim()).filter(Boolean),
        agentNotes: Array.isArray(episode?.agentNotes) ? episode.agentNotes.map((note: unknown) => String(note)) : ['由枢鹿影元剧本智能体生成'],
        shots: [],
      })).filter((episode: ScriptEpisode) => episode.scriptLines?.length || episode.shots.length);
      if (parsedEpisodes.length) return { title: parsed?.title, episodes: parsedEpisodes };
    }
    const normalized = content
      .replace(/^\s*```(?:text|markdown)?\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .replace(/\r\n?/g, '\n')
      .trim();
    const allLines = normalized.split('\n');
    const headingPattern = /^\s*(?:#{1,6}\s*)?(?:[-*]\s*)?(?:\*\*)?\s*(?:第\s*[一二两三四五六七八九十\d]+\s*集|Episode\s*\d+)[^\n]*?(?:\*\*)?\s*$/i;
    const starts = allLines
      .map((line, index) => (headingPattern.test(line) ? index : -1))
      .filter((index) => index >= 0);
    const sourceBlocks = starts.length
      ? starts.map((start, index) => allLines.slice(start, starts[index + 1] ?? allLines.length).join('\n').trim()).filter(Boolean)
      : [normalized];
    return {
      episodes: sourceBlocks.map((block, index) => {
        const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
        const heading = lines.find((line) => /第\s*[一二三四五六七八九十\d]+\s*集|Episode\s*\d+/i.test(line)) || lines[0];
        return {
          title: heading?.replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').replace(/[:：]\s*$/, '').slice(0, 48) || `第 ${index + 1} 集`,
          scene: '剧本智能体原格式',
          scriptLines: lines,
          agentNotes: ['按剧本智能体原格式展示'],
          shots: [],
        };
      }),
    };
  };
  const parseStoryFoundation = (content: string) => {
    const parsed = extractJsonObject<any>(content);
    if (parsed) {
      const incomingHighlights = Array.isArray(parsed?.highlights || parsed?.storyHighlights || parsed?.coreHighlights)
        ? (parsed?.highlights || parsed?.storyHighlights || parsed?.coreHighlights).map((item: unknown) => String(item))
        : [];
      const outlineData = normalizeOutlineAndHighlights(
        formatStructuredText(parsed?.outline || parsed?.storyOutline || parsed?.story_outline || parsed?.plotOutline || parsed?.plot_outline || ''),
        incomingHighlights
      );
      return {
        worldview: formatStructuredText(parsed?.worldview || parsed?.world_view || ''),
        outlinePreflight: formatStructuredText(parsed?.outlinePreflight || parsed?.outline_preflight || parsed?.preflight || parsed?.structureCheck || parsed?.structure_check || ''),
        logicRules: formatStructuredText(parsed?.logicRules || parsed?.logic_rules || parsed?.rules || ''),
        propsSetting: formatStructuredText(parsed?.propsSetting || parsed?.props_setting || parsed?.props || ''),
        characterSetting: formatStructuredText(parsed?.characterSetting || parsed?.character_setting || parsed?.characters || ''),
        outline: outlineData.outline,
        highlights: outlineData.highlights,
      };
    }
    const readSection = (labels: string[]) => {
      const labelPattern = labels.join('|');
      const match = content.match(new RegExp(`(?:^|\\n)\\s*(?:#{1,4}\\s*)?(?:${labelPattern})\\s*[:：]?\\s*\\n([\\s\\S]*?)(?=\\n\\s*(?:#{1,4}\\s*)?(?:世界观|逻辑规则|规则|道具设定|道具|人物设定|人物|核心看点|故事看点|看点|故事大纲|剧情大纲|分集大纲|大纲)\\s*[:：]?\\s*\\n|$)`, 'i'));
      return match?.[1]?.trim() || '';
    };
    const outlineData = normalizeOutlineAndHighlights(readSection(['故事大纲', '剧情大纲', '分集大纲', '大纲']), splitHighlightItems(readSection(['核心看点', '故事看点', '看点'])));
    return {
      worldview: readSection(['世界观', '世界观设定']),
      outlinePreflight: readSection(['结构预检表', '结构预检', '大纲前置结构校验', '前置结构校验']),
      logicRules: readSection(['逻辑规则', '规则', '规则设定']),
      propsSetting: readSection(['道具设定', '道具']),
      characterSetting: readSection(['人物设定', '人物']),
      outline: outlineData.outline,
      highlights: outlineData.highlights,
    };
  };
  const parseAuditResult = (content: string) => {
    const jsonText = content.match(/```json\s*([\s\S]*?)```/i)?.[1]
      || content.match(/\{[\s\S]*\}/)?.[0]
      || '';
    if (jsonText) {
      try {
        const parsed = JSON.parse(jsonText);
        const issues = Array.isArray(parsed?.issues)
          ? parsed.issues.map((item: unknown) => String(item)).filter(Boolean)
          : [];
        const ok = issues.length ? false : (typeof parsed?.ok === 'boolean' ? parsed.ok : true);
        const report = [
          ...issues,
          parsed?.repairInstructions ? `修订指令：${parsed.repairInstructions}` : '',
          parsed?.summary ? `总结：${parsed.summary}` : '',
        ].filter(Boolean).join('\n');
        return { ok, report: report || content.trim() };
      } catch {
        /* fall through to text audit */
      }
    }
    const normalized = content.trim();
    const ok = /^(通过|无问题|没有问题|未发现问题|OK)\b/i.test(normalized)
      || (/通过|无明显逻辑问题|未发现/.test(normalized) && !/问题|冲突|漏洞|BUG|bug|矛盾/.test(normalized.replace(/无明显逻辑问题|未发现/g, '')));
    return { ok, report: normalized };
  };
  const runStreamingChat = (payload: Record<string, unknown>, onEvent: Parameters<typeof streamChat>[1]) => {
    let completed = false;
    let wrappedAbort: () => void;
    const abort = streamChat(payload, (event) => {
      if (event.type === 'done' || event.type === 'error') {
        completed = true;
        activeStreamAbortsRef.current.delete(wrappedAbort);
      }
      onEvent(event);
    });
    wrappedAbort = () => {
      if (completed) return;
      completed = true;
      activeStreamAbortsRef.current.delete(wrappedAbort);
      abort();
      onEvent({ type: 'error', error: '用户已停止生成' });
    };
    activeStreamAbortsRef.current.add(wrappedAbort);
    return () => {
      activeStreamAbortsRef.current.delete(wrappedAbort);
      wrappedAbort();
    };
  };
  const streamScreenwriterText = async (
    message: string,
    statusPrefix: string,
    options: { temperature?: number; maxTokens?: number } = {}
  ) => {
    const nextSessionId = await ensureAgentSession();
    let content = '';
    updateProgress(statusPrefix, '等待模型开始输出');
    await new Promise<void>((resolve, reject) => {
      runStreamingChat(
        {
          sessionId: nextSessionId,
          message,
          thinking: true,
          effort: reasoningEffort,
          temperature: options.temperature ?? 0.25,
          maxTokens: options.maxTokens ?? 12000,
          model: textModel,
        },
        (event) => {
          if (event.type === 'content' && event.text) {
            content += event.text;
            updateProgress(statusPrefix, '模型正在返回内容', content.length);
            setExpertStatus(`${statusPrefix}...${content.length} 字`);
          }
          if (event.type === 'done') resolve();
          if (event.type === 'error') reject(new Error(event.error || `${statusPrefix}失败`));
        }
      );
    });
    if (!content.trim()) throw new Error(`${statusPrefix}没有返回内容`);
    return content;
  };
  const ensureAgentSession = async () => {
    const agentsResponse = await api.get<{ agents: { id: number; name: string }[] }>('/agents');
    const screenwriter = agentsResponse.agents.find((agent) => agent.name === '枢鹿影元剧本智能体')
      || agentsResponse.agents.find((agent) => /剧本|screenwriter/i.test(agent.name));
    if (!screenwriter) throw new Error('未找到剧本智能体，请检查后端智能体配置');
    const sessionTitle = `枢鹿影元剧本创作｜${projectTitle || projectCode || projectLocalId}`.slice(0, 100);
    if (sessionId && sessionAgentId === screenwriter.id) {
      if (projectServerId) {
        api.patch(`/sessions/${sessionId}`, { title: sessionTitle, projectId: projectServerId, agentId: screenwriter.id }).catch(() => undefined);
      }
      return sessionId;
    }
    const sessionResponse = await api.post<{ session: { id: number } }>('/sessions', {
      title: sessionTitle,
      agentId: screenwriter.id,
      projectId: projectServerId ?? undefined,
    });
    const nextSessionId = sessionResponse.session.id;
    setSessionId(nextSessionId);
    setSessionAgentId(screenwriter.id);
    return nextSessionId;
  };
  const splitScreenwriterContext = (text: string) => {
    const chunks: string[] = [];
    for (let index = 0; index < text.length; index += SCREENWRITER_CONTEXT_CHUNK_SIZE) {
      chunks.push(text.slice(index, index + SCREENWRITER_CONTEXT_CHUNK_SIZE));
    }
    return chunks;
  };
  const submitScreenwriterContextChunk = async (
    sessionIdValue: number,
    title: string,
    chunk: string,
    index: number,
    total: number
  ) => {
    await new Promise<void>((resolve, reject) => {
      let received = false;
      runStreamingChat(
        {
          sessionId: sessionIdValue,
          message: [
            `【上下文预提交｜${title}｜第 ${index + 1}/${total} 段】`,
            '这是后续剧本创作要使用的上下文片段。请只记住，不要开始创作，不要总结，不要改写；回复“已接收”。',
            chunk,
          ].join('\n\n'),
          thinking: false,
          effort: reasoningEffort,
          temperature: 0.1,
          maxTokens: 200,
          model: textModel,
        },
        (event) => {
          if (event.type === 'content') received = true;
          if (event.type === 'done') resolve();
          if (event.type === 'error') reject(new Error(event.error || `提交${title}第 ${index + 1} 段失败`));
        }
      );
      window.setTimeout(() => {
        if (!received) setExpertStatus(`已提交${title}第 ${index + 1}/${total} 段上下文`);
      }, 100);
    });
  };
  const inlineOrSubmitScreenwriterContext = async (
    sessionIdValue: number,
    title: string,
    text: string
  ) => {
    const clean = text.trim();
    if (!clean) return '';
    if (clean.length <= SCREENWRITER_CONTEXT_INLINE_LIMIT) return `${title}：\n${clean}`;
    const chunks = splitScreenwriterContext(clean);
    for (let index = 0; index < chunks.length; index += 1) {
      setExpertStatus(`正在分段提交${title} ${index + 1}/${chunks.length}`);
      updateProgress('正在提交长上下文', `${title} ${index + 1}/${chunks.length}`);
      await submitScreenwriterContextChunk(sessionIdValue, title, chunks[index], index, chunks.length);
    }
    return `【${title}】已在本会话中分 ${chunks.length} 段预提交。正式创作时必须读取并遵守这些上下文片段。`;
  };
  const submitProjectContext = async (
    sessionIdValue: number,
    key: string,
    title: string,
    content: string,
    index?: string
  ) => {
    const clean = content.trim();
    if (!clean) return '';
    const hash = hashText(clean);
    const existing = contextBlocks.find((block) => block.key === key && block.hash === hash);
    if (existing?.submittedSessions?.[String(sessionIdValue)] === hash) {
      return [
        `【项目上下文引用】${existing.title} v${existing.version} hash=${existing.hash}`,
        existing.index ? `可校验索引：\n${existing.index}` : '',
        '该上下文原文已在本会话提交过；本轮必须按该版本使用，不得假设旧版本。',
      ].filter(Boolean).join('\n');
    }
    const nextBlocks = upsertContextBlock(contextBlocks, key, title, clean, index);
    const nextBlock = nextBlocks.find((block) => block.key === key && block.hash === hash) || {
      key,
      title,
      content: clean,
      hash,
      index,
      version: existing ? existing.version + 1 : 1,
      updatedAt: new Date().toISOString(),
      submittedSessions: {},
    };
    const submitted = await inlineOrSubmitScreenwriterContext(sessionIdValue, `${title} v${nextBlock.version} hash=${hash}`, clean);
    setContextBlocks((blocks) => {
      const updated = upsertContextBlock(blocks, key, title, clean, index);
      return updated.map((block) => block.key === key && block.hash === hash
        ? { ...block, submittedSessions: { ...(block.submittedSessions || {}), [String(sessionIdValue)]: hash } }
        : block);
    });
    return [
      `【项目上下文】${title} v${nextBlock.version} hash=${hash}`,
      index ? `可校验索引：\n${index}` : '',
      submitted,
    ].filter(Boolean).join('\n');
  };
  const applyStoryFoundation = (foundation: ScriptFoundation) => {
    const normalized = normalizeScriptFoundation(foundation);
    if (normalized.worldview) setWorldview(normalized.worldview);
    if (normalized.outlinePreflight) setOutlinePreflight(normalized.outlinePreflight);
    if (normalized.logicRules) setLogicRules(normalized.logicRules);
    if (normalized.propsSetting) setPropsSetting(normalized.propsSetting);
    if (normalized.characterSetting) setCharacterSetting(normalized.characterSetting);
    if (normalized.outline) setStoryOutline(normalized.outline);
    if (normalized.highlights?.length) setStoryHighlights(normalized.highlights);
  };
  const foundationTextFrom = (foundation: ScriptFoundation) => {
    const normalized = normalizeScriptFoundation(foundation);
    return [
      `世界观设定：\n${normalized.worldview || worldview.trim()}`,
      `大纲结构预检：\n${normalized.outlinePreflight || outlinePreflight.trim() || '暂无'}`,
      `故事看点：\n${(normalized.highlights?.length ? normalized.highlights : storyHighlights).map((item, index) => `${index + 1}. ${item}`).join('\n') || '暂无'}`,
      `故事大纲：\n${normalized.outline || storyOutline.trim()}`,
      `逻辑规则：\n${normalized.logicRules || logicRules.trim()}`,
      `人物设定：\n${normalized.characterSetting || characterSetting.trim()}`,
      `道具设定：\n${normalized.propsSetting || propsSetting.trim()}`,
    ].join('\n\n');
  };
  const hasCompleteFoundation = () => Boolean(
      worldview.trim() && logicRules.trim() && propsSetting.trim() && characterSetting.trim() && storyOutline.trim()
  );
  const hasWorldviewAndOutline = () => Boolean(worldview.trim() && storyOutline.trim());
  const visibleSettingTabs = scriptMode === 'ai' && !SCRIPT_STUDIO_V1_VISIBLE
    ? scriptSettingTabs
    : scriptSettingTabs.filter((item) => (
      item.key === 'worldview'
      || item.key === 'outlinePreflight'
      || item.key === 'storyOutline'
      || foundationConfirmed
      || hasCompleteFoundation()
    ));
  const activeSettingTab = scriptSettingTabs.find((item) => item.key === activeSettingKey);
  const mainGenerateLabel = () => {
    if (isGeneratingLocked) return '生成中...';
    if (!hasWorldviewAndOutline()) return '生成世界观与大纲';
    return '根据意见修改大纲';
  };
  const confirmGenerateLabel = () => {
    if (isGeneratingLocked) return '等待中';
    if (!foundationConfirmed || !hasCompleteFoundation()) return '确认大纲，继续设定';
    return episodes.length ? '重新生成剧本' : '生成剧本';
  };
  const confirmGenerateTitle = () => (
    hasCompleteFoundation()
      ? '确认当前大纲和设定，并继续生成剧本'
      : '确认当前大纲，并继续生成规则、人物、道具，再生成剧本'
  );
  useEffect(() => {
    if (activeSettingKey && !visibleSettingTabs.some((item) => item.key === activeSettingKey)) {
      setActiveSettingKey(null);
      setActiveHighlightIndex(null);
    }
  }, [activeSettingKey, visibleSettingTabs]);
  useEffect(() => {
    if (activeSettingKey !== 'storyOutline') setOutlineExpanded(false);
  }, [activeSettingKey]);
  useEffect(() => {
    if (!outlineExpanded) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOutlineExpanded(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [outlineExpanded]);
  const currentFoundation = (): ScriptFoundation => ({
    worldview,
    outlinePreflight,
    logicRules,
    propsSetting,
    characterSetting,
    outline: storyOutline,
    storyOutline,
    highlights: storyHighlights,
  });
  const ensureFoundationForSource = async (sourceText: string) => {
    if (hasCompleteFoundation()) return currentFoundation();
    if (!hasWorldviewAndOutline()) {
      setExpertStatus('当前缺少世界观或大纲，正在先补齐...');
      return generateStoryFoundation(sourceText);
    }
    setExpertStatus('当前缺少规则、人物或道具，正在根据已确认大纲补齐...');
    return generateDerivedSettings(currentFoundation(), sourceText);
  };
  const inferGenerationStart = (sourceText: string): ScriptGenerationStart => {
    const text = sourceText.replace(/\s+/g, '');
    if (!hasWorldviewAndOutline()) return 'settings';
    if (/世界观|规则|逻辑|设定|人物设定|角色设定|道具设定|技术边界|能力边界|改设定|修改设定|重设/.test(text)) return 'settings';
    if (/大纲|剧情结构|故事结构|分集结构|分集大纲|剧情走向|主线|支线|伏笔|反转|节奏|起承转合|改大纲|修改大纲/.test(text)) return 'outline';
    return 'script';
  };
  const generationStartLabel = (start: ScriptGenerationStart) => (
    start === 'settings' ? '设定' : start === 'outline' ? '大纲' : '剧本'
  );
  const hasExistingCreativeWork = () => (
    episodes.length > 0
    || Boolean(worldview.trim())
    || Boolean(logicRules.trim())
    || Boolean(propsSetting.trim())
    || Boolean(characterSetting.trim())
    || Boolean(storyOutline.trim())
  );
  const auditStoryFoundation = async (foundation: ScriptFoundation, sourceText = idea) => {
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，作为设定审校专家审查以下创作前置设定。',
      screenwriterTaskBrief('setting-builder', sourceText),
      '审查优先级：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。',
      ruleGuideFor(sourceText, foundationTextFrom(foundation)),
      '必须逐项检查：',
      '1. 道具设定是否违背世界观或逻辑规则，是否存在万能道具、强行解决问题的道具、无限推进节奏的道具。',
      '2. 人物设定是否违背世界观或逻辑规则，是否存在能力边界自相矛盾、动机不成立、知道不该知道的信息。',
      '3. 道具与人物是否让主角失去必要性；如果某个角色或道具能直接绕过核心问题，就必须判定为 BUG。',
      '4. 生物风险、机械风险、超自然代价、身份限制是否前后一致。',
      '5. 是否命中上方规则卡中的风险项；命中则必须判定为 BUG 或不确定风险。',
      '6. 创作链路是否正确：世界观必须先成立；全剧大纲必须从世界观自然生长；逻辑规则、人物设定、道具设定必须根据世界观和大纲反推建立，不能先有道具/人物再倒逼大纲。',
      '反面样例必须避免：角色说“我一碰虹膜扫描仪，它就会烧毁我的大脑皮层”，但后文又能直接拿掉义眼不死；这说明规则、道具和人物风险冲突，并会让主角变得不必要。',
      '只返回 JSON：{"ok":true/false,"issues":["..."],"repairInstructions":"..."}。如果有任何不确定风险，也要列入 issues。',
      `用户想法/剧本要求：\n${sourceText}`,
      `待审查设定：\n${foundationTextFrom(foundation)}`,
    ].join('\n\n');
    return parseAuditResult(await streamScreenwriterText(message, '设定审查智能体：检查世界观/规则/人物/道具一致性', { temperature: 0.15, maxTokens: 10000 }));
  };
  const repairStoryFoundation = async (
    foundation: ScriptFoundation,
    auditReport: string,
    sourceText = idea
  ) => {
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，根据审查报告修订创作前置设定。',
      screenwriterTaskBrief('setting-builder', sourceText),
      '修订铁律：世界观是最高优先级；全剧大纲服从世界观；逻辑规则、人物设定、道具设定都必须根据世界观和全剧大纲反推建立。不要为了方便剧情而降低规则严谨性。',
      ruleGuideFor(sourceText, foundationTextFrom(foundation), auditReport),
      '必须消除万能道具、强行解法、无限推进节奏道具；所有道具必须有明确功能边界、代价、失败风险和不能做什么。',
      '必须按上方规则卡修复命中的风险，不要把规则卡里的问题用解释性台词保留。',
      '必须消除人物能力/生理风险/技术风险的前后冲突；如果某个角色或道具能让主角不再必要，必须增加限制、代价或改写人物职责。',
      '如果修订影响全剧大纲，必须同步修订受影响的逻辑规则、人物目标/能力边界、道具功能/限制/回收位置；不要只改大纲文字。',
      '只返回 JSON：{"worldview":"...","logicRules":"...","propsSetting":"...","characterSetting":"...","outline":"同步修正后的完整全剧大纲，不写逐集大纲"}。',
      `审查报告：\n${auditReport}`,
      `用户想法/剧本要求：\n${sourceText}`,
      `原设定：\n${foundationTextFrom(foundation)}`,
    ].join('\n\n');
    return parseStoryFoundation(await streamScreenwriterText(message, '设定修复智能体：修正前置设定逻辑错误', { temperature: 0.25, maxTokens: 14000 }));
  };
  const auditStoryOutline = async (foundation: ScriptFoundation, sourceText = idea) => {
    const hasDerivedSettings = Boolean(foundation.logicRules?.trim() && foundation.characterSetting?.trim() && foundation.propsSetting?.trim());
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，作为故事大纲逻辑 BUG 审校专家，审查以下全剧大纲。',
      hasDerivedSettings
        ? '审查优先级：世界观 > 全剧大纲 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。'
        : '当前阶段只生成了世界观和全剧大纲，尚未生成逻辑规则、人物设定、道具设定。请只审查世界观与全剧大纲，不要因为缺少后三项而判错。',
      screenwriterTaskBrief('outline-auditor', sourceText),
      ruleGuideFor(sourceText, foundationTextFrom(foundation)),
      '必须逐项检查：',
      '1. 全剧大纲是否完整覆盖起因、发展、升级、反转、高潮、收束；主线是否连续。',
      '2. 大纲是否已经埋下并计划回收关键伏笔/道具/信息；禁止开场重要物件后续无交代。',
      hasDerivedSettings
        ? '3. 大纲是否存在不符合世界观、规则、人物能力边界、道具限制的推进。'
        : '3. 大纲是否存在不符合世界观、技术/超自然边界、公共常识、禁区与代价的推进。',
      hasDerivedSettings
        ? '4. 是否有某个道具或配角能直接解决核心问题，导致主角不再必要。'
        : '4. 大纲中是否出现未来会变成万能道具/万能角色/主角不必要的风险点；只指出风险，不要求补写人物道具设定。',
      '5. 是否有无代价强行推进、突然新增规则、降智选择、无限推进节奏。',
      '6. 全剧大纲的事件容量是否足以支撑所选分钟数和集数，是否存在主线过薄、只有事件名没有冲突推进。',
      '6A. 是否命中上方规则卡中的具体风险；命中则指出大纲层原因和应改事件链。',
      '7. 是否存在结构预检缺失：核心选择题不清、关键人物缺少目标/利益/转变触发点、关键道具缺少来源/用途/限制/回收、外部压力缺少合法来源和可拍表现。',
      '8. 是否存在剧情硬伤：核心因果不成立、人物选择只为推动剧情、冲突来得廉价、反转靠隐瞒关键信息、高潮没有前置铺垫。',
      '9. 是否存在演出/节奏/处理手法低级：重复同一种推进手段、只靠对白解释、缺少可见动作和选择代价、情绪爆点没有蓄力、每集钩子虚假或断尾。',
      '10. 是否错误使用审美尺子：不要用好莱坞长剧标准否定快节奏爽文短剧，不要用短剧爽点标准否定创意短片或现实主义项目；只检查是否兑现当前项目策略。',
      '修复原则：发现 BUG 不能靠解释性弥补，不能只加一句台词/旁白/备注来合理化；必须回到大纲的因果链、人物目标、道具限制和事件安排中修改。',
      '反面样例：油布包在开场出现但大纲没有安排用途/来源/回收，必须判定为 BUG；虹膜扫描仪会烧毁大脑皮层但后续可摘义眼不死，必须判定为规则冲突 BUG。',
      '只返回 JSON：{"ok":true/false,"issues":["具体问题"],"repairInstructions":"如何修"}。如果有任何不确定风险，也要列入 issues。',
      `用户想法/剧本要求：\n${sourceText}`,
      `创作前置设定与大纲：\n${foundationTextFrom(foundation)}`,
    ].join('\n\n');
    return parseAuditResult(await streamScreenwriterText(message, '大纲审查智能体：检查故事逻辑错误', { temperature: 0.1, maxTokens: 14000 }));
  };
  const repairStoryOutline = async (
    foundation: ScriptFoundation,
    auditReport: string,
    sourceText = idea
  ) => {
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，根据审查报告修订全剧大纲。',
      '当前阶段只允许修订世界观和全剧大纲，不写正式剧本正文，不生成逻辑规则、人物设定、道具设定。',
      '修订顺序：默认保持世界观不变；先修全剧大纲。只有用户明确要求或审查指出世界观本身有冲突时，才允许修改世界观。规则、人物、道具要等用户确认大纲后再生成。',
      screenwriterTaskBrief('outline-auditor', sourceText),
      ruleGuideFor(sourceText, foundationTextFrom(foundation), auditReport),
      '必须保证大纲符合世界观；关键伏笔/关键物件/关键信息必须在全剧大纲里有明确用途和回收规划。',
      '必须补齐结构预检：核心选择题、关键人物目标/利益/转变触发点、关键道具来源/用途/限制/回收、外部压力的合法来源和具体可拍表现。缺一项就改剧情结构。',
      '用户原始梗概不是不可改文本；为了修复逻辑硬伤，可以重排事件、替换不成立的施压方式、降低违法行为严重度、改变人物转变触发点或合并无效道具。',
      '必须保证主角必要性：不能让未来的配角或道具直接绕过核心问题。',
      '必须修复上方规则卡命中的风险，不能保留原样。',
      '禁止解释性弥补：不要用“其实是因为/原来设定是/角色解释说/旁白说明”来遮盖 BUG；必须改剧情和大纲，让因果、铺垫、选择、代价在事件中自然成立。',
      '如果问题来自演出、节奏或处理手法低级，必须在大纲中改推进方式：增加可见行动、选择困境、冲突升级、情绪蓄力、反转前置铺垫和真实钩子。',
      '如核心看点或结构预检因修复而改变，必须同步返回 highlights 和 outlinePreflight；修订后只返回 JSON：{"worldview":"原则上沿用原世界观，必要时才修","outlinePreflight":"修订后的结构预检表","highlights":["修订后的看点"],"outline":"完整全剧大纲，不写逐集大纲"}。不要返回 logicRules、characterSetting、propsSetting。',
      `审查报告：\n${auditReport}`,
      `用户想法/剧本要求：\n${sourceText}`,
      `原前置设定与大纲：\n${foundationTextFrom(foundation)}`,
    ].join('\n\n');
    return parseStoryFoundation(await streamScreenwriterText(message, '大纲修复智能体：修正故事逻辑错误', { temperature: 0.25, maxTokens: 18000 }));
  };
  const mergeOutlineFoundation = (next: ScriptFoundation, fallback: ScriptFoundation = {}): ScriptFoundation => ({
    ...fallback,
    ...next,
    worldview: next.worldview || fallback.worldview || '',
    outline: next.outline || fallback.outline || '',
    highlights: next.highlights?.length ? next.highlights : (fallback.highlights || []),
    outlinePreflight: next.outlinePreflight || fallback.outlinePreflight || '',
  });
  const episodesToPlainText = (items: ScriptEpisode[]) => items.map((episode, index) => [
    episode.title || `第 ${index + 1} 集`,
    episode.scene ? `场景：${episode.scene}` : '',
    ...(episode.scriptLines || []),
    ...episode.shots.flatMap(([shotTitle, lines]) => [shotTitle, ...lines]),
  ].filter(Boolean).join('\n')).join('\n\n');
  const screenwriterStrategyFor = (sourceText = idea) => (
    formatScreenwriterStrategy(
      `${sourceText}\n${style}\n${episodeCount}\n${episodeDuration}`,
      formatStyleTableForPrompt(style, styleTable)
    )
  );
  const screenwriterTaskBrief = (role: ScreenwriterRole, sourceText = idea) => [
    screenwriterRoleBrief(role),
    screenwriterStrategyFor(sourceText),
  ].join('\n\n');
  const ruleGuideFor = (...parts: string[]) => {
    const contextParts = [
      idea,
      referenceScriptText,
      episodeIndexText(episodes),
      formatCreativeSettings(),
      ...parts,
    ];
    const formalRules = selectScreenwriterRuleCards(...contextParts);
    const hasRuleGap = formalRules.length === 0;
    let projectPendingRules = pendingRuleCards;
    if (hasRuleGap) {
      const nextRule = createPendingScreenwriterRuleCard(...contextParts);
      projectPendingRules = pendingRuleCards.some((rule) => rule.title === nextRule.title)
        ? pendingRuleCards
        : [...pendingRuleCards, nextRule];
      if (projectPendingRules !== pendingRuleCards) {
        setPendingRuleCards(projectPendingRules);
      }
    }
    return formatScreenwriterRuleGuide(formalRules, projectPendingRules, hasRuleGap);
  };
  const currentScriptReferenceFor = (sourceText: string) => (
    (currentScriptMentioned || sourceText.includes('@当前剧本')) && episodes.length
      ? `用户已用 @当前剧本 引用当前分集剧本。请把下列现有剧本作为上下文，可续写、改写、补充或按用户要求调整，但不要忽略它：\n${episodesToPlainText(episodes)}`
      : ''
  );
  const auditGeneratedScript = async (
    items: ScriptEpisode[],
    foundation: ScriptFoundation,
    sourceText = idea
  ) => {
    assertEpisodeStructure({ episodes: items }, episodesToPlainText(items), {
      expectedCount: targetEpisodeCount(),
      label: '送审剧本',
    });
    const nextSessionId = await ensureAgentSession();
    const foundationText = foundationTextFrom(foundation);
    const scriptText = episodesToPlainText(items);
    const submittedSourceText = await submitProjectContext(nextSessionId, 'user-idea', '用户想法/剧本要求', sourceText);
    const submittedFoundation = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定', foundationText);
    const submittedScript = await submitProjectContext(nextSessionId, 'audit-script', '待审查剧本', scriptText, episodeIndexText(items));
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，作为剧本逻辑 BUG 审校专家，审查以下分集剧本。',
      '审查优先级：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。',
      screenwriterTaskBrief('screenplay-auditor', sourceText),
      ruleGuideFor(sourceText, foundationText, scriptText),
      '必须逐项检查：',
      '1. 是否有不符合世界观、规则、人物设定、道具设定的片段。',
      '2. 是否有伏笔/道具/信息开场出现后后续没有交代、没有回收、没有承担叙事功能。例如“开场油布包”后续没有交代，必须判定为 BUG。',
      '3. 是否有角色能力、身体风险、技术规则前后矛盾。例如“触碰虹膜扫描仪会烧毁大脑皮层”，但又能摘掉义眼不死，必须判定为 BUG。',
      '4. 是否有某个道具或配角能直接解决核心问题，导致主角不再必要。',
      '5. 是否有突然新增规则、错误使用道具、降智选择、无代价强行推进、无限推进节奏的设定。',
      '6. 每集内容量是否足以支撑所选分钟数，是否有空集、断尾、未完成转场。',
      '6A. 是否命中上方规则卡中的具体风险；命中则指出具体集数/片段和问题层级。',
      '7. 是否存在剧情硬伤：因果链断裂、人物动机不够、冲突廉价、反转无铺垫、高潮靠巧合或新增规则。',
      '8. 是否存在演出/节奏/处理手法低级：只靠台词说明、重复桥段、缺少动作选择、情绪没有蓄力、钩子虚假、场面调度无法服务戏剧冲突。',
      '审查时必须指出硬伤原因出在哪一层：世界观/规则、人物动机、道具限制、大纲因果、分集节奏、场景处理、对白/演出。',
      '重要：BUG 和硬伤不能建议用解释性台词、旁白、备注来弥补；repairInstructions 必须要求修改剧情事件链和大纲安排。',
      '只返回 JSON：{"ok":true/false,"issues":["具体到集数/片段的问题"],"repairInstructions":"如何修，不要泛泛而谈"}。如果有任何不确定风险，也要列入 issues。',
      submittedSourceText,
      submittedFoundation,
      submittedScript,
    ].join('\n\n');
    return parseAuditResult(await streamScreenwriterText(message, '剧本审查智能体：检查剧本逻辑错误', { temperature: 0.1, maxTokens: 14000 }));
  };
  const auditUploadedScriptText = async (scriptText: string, foundation: ScriptFoundation, label: string) => {
    const nextSessionId = await ensureAgentSession();
    const foundationText = foundationTextFrom(foundation);
    const submittedFoundation = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定与大纲', foundationText);
    const submittedScript = await submitProjectContext(nextSessionId, `uploaded-script-${hashText(label)}`, `原始剧本：${label}`, scriptText);
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，作为剧本逻辑 BUG 审校专家，审查用户上传/粘贴的原始剧本。',
      '重要规则：只检查，不改写、不扩写、不润色原文。',
      '审查优先级：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。',
      ruleGuideFor(scriptText, foundationText, label),
      '必须检查：',
      '1. 是否存在不符合世界观、逻辑规则、人物设定、道具设定的片段。',
      '2. 伏笔、关键道具、关键信息是否有铺设、用途和回收；开场重要物件后续无交代必须判定为 BUG。',
      '3. 角色能力、身体风险、技术规则、超自然代价是否前后矛盾。',
      '4. 是否有道具或配角直接解决核心问题，导致主角失去必要性。',
      '5. 是否存在降智推进、突然新增规则、万能道具、无代价强行推进、断尾或未完成转场。',
      '6. 若剧本已有分集，检查每集内容量是否能支撑当前每集分钟数；若未分集，指出适合分集前需要修复的问题。',
      '6A. 检查是否命中上方规则卡中的具体风险。',
      '7. 检查剧情硬伤、演出节奏和处理手法是否低级：只解释不行动、冲突不升级、情绪无蓄力、反转无铺垫、人物选择不成立。',
      '不要建议用解释性补丁修复；后续修订建议必须指向剧情、大纲、人物动机、道具限制或场景处理的真实修改。',
      '只返回 JSON：{"ok":true/false,"issues":["具体问题，尽量标注位置或原文线索"],"repairInstructions":"后续修订建议"}。不要返回修订后的剧本正文。',
      `剧本来源：${label}`,
      `目标集数：${episodeCount}`,
      `每集时长：${episodeDuration}`,
      submittedFoundation,
      submittedScript,
    ].join('\n\n');
    return parseAuditResult(await streamScreenwriterText(message, '上传剧本审查智能体：检查原剧本逻辑错误', { temperature: 0.1, maxTokens: 16000 }));
  };
  const auditScriptIndex = async (
    items: ScriptEpisode[],
    foundation: ScriptFoundation,
    sourceText = idea
  ) => {
    assertEpisodeStructure({ episodes: items }, episodesToPlainText(items), {
      expectedCount: targetEpisodeCount(),
      label: '索引快检剧本',
    });
    const indexText = episodeIndexText(items);
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，先做全剧索引级快检。索引只用于定位风险，不替代原文审查。',
      '检查全剧索引中的世界观、规则、人物变化、关键道具、伏笔、信息流、主角必要性和分集节奏是否出现明显断裂。',
      ruleGuideFor(sourceText, foundationTextFrom(foundation), indexText),
      '如果发现风险，请指出需要拉取原文深检的 affectedEpisodes 和 dependencyEpisodes。',
      '只返回 JSON：{"ok":true/false,"issues":["..."],"repairInstructions":"...","affectedEpisodes":[1],"dependencyEpisodes":[2]}。',
      `用户想法/剧本要求：\n${sourceText}`,
      `创作前置设定：\n${foundationTextFrom(foundation)}`,
      `全剧索引：\n${indexText}`,
    ].join('\n\n');
    return parseAuditResult(await streamScreenwriterText(message, '剧本审查智能体：进行全剧索引快检', { temperature: 0.1, maxTokens: 9000 }));
  };
  const repairGeneratedScript = async (
    items: ScriptEpisode[],
    foundation: ScriptFoundation,
    auditReport: string,
    sourceText = idea
  ) => {
    const nextSessionId = await ensureAgentSession();
    const foundationText = foundationTextFrom(foundation);
    const scriptText = episodesToPlainText(items);
    const submittedSourceText = await submitProjectContext(nextSessionId, 'user-idea', '用户想法/剧本要求', sourceText);
    const submittedFoundation = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定', foundationText);
    const submittedScript = await submitProjectContext(nextSessionId, 'current-script', '当前剧本', scriptText, episodeIndexText(items));
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，根据逻辑 BUG 审查报告修订当前分集剧本。',
      screenwriterTaskBrief('screenplay-auditor', sourceText),
      '修订目标：只修 BUG，不推翻原故事方向；保留集数、标题结构、主要人物关系和中文剧本格式。',
      ruleGuideFor(sourceText, foundationText, auditReport, scriptText),
      '必须修复：伏笔未回收、道具无交代、规则/人物/道具冲突、主角不必要、万能道具、突然规则、错误道具用法、断尾。',
      '必须修复上方规则卡命中的风险，不要用解释补丁保留问题，必须改剧情和大纲安排。',
      '修订铁律：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。若冲突，改剧情或低优先级设定在剧中的表现，不要破坏高优先级规则。',
      '禁止解释性弥补：不要通过新增台词、旁白、备注、临时说明来把 BUG 说圆；必须改剧情事件、人物选择、道具使用条件、伏笔铺设/回收和大纲因果。',
      '如果审查报告指出演出、节奏、处理手法低级，必须重做相关片段的戏剧处理：用可见动作替代说明，用选择困境替代巧合，用递进冲突替代平铺，用前置铺垫替代硬反转。',
      '请直接输出修订后的完整分集剧本，清晰标注“第1集 / 第2集 ...”。不要输出审查解释、分镜、资产或视频提示词。',
      `审查报告：\n${auditReport}`,
      submittedSourceText,
      submittedFoundation,
      submittedScript,
    ].join('\n\n');
    const content = await streamScreenwriterText(message, '剧本修复智能体：修订剧本逻辑错误', { temperature: 0.35, maxTokens: 30000 });
    return assertEpisodeStructure(parseAgentEpisodes(content), content, {
      expectedCount: targetEpisodeCount(),
      label: '修订后剧本',
    });
  };
  const reviseGeneratedScriptByRequest = async (
    items: ScriptEpisode[],
    foundation: ScriptFoundation,
    requestText = idea
  ) => {
    const nextSessionId = await ensureAgentSession();
    const foundationText = foundationTextFrom(foundation);
    const scriptText = episodesToPlainText(items);
    const submittedRequest = await submitProjectContext(nextSessionId, 'user-idea', '用户本次修改要求', requestText);
    const submittedFoundation = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定与大纲', foundationText);
    const submittedScript = await submitProjectContext(nextSessionId, 'current-script', '当前剧本', scriptText, episodeIndexText(items));
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体，根据用户本次修改要求修订当前分集剧本。',
      screenwriterTaskBrief('screenplay-writer', requestText),
      '重要：这不是重新创作。只能从用户要求影响到的片段开始修改，保留无关分集、无关场景、标题结构、主要剧情走向和中文剧本格式。',
      ruleGuideFor(requestText, foundationText, scriptText),
      '如果用户要求只改某一集、某个角色对白、某个结尾、某个伏笔或某段逻辑，只改相关内容；如果要求会影响后续连锁逻辑，可从该处开始修改后续相关片段。',
      '必须遵守世界观、逻辑规则、道具设定、人物设定和故事大纲；不得引入万能道具、突然新增规则、降智推进。',
      '请直接输出修订后的完整分集剧本，清晰标注“第1集 / 第2集 ...”。不要输出审查解释、分镜、资产或视频提示词。',
      submittedRequest,
      submittedFoundation,
      submittedScript,
    ].join('\n\n');
    const content = await streamScreenwriterText(message, '剧本修订智能体：按修改要求修订当前剧本', { temperature: 0.35, maxTokens: 30000 });
    return assertEpisodeStructure(parseAgentEpisodes(content), content, {
      expectedCount: targetEpisodeCount(),
      label: '修改后剧本',
    });
  };
  const reviseOutlineByRequest = async (foundation: ScriptFoundation, requestText = idea) => {
    let nextFoundation: ScriptFoundation = await repairStoryOutline(
      foundation,
      `用户本次要求修改故事大纲/剧情结构：\n${requestText}\n\n请按“世界观 → 全剧大纲 → 逻辑规则 → 人物设定 → 道具设定”的顺序处理。默认保持世界观不变；先修改全剧大纲，然后同步修改与新大纲相关的逻辑规则、人物目标/能力边界、道具功能/限制/回收位置。不要只改大纲文字。`,
      requestText
    );
    nextFoundation = mergeOutlineFoundation(nextFoundation, foundation);
    let outlineAudit = await auditStoryOutline(nextFoundation, requestText);
    let outlineRepairPass = 0;
    while (!outlineAudit.ok) {
      if (outlineRepairPass >= MAX_AUDIT_REPAIR_PASSES) {
        throw new Error(`故事大纲连续修订 ${MAX_AUDIT_REPAIR_PASSES} 轮后仍存在逻辑错误，已停止生成：${outlineAudit.report}`);
      }
      outlineRepairPass += 1;
      setExpertStatus(`检测到大纲修改后仍有逻辑错误，正在第 ${outlineRepairPass} 轮自动修正...`);
      nextFoundation = await repairStoryOutline(nextFoundation, outlineAudit.report, requestText);
      nextFoundation = mergeOutlineFoundation(nextFoundation, foundation);
      outlineAudit = await auditStoryOutline(nextFoundation, requestText);
    }
    applyStoryFoundation(nextFoundation);
    return nextFoundation;
  };
  const generateStoryFoundation = async (sourceText = idea) => {
    const nextSessionId = await ensureAgentSession();
    const submittedReferenceScript = await submitProjectContext(
      nextSessionId,
      'reference-script',
      referenceFileName ? `参考剧本《${referenceFileName}》` : '参考剧本文本',
      referenceScriptText.trim()
    );
    const submittedCurrentScript = await submitProjectContext(nextSessionId, 'current-script-reference', '当前剧本引用', currentScriptReferenceFor(sourceText), episodeIndexText(episodes));
    const submittedSourceText = await submitProjectContext(nextSessionId, 'user-idea', '用户想法/剧本要求', sourceText);
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体。当前只进行第一阶段：根据用户想法建立严谨世界观，并生成全剧大纲。',
      `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
      `视频比例：${ratio}`,
      `集数：${episodeCount}`,
      `每集时长：${episodeDuration}`,
      screenwriterTaskBrief('world-builder', sourceText),
      screenwriterRoleBrief('structure-diagnostician'),
      screenwriterRoleBrief('outline-writer'),
      `已有前置设定，可在不推翻用户明确设定的前提下补完与修正：\n${formatCreativeSettings()}`,
      referenceFileName ? `已上传参考剧本：${referenceFileName}。可参考其类型、情节推进、角色处理和反转方式。` : '',
      submittedReferenceScript,
      submittedCurrentScript,
      ruleGuideFor(sourceText, referenceScriptText, formatCreativeSettings()),
      '本阶段前台只沉淀两类内容：1 世界观设定；2 故事大纲。可以返回 outlinePreflight 供系统审查，但不要把结构预检表写进大纲正文。不要生成逻辑规则、人物设定、道具设定，这三项必须等用户确认大纲后再生成。',
      '创作顺序铁律：先建立世界观，再制作全剧大纲。不要先设计道具/角色/规则再倒逼大纲。若发生冲突，优先级为：世界观 > 全剧大纲 > 剧情便利。',
      '世界观要求：故事相关设定必须严谨，包含时代/社会结构/技术或超自然规则/公共常识/禁区/代价/信息差。',
      '大纲前置结构校验：正式写大纲前，必须先按上方“项目创作策略”完成结构预检表。预检表至少包含：1 当前作品类型/受众/节奏密度判断；2 核心选择题或核心体验；3 每个关键人物的目标、利益、恐惧、转变触发事件；4 每个关键道具/信息的来源、用途、限制、回收；5 外部压力的合法来源、具体可拍表现和边界；6 原始输入中必须重构或替换的逻辑风险。',
      '用户原始梗概不是不可改文本。若原始事件存在动机不成立、违法程度过重但代价过轻、反派权力来源不清、关键道具突兀、人物转变无触发点等问题，必须在生成大纲前直接重构事件链，而不是照抄后再解释。',
      '看点设计要求：独立生成至少 5 个可拍、可感知、能吸引观众继续看的核心看点。每个看点用 1-2 句话写清观众好奇点、戏剧冲突、视觉/动作呈现方式、情绪价值和对应回收位置。',
      '大纲生成方法：必须先根据结构预检表和核心看点组合剧情走向，再制作全剧大纲；不要只顺着设定平铺事件，要让主线有清晰看点、选择压力、真实钩子和持续吸引力。',
      `故事大纲要求：只写简洁全剧大纲，暂不写逐集大纲，也不要把看点列表重复写进大纲正文。大纲控制在 600-1000 字，覆盖约 ${targetEpisodeCount()} 集的整体容量，明确起因、发展、升级、反转、高潮、收束、关键道具/信息使用、伏笔铺设和回收；大纲阶段必须提前规划关键伏笔和道具回收，不能等写剧本时临时补。`,
      '命中规则卡的风险必须在世界观和全剧大纲阶段提前规避，不要等剧本写完后再解释。',
      '情节推进要求：给出几个符合世界观的巧妙推进手段，必须能从设定自然生长出来，不能靠误会、降智、巧合、万能道具、错误道具用法、突然新增规则硬推。',
      '请优先返回 JSON：{"worldview":"...","outlinePreflight":"结构预检表，供系统审查，不要写进大纲正文","highlights":["看点1","看点2"],"outline":"简洁全剧大纲，不写逐集大纲，不重复看点列表"}。不要返回 logicRules、characterSetting、propsSetting。如果无法返回 JSON，也必须用清晰标题分段。',
      submittedSourceText,
    ].filter(Boolean).join('\n\n');
    let content = '';
    updateProgress('世界观智能体：建立故事边界', '随后由大纲智能体生成全剧大纲');
    await new Promise<void>((resolve, reject) => {
      runStreamingChat(
        {
          sessionId: nextSessionId,
          message,
          thinking: true,
          effort: reasoningEffort,
          temperature: 0.55,
          maxTokens: 16000,
          model: textModel,
        },
        (event) => {
          if (event.type === 'content' && event.text) {
            content += event.text;
            updateProgress('世界观/大纲智能体：正在返回内容', '建立世界观、看点和全剧大纲', content.length);
            setExpertStatus(`世界观/大纲智能体正在生成...${content.length} 字`);
          }
          if (event.type === 'done') resolve();
          if (event.type === 'error') reject(new Error(event.error || '前置设定生成失败'));
        }
      );
    });
    if (!content.trim()) throw new Error('智能体没有返回前置设定');
    let foundation: ScriptFoundation = parseStoryFoundation(content);
    foundation = mergeOutlineFoundation(foundation);
    if (!foundation.outline?.trim()) {
      setExpertStatus('前置设定缺少故事大纲，正在自动补写大纲...');
      foundation = await repairStoryOutline(foundation, '缺少完整全剧大纲。请只补写全剧大纲，不写逐集大纲。', sourceText);
      foundation = mergeOutlineFoundation(foundation);
    }
    let outlineAudit = await auditStoryOutline(foundation, sourceText);
    let outlineRepairPass = 0;
    while (!outlineAudit.ok) {
      if (outlineRepairPass >= MAX_AUDIT_REPAIR_PASSES) {
        throw new Error(`故事大纲连续修订 ${MAX_AUDIT_REPAIR_PASSES} 轮后仍存在逻辑错误，已停止生成：${outlineAudit.report}`);
      }
      outlineRepairPass += 1;
      updateProgress('大纲修复智能体：自动修正大纲', `第 ${outlineRepairPass} 轮 / 最多 ${MAX_AUDIT_REPAIR_PASSES} 轮`);
      setExpertStatus(`检测到故事大纲逻辑错误，正在第 ${outlineRepairPass} 轮自动修正...`);
      foundation = await repairStoryOutline(foundation, outlineAudit.report, sourceText);
      foundation = mergeOutlineFoundation(foundation);
      outlineAudit = await auditStoryOutline(foundation, sourceText);
    }
    applyStoryFoundation(foundation);
    return foundation;
  };
  const generateDerivedSettings = async (foundation: ScriptFoundation, sourceText = idea) => {
    const nextSessionId = await ensureAgentSession();
    const baseFoundation = {
      worldview: foundation.worldview || worldview,
      outline: foundation.outline || storyOutline,
    };
    const submittedFoundation = await submitProjectContext(nextSessionId, 'world-outline', '已确认世界观和全剧大纲', foundationTextFrom(baseFoundation));
    const message = [
      '请调用枢鹿影元 screenwriter 剧本智能体。用户已经确认世界观和全剧大纲，现在进入第二阶段：根据已确认内容生成逻辑规则、人物设定、道具设定。',
      '严格禁止修改已确认的世界观和全剧大纲；若发现严重冲突，只能在返回内容中用一句“需要用户重新确认大纲”说明风险，但仍不得私自改大纲。',
      `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
      `视频比例：${ratio}`,
      `集数：${episodeCount}`,
      `每集时长：${episodeDuration}`,
      screenwriterTaskBrief('setting-builder', sourceText),
      ruleGuideFor(sourceText, foundationTextFrom(baseFoundation)),
      '生成顺序：1 逻辑规则；2 人物设定；3 道具设定。',
      '逻辑规则要求：根据世界观和全剧大纲明确能力边界、技术边界、角色已知信息、禁用解法、不能出现的逻辑漏洞。',
      '人物要求：根据世界观、全剧大纲和逻辑规则生成主要人物身份、目标、秘密、能力边界、关系、台词风格、行为准则。人物不能脱离大纲承担无来源功能。',
      '道具要求：根据世界观、全剧大纲、逻辑规则和人物生成关键道具的来源、叙事用途、功能、限制、代价、误用风险、使用条件、不能做什么。禁止万能道具、强行解决问题的道具、无限推进节奏道具。',
      '返回 JSON：{"worldview":"沿用已确认世界观","outline":"沿用已确认全剧大纲","logicRules":"...","characterSetting":"...","propsSetting":"..."}。',
      `用户想法/剧本要求：\n${sourceText}`,
      submittedFoundation,
    ].join('\n\n');
    let foundationWithDerived = parseStoryFoundation(await streamScreenwriterText(message, '设定智能体：根据确认大纲生成规则/人物/道具', { temperature: 0.25, maxTokens: 14000 }));
    foundationWithDerived = {
      ...foundationWithDerived,
      worldview: baseFoundation.worldview,
      outline: baseFoundation.outline,
    };
    let audit = await auditStoryFoundation(foundationWithDerived, sourceText);
    let repairPass = 0;
    while (!audit.ok) {
      if (repairPass >= MAX_AUDIT_REPAIR_PASSES) {
        throw new Error(`规则/人物/道具连续修订 ${MAX_AUDIT_REPAIR_PASSES} 轮后仍存在逻辑冲突，已停止生成：${audit.report}`);
      }
      repairPass += 1;
      updateProgress('设定修复智能体：自动修正规则/人物/道具', `第 ${repairPass} 轮 / 最多 ${MAX_AUDIT_REPAIR_PASSES} 轮`);
      setExpertStatus(`检测到规则/人物/道具存在冲突，正在第 ${repairPass} 轮自动修正...`);
      foundationWithDerived = await repairStoryFoundation(foundationWithDerived, audit.report, sourceText);
      foundationWithDerived = {
        ...foundationWithDerived,
        worldview: baseFoundation.worldview,
        outline: baseFoundation.outline,
      };
      audit = await auditStoryFoundation(foundationWithDerived, sourceText);
    }
    applyStoryFoundation(foundationWithDerived);
    return foundationWithDerived;
  };
  const generateUploadedScriptFoundation = async (scriptText: string, label: string) => {
    const nextSessionId = await ensureAgentSession();
    const submittedScript = await submitProjectContext(nextSessionId, `uploaded-source-${hashText(label)}`, label, scriptText);
    const message = [
      '请调用枢鹿影元“上传剧本理解智能体”。本任务只用于理解用户上传的成稿剧本，不是 AI 生剧本，不允许创作新剧情。',
      screenwriterRoleBrief('upload-understander'),
      '任务目标：根据原剧本提取世界观、逻辑规则、道具设定、人物设定、故事大纲，作为后续分镜/风格/资产理解参考。',
      '严格限制：不得改写、补写、扩写、润色原剧本；不得为了解释 BUG 自行新增设定；如果原剧本没有明确内容，只能用“原文未明确”标注。',
      '大纲要求：大纲必须是对原剧本实际剧情的全剧归纳，而不是新创作。即使原剧本已有分集，也只输出全剧大纲，不输出逐集/段落大纲。',
      '看点要求：独立列出原剧本已经具备的核心看点，只能从原文中归纳，不能新造卖点。每个看点写明对应原文位置或剧情段落。',
      '返回 JSON：{"worldview":"...","logicRules":"...","propsSetting":"...","characterSetting":"...","highlights":["原剧本看点1","原剧本看点2"],"outline":"原剧本简洁全剧大纲"}。',
      `剧本来源：${label}`,
      submittedScript,
    ].join('\n\n');
    const content = await streamScreenwriterText(message, '上传理解智能体：提取原剧本设定和大纲', {
      temperature: 0.15,
      maxTokens: 16000,
    });
    if (!content.trim()) throw new Error('上传剧本理解智能体没有返回设定和大纲');
    const foundation = parseStoryFoundation(content);
    applyStoryFoundation(foundation);
    setFoundationConfirmed(true);
    return foundation;
  };
  const segmentUploadedScriptOnly = async (scriptText: string, label: string) => {
    if (!hasExplicitEpisodeMarkers(scriptText)) {
      return assertEpisodeStructure({ episodes: [episodeFromSingleScript(scriptText, label)] }, scriptText, {
        label: '上传剧本原文归档',
        minBodyLength: 30,
      });
    }
    const nextSessionId = await ensureAgentSession();
    const submittedScript = await submitProjectContext(nextSessionId, `uploaded-segment-${hashText(label)}`, label, scriptText);
    const message = [
      '请调用枢鹿影元“上传剧本拆集智能体”。本智能体只有拆集功能，不是 AI 生剧本。',
      screenwriterRoleBrief('upload-segmenter'),
      '核心铁律：完全不改原剧本内容。不改写、不扩写、不润色、不补对白、不补动作、不调整剧情逻辑。',
      '任务：只根据原文已有“第N集/第N章/EP”等明确分集标记拆分。没有明确分集标记时必须作为第1集整体归档，禁止按场景、段落、页码或剧情节拍拆成多集。',
      '输出要求：清晰标注第1集、第2集……；每集正文尽量逐行保留原文。可以补充 episode title 和 scene 作为归档标题，但 scriptLines 必须是原文内容，不要改写句子。',
      '不要输出设定、大纲、审查报告、分镜、资产、视频提示词。不要调用 AI 生剧本创作逻辑。',
      '如果原文不足以拆成用户选择的集数，不要硬拆空集，按原文自然可拆数量输出。',
      `剧本来源：${label}`,
      submittedScript,
    ].join('\n\n');
    const content = await streamScreenwriterText(message, '上传拆集智能体：按原文自动拆集', {
      temperature: 0.05,
      maxTokens: 30000,
    });
    if (!content.trim()) throw new Error('上传剧本拆集智能体没有返回分集内容');
    return assertEpisodeStructure(parseAgentEpisodes(content), content, {
      label: '上传剧本原文拆集',
      minBodyLength: 30,
    });
  };
  const runScreenwriterAgent = async (
    sourceText = idea,
    mode: 'create' | 'segment' = 'create',
    foundationOverride?: ScriptFoundation,
    batchRange?: { from: number; to: number; previousEpisodes?: ScriptEpisode[] }
  ) => {
    if (mode === 'segment' && !hasExplicitEpisodeMarkers(sourceText)) {
      return assertEpisodeStructure({ episodes: [episodeFromSingleScript(sourceText, '用户上传/粘贴的原剧本')] }, sourceText, {
        label: '上传剧本原文归档',
        minBodyLength: 30,
      });
    }
    const nextSessionId = await ensureAgentSession();
    const creativeSettingsText = foundationOverride ? foundationTextFrom(foundationOverride) : formatCreativeSettings();
    const submittedCreativeSettings = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定', creativeSettingsText);
    const submittedReferenceScript = await submitProjectContext(
      nextSessionId,
      'reference-script',
      referenceFileName ? `参考剧本《${referenceFileName}》` : '参考剧本文本',
      referenceScriptText.trim()
    );
    const submittedCurrentScript = await submitProjectContext(nextSessionId, 'current-script-reference', '当前剧本引用', currentScriptReferenceFor(sourceText), episodeIndexText(episodes));
    const previousBatchScript = batchRange?.previousEpisodes?.length
      ? batchRange.previousEpisodes.map((episode, index) => episodeToText(episode, index)).join('\n\n')
      : '';
    const submittedPreviousBatchScript = await submitProjectContext(nextSessionId, `previous-batch-${batchRange?.from || 1}`, '已生成前文剧本', previousBatchScript, episodeIndexText(batchRange?.previousEpisodes || []));
    const submittedSourceText = await submitProjectContext(
      nextSessionId,
      mode === 'segment' ? 'uploaded-source-script' : 'user-idea',
      mode === 'segment' ? '用户上传/粘贴的原剧本' : '用户想法/剧本要求',
      sourceText
    );
    const message = [
      mode === 'segment'
        ? '请调用枢鹿影元 screenwriter 剧本智能体，对用户提供的完整剧本进行分集整理。'
        : '请调用枢鹿影元 screenwriter 剧本智能体进行专业剧本创作。',
      `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
      `视频比例：${ratio}`,
      `集数：${episodeCount}`,
      `每集时长：${episodeDuration}`,
      `每集内容量目标：${durationTargetText()}。`,
      screenwriterTaskBrief(mode === 'segment' ? 'upload-segmenter' : 'screenplay-writer', sourceText),
      submittedCreativeSettings,
      ruleGuideFor(sourceText, creativeSettingsText, referenceScriptText),
      mode === 'create' ? '剧本必须严格根据已经通过 BUG 检测的故事大纲和逐集大纲展开。不得绕开大纲另起剧情；若发现大纲中的伏笔、道具、人物职责，在剧本中必须铺设、使用并回收。' : '',
      '创作硬要求：必须严格遵守上一步生成/确认的世界观、逻辑规则、道具设定、人物设定。设定优先级为：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。低优先级不得和高优先级冲突；若冲突，必须让剧情或低优先级设定让步。',
      '道具硬限制：禁止出现能够强行解决核心问题的万能道具；禁止出现无代价、无冷却、无限次数、无限范围、无限信息获取、无限推进节奏的道具。道具只能制造选择、代价、限制和局部突破，不能替代人物决策与冲突推进。',
      '必须遵守本次动态规则卡；命中风险时直接改剧情设计，不要用台词或旁白解释保留问题。',
      '情节推进要求：推进手段必须巧妙且符合世界观，从规则限制、道具代价、人物目标、信息差和冲突选择中自然生长；禁止靠降智、无理由巧合、错误使用道具、万能道具、突然新增规则来推进。',
      referenceFileName ? `已上传参考剧本：${referenceFileName}。请参考其类型、情节推进、角色处理和反转方式；若想法里明确要求参考元素，以想法为准。` : '',
      submittedReferenceScript,
      submittedCurrentScript,
      submittedPreviousBatchScript,
      mode === 'segment' ? '重要规则：只做分集、标题和结构归档，不改写、不扩写、不润色原剧本内容；scriptLines 必须尽量保留原文行。' : '',
      mode === 'segment' ? '拆集边界：只有原文存在明确“第N集/第N章/EP”等分集标记时才允许拆成多集；如果没有明确分集标记，必须整体作为第1集归档，禁止按场景、段落、剧情节拍或时长目标硬拆。' : '',
      '分集逻辑：短剧默认每集约 2-3 分钟；若用户在输入中明确写了“多少集 / 每集多少分钟”，优先遵循用户文本；否则遵循上面的集数、每集时长与内容量目标。必须按每集分钟数决定每集内容量，保证每一集有完整起承转合、冲突推进和结尾钩子。若原剧本文本不足以撑满目标集数或时长，不要硬拆成空集，应减少分集或提示内容不足。',
      mode === 'create' && batchRange
        ? `批次生成要求：本批只输出第${batchRange.from}集到第${batchRange.to}集，必须严格承接已生成前文和完整大纲。不要输出第${batchRange.from}集之前或第${batchRange.to}集之后的正文。若第${batchRange.to}集不是最终集，结尾必须有真实钩子；若是最终集，必须明确收束。`
        : '',
      mode === 'create' && /短片|奇妙的一天|一天|旅馆入住|入住旅馆/.test(sourceText)
        ? '短片边界：用户需求偏向“一个奇妙的一天/体验式短片”。除非用户明确要求悬疑长线、寻亲、拯救城市或连续剧，不要擅自扩展成父亲失踪、城市危机、钥匙谜题、组织阴谋等长线主线；重点应放在当天所见、所遇、互动和最终入住的完整体验。'
        : '',
      mode === 'create' && !batchRange ? `完整性要求：本次必须输出完整 ${targetEpisodeCount()} 集，必须从第1集连续写到第${targetEpisodeCount()}集；最后一集必须有明确收束或钩子，禁止以“切至：”“继续”“待续”作为最终结尾。` : '',
      '禁止调用或输出导演风格、分镜、资产、视频提示词等影视制作链路；本次只输出剧本创作/分集内容。',
      '输出以 screenwriter 剧本智能体的专业格式为准，必须清晰标注“第1集 / 第2集 ...”，并保留中文剧本格式：场景标题、动作描写、角色名、括号提示、对白、转场。可以返回 JSON，但不是必须。',
      '不要使用示例旧剧情。',
      submittedSourceText,
    ].filter(Boolean).join('\n\n');

    let content = '';
    updateProgress(mode === 'segment' ? '上传拆集智能体：按原文分集' : '剧本智能体：生成分集剧本', batchRange ? `第${batchRange.from}-${batchRange.to}集` : '等待模型开始输出');
    await new Promise<void>((resolve, reject) => {
      runStreamingChat(
        {
          sessionId: nextSessionId,
          message,
          thinking: true,
          effort: reasoningEffort,
          temperature: 0.7,
          maxTokens: 30000,
          model: textModel,
        },
        (event) => {
          if (event.type === 'content' && event.text) {
            content += event.text;
            updateProgress('剧本智能体：正在返回内容', '分集剧本生成中', content.length);
            setExpertStatus(`剧本智能体生成中...${content.length} 字`);
          }
          if (event.type === 'done') resolve();
          if (event.type === 'error') reject(new Error(event.error || '智能体生成失败'));
        }
      );
    });
    if (!content.trim()) throw new Error('智能体没有返回剧本内容');
    const parsed = parseAgentEpisodes(content);
    return assertEpisodeStructure(parsed, content, {
      expectedCount: mode === 'create' ? (batchRange ? batchRange.to - batchRange.from + 1 : targetEpisodeCount()) : undefined,
      batchRange,
      label: mode === 'segment' ? '上传剧本分集' : '生成剧本',
      minBodyLength: mode === 'segment' ? 80 : 320,
    });
  };
  const runScreenwriterAgentBatched = async (sourceText = idea, foundationOverride?: ScriptFoundation) => {
    const targetCount = targetEpisodeCount();
    const batchSize = scriptBatchSize();
    let merged: ScriptEpisode[] = [];
    let title: string | undefined;
    let from = 1;
    while (from <= targetCount) {
      const to = Math.min(targetCount, from + batchSize - 1);
      updateProgress('剧本智能体：分批创作剧本', `第 ${from}-${to} 集 / 共 ${targetCount} 集`);
      setExpertStatus(`正在分批创作剧本第 ${from}-${to} 集（共 ${targetCount} 集）...`);
      try {
        const result = await runScreenwriterAgent(sourceText, 'create', foundationOverride, {
          from,
          to,
          previousEpisodes: merged,
        });
        if (result.title && !title) title = result.title;
        merged = mergeEpisodesByTitle(merged, result.episodes);
        from = to + 1;
      } catch (error: any) {
        const message = error?.message || '';
        if (batchSize > 1 && to > from && OUTPUT_EXHAUSTED_PATTERN.test(message)) {
          setExpertStatus(`第 ${from}-${to} 集批次输出额度不足，正在自动改为单集生成第 ${from} 集...`);
          updateProgress('剧本智能体：改为单集生成', `第 ${from} 集`);
          const single = await runScreenwriterAgent(sourceText, 'create', foundationOverride, {
            from,
            to: from,
            previousEpisodes: merged,
          });
          if (single.title && !title) title = single.title;
          merged = mergeEpisodesByTitle(merged, single.episodes);
          from += 1;
          continue;
        }
        throw error;
      }
    }
    return { title, episodes: merged };
  };
  const continueIncompleteScript = async (
    currentEpisodes: ScriptEpisode[],
    sourceText = idea,
    foundationOverride?: ScriptFoundation
  ) => {
    const targetCount = targetEpisodeCount();
    const missingFrom = Math.max(1, currentEpisodes.length + 1);
    const currentScript = currentEpisodes.map((episode, index) => episodeToText(episode, index)).join('\n\n');
    const nextSessionId = await ensureAgentSession();
    const creativeSettingsText = foundationOverride ? foundationTextFrom(foundationOverride) : formatCreativeSettings();
    const submittedCreativeSettings = await submitProjectContext(nextSessionId, 'foundation', '创作前置设定', creativeSettingsText);
    const submittedReferenceScript = await submitProjectContext(
      nextSessionId,
      'reference-script',
      referenceFileName ? `参考剧本《${referenceFileName}》` : '参考剧本文本',
      referenceScriptText.trim()
    );
    const submittedCurrentScript = await submitProjectContext(nextSessionId, 'current-script', '当前已生成剧本', currentScript, episodeIndexText(currentEpisodes));
    const submittedSourceText = await submitProjectContext(nextSessionId, 'user-idea', '用户想法/剧本要求', sourceText);
    const message = [
      '请继续补全枢鹿影元 screenwriter 剧本智能体的分集剧本。上一次输出未达到目标集数或最后一集结尾不完整。',
      `目标集数：${targetCount} 集`,
      `当前已获得：${currentEpisodes.length} 集`,
      `请从第${missingFrom}集开始继续写到第${targetCount}集；如果上一集以“切至：”等未完成转场结尾，请先补完该段落再继续。`,
      `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
      `视频比例：${ratio}`,
      `每集时长：${episodeDuration}`,
      `每集内容量目标：${durationTargetText()}。`,
      submittedCreativeSettings,
      submittedReferenceScript,
      ruleGuideFor(sourceText, creativeSettingsText, referenceScriptText, currentScript),
      '必须严格保持世界观、逻辑规则、道具设定、人物设定一致。设定优先级为：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要。不得新增突然规则，不得错误使用道具，不得用降智或巧合推进。',
      '禁止使用万能道具或无限推进道具补剧情。道具必须有明确限制、代价、冷却、范围或失败风险，不能强行解决核心问题。',
      '只输出缺失或需要补完的分集正文，保持中文剧本格式，清晰标注“第N集”。不要解释，不要输出分镜、资产或视频提示词。',
      submittedCurrentScript,
      submittedSourceText,
    ].filter(Boolean).join('\n\n');
    let content = '';
    updateProgress('剧本补全智能体：补全缺失分集', `从第${missingFrom}集开始`);
    await new Promise<void>((resolve, reject) => {
      runStreamingChat(
        {
          sessionId: nextSessionId,
          message,
          thinking: true,
          effort: reasoningEffort,
          temperature: 0.65,
          maxTokens: 30000,
          model: textModel,
        },
        (event) => {
          if (event.type === 'content' && event.text) {
            content += event.text;
            updateProgress('剧本补全智能体：正在返回内容', '补全缺失分集', content.length);
            setExpertStatus(`正在补全缺失分集...${content.length} 字`);
          }
          if (event.type === 'done') resolve();
          if (event.type === 'error') reject(new Error(event.error || '补全分集失败'));
        }
      );
    });
    if (!content.trim()) throw new Error('智能体没有返回补全内容');
    const parsed = assertEpisodeStructure(parseAgentEpisodes(content), content, {
      expectedCount: targetCount - missingFrom + 1,
      batchRange: { from: missingFrom, to: targetCount },
      label: '补全剧本',
    });
    return mergeEpisodesByTitle(currentEpisodes, parsed.episodes);
  };
  const ensureCompleteEpisodes = async (
    currentEpisodes: ScriptEpisode[],
    sourceText = idea,
    foundationOverride?: ScriptFoundation
  ) => {
    const targetCount = targetEpisodeCount();
    let nextEpisodes = currentEpisodes;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const incomplete = nextEpisodes.length < targetCount || isLikelyIncompleteEpisode(nextEpisodes[nextEpisodes.length - 1]);
      if (!incomplete) break;
      setExpertStatus(`检测到剧本未完整（${nextEpisodes.length}/${targetCount} 集），正在自动补全...`);
      updateProgress('剧本补全智能体：补全未完整剧本', `${nextEpisodes.length}/${targetCount} 集`);
      nextEpisodes = await continueIncompleteScript(nextEpisodes, sourceText, foundationOverride);
    }
    if (nextEpisodes.length < targetCount || isLikelyIncompleteEpisode(nextEpisodes[nextEpisodes.length - 1])) {
      throw new Error(`剧本未完整生成：目标 ${targetCount} 集，当前 ${nextEpisodes.length} 集。已停止覆盖保存，请重新生成或降低集数/时长。`);
    }
    const trimmed = nextEpisodes.slice(0, targetCount);
    assertEpisodeStructure({ episodes: trimmed }, episodesToPlainText(trimmed), {
      expectedCount: targetCount,
      label: '完整性校验剧本',
    });
    return trimmed;
  };
  const reviseScriptBySetting = async (key: ScriptSettingKey) => {
    const setting = scriptSettingTabs.find((item) => item.key === key);
    const settingText = settingValues[key].trim();
    if (!setting || !settingText) {
      setExpertStatus('请先填写要联动修改的设定内容');
      return;
    }
    if (!episodes.length) {
      setExpertStatus('当前还没有可修改的剧本内容');
      return;
    }
    startGenerationTask(`正在根据${setting.label}联动修改相关片段`);
    setExpertStatus(`正在根据${setting.label}联动修改相关片段...`);
    try {
      const nextSessionId = await ensureAgentSession();
      const currentScript = episodes.map((episode, index) => episodeToText(episode, index)).join('\n\n');
      const submittedCurrentScript = await submitProjectContext(nextSessionId, 'current-script', '当前分集剧本', currentScript, episodeIndexText(episodes));
      const message = [
        '请调用枢鹿影元 screenwriter 剧本智能体，根据用户修改后的前置设定，对当前分集剧本做关联片段修订。',
        screenwriterTaskBrief('screenplay-auditor', settingText),
        `本次修改范围：${setting.title}`,
        `修改后的设定：\n${settingText}`,
        `完整前置设定：\n${formatCreativeSettings()}`,
        `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
        `视频比例：${ratio}`,
        `集数：${episodeCount}`,
        `每集时长：${episodeDuration}`,
        ruleGuideFor(settingText, formatCreativeSettings(), currentScript),
        '修订规则：只修改与该设定冲突或直接相关的片段；保留原来的分集数量、标题结构、主要剧情走向和剧本格式；不要重写无关段落；不要新增导演风格、分镜、资产、视频提示词内容。',
        '必须解决设定一致性问题：世界观、逻辑规则、道具功能限制、人物目标与行为准则不得前后矛盾。优先级为：世界观 > 逻辑规则 > 人物设定/道具设定 > 剧情需要；若冲突，改低优先级内容或剧情。',
        '禁止用万能道具、强行解决问题的道具、无限推进节奏的道具修剧情；若原剧本存在这类作弊解法，必须改成有代价、有条件、有失败风险、符合世界观规则的推进方式。',
        submittedCurrentScript,
      ].join('\n\n');
      let content = '';
      await new Promise<void>((resolve, reject) => {
        runStreamingChat(
          {
            sessionId: nextSessionId,
            message,
            thinking: true,
            effort: reasoningEffort,
            temperature: 0.45,
            maxTokens: 30000,
            model: textModel,
          },
          (event) => {
            if (event.type === 'content' && event.text) {
              content += event.text;
              updateProgress('剧本修订智能体：联动修改相关片段', '模型正在返回内容', content.length);
              setExpertStatus(`正在联动修改...${content.length} 字`);
            }
            if (event.type === 'done') resolve();
            if (event.type === 'error') reject(new Error(event.error || '联动修改失败'));
          }
        );
      });
      if (!content.trim()) throw new Error('智能体没有返回修订内容');
      const result = assertEpisodeStructure(parseAgentEpisodes(content), content, {
        expectedCount: targetEpisodeCount(),
        label: `${setting.label}联动修改后剧本`,
      });
      if (!result.episodes.length || isLikelyIncompleteEpisode(result.episodes[result.episodes.length - 1])) {
        throw new Error('联动修改返回内容不完整，已停止覆盖当前剧本');
      }
      setEpisodes(result.episodes);
      setActiveEpisode(0);
      setExpertStatus(`已根据${setting.label}修改相关剧本片段`);
    } catch (error: any) {
      setExpertStatus(scriptTaskErrorMessage(error, '联动修改失败'));
    } finally {
      finishGenerationTask();
    }
  };
  const updateEpisodeScriptLine = (episodeIndex: number, lineIndex: number, value: string) => {
    setEpisodes((prev) => prev.map((episode, index) => {
      if (index !== episodeIndex || !episode.scriptLines) return episode;
      const nextLines = [...episode.scriptLines];
      nextLines[lineIndex] = value;
      return { ...episode, scriptLines: nextLines };
    }));
    setExpertStatus('剧本内容已编辑');
  };
  const updateEpisodeShotLine = (episodeIndex: number, shotIndex: number, lineIndex: number, value: string) => {
    setEpisodes((prev) => prev.map((episode, index) => {
      if (index !== episodeIndex) return episode;
      const nextShots = episode.shots.map(([shotTitle, lines], currentShotIndex) => (
        currentShotIndex === shotIndex
          ? [shotTitle, lines.map((line, currentLineIndex) => (currentLineIndex === lineIndex ? value : line))] as [string, string[]]
          : [shotTitle, lines] as [string, string[]]
      ));
      return { ...episode, shots: nextShots };
    }));
    setExpertStatus('剧本内容已编辑');
  };
  const readFileText = async (file: File) => {
    if (file.type.startsWith('text/') || /\.(txt|md)$/i.test(file.name)) return file.text();
    return `参考文件：${file.name}`;
  };
  const formatFileSize = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`;
    return `${(size / 1024 / 1024).toFixed(2)} MB`;
  };
  const processUploadedScript = async (text: string, label: string, uploadedOverride?: UploadedScriptFile) => {
    if (!text.trim()) {
      setExpertStatus('没有可分集的剧本内容');
      return;
    }
    setIdea(text);
    setScriptMode('upload');
    startGenerationTask('正在按原文拆集并提取设定大纲');
    updateProgress('上传剧本处理', '上传理解智能体提取设定大纲，上传拆集智能体按原文拆集');
    setExpertStatus('正在调用上传剧本专用智能体...');
    try {
      saveKnowledgeFromScript(text, label);
      const foundation = await generateUploadedScriptFoundation(text, label);
      const result = await segmentUploadedScriptOnly(text, label);
      applyStoryFoundation(foundation);
      setEpisodes(result.episodes);
      setActiveEpisode(0);
      setActiveSettingKey('storyOutline');
      setFoundationConfirmed(true);
      const nextStatus = `已按原文自动拆成 ${result.episodes.length} 集，并根据上传剧本生成设定和大纲；原文内容未改写`;
      setExpertStatus(nextStatus);
      commitDraftSnapshot({
        idea: text,
        episodes: result.episodes,
        expertStatus: nextStatus,
        worldview: foundation.worldview?.trim() || worldview,
        outlinePreflight: foundation.outlinePreflight?.trim() || outlinePreflight,
        logicRules: foundation.logicRules?.trim() || logicRules,
        propsSetting: foundation.propsSetting?.trim() || propsSetting,
        characterSetting: foundation.characterSetting?.trim() || characterSetting,
        storyOutline: foundation.outline?.trim() || storyOutline,
        storyHighlights: foundation.highlights?.length ? foundation.highlights : storyHighlights,
        foundationConfirmed: true,
        scriptMode: 'upload',
        uploadedScript: uploadedOverride || uploadedScript,
      });
    } catch (error: any) {
      setExpertStatus(scriptTaskErrorMessage(error, '上传剧本拆集失败'));
    } finally {
      finishGenerationTask();
    }
  };
  const segmentOriginalScript = processUploadedScript;
  const checkUploadedScript = async () => {
    if (!uploadedScript?.text.trim()) {
      setExpertStatus('请先上传可检查的剧本内容');
      return;
    }
    startGenerationTask('正在检查上传剧本');
    updateProgress('上传剧本检查', '准备设定和大纲，交给上传剧本审查智能体');
    setExpertStatus('正在准备设定和大纲，用于检查上传剧本...');
    try {
      const foundation = hasCompleteFoundation()
        ? currentFoundation()
        : await generateUploadedScriptFoundation(uploadedScript.text, `上传剧本《${uploadedScript.name}》`);
      const audit = await auditUploadedScriptText(uploadedScript.text, foundation, `上传剧本《${uploadedScript.name}》`);
      if (audit.ok) {
        setExpertStatus('上传剧本检查完成：未发现明显逻辑错误');
      } else {
        setExpertStatus(`上传剧本检查发现逻辑错误：${audit.report}`);
      }
    } catch (error: any) {
      setExpertStatus(scriptTaskErrorMessage(error, '上传剧本检查失败'));
    } finally {
      finishGenerationTask();
    }
  };
  const handleUploadScript = async (file?: File) => {
    if (!file) return;
    setExpertStatus('正在上传并解析剧本...');
    let text = '';
    try {
      const response = await api.upload<{ files: { name: string; size: number; text?: string; hasText?: boolean; note?: string }[] }>([file]);
      text = response.files[0]?.text || '';
    } catch {
      text = await readFileText(file);
    }
    if (!text.trim()) text = await readFileText(file);
    const uploaded: UploadedScriptFile = { name: file.name, size: file.size, text };
    setUploadedScript(uploaded);
    setIdea(text);
    setScriptMode('upload');
    setExpertStatus(`已上传《${file.name}》，正在按原文自动拆集并提取设定大纲...`);
    commitDraftSnapshot({
      idea: text,
      expertStatus: `已上传《${file.name}》，正在按原文自动拆集并提取设定大纲...`,
      scriptMode: 'upload',
      uploadedScript: uploaded,
    });
    await processUploadedScript(text, `上传剧本《${file.name}》`, uploaded);
  };
  const handleReferenceScript = async (file?: File) => {
    if (!file) return;
    const text = await readFileText(file);
    setReferenceFileName(file.name);
    setReferenceScriptText(text);
    const nextIdea = idea.trim()
      ? `${idea}\n\n参考剧本：${file.name}\n请参考该剧本的类型、情节推进和反转方式进行创编改编；若上方明确指定参考元素，则优先遵循指定元素。`
      : `参考剧本：${file.name}\n请根据参考剧本的类型、情节推进和反转方式进行创编改编。`;
    saveKnowledgeFromScript(text, `参考剧本《${file.name}》`);
    setIdea(nextIdea);
    setExpertStatus(`已上传参考剧本《${file.name}》，生成时会读取参考文本并由剧本智能体创作`);
  };
  const clearReferenceScript = () => {
    setReferenceFileName('');
    setReferenceScriptText('');
    setExpertStatus('已取消参考剧本，生成时将只按当前输入创作');
  };
  const shouldOpenCurrentScriptMention = (value: string, cursor = value.length) => {
    const beforeCursor = value.slice(0, cursor);
    const lastAt = beforeCursor.lastIndexOf('@');
    if (lastAt < 0) return false;
    const query = beforeCursor.slice(lastAt + 1);
    if (/[\s\n\r]/.test(query)) return false;
    if (query === '当前剧本') return false;
    return query.length <= 20;
  };
  const refreshMentionMenu = (value: string, cursor?: number) => {
    setMentionMenuOpen(shouldOpenCurrentScriptMention(value, cursor));
  };
  const refreshMentionMenuFromTextarea = () => {
    window.setTimeout(() => {
      const textarea = studioTextareaRef.current;
      if (!textarea) return;
      refreshMentionMenu(textarea.value, textarea.selectionStart);
    }, 0);
  };
  const insertCurrentScriptMention = () => {
    if (!episodes.length) {
      setMentionMenuOpen(false);
      setExpertStatus('当前还没有可引用的分集剧本');
      return;
    }
    let nextCursor = 0;
    setIdea((value) => {
      const cursor = studioTextareaRef.current?.selectionStart ?? value.length;
      const beforeCursor = value.slice(0, cursor);
      const afterCursor = value.slice(cursor);
      const mentionText = '@当前剧本 ';
      let nextValue = '';
      if (/@[^@\s\n\r]*$/.test(beforeCursor)) {
        const nextBefore = beforeCursor.replace(/@[^@\s\n\r]*$/, mentionText);
        nextCursor = nextBefore.length;
        nextValue = `${nextBefore}${afterCursor}`;
      } else {
        const prefix = value.endsWith('\n') || !value ? '' : '\n';
        nextCursor = value.length + prefix.length + mentionText.length;
        nextValue = `${value}${prefix}${mentionText}`;
      }
      return nextValue;
    });
    setCurrentScriptMentioned(true);
    setMentionMenuOpen(false);
    setExpertStatus('已引用当前剧本，生成时会读取现有分集内容');
    window.setTimeout(() => {
      const textarea = studioTextareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  };
  const pasteTextIntoStudio = async () => {
    setPasteDraft('');
    setPasteDialogOpen(true);
  };
  const completePasteScript = async () => {
    const text = pasteDraft.trim();
    if (!text) return;
    setPasteDialogOpen(false);
    const uploaded: UploadedScriptFile = { name: '粘贴文本', size: new Blob([text]).size, text };
    setUploadedScript(uploaded);
    setScriptMode('upload');
    commitDraftSnapshot({
      idea: text,
      expertStatus: '已粘贴文本，正在按原文自动拆集并提取设定大纲...',
      scriptMode: 'upload',
      uploadedScript: uploaded,
    });
    await processUploadedScript(text, '粘贴文本', uploaded);
  };
  const generateScriptFromConfirmedOutline = async (sourceText = idea, foundation = currentFoundation()) => {
    const result = await runScreenwriterAgentBatched(sourceText, foundation);
    if (result.title) onAutoName(result.title);
    else onAutoName(suggestProjectTitle(sourceText));
    let completeEpisodes = await ensureCompleteEpisodes(result.episodes, sourceText, foundation);
    let indexAudit = await auditScriptIndex(completeEpisodes, foundation, sourceText);
    if (!indexAudit.ok) {
      setExpertStatus('全剧索引快检发现风险，正在先修复相关剧情链路...');
      const repairedByIndex = await repairGeneratedScript(completeEpisodes, foundation, indexAudit.report, sourceText);
      completeEpisodes = await ensureCompleteEpisodes(repairedByIndex.episodes, sourceText, foundation);
    }
    let scriptAudit = await auditGeneratedScript(completeEpisodes, foundation, sourceText);
    let scriptRepairPass = 0;
    while (!scriptAudit.ok) {
      if (scriptRepairPass >= MAX_AUDIT_REPAIR_PASSES) {
        throw new Error(`剧本连续修订 ${MAX_AUDIT_REPAIR_PASSES} 轮后仍存在逻辑错误，已停止覆盖保存：${scriptAudit.report}`);
      }
      scriptRepairPass += 1;
      setExpertStatus(`检测到剧本逻辑错误，正在第 ${scriptRepairPass} 轮自动修订...`);
      const repaired = await repairGeneratedScript(completeEpisodes, foundation, scriptAudit.report, sourceText);
      completeEpisodes = await ensureCompleteEpisodes(repaired.episodes, sourceText, foundation);
      scriptAudit = await auditGeneratedScript(completeEpisodes, foundation, sourceText);
    }
    setEpisodes(completeEpisodes);
    setActiveEpisode(0);
    setFoundationConfirmed(true);
    return completeEpisodes;
  };
  const generateScript = async (forceStart?: ScriptGenerationStart) => {
    if (!idea.trim()) {
      setExpertStatus('请输入剧本内容或上传参考文件');
      return;
    }
    const forcedWorldRewrite = forceStart === 'settings';
    startGenerationTask(forcedWorldRewrite ? '世界观智能体：从世界观开始重写' : hasWorldviewAndOutline() ? '大纲智能体：按意见修改世界观和大纲' : '世界观智能体：生成世界观和大纲');
    updateProgress(forcedWorldRewrite ? '世界观智能体：从世界观开始重写' : hasWorldviewAndOutline() ? '大纲智能体：按意见修改世界观和大纲' : '世界观智能体：生成世界观和大纲', '准备请求剧本智能体');
    try {
      saveKnowledgeFromScript(idea, referenceFileName ? `参考创编《${referenceFileName}》` : 'AI 创编需求');
      const start = forceStart || inferGenerationStart(idea);
      const isRevision = hasExistingCreativeWork();
      setExpertStatus(isRevision ? `已判断本次从${generationStartLabel(start)}层开始处理，只更新世界观和大纲...` : '正在生成世界观和全剧大纲...');
      let foundation: ScriptFoundation;
      if (start === 'settings') {
        setExpertStatus(forcedWorldRewrite ? '正在按当前输入从世界观开始重写，并重新生成全剧大纲...' : isRevision ? '本次修改影响世界观/大纲，正在重新生成世界观和全剧大纲...' : '正在先建立世界观，再生成全剧大纲...');
        foundation = await generateStoryFoundation(idea);
      } else if (start === 'outline') {
        setExpertStatus(isRevision ? '本次修改影响大纲，正在修改全剧大纲...' : '正在生成全剧大纲...');
        foundation = await reviseOutlineByRequest(currentFoundation(), idea);
      } else if (hasWorldviewAndOutline()) {
        setExpertStatus('正在按你的问题/建议修改世界观/全剧大纲...');
        foundation = await reviseOutlineByRequest(currentFoundation(), idea);
      } else {
        foundation = await generateStoryFoundation(idea);
      }
      applyStoryFoundation(foundation);
      setLogicRules('');
      setCharacterSetting('');
      setPropsSetting('');
      setFoundationConfirmed(false);
      setActiveSettingKey('storyOutline');
      if (!draft?.episodes?.length && !episodes.length) onAutoName(suggestProjectTitle(idea));
      setExpertStatus('世界观和全剧大纲已生成并通过自检。请先确认大纲；确认后系统再生成规则、人物、道具并继续写剧本。');
    } catch (error: any) {
      setExpertStatus(scriptTaskErrorMessage(error, '设定和大纲生成失败'));
    } finally {
      finishGenerationTask();
    }
  };
  const confirmOutlineAndGenerateScript = async () => {
    if (!hasWorldviewAndOutline()) {
      setExpertStatus('请先生成完整的世界观和全剧大纲');
      return;
    }
    startGenerationTask('设定智能体：生成规则/人物/道具和剧本');
    updateProgress('确认大纲后继续生成', '设定智能体先生成规则/人物/道具，剧本智能体再写剧本');
    try {
      setFoundationConfirmed(true);
      setExpertStatus('已确认世界观和大纲，正在生成规则/人物/道具...');
      const foundation = hasCompleteFoundation()
        ? currentFoundation()
        : await generateDerivedSettings(currentFoundation(), idea);
      setExpertStatus('规则/人物/道具已通过自检，正在基于确认大纲分批创作剧本...');
      const completeEpisodes = await generateScriptFromConfirmedOutline(idea, foundation);
      setExpertStatus(referenceFileName ? `已按确认后的大纲，并参考《${referenceFileName}》完成 ${completeEpisodes.length} 集剧本` : `已按确认后的大纲完成 ${completeEpisodes.length} 集剧本`);
    } catch (error: any) {
      setFoundationConfirmed(false);
      setExpertStatus(scriptTaskErrorMessage(error, '确认后生成剧本失败'));
    } finally {
      finishGenerationTask();
    }
  };
  const v2SourceText = () => {
    if (scriptV2.sourceMode === 'uploaded' && uploadedScript?.text.trim()) return uploadedScript.text.trim();
    const current = episodesToPlainText(episodes).trim();
    return current || uploadedScript?.text.trim() || referenceScriptText.trim();
  };
  const v2ScriptFormat = () => {
    const minutes = targetEpisodeMinutes();
    if (minutes <= 3) return '竖屏微短剧（≤3分钟/集，主打极致情绪）';
    if (minutes <= 10) return '短剧（5-10分钟/集，情绪与逻辑并重）';
    if (minutes <= 20) return '中剧（10-20分钟/集，结构相对完善）';
    return '长剧（40-60分钟/集，标准电视剧制式）';
  };
  const runScriptV2Workflow = async (workflow: ScriptV2Workflow = scriptV2.activeWorkflow) => {
    const source = workflow === 'creative' ? '' : v2SourceText();
    if (workflow === 'creative' && !idea.trim()) {
      setExpertStatus('请输入创意、故事梗概或创作要求');
      return;
    }
    if (workflow !== 'creative' && !source) {
      setExpertStatus(`请先上传或生成可${workflow === 'rewrite' ? '改编' : '分析'}的剧本`);
      return;
    }
    const workflowLabel = workflow === 'creative' ? '创意生成' : workflow === 'rewrite' ? '剧本改编' : '剧本分析';
    startGenerationTask(`智能生剧本第二版 · ${workflowLabel}`);
    updateProgress(`第二版${workflowLabel}流程`, '正在创建多智能体任务');
    setExpertStatus(`第二版${workflowLabel}流程已启动...`);
    const controller = new AbortController();
    let jobId = 0;
    const abortTask = () => {
      controller.abort();
      if (jobId) void api.post(`/jobs/${jobId}/cancel`, {}).catch(() => undefined);
    };
    activeStreamAbortsRef.current.add(abortTask);
    try {
      const response = await api.post<{ job: FilmJob }>(`/shulu-film/script/v2/${workflow}`, {
        projectId: projectServerId,
        projectTitle,
        operationKey: `script-v2-${projectCode || projectLocalId}-${workflow}`,
        idea: workflow === 'rewrite' ? scriptV2.rewriteInstruction : idea,
        instruction: scriptV2.rewriteInstruction,
        script: source,
        scriptFormat: v2ScriptFormat(),
        totalEpisodes: targetEpisodeCount(),
        episodeCount,
        episodeDuration,
        styleName: style,
        styleTable,
        ratio,
        model: textModel,
        reasoningEffort,
        analysisTrack: scriptV2.analysisTrack,
        foundation: currentFoundation(),
      });
      jobId = response.job.id;
      const result = await pollFilmJob<Record<string, any>>(response.job, (job) => {
        const message = localizeScriptUiText(job.message || '智能体协作中');
        updateProgress(`第二版${workflowLabel}流程`, message, job.progress);
        setExpertStatus(`${message || workflowLabel} · ${job.progress}%`);
      }, controller.signal);
      setScriptV2((previous) => ({
        ...previous,
        activeWorkflow: workflow,
        lastResult: result,
        lastRunAt: new Date().toISOString(),
      }));
      const foundation = result.foundation ? normalizeScriptFoundation(result.foundation) : undefined;
      if (foundation) {
        applyStoryFoundation(foundation);
        setFoundationConfirmed(false);
        setActiveSettingKey('storyOutline');
      }
      if (workflow === 'creative') {
        if (result.title) onAutoName(String(result.title));
        const detectedLabel = String(result.detectedFormat?.scriptType || result.detectedFormat?.genre || result.detectedFormat?.label || '').trim();
        setExpertStatus(`第二版已识别${detectedLabel ? `“${detectedLabel}”并` : ''}完成创意、大纲与审校，结果已写入剧本大纲模块`);
      } else if (workflow === 'rewrite') {
        const nextEpisodes = Array.isArray(result.episodes)
          ? result.episodes.map((episode: any, index: number): ScriptEpisode => ({
            title: String(episode?.title || `第${index + 1}集`),
            scene: localizeScriptUiText(episode?.scene || '智能生剧本第二版 · 改编工作流'),
            scriptLines: Array.isArray(episode?.scriptLines) ? episode.scriptLines.map(String) : [],
            agentNotes: Array.isArray(episode?.agentNotes) ? episode.agentNotes.map((note: unknown) => localizeScriptUiText(note)) : ['智能生剧本第二版改编'],
            shots: Array.isArray(episode?.shots) ? episode.shots : [],
          })).filter((episode: ScriptEpisode) => episode.scriptLines?.length)
          : [];
        if (nextEpisodes.length !== targetEpisodeCount()) {
          throw new Error(`改编稿复核未通过：目标 ${targetEpisodeCount()} 集，实际返回 ${nextEpisodes.length} 集；结果报告已保留，但未覆盖当前剧本。`);
        }
        setEpisodes(nextEpisodes);
        const rewrittenEpisodeSettings = (Array.isArray(result.episodeSettings) ? result.episodeSettings : [])
          .map((item: any): EpisodeProductionSetting | null => {
            const episodeNumber = Number(item?.episodeNumber || 0);
            if (!episodeNumber) return null;
            return {
              episodeNumber,
              episodeTitle: String(item?.episodeTitle || `第 ${episodeNumber} 集`),
              characterSetting: String(item?.characterSetting || ''),
              propsSetting: String(item?.propsSetting || ''),
              generatedAt: String(item?.generatedAt || new Date().toISOString()),
              source: item?.source === 'copied' || item?.source === 'edited' ? item.source : 'generated',
            };
          })
          .filter(Boolean) as EpisodeProductionSetting[];
        setEpisodeProductionSettings(rewrittenEpisodeSettings);
        setActiveEpisode(0);
        setFoundationConfirmed(true);
        setExpertStatus(`第二版改编完成：已写回 ${nextEpisodes.length} 集剧本，并保留连贯校准报告`);
      } else {
        setExpertStatus('第二版剧本分析完成，全剧扫描报告与决策评估结论已保存');
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError') setExpertStatus(scriptTaskErrorMessage(error, `第二版${workflowLabel}失败`));
    } finally {
      activeStreamAbortsRef.current.delete(abortTask);
      finishGenerationTask();
    }
  };
  const generateV2ScriptFromOutline = async () => {
    if (!hasWorldviewAndOutline()) {
      setExpertStatus('请先完成并确认第二版全剧大纲');
      return;
    }
    const totalEpisodes = targetEpisodeCount();
    const startEpisode = episodes.length + 1;
    if (startEpisode > totalEpisodes) {
      setExpertStatus(`全剧 ${totalEpisodes} 集已经生成完成`);
      return;
    }
    const remainingEpisodes = totalEpisodes - episodes.length;
    const generateEpisodeCount = Math.min(Math.max(1, Number(scriptV2.generationBatchCount || 3)), remainingEpisodes);
    const endEpisode = startEpisode + generateEpisodeCount - 1;
    const harnessRunKey = scriptV2.harnessRunKey
      || `shulu-script-${projectCode || projectLocalId}-${hashText(storyOutline)}`;
    setScriptV2((previous) => ({ ...previous, harnessRunKey }));
    startGenerationTask(`第二版正在生成第 ${startEpisode}-${endEpisode} 集`);
    updateProgress('长剧记忆初始化', '正在创建项目级长剧记忆、节拍表和场景时间线');
    const controller = new AbortController();
    let jobId = 0;
    const abortTask = () => {
      controller.abort();
      if (jobId) void api.post(`/jobs/${jobId}/cancel`, {}).catch(() => undefined);
    };
    activeStreamAbortsRef.current.add(abortTask);
    try {
      const response = await api.post<{ job: FilmJob }>('/shulu-film/script/generate', {
        projectId: projectServerId,
        projectTitle,
        idea,
        outline: storyOutline,
        totalEpisodes,
        startEpisode,
        generateEpisodeCount,
        existingScript: episodesToPlainText(episodes),
        episodeSettings: episodeProductionSettings,
        harnessRunKey,
        episodeCount,
        episodeDuration,
        scriptFormat: String(scriptV2.lastResult?.detectedFormat?.label || v2ScriptFormat()),
        styleName: style,
        styleTable,
        ratio,
        model: textModel,
        reasoningEffort,
        foundation: currentFoundation(),
      });
      jobId = response.job.id;
      const result = await pollFilmJob<Record<string, any>>(response.job, (job) => {
        const message = localizeScriptUiText(job.message || '按集生成中');
        updateProgress('分集编剧、剧本校准与长剧记忆', message, job.progress);
        setExpertStatus(`${message || '按集生成中'} · ${job.progress}%`);
      }, controller.signal);
      const nextEpisodes = Array.isArray(result.episodes)
        ? result.episodes.map((episode: any, index: number): ScriptEpisode => ({
          title: String(episode?.title || `第${startEpisode + index}集`),
          scene: localizeScriptUiText(episode?.scene || '枢鹿编剧引擎 · 分集编剧、剧本校准与长剧记忆'),
          scriptLines: Array.isArray(episode?.scriptLines) ? episode.scriptLines.map(String) : [],
          agentNotes: [
            ...(Array.isArray(episode?.agentNotes) ? episode.agentNotes.map((note: unknown) => localizeScriptUiText(note)) : []),
            '长剧记忆、按需上下文、场景时间线与节拍追踪已启用',
          ],
          shots: Array.isArray(episode?.shots) ? episode.shots : [],
        }))
        : [];
      const checked = assertEpisodeStructure({ episodes: nextEpisodes }, String(result.script_content || episodesToPlainText(nextEpisodes)), {
        expectedCount: generateEpisodeCount,
        batchRange: { from: startEpisode, to: endEpisode },
        label: '第二版长剧记忆分集剧本',
      });
      const mergedEpisodes = mergeEpisodesByTitle(episodes, checked.episodes).slice(0, totalEpisodes);
      const incomingSettings = (Array.isArray(result.episodeSettings) ? result.episodeSettings : [])
        .map((item: any): EpisodeProductionSetting | null => {
          const episodeNumber = Number(item?.episodeNumber || 0);
          if (!episodeNumber) return null;
          return {
            episodeNumber,
            episodeTitle: String(item?.episodeTitle || `第 ${episodeNumber} 集`),
            characterSetting: String(item?.characterSetting || ''),
            propsSetting: String(item?.propsSetting || ''),
            generatedAt: String(item?.generatedAt || new Date().toISOString()),
            source: item?.source === 'copied' || item?.source === 'edited' ? item.source : 'generated',
          };
        })
        .filter(Boolean) as EpisodeProductionSetting[];
      setEpisodes(mergedEpisodes);
      setEpisodeProductionSettings((items) => {
        const next = [...items];
        incomingSettings.forEach((setting) => {
          const index = next.findIndex((item) => item.episodeNumber === setting.episodeNumber);
          if (index >= 0) next[index] = setting;
          else next.push(setting);
        });
        return next.sort((a, b) => a.episodeNumber - b.episodeNumber);
      });
      setActiveEpisode(startEpisode - 1);
      setSettingEpisodeNumber(startEpisode);
      setSettingViewScope('episode');
      setFoundationConfirmed(true);
      setScriptV2((previous) => ({
        ...previous,
        harnessRunKey,
        lastResult: {
          ...(previous.lastResult || {}),
          workflow: previous.lastResult?.workflow || 'creative',
          harness: result.harness,
          generatedEpisodes: mergedEpisodes.length,
          generatedRange: result.generatedRange || { from: startEpisode, to: endEpisode, count: checked.episodes.length, totalEpisodes },
        },
      }));
      setExpertStatus(`已完成第 ${startEpisode}-${endEpisode} 集；同步生成本批出场人物和道具设定。全剧进度 ${mergedEpisodes.length}/${totalEpisodes} 集`);
    } catch (error: any) {
      if (error?.name !== 'AbortError') setExpertStatus(scriptTaskErrorMessage(error, '第二版长剧记忆剧本生成失败'));
    } finally {
      activeStreamAbortsRef.current.delete(abortTask);
      finishGenerationTask();
    }
  };
  const useAnalysisAsRewriteBrief = () => {
    const brief = String(scriptV2.lastResult?.report?.doctor?.recommendedRewriteBrief || scriptV2.lastResult?.analysis?.doctor?.recommendedRewriteBrief || '').trim();
    setScriptV2((previous) => ({
      ...previous,
      activeWorkflow: 'rewrite',
      rewriteInstruction: brief || previous.rewriteInstruction,
    }));
    setExpertStatus('已把决策评估建议带入“剧本改编”流程');
  };
  const handleActionMenu = (message: string) => {
    setExpertStatus(message);
    setActionMenuOpen(false);
  };
  const safeDownloadName = (name: string) => name
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '未命名项目';
  const episodeToText = (episode: ScriptEpisode, index: number, options: { includeNotes?: boolean } = {}) => {
    const parts = [
      `第 ${index + 1} 集：${episode.title}`,
      episode.scene ? `剧本来源：${episode.scene}` : '',
      '',
    ];
    if (episode.scriptLines?.length) {
      parts.push(...episode.scriptLines);
    } else if (episode.shots.length) {
      episode.shots.forEach(([shotTitle, lines]) => {
        parts.push(shotTitle, ...lines, '');
      });
    }
    if (options.includeNotes && episode.agentNotes?.length) {
      parts.push('', '备注：', ...episode.agentNotes);
    }
    return parts.filter((line, lineIndex) => lineIndex < 3 || line !== '').join('\n').trim();
  };
  const downloadPreludeText = () => [
    `项目名称：${projectTitle}`,
    `导出时间：${new Date().toLocaleString('zh-CN')}`,
    `视频比例：${ratio}`,
    `分集数量：${episodes.length}`,
    '',
    `导演风格表：\n${formatStyleTableForPrompt(style, styleTable)}`,
    '',
    formatCreativeSettings(),
  ].filter(Boolean).join('\n\n').trim();
  const hasDownloadableSettings = () => Boolean(
    worldview.trim()
    || outlinePreflight.trim()
    || storyOutline.trim()
    || storyHighlights.length
    || logicRules.trim()
    || characterSetting.trim()
    || propsSetting.trim()
    || formatStyleTableForPrompt(style, styleTable).trim()
  );
  const downloadTextFile = (content: string, suffix: string, status: string) => {
    const blob = new Blob([`\ufeff${content}`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeDownloadName(projectTitle)}_${suffix}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
    setExpertStatus(status);
  };
  const downloadScript = () => {
    setActionMenuOpen(false);
    if (!episodes.length) {
      if (!hasDownloadableSettings()) {
        setExpertStatus('暂无可下载的设定或剧本内容');
        return;
      }
      downloadTextFile(downloadPreludeText(), '设定大纲', '设定和大纲已下载为 TXT 文件');
      return;
    }
    const content = [
      downloadPreludeText(),
      '',
      '分集剧本',
      '',
      ...episodes.map((episode, index) => episodeToText(episode, index)),
    ].join('\n\n');
    downloadTextFile(content, '分集剧本', '剧本已下载为 TXT 文件');
  };
  const v2Result = scriptV2.lastResult;
  const v2Trace = (Array.isArray(v2Result?.agentTrace) ? v2Result.agentTrace : []) as ScriptV2AgentTrace[];
  const v2Report = v2Result?.report || v2Result?.analysis || {};
  const v2Doctor = v2Report?.doctor || v2Report?.plan?.doctor || {};
  const v2FoundationSyncKeys = Array.isArray(v2Result?.foundationSync?.keys) ? v2Result.foundationSync.keys.map(String) : [];
  const v2FoundationSyncLabels = Array.from(new Set(v2FoundationSyncKeys.map((key: string) => ({
    worldview: '世界观',
    outlinePreflight: '结构',
    outline: '大纲',
    highlights: '看点',
    logicRules: '规则',
    characterSetting: '人物',
    propsSetting: '道具',
  }[key] || key))));
  const v2WorkflowMeta: Record<ScriptV2Workflow, { title: string; subtitle: string; agents: string[] }> = {
    creative: { title: '创意生成', subtitle: '从一个念头形成可拍的全剧大纲', agents: ['灵感捕手', '故事构筑师', '大纲校准官'] },
    rewrite: { title: '剧本改编', subtitle: '扩写、压缩、类型迁移与结构重塑', agents: ['原稿解构师', '改编架构师', '分块重写师', '连贯校准官'] },
    analysis: { title: '剧本分析', subtitle: '按片型选择情绪、结构或电影分析轨道', agents: ['片型识别官', '全剧扫描官', '决策评估官'] },
  };
  const activeScriptArchive = scriptArchives.find((archive) => archive.id === activeScriptArchiveId);
  const activeScriptArchiveDirty = activeScriptArchive
    ? scriptArchiveFingerprint(currentScriptArchiveSnapshot()) !== scriptArchiveFingerprint(activeScriptArchive.snapshot)
    : hasArchiveableScriptContent();
  const archivedSettingCount = [worldview, outlinePreflight, logicRules, propsSetting, characterSetting, storyOutline]
    .filter((value) => value.trim()).length + (storyHighlights.length ? 1 : 0);
  const v2RemainingEpisodes = Math.max(0, targetEpisodeCount() - episodes.length);
  const v2BatchCount = Math.min(Math.max(1, Number(scriptV2.generationBatchCount || 3)), Math.max(1, v2RemainingEpisodes));
  const v2NextEpisodeFrom = Math.min(targetEpisodeCount(), episodes.length + 1);
  const v2NextEpisodeTo = Math.min(targetEpisodeCount(), episodes.length + v2BatchCount);

  return (
    <div className="script-reader">
      <aside className={`script-setting-dock${activeSettingKey ? ' open' : ''}`} aria-label="剧本前置设定">
        <div className="script-setting-buttons">
          {visibleSettingTabs.map((item) => (
            <button
              key={item.key}
              className={`${activeSettingKey === item.key ? 'active' : ''}${settingHasContent(item.key) ? ' filled' : ''}`.trim()}
              title={`${item.title} · ${settingHasContent(item.key) ? '已接入当前第二版剧本' : '等待对应分集生成或手动填写'}`}
              onClick={() => {
                setActiveHighlightIndex(null);
                if (isEpisodeProductionSettingKey(item.key)) {
                  setSettingViewScope('episode');
                  setSettingEpisodeNumber(Math.max(1, Math.min(activeEpisode + 1, Math.max(1, episodes.length))));
                }
                setActiveSettingKey(activeSettingKey === item.key ? null : item.key);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {activeSettingKey && (
          <div className={`script-setting-popover-group${activeSettingKey === 'storyOutline' && storyHighlights.length ? ' has-highlights' : ''}${activeSettingKey === 'storyOutline' && outlineExpanded ? ' expanded' : ''}`}>
            <section className="script-setting-popover">
              <header>
                <h2>{activeSettingTab?.title}{isEpisodeProductionSettingKey(activeSettingKey) && settingViewScope === 'episode' ? ` · 第 ${settingEpisodeNumber} 集` : ''}</h2>
                <div className="script-setting-header-actions">
                  {activeSettingKey === 'storyOutline' && (
                    <button
                      className="script-setting-expand"
                      aria-label={outlineExpanded ? '还原大纲窗口' : '放大大纲窗口'}
                      title={outlineExpanded ? '还原窗口' : '居中放大'}
                      onClick={() => setOutlineExpanded((value) => !value)}
                    >
                      {outlineExpanded ? '↙' : '⛶'}
                    </button>
                  )}
                  <button aria-label="关闭前置设定" onClick={() => {
                    setOutlineExpanded(false);
                    setActiveSettingKey(null);
                  }}>×</button>
                </div>
              </header>
              {isEpisodeProductionSettingKey(activeSettingKey) && (
                <div className="script-setting-scopebar">
                  <div>
                    <button className={settingViewScope === 'episode' ? 'active' : ''} onClick={() => setSettingViewScope('episode')}>按分集</button>
                    <button className={settingViewScope === 'global' ? 'active' : ''} onClick={() => setSettingViewScope('global')}>已有总设定</button>
                  </div>
                  {settingViewScope === 'episode' && (
                    <select value={settingEpisodeNumber} disabled={!episodes.length} onChange={(event) => setSettingEpisodeNumber(Number(event.target.value))}>
                      {episodes.length
                        ? episodes.map((episode, index) => <option value={index + 1} key={`${episode.title}-${index}`}>第 {index + 1} 集 · {episode.title}</option>)
                        : <option value={1}>尚未生成分集剧本</option>}
                    </select>
                  )}
                </div>
              )}
              <textarea
                value={isEpisodeProductionSettingKey(activeSettingKey) && settingViewScope === 'episode'
                  ? episodeProductionSettingValue(activeSettingKey)
                  : settingValues[activeSettingKey]}
                onChange={(event) => {
                  if (isEpisodeProductionSettingKey(activeSettingKey) && settingViewScope === 'episode') {
                    updateEpisodeProductionSetting(activeSettingKey, event.target.value);
                  } else {
                    updateSettingValue(activeSettingKey, event.target.value);
                  }
                }}
                placeholder={isEpisodeProductionSettingKey(activeSettingKey) && settingViewScope === 'episode'
                  ? episodes.length
                    ? `第 ${settingEpisodeNumber} 集剧本生成完成后，系统只整理本集实际出场的${activeSettingKey === 'characterSetting' ? '人物' : '道具'}设定。`
                    : '请先确认大纲并生成至少一集剧本。'
                  : activeSettingTab?.placeholder}
              />
              <footer>
                {isEpisodeProductionSettingKey(activeSettingKey) && settingViewScope === 'episode' ? (
                  <>
                    <span>{selectedEpisodeProductionSetting ? `本集设定来源：${selectedEpisodeProductionSetting.source === 'generated' ? '随剧本生成' : selectedEpisodeProductionSetting.source === 'copied' ? '从已有设定复制' : '手动编辑'}` : '本集尚未建立设定；不会提前生成未制作分集的人物或道具。'}</span>
                    <button disabled={!episodes.length || !settingValues[activeSettingKey].trim()} onClick={() => copyGlobalSettingToEpisode(activeSettingKey)}>
                      复制已有总设定到本集
                    </button>
                  </>
                ) : (
                  <>
                    <span>已有总设定会按同名人物/道具直接继承到新生成分集，不重复设计。</span>
                    <button disabled={isGeneratingLocked || !settingValues[activeSettingKey].trim()} onClick={() => { void reviseScriptBySetting(activeSettingKey); }}>
                      {isGeneratingLocked ? '修改中...' : '智能联动修改剧本'}
                    </button>
                  </>
                )}
              </footer>
            </section>
            {activeSettingKey === 'storyOutline' && storyHighlights.length > 0 && (
              <div className="script-outline-highlights">
                <div className="script-highlight-buttons">
                  {storyHighlights.map((_, index) => (
                    <button
                      key={`highlight-${index}`}
                      className={activeHighlightIndex === index ? 'active' : ''}
                      onClick={() => setActiveHighlightIndex(activeHighlightIndex === index ? null : index)}
                    >
                      看点{index + 1}
                    </button>
                  ))}
                </div>
                {activeHighlightIndex !== null && storyHighlights[activeHighlightIndex] && (
                  <section className="script-setting-popover script-highlight-popover">
                    <header>
                      <h2>故事看点 {activeHighlightIndex + 1}</h2>
                      <button aria-label="关闭故事看点" onClick={() => setActiveHighlightIndex(null)}>×</button>
                    </header>
                    <p>{storyHighlights[activeHighlightIndex]}</p>
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
      <section className="script-studio">
        <input
          ref={uploadInputRef}
          className="script-hidden-file"
          type="file"
          accept=".txt,.md,.docx,.pdf,text/plain,application/pdf"
          onChange={(event) => {
            void handleUploadScript(event.target.files?.[0]);
            event.currentTarget.value = '';
          }}
        />
        <input
          ref={referenceInputRef}
          className="script-hidden-file"
          type="file"
          accept=".txt,.md,.docx,.pdf,text/plain,application/pdf"
          onChange={(event) => {
            void handleReferenceScript(event.target.files?.[0]);
            event.currentTarget.value = '';
          }}
        />
        <div className="script-archive-bar" aria-label="剧本档案管理">
          <div className="script-archive-current">
            <span>剧本档案</span>
            <strong>{activeScriptArchive?.name || '当前工作稿'}</strong>
            <small>
              {activeScriptArchiveDirty ? '有未归档修改' : '已保存'}
              {' · '}{episodes.length} 集
              {' · '}{archivedSettingCount} 项设定/大纲
            </small>
          </div>
          <label className="script-archive-switch">
            <span>切换</span>
            <select
              value={activeScriptArchiveId}
              disabled={isGeneratingLocked || !scriptArchives.length}
              onChange={(event) => switchScriptArchive(event.target.value)}
            >
              <option value="" disabled>{scriptArchives.length ? '选择已保存剧本' : '暂无已保存剧本'}</option>
              {scriptArchives.map((archive) => (
                <option key={archive.id} value={archive.id}>
                  {archive.name} · {archive.snapshot.episodes?.length || 0} 集
                </option>
              ))}
            </select>
          </label>
          <div className="script-archive-actions">
            <button className="primary" disabled={isGeneratingLocked || !hasArchiveableScriptContent()} onClick={saveCurrentScriptArchive}>
              {activeScriptArchive ? '保存当前' : '保存当前剧本'}
            </button>
            {activeScriptArchive && (
              <button disabled={isGeneratingLocked} onClick={openScriptArchiveNameDialog}>另存为</button>
            )}
            <button className="danger" disabled={isGeneratingLocked || !activeScriptArchive} onClick={deleteCurrentScriptArchive}>删除</button>
          </div>
          {archiveNotice && <p className="script-archive-notice">{archiveNotice}</p>}
        </div>
        <div className="script-studio-tabs" aria-label="剧本生成方式">
          <button className={scriptMode === 'upload' ? 'active' : ''} onClick={() => setScriptMode('upload')}>上传剧本</button>
          <button className={scriptMode === 'ai' ? 'active' : ''} onClick={() => setScriptMode('ai')}>智能生剧本第二版 <span>智能体工作流</span></button>
          <button className={scriptMode === 'canvas' ? 'active' : ''} onClick={() => setScriptMode('canvas')}>自由画布</button>
        </div>

        {scriptMode === 'upload' && (
          <div className="script-upload-panel">
            <div
              className="script-upload-drop"
              onClick={(event) => {
                if (event.target === event.currentTarget) uploadInputRef.current?.click();
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void handleUploadScript(event.dataTransfer.files?.[0]);
              }}
            >
              {uploadedScript ? (
                <div className="script-uploaded-file">
                  <button className="script-upload-remove" aria-label="移除上传剧本" onClick={() => {
                    setUploadedScript(null);
                    setIdea('');
                    setExpertStatus('待上传');
                  }}>×</button>
                  <div className="script-upload-fileicon"><span>{formatFileSize(uploadedScript.size)}</span></div>
                  <p>{uploadedScript.name}</p>
                </div>
              ) : (
                <>
                  <div className="script-upload-actions">
                    <button className="primary" onClick={() => uploadInputRef.current?.click()}>
                      <b>＋</b> 上传剧本
                    </button>
                    <button onClick={() => { void pasteTextIntoStudio(); }}>粘贴文本</button>
                  </div>
                  <p>支持 txt / docx / pdf 格式，剧本字数不超过 10 万字，可拖拽至此处上传</p>
                  <small>上传后会自动按原文拆集，并提取设定和大纲；不会改写剧本内容</small>
                </>
              )}
            </div>
            <div className="script-upload-create-row">
              <div className="script-studio-controls">
                <div className={`script-control${activeStudioMenu === 'style' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'style' ? null : 'style')}>{style}⌄</button>
                  {activeStudioMenu === 'style' && (
                    <div className="script-control-menu">
                      {styleOptions.map((item) => <button key={item} className={style === item ? 'active' : ''} onClick={() => {
                        choosePresetStyle(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom script-style-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义风格</span>
                        <input
                          type="text"
                          value={customStyleDraft}
                          placeholder="例如：东方志怪水墨"
                          onFocus={activateCustomStyle}
                          onChange={(event) => applyCustomStyle(event.target.value)}
                          onBlur={finishCustomStyle}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              finishCustomStyle();
                              setActiveStudioMenu(null);
                            }
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'ratio' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'ratio' ? null : 'ratio')}>{ratio}⌄</button>
                  {activeStudioMenu === 'ratio' && (
                    <div className="script-control-menu">
                      {ratioOptions.map((item) => <button key={item} className={ratio === item ? 'active' : ''} onClick={() => {
                        onRatioChange(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'count' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'count' ? null : 'count')}>{episodeCount}⌄</button>
                  {activeStudioMenu === 'count' && (
                    <div className="script-control-menu">
                      {episodeCounts.map((item) => <button key={item} className={episodeCount === item ? 'active' : ''} onClick={() => {
                        setEpisodeCount(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义集数</span>
                        <input
                          type="number"
                          min="1"
                          max="200"
                          step="1"
                          value={episodeCount.replace(/[^\d]/g, '')}
                          onChange={(event) => applyCustomEpisodeCount(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setActiveStudioMenu(null);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'duration' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'duration' ? null : 'duration')}>{episodeDurationLabel}⌄</button>
                  {activeStudioMenu === 'duration' && (
                    <div className="script-control-menu">
                      {episodeDurations.map((item) => <button key={item} className={episodeDuration === item ? 'active' : ''} onClick={() => {
                        setEpisodeDuration(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义分钟</span>
                        <input
                          type="number"
                          min="0.5"
                          max="120"
                          step="0.5"
                          value={episodeDuration.replace(/[^\d.]/g, '')}
                          onChange={(event) => applyCustomDuration(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setActiveStudioMenu(null);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'model' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'model' ? null : 'model')}>{textModelLabel(textModel)}⌄</button>
                  {activeStudioMenu === 'model' && (
                    <div className="script-control-menu">
                      {modelOptions.map((item) => <button key={item.id} className={textModel === item.id ? 'active' : ''} onClick={() => {
                        setTextModel(item.id);
                        setActiveStudioMenu(null);
                      }}>{textModelLabel(item.id)}</button>)}
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'effort' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'effort' ? null : 'effort')}>{effortLabel}⌄</button>
                  {activeStudioMenu === 'effort' && (
                    <div className="script-control-menu">
                      <button className={reasoningEffort === 'high' ? 'active' : ''} onClick={() => {
                        setReasoningEffort('high');
                        setActiveStudioMenu(null);
                      }}>标准思考</button>
                      <button className={reasoningEffort === 'max' ? 'active' : ''} onClick={() => {
                        setReasoningEffort('max');
                        setActiveStudioMenu(null);
                      }}>深度思考</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="script-upload-run-actions">
                {isGeneratingLocked && (
                  <button type="button" className="script-stop-generate" onClick={stopGenerationTask}>
                    停止生成
                  </button>
                )}
                <button
                  className="script-check-now"
                  disabled={isGeneratingLocked || !uploadedScript}
                  onClick={() => { void checkUploadedScript(); }}
                >
                  检查剧本
                </button>
                <button
                  className="script-create-now"
                  disabled={isGeneratingLocked || !uploadedScript}
                  onClick={() => { if (uploadedScript) void segmentOriginalScript(uploadedScript.text, `上传剧本《${uploadedScript.name}》`); }}
                >
                  {isGeneratingLocked ? '处理中...' : uploadedScript ? '立即拆集' : '立即拆集'}
                </button>
              </div>
            </div>
          </div>
        )}

        {scriptMode === 'ai' && !SCRIPT_STUDIO_V1_VISIBLE && (
          <section className="script-v2-shell">
            <header className="script-v2-head">
              <div>
                <span className="script-v2-badge">智能生剧本 · 第二版</span>
                <h2>把创意、改编、分析拆成真正可控的编剧室流程</h2>
                <p>每条流程由不同智能体接力，结果写回当前项目的设定、大纲与分集剧本。</p>
              </div>
              <div className="script-v2-engine"><i />枢鹿编剧引擎</div>
            </header>

            <nav className="script-v2-workflows" aria-label="智能生剧本第二版流程">
              {(Object.keys(v2WorkflowMeta) as ScriptV2Workflow[]).map((workflow, index) => {
                const meta = v2WorkflowMeta[workflow];
                return (
                  <button
                    type="button"
                    key={workflow}
                    className={scriptV2.activeWorkflow === workflow ? 'active' : ''}
                    onClick={() => setScriptV2((previous) => ({ ...previous, activeWorkflow: workflow }))}
                  >
                    <span>0{index + 1}</span>
                    <strong>{meta.title}</strong>
                    <small>{meta.subtitle}</small>
                  </button>
                );
              })}
            </nav>

            <div className="script-v2-pipeline">
              {v2WorkflowMeta[scriptV2.activeWorkflow].agents.map((agent, index, list) => (
                <div key={agent}>
                  <span>{index + 1}</span><b>{agent}</b>{index < list.length - 1 && <i>→</i>}
                </div>
              ))}
            </div>

            <div className="script-v2-editor">
              {scriptV2.activeWorkflow === 'creative' && (
                <label className="script-v2-prompt">
                  <span>你的故事种子</span>
                  <textarea
                    value={idea}
                    onChange={(event) => { setIdea(event.target.value); setExpertStatus('待启动第二版创意流程'); }}
                    placeholder="可直接写类型，例如：悬疑竖屏微短剧。一个只在正午出现的女孩，发现全城撑黑伞的人正在被光抹去……"
                  />
                  <small>可直接写“爱情电影、悬疑短剧、古装连续剧”等类型。明确类型优先；未写明时由智能体结合创意识别，再以单集分钟数兜底。</small>
                </label>
              )}
              {scriptV2.activeWorkflow === 'rewrite' && (
                <>
                  <label className="script-v2-prompt">
                    <span>改编目标</span>
                    <textarea
                      value={scriptV2.rewriteInstruction}
                      onChange={(event) => setScriptV2((previous) => ({ ...previous, rewriteInstruction: event.target.value }))}
                      placeholder="说明要扩写/压缩到多少集、改变什么类型、强化哪些人物或情绪……"
                    />
                  </label>
                  <div className="script-v2-source">
                    <b>原稿来源</b>
                    <button className={scriptV2.sourceMode === 'current' ? 'active' : ''} onClick={() => setScriptV2((previous) => ({ ...previous, sourceMode: 'current' }))}>当前分集剧本 · {episodes.length} 集</button>
                    <button disabled={!uploadedScript} className={scriptV2.sourceMode === 'uploaded' ? 'active' : ''} onClick={() => setScriptV2((previous) => ({ ...previous, sourceMode: 'uploaded' }))}>{uploadedScript ? `上传稿 · ${uploadedScript.name}` : '暂无上传稿'}</button>
                  </div>
                </>
              )}
              {scriptV2.activeWorkflow === 'analysis' && (
                <>
                  <div className="script-v2-track">
                    <b>分析轨道</b>
                    {([
                      ['auto', '智能识别'],
                      ['emotion', '微短剧 · 情绪'],
                      ['structure', '剧集 · 结构'],
                      ['movie', '电影 · 工业节拍'],
                    ] as const).map(([value, label]) => (
                      <button key={value} className={scriptV2.analysisTrack === value ? 'active' : ''} onClick={() => setScriptV2((previous) => ({ ...previous, analysisTrack: value }))}>{label}</button>
                    ))}
                  </div>
                  <div className="script-v2-source">
                    <b>审片来源</b>
                    <button className={scriptV2.sourceMode === 'current' ? 'active' : ''} onClick={() => setScriptV2((previous) => ({ ...previous, sourceMode: 'current' }))}>当前分集剧本 · {episodes.length} 集</button>
                    <button disabled={!uploadedScript} className={scriptV2.sourceMode === 'uploaded' ? 'active' : ''} onClick={() => setScriptV2((previous) => ({ ...previous, sourceMode: 'uploaded' }))}>{uploadedScript ? `上传稿 · ${uploadedScript.name}` : '暂无上传稿'}</button>
                  </div>
                </>
              )}
            </div>

            <div className="script-v2-options">
              <label className="script-v2-style-option">
                <span>风格</span>
                <select
                  value={customStyleMode || styleIsCustom ? '__custom__' : style}
                  onChange={(event) => {
                    if (event.target.value === '__custom__') activateCustomStyle();
                    else choosePresetStyle(event.target.value);
                  }}
                >
                  {styleOptions.map((item) => <option key={item} value={item}>{item}</option>)}
                  <option value="__custom__">自定义风格…</option>
                </select>
                {(customStyleMode || styleIsCustom) && (
                  <input
                    className="script-v2-style-custom"
                    type="text"
                    value={customStyleDraft}
                    placeholder="输入风格，如：新黑色电影＋东方志怪"
                    autoFocus
                    onChange={(event) => applyCustomStyle(event.target.value)}
                    onBlur={finishCustomStyle}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') finishCustomStyle();
                    }}
                  />
                )}
              </label>
              <label><span>集数</span><input type="number" min="1" max="200" value={targetEpisodeCount()} onChange={(event) => applyCustomEpisodeCount(event.target.value)} /></label>
              <label><span>分钟/集</span><input type="number" min="0.5" max="120" step="0.5" value={targetEpisodeMinutes()} onChange={(event) => applyCustomDuration(event.target.value)} /></label>
              <label><span>模型</span><select value={textModel} onChange={(event) => setTextModel(event.target.value)}>{modelOptions.map((item) => <option value={item.id} key={item.id}>{textModelLabel(item.id)}</option>)}</select></label>
              <label><span>思考</span><select value={reasoningEffort} onChange={(event) => setReasoningEffort(event.target.value as 'high' | 'max')}><option value="high">标准</option><option value="max">深度</option></select></label>
            </div>

            {scriptV2.activeWorkflow === 'creative' && hasWorldviewAndOutline() && (
              <div className="script-v2-batch-control">
                <div>
                  <span>大纲确定后的分批制作</span>
                  <b>{v2RemainingEpisodes ? `下一批：第 ${v2NextEpisodeFrom}-${v2NextEpisodeTo} 集` : `全剧 ${targetEpisodeCount()} 集已完成`}</b>
                  <small>当前完成 {episodes.length}/{targetEpisodeCount()} 集；主要人物已随大纲进入总设定，分集人物与道具随对应剧本按需建立。</small>
                </div>
                <label>
                  <span>本次先生成</span>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, v2RemainingEpisodes)}
                    value={v2BatchCount}
                    disabled={!v2RemainingEpisodes || isGeneratingLocked}
                    onChange={(event) => setScriptV2((previous) => ({
                      ...previous,
                      generationBatchCount: Math.max(1, Math.min(Number.parseInt(event.target.value || '1', 10), Math.max(1, v2RemainingEpisodes))),
                    }))}
                  />
                  <em>集</em>
                </label>
                <button
                  className="script-v2-run"
                  disabled={isGeneratingLocked || !v2RemainingEpisodes}
                  onClick={() => { void generateV2ScriptFromOutline(); }}
                >
                  {isGeneratingLocked ? '分集制作中…' : v2RemainingEpisodes ? `生成第 ${v2NextEpisodeFrom}-${v2NextEpisodeTo} 集` : '全剧已完成'}
                </button>
              </div>
            )}

            <footer className="script-v2-runbar">
              <div>
                <b>{progressLabel()}</b>
                <small>{scriptV2.lastRunAt ? `上次运行 ${new Date(scriptV2.lastRunAt).toLocaleString('zh-CN')}` : '尚未运行第二版流程'}</small>
              </div>
              {isGeneratingLocked && <button className="script-stop-generate" onClick={stopGenerationTask}>停止任务</button>}
              <button className="script-v2-run" disabled={isGeneratingLocked} onClick={() => { void runScriptV2Workflow(); }}>
                {isGeneratingLocked ? '智能体协作中…' : `启动${v2WorkflowMeta[scriptV2.activeWorkflow].title}流程`}
              </button>
            </footer>

            {v2Result && (
              <aside className="script-v2-result">
                <header>
                  <div><span>最近一次结果</span><h3>{v2WorkflowMeta[(v2Result.workflow || scriptV2.activeWorkflow) as ScriptV2Workflow]?.title || '第二版工作流'}已完成</h3></div>
                  {typeof v2Report?.overallScore === 'number' && <strong>{v2Report.overallScore}<small>/100</small></strong>}
                </header>
                {v2Trace.length > 0 && (
                  <div className="script-v2-trace">
                    {v2Trace.map((item, index) => <div key={`${item.agent}-${index}`}><i>✓</i><span><b>{localizeScriptUiText(item.agent)}</b><small>{localizeScriptUiText(item.summary || '已完成')}</small></span></div>)}
                  </div>
                )}
                {v2FoundationSyncLabels.length > 0 && (
                  <div className="script-v2-foundation-sync">
                    <b>六项设定面板已对接</b>
                    <span>
                      {v2Result.foundationSync.mode === 'read' ? '本次分析已读取：' : '本次结果已同步更新：'}
                      {v2FoundationSyncLabels.join('、')}
                    </span>
                  </div>
                )}
                {(v2Report?.verdict || v2Doctor?.diagnosis || v2Report?.doctor?.diagnosis) && (
                  <p className="script-v2-verdict">{localizeScriptUiText(v2Doctor?.diagnosis || v2Report?.doctor?.diagnosis || v2Report?.verdict)}</p>
                )}
                {v2Result.workflow === 'creative' && v2Result.detectedFormat?.label && (
                  <div className="script-v2-format-result">
                    <span>智能识别类型</span>
                    <b>{v2Result.detectedFormat.scriptType || v2Result.detectedFormat.genre || v2Result.detectedFormat.label}</b>
                    <small>{v2Result.detectedFormat.label} · {v2Result.detectedFormat.source}{v2Result.detectedFormat.reason ? ` · ${v2Result.detectedFormat.reason}` : ''}</small>
                  </div>
                )}
                {v2Result.workflow === 'analysis' && v2Report?.codeScan && (
                  <div className="script-v2-scan-summary">
                    <div><b>{v2Report.codeScan.totalEpisodes ?? 0}</b><span>集</span></div>
                    <div><b>{v2Report.codeScan.totalScenes ?? 0}</b><span>场景</span></div>
                    <div><b>{v2Report.codeScan.characters?.length ?? 0}</b><span>角色</span></div>
                    <div><b>{v2Report.codeScan.violationCount ?? 0}</b><span>红线命中</span></div>
                    <div><b>{v2Report.codeScan.dialogueIssueCount ?? 0}</b><span>台词超限</span></div>
                  </div>
                )}
                {v2Result.harness?.enabled && (
                  <div className="script-v2-harness-summary">
                    <b>长剧记忆已启用</b>
                    <span>结构化记忆 · 按需上下文 · 场景时间线 · 节拍追踪</span>
                    <small>本次已生成 {v2Result.generatedEpisodes ?? 0} 集，项目长剧记忆已持续复用</small>
                  </div>
                )}
                {Array.isArray(v2Report?.dimensions) && (
                  <div className="script-v2-dimensions">
                    {v2Report.dimensions.slice(0, 6).map((item: any, index: number) => <div key={`${item.name}-${index}`}><span>{item.name}</span><b>{item.score ?? '—'}</b><small>{item.verdict || item.advice}</small></div>)}
                  </div>
                )}
                <div className="script-v2-result-actions">
                  {v2Result.workflow === 'analysis' && <button onClick={useAnalysisAsRewriteBrief}>把评估建议带入剧本改编</button>}
                  <button onClick={() => setActiveSettingKey('storyOutline')} disabled={!storyOutline.trim()}>查看已写入的大纲</button>
                </div>
              </aside>
            )}
          </section>
        )}

        {scriptMode === 'ai' && SCRIPT_STUDIO_V1_VISIBLE && (
          <>
            <div className="script-studio-box">
              <textarea
                ref={studioTextareaRef}
                value={idea}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  const hasCurrentScriptMention = nextValue.includes('@当前剧本');
                  setIdea(nextValue);
                  setCurrentScriptMentioned(hasCurrentScriptMention);
                  refreshMentionMenu(nextValue, event.target.selectionStart);
                  refreshMentionMenuFromTextarea();
                  setExpertStatus(hasCurrentScriptMention ? '已引用当前剧本，生成时会读取现有分集内容' : '待生成');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setMentionMenuOpen(false);
                  if (event.key === 'Backspace' || event.key === 'Delete') refreshMentionMenuFromTextarea();
                }}
                onKeyUp={(event) => {
                  if (event.key !== 'Escape') {
                    refreshMentionMenu(event.currentTarget.value, event.currentTarget.selectionStart);
                    refreshMentionMenuFromTextarea();
                  }
                }}
                onClick={(event) => {
                  refreshMentionMenu(event.currentTarget.value, event.currentTarget.selectionStart);
                }}
                onSelect={(event) => {
                  refreshMentionMenu(event.currentTarget.value, event.currentTarget.selectionStart);
                }}
                onCompositionEnd={(event) => {
                  refreshMentionMenu(event.currentTarget.value, event.currentTarget.selectionStart);
                  refreshMentionMenuFromTextarea();
                }}
                placeholder="输入你想要的剧本内容或上传参考文件进行改编..."
              />
              <button className="script-doc" aria-label="上传参考剧本" onClick={() => referenceInputRef.current?.click()}>
                <b>＋</b>
                <span>.docx</span>
              </button>
              {mentionMenuOpen && (
                <div className="script-mention-menu">
                  <button type="button" onClick={insertCurrentScriptMention} disabled={!episodes.length}>
                    <b>@</b>
                    <span>
                      <strong>当前剧本</strong>
                      <small>{episodes.length ? `引用当前 ${episodes.length} 集分集剧本` : '暂无可引用剧本'}</small>
                    </span>
                  </button>
                </div>
              )}
              {referenceFileName && (
                <div className="script-reference-tip">
                  <span>已接入《{referenceFileName}》，生成时会参考其类型与情节结构</span>
                  <button type="button" aria-label="取消参考剧本" onClick={clearReferenceScript}>×</button>
                </div>
              )}
            </div>

            <div className="script-studio-foot">
              <div className="script-studio-controls">
                <div className={`script-control${activeStudioMenu === 'style' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'style' ? null : 'style')}>{style}⌄</button>
                  {activeStudioMenu === 'style' && (
                    <div className="script-control-menu">
                      {styleOptions.map((item) => <button key={item} className={style === item ? 'active' : ''} onClick={() => {
                        choosePresetStyle(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom script-style-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义风格</span>
                        <input
                          type="text"
                          value={customStyleDraft}
                          placeholder="例如：东方志怪水墨"
                          onFocus={activateCustomStyle}
                          onChange={(event) => applyCustomStyle(event.target.value)}
                          onBlur={finishCustomStyle}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              finishCustomStyle();
                              setActiveStudioMenu(null);
                            }
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'ratio' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'ratio' ? null : 'ratio')}>{ratio}⌄</button>
                  {activeStudioMenu === 'ratio' && (
                    <div className="script-control-menu">
                      {ratioOptions.map((item) => <button key={item} className={ratio === item ? 'active' : ''} onClick={() => {
                        onRatioChange(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'count' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'count' ? null : 'count')}>{episodeCount}⌄</button>
                  {activeStudioMenu === 'count' && (
                    <div className="script-control-menu">
                      {episodeCounts.map((item) => <button key={item} className={episodeCount === item ? 'active' : ''} onClick={() => {
                        setEpisodeCount(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义集数</span>
                        <input
                          type="number"
                          min="1"
                          max="200"
                          step="1"
                          value={episodeCount.replace(/[^\d]/g, '')}
                          onChange={(event) => applyCustomEpisodeCount(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setActiveStudioMenu(null);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'duration' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'duration' ? null : 'duration')}>{episodeDurationLabel}⌄</button>
                  {activeStudioMenu === 'duration' && (
                    <div className="script-control-menu">
                      {episodeDurations.map((item) => <button key={item} className={episodeDuration === item ? 'active' : ''} onClick={() => {
                        setEpisodeDuration(item);
                        setActiveStudioMenu(null);
                      }}>{item}</button>)}
                      <label className="script-control-custom" onClick={(event) => event.stopPropagation()}>
                        <span>自定义分钟</span>
                        <input
                          type="number"
                          min="0.5"
                          max="120"
                          step="0.5"
                          value={episodeDuration.replace(/[^\d.]/g, '')}
                          onChange={(event) => applyCustomDuration(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setActiveStudioMenu(null);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'model' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'model' ? null : 'model')}>{textModelLabel(textModel)}⌄</button>
                  {activeStudioMenu === 'model' && (
                    <div className="script-control-menu">
                      {modelOptions.map((item) => <button key={item.id} className={textModel === item.id ? 'active' : ''} onClick={() => {
                        setTextModel(item.id);
                        setActiveStudioMenu(null);
                      }}>{textModelLabel(item.id)}</button>)}
                    </div>
                  )}
                </div>
                <div className={`script-control${activeStudioMenu === 'effort' ? ' open' : ''}`}>
                  <button onClick={() => setActiveStudioMenu(activeStudioMenu === 'effort' ? null : 'effort')}>{effortLabel}⌄</button>
                  {activeStudioMenu === 'effort' && (
                    <div className="script-control-menu">
                      <button className={reasoningEffort === 'high' ? 'active' : ''} onClick={() => {
                        setReasoningEffort('high');
                        setActiveStudioMenu(null);
                      }}>标准思考</button>
                      <button className={reasoningEffort === 'max' ? 'active' : ''} onClick={() => {
                        setReasoningEffort('max');
                        setActiveStudioMenu(null);
                      }}>深度思考</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="script-studio-generate">
                <div className="script-generate-status" title={progressLabel()}>
                  <span>{progressLabel()}</span>
                </div>
                <div className="script-generate-actions">
                  {isGeneratingLocked && (
                    <button type="button" className="script-stop-generate" onClick={stopGenerationTask}>
                      停止生成
                    </button>
                  )}
                  {hasExistingCreativeWork() && (
                    <button
                      type="button"
                      className="script-rewrite-world compact"
                      title="从世界观开始重写设定和大纲"
                      onClick={() => generateScript('settings')}
                      disabled={isGeneratingLocked || !idea.trim()}
                    >
                      重写设定
                    </button>
                  )}
                  <button
                    className="script-main-generate"
                    onClick={() => generateScript()}
                    disabled={isGeneratingLocked || !idea.trim()}
                  >
                    {mainGenerateLabel()}
                  </button>
                  <button
                    type="button"
                    className="script-confirm-outline compact"
                    title={confirmGenerateTitle()}
                    onClick={confirmOutlineAndGenerateScript}
                    disabled={isGeneratingLocked || !hasWorldviewAndOutline()}
                  >
                    {confirmGenerateLabel()}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {scriptMode === 'canvas' && (
          <div className="script-canvas-entry">
            <h2>自由画布</h2>
            <p>从空白画布开始搭建人物、场景、分集和镜头节点。</p>
            <button onClick={() => setExpertStatus('已进入自由画布草稿')}>进入画布</button>
          </div>
        )}
      </section>

      {pasteDialogOpen && (
        <div className="script-paste-mask" role="dialog" aria-modal="true" aria-label="粘贴文本">
          <section className="script-paste-dialog">
            <header>
              <h2>粘贴文本</h2>
              <button aria-label="关闭粘贴文本" onClick={() => setPasteDialogOpen(false)}>×</button>
            </header>
            <div className="script-paste-box">
              <textarea
                autoFocus
                value={pasteDraft}
                onChange={(event) => setPasteDraft(event.target.value.slice(0, 100000))}
                placeholder="请在此处粘贴剧本内容..."
              />
              <span>{pasteDraft.length}/100000</span>
            </div>
            <footer>
              <button onClick={() => setPasteDialogOpen(false)}>取消</button>
              <button className="primary" disabled={!pasteDraft.trim() || isGeneratingLocked} onClick={() => { void completePasteScript(); }}>完成</button>
            </footer>
          </section>
        </div>
      )}
      {archiveNameDialogOpen && (
        <div className="script-paste-mask" role="dialog" aria-modal="true" aria-label="保存当前剧本">
          <section className="script-archive-dialog">
            <header>
              <div>
                <span>完整快照</span>
                <h2>保存当前剧本</h2>
              </div>
              <button aria-label="关闭保存剧本对话框" onClick={() => setArchiveNameDialogOpen(false)}>×</button>
            </header>
            <p>将同时保存创意输入、世界观、结构预检、大纲、看点、逻辑规则、人物、道具、分集剧本及第二版流程结果。</p>
            <label>
              <span>档案名称</span>
              <input
                autoFocus
                maxLength={60}
                value={archiveNameDraft}
                onChange={(event) => setArchiveNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && archiveNameDraft.trim()) createScriptArchive();
                  if (event.key === 'Escape') setArchiveNameDialogOpen(false);
                }}
              />
            </label>
            <div className="script-archive-dialog-summary">
              <span>{episodes.length} 集分集剧本</span>
              <span>{archivedSettingCount} 项设定/大纲</span>
              <span>{scriptV2.lastResult ? '含最近第二版结果' : '暂无第二版结果'}</span>
            </div>
            <footer>
              <button onClick={() => setArchiveNameDialogOpen(false)}>取消</button>
              <button className="primary" disabled={!archiveNameDraft.trim()} onClick={createScriptArchive}>保存快照</button>
            </footer>
          </section>
        </div>
      )}
      <div className="script-reader-title">
        <h1>共 {episodes.length} 集</h1>
        <div className={`script-more${actionMenuOpen ? ' open' : ''}`}>
          <button aria-label="更多操作" onClick={() => setActionMenuOpen((open) => !open)}>...</button>
          {actionMenuOpen && (
            <div className="script-action-menu">
              <button onClick={() => handleActionMenu('已进入上传文件解析流程')}><i>↥</i><span>上传文件 · 解析新集</span></button>
              <button onClick={() => handleActionMenu('已新建一集草稿')}><i>＋</i><span>新建一集</span></button>
              <button onClick={downloadScript}><i>↧</i><span>下载剧本</span></button>
            </div>
          )}
        </div>
      </div>

      <div className="script-reader-body">
        <aside
          className={`script-rail${menuOpen ? ' open' : ''}`}
          aria-label="分集剧本悬浮目录"
          onMouseEnter={() => setMenuOpen(true)}
          onMouseLeave={() => setMenuOpen(false)}
          onFocus={() => setMenuOpen(true)}
          onBlur={() => setMenuOpen(false)}
        >
          <button className="script-rail-trigger" aria-label="展开分集剧本目录" onClick={() => setMenuOpen((open) => !open)}>
            <span />
            <span />
            <span />
            <span />
          </button>
          <div className="script-float">
            <h2>分集剧本</h2>
            <div className="script-float-list">
              {episodes.map((episode, index) => (
                <button
                  className={activeEpisode === index ? 'active' : ''}
                  key={episode.title}
                  onClick={() => {
                    setActiveEpisode(index);
                    setMenuOpen(false);
                  }}
                >
                  <i>{index + 1}.</i>
                  <span>{episode.title}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <article className="script-paper">
          <header className="script-paper-head">
            <button className="script-fold" aria-label="收起分集剧本">⌄</button>
            <h2>分集剧本</h2>
            <button className="script-collapse">收起全部</button>
          </header>

          {episodes.length ? (
            episodes.map((episode, episodeIndex) => (
              <section
                className={`script-episode${activeEpisode === episodeIndex ? ' active' : ''}`}
                key={`${episode.title}-${episodeIndex}`}
                ref={(element) => { episodeSectionRefs.current[episodeIndex] = element; }}
              >
                <h3><span>⌄</span><em>{episodeIndex + 1}.</em> {episode.title} <small>锁定</small></h3>
                <p className="screenplay-scene">剧本来源：{episode.scene}</p>

                {episode.scriptLines ? (
                  <div className="screenplay-pages">
                    {episode.scriptLines.map((line, index) => {
                      const isSlug = /^(内景|外景|内\/外景|INT\.|EXT\.)/.test(line);
                      const isTransition = /^(切至|淡出|转场|CUT TO|FADE OUT)/.test(line);
                      const isParen = /^（.+）：?$/.test(line);
                      const isCharacter = !isSlug && !isTransition && !isParen && line.length <= 8 && !/[。！？,.，]/.test(line);
                      const lineClass = isSlug ? 'slug' : isTransition ? 'transition' : isParen ? 'paren' : isCharacter ? 'character' : 'action';
                      return (
                        <p
                          className={`screenplay-line editable ${lineClass}`}
                          contentEditable
                          suppressContentEditableWarning
                          spellCheck={false}
                          key={`${episodeIndex}-${line}-${index}`}
                          onBlur={(event) => updateEpisodeScriptLine(episodeIndex, index, event.currentTarget.textContent || '')}
                        >
                          {line}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  episode.shots.map(([shotTitle, lines], shotIndex) => (
                    <div className="script-shot" key={`${episodeIndex}-${shotTitle}`}>
                      <h4>{shotTitle}</h4>
                      {lines.map((line, lineIndex) => (
                        <p
                          className="script-editable-line"
                          contentEditable
                          suppressContentEditableWarning
                          spellCheck={false}
                          key={`${episodeIndex}-${line}-${lineIndex}`}
                          onBlur={(event) => updateEpisodeShotLine(episodeIndex, shotIndex, lineIndex, event.currentTarget.textContent || '')}
                        >
                          {line}
                        </p>
                      ))}
                    </div>
                  ))
                )}

                {episode.agentNotes && episode.agentNotes.some((note) => note !== '按剧本智能体原格式展示') && (
                  <div className="screenwriter-notes">
                    {episode.agentNotes
                      .filter((note) => note !== '按剧本智能体原格式展示')
                      .map((note, noteIndex) => <span key={`${note}-${noteIndex}`}>{note}</span>)}
                  </div>
                )}
              </section>
            ))
          ) : (
            <section className="script-episode script-episode-blank" aria-label="空白分集剧本" />
          )}
        </article>
      </div>
    </div>
  );
}

function StyleView({
  onSave,
  selectedStyle,
  styleTable,
  draft,
  accountKey,
  libraryOpen,
  onLibraryOpenChange,
  ratio,
  onRatioChange,
  locked,
}: {
  onSave: (title: string, table: StyleTable, locked: boolean) => void;
  selectedStyle: string;
  styleTable?: StyleTable;
  draft?: FilmProject['draft'];
  accountKey: string;
  libraryOpen: boolean;
  onLibraryOpenChange: (open: boolean) => void;
  ratio: string;
  onRatioChange: (ratio: string) => void;
  locked?: boolean;
}) {
  const [userStyleCards, setUserStyleCards] = useState<StyleCard[]>(() => readUserStyleCards(accountKey));
  useEffect(() => {
    setUserStyleCards(readUserStyleCards(accountKey));
  }, [accountKey]);
  const allStyleCards = useMemo(() => [
    ...userStyleCards,
    ...styleCards.filter((card) => !userStyleCards.some((custom) => custom.title === card.title)),
  ], [userStyleCards]);
  const selectedPreset = allStyleCards.find((card) => card.title === selectedStyle);
  const initialPreset = selectedPreset || allStyleCards[0] || styleCards[0];
  const [filter, setFilter] = useState<'全部' | '我的预设' | '真人' | '2D' | '3D'>('全部');
  const [query, setQuery] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [styleName, setStyleName] = useState(selectedStyle === '未锁定导演风格' ? initialPreset.title : selectedStyle);
  const [table, setTable] = useState<StyleTable>(() => rewriteStyleVisualGenre(styleTable || initialPreset.table, selectedStyle === '未锁定导演风格' ? initialPreset.title : selectedStyle, selectedPreset?.tag || initialPreset.tag));
  const [activeGroup, setActiveGroup] = useState<string>(styleDirectionGroups[0].key);
  const [activeDimension, setActiveDimension] = useState<string>(styleDirectionGroups[0].dimensions[0]);
  const [localLocked, setLocalLocked] = useState(Boolean(locked));
  const [recommending, setRecommending] = useState(false);
  const [recommendStatus, setRecommendStatus] = useState('');
  const [videoType, setVideoType] = useState(styleTable?.production?.videoType || draft?.videoType || '短剧');
  const [aspectRatio, setAspectRatio] = useState(styleTable?.production?.aspectRatio || ratio || '16:9');

  useEffect(() => {
    if (styleTable) {
      setTable(rewriteStyleVisualGenre(styleTable, styleName || selectedStyle, selectedPreset?.tag || inferStyleTag(styleName || selectedStyle, styleTable)));
      setVideoType(styleTable.production?.videoType || draft?.videoType || '短剧');
      setAspectRatio(styleTable.production?.aspectRatio || ratio || '16:9');
      setLocalLocked(Boolean(locked));
      return;
    }
    if (customOpen || !selectedPreset) return;
    setStyleName(selectedPreset.title);
    setTable(cloneStyleTable(selectedPreset.table));
    setLocalLocked(Boolean(locked));
  }, [styleTable, selectedPreset, customOpen, locked, draft?.videoType, ratio]);

  const visibleCards = allStyleCards.filter((card) => {
    const categoryMatch = filter === '全部' || (filter === '我的预设' ? !card.builtin : card.tag === filter);
    const searchText = `${card.title} ${card.desc} ${formatStyleTableForPrompt(card.title, card.table)}`;
    return categoryMatch && (!query.trim() || searchText.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const currentGroup = styleDirectionGroups.find((group) => group.key === activeGroup) || styleDirectionGroups[0];
  const dimensionKeys = currentGroup.dimensions;
  const currentDimension = styleDimensions[activeDimension] || styleDimensions[dimensionKeys[0]];
  const persistUserStyle = (title: string, nextTable: StyleTable) => {
    const tag = inferStyleTag(title, nextTable);
    const tableSnapshot = rewriteStyleVisualGenre(nextTable, title, tag);
    const card: StyleCard = {
      id: styleIdFromTitle(title),
      title,
      tag,
      desc: '当前账号下保存的自定义导演风格。',
      thumbnail: selectedPreset?.thumbnail || styleThumbPath('retro-atomic'),
      table: tableSnapshot,
      builtin: false,
    };
    setUserStyleCards((current) => {
      const next = [card, ...current.filter((item) => item.title !== title && item.id !== card.id)];
      writeUserStyleCards(accountKey, next);
      return next;
    });
    setFilter('我的预设');
  };
  const pickPreset = (card: StyleCard) => {
    const nextTable = cloneStyleTable(card.table);
    nextTable.production = { videoType, aspectRatio };
    setCustomOpen(false);
    setStyleName(card.title);
    setTable(nextTable);
    setLocalLocked(false);
    onLibraryOpenChange(false);
    setActiveGroup(styleDirectionGroups[0].key);
    setActiveDimension(styleDirectionGroups[0].dimensions[0]);
    onSave(card.title, nextTable, false);
  };
  const startCustomStyle = () => {
    const nextTable = cloneStyleTable(styleTable || table || makeStyleTable());
    nextTable.production = { videoType, aspectRatio };
    setCustomOpen(true);
    setLocalLocked(false);
    onLibraryOpenChange(false);
    setStyleName(selectedStyle === '未锁定导演风格' ? '自定义风格提示词' : selectedStyle);
    setTable(nextTable);
  };
  const saveStyle = (nextLocked: boolean) => {
    const name = styleName.trim() || '自定义风格提示词';
    const tableToSave = { ...rewriteStyleVisualGenre(table, name, inferStyleTag(name, table)), production: { videoType, aspectRatio } };
    setStyleName(name);
    setTable(tableToSave);
    setLocalLocked(nextLocked);
    setCustomOpen(false);
    if (customOpen || !styleCards.some((card) => card.title === name)) persistUserStyle(name, tableToSave);
    onSave(name, tableToSave, nextLocked);
  };
  const changeField = (path: string, value: string, multi?: boolean) => {
    setTable((current) => setStyleValue(current, path, value, multi));
    setLocalLocked(false);
    setCustomOpen(true);
  };
  const changeProduction = (field: 'videoType' | 'aspectRatio', value: string) => {
    if (field === 'videoType') setVideoType(value);
    if (field === 'aspectRatio') {
      setAspectRatio(value);
      onRatioChange(value);
    }
    setTable((current) => ({
      ...cloneStyleTable(current),
      production: {
        videoType,
        aspectRatio,
        ...(current.production || {}),
        [field]: value,
      },
    }));
    setLocalLocked(false);
    setCustomOpen(true);
  };
  const recommendStyleWithAgent = async () => {
    const scriptSource = draftToStyleSource(draft);
    if (!scriptSource.trim()) {
      setRecommendStatus('请先在模块1填写或生成剧本，再让智能体推荐风格。');
      return;
    }
    setRecommending(true);
    setRecommendStatus('正在请求智能体推荐导演风格...');
    try {
      const agentsResponse = await api.get<{ agents: { id: number; name: string }[] }>('/agents');
      const agent = agentsResponse.agents.find((item) => /风格|影视|剧本|通用/.test(item.name)) || agentsResponse.agents[0];
      if (!agent) throw new Error('未找到可用智能体');
      const sessionResponse = await api.post<{ session: { id: number } }>('/sessions', {
        title: '模块2导演风格智能推荐',
        agentId: agent.id,
      });
      const schemaSample = makeStyleTable();
      const message = [
        '你是模块2「导演风格定调智能体」。请根据剧本，为当前项目推荐一套导演风格，并填写完整《导演风格表》。',
        '只返回 JSON，不要 Markdown，不要解释。JSON 结构必须是：',
        '{"title":"风格名称","table":StyleTable}',
        'StyleTable 字段必须与下面样例完全一致，所有字段都要填写具体、可执行的中文取值：',
        JSON.stringify(schemaSample, null, 2),
        '要求：title 用 6-14 个中文字符；style_words.textures 是字符串数组；redlines 至少 3 条；production.videoType 和 production.aspectRatio 必须保留用户指定值；风格必须服务剧本类型、人物情绪、冲突节奏、视频类型、画面比例和下游分镜/资产生成。',
        `视频类型：${videoType}`,
        `画面比例：${aspectRatio}`,
        `当前已选风格参考：${selectedStyle}`,
        `当前表参考：\n${formatStyleTableForPrompt(styleName, table)}`,
        `剧本上下文：\n${scriptSource}`,
      ].join('\n\n');
      let content = '';
      await new Promise<void>((resolve, reject) => {
        streamChat(
          {
            sessionId: sessionResponse.session.id,
            message,
            thinking: true,
            effort: 'max',
            temperature: 0.45,
            maxTokens: 6000,
          },
          (event) => {
            if (event.type === 'content' && event.text) {
              content += event.text;
              setRecommendStatus(`智能体正在填写风格表...${content.length} 字`);
            }
            if (event.type === 'done') resolve();
            if (event.type === 'error') reject(new Error(event.error || '智能体推荐失败'));
          }
        );
      });
      const parsed = extractJsonObject<{ title?: string; table?: Partial<StyleTable> } & Partial<StyleTable>>(content);
      const rawTable = parsed?.table || parsed;
      if (!parsed || !rawTable?.style_words || !rawTable?.type_tone) throw new Error('智能体返回格式无法解析');
      const nextTitle = (parsed.title || '智能推荐导演风格').trim();
      const nextBaseTable = makeStyleTable({ ...(rawTable as Partial<StyleTable>), production: { videoType, aspectRatio } });
      const nextTable = rewriteStyleVisualGenre(nextBaseTable, nextTitle, inferStyleTag(nextTitle, nextBaseTable));
      setStyleName(nextTitle);
      setTable(nextTable);
      setVideoType(nextTable.production?.videoType || videoType);
      setAspectRatio(nextTable.production?.aspectRatio || aspectRatio);
      onRatioChange(nextTable.production?.aspectRatio || aspectRatio);
      setCustomOpen(true);
      setLocalLocked(false);
      persistUserStyle(nextTitle, nextTable);
      onSave(nextTitle, nextTable, false);
      setRecommendStatus(`已根据剧本填写「${nextTitle}」，请检查后确认锁定。`);
    } catch (error: any) {
      setRecommendStatus(error?.message || '智能体推荐失败，请稍后重试。');
    } finally {
      setRecommending(false);
    }
  };

  return (
    <>
      <section className="style-tool-row">
        <button className="style-tool-button" onClick={() => onLibraryOpenChange(true)}>风格库</button>
        <button className="style-tool-button primary" onClick={recommendStyleWithAgent} disabled={recommending}>
          {recommending ? '智能体填写中...' : '智能体推荐并填写'}
        </button>
        {recommendStatus && <span>{recommendStatus}</span>}
      </section>
      {libraryOpen && (
        <div className="style-library-mask" role="dialog" aria-modal="true" aria-label="风格库">
          <section className="style-library-card style-library-modal">
            <div className="style-library-head">
              <div>
                <h2>风格库</h2>
              </div>
              <div className="filmapp-tabs style-library-tabs">
                {(['全部', '我的预设', '真人', '2D', '3D'] as const).map((item) => (
                  <button key={item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>{item}</button>
                ))}
              </div>
              <label className="style-search" aria-label="搜索风格">
                <span>搜索</span>
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索风格名 / 风格词" />
              </label>
              <button className="style-library-close" aria-label="关闭风格库" onClick={() => onLibraryOpenChange(false)}>×</button>
            </div>
            <div className="filmapp-style-grid style-library-strip">
              <button className={`filmapp-style style-preset-card custom${customOpen ? ' selected' : ''}`} onClick={startCustomStyle}>
                <strong>+</strong>
                <h2>自定义风格提示词</h2>
              </button>
              {visibleCards.map((card) => (
                <button
                  className={`filmapp-style style-preset-card ${card.id}${selectedStyle === card.title && !customOpen ? ' selected' : ''}`}
                  key={card.id}
                  title={`选择 ${card.title}`}
                  style={styleCardBackgroundStyle(card)}
                  onClick={() => pickPreset(card)}
                >
                  <span>{card.tag}</span>
                  <h2>{card.title}</h2>
                </button>
              ))}
              {!visibleCards.length && (
                <div className="style-empty-note">
                  {filter === '我的预设' ? '当前账号还没有自定义风格预设。' : '没有匹配的风格。'}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      <section className="filmapp-panel style-editor">
        <div className="filmapp-panel-head">
          <h2>导演风格表</h2>
          <span>{localLocked ? 'G02 已锁定' : '待确认锁定'}</span>
        </div>
        <div className="style-name-row">
          <label>
            <span>当前风格</span>
            <div className="style-name-picker">
              <input value={styleName} onChange={(event) => {
                const nextName = event.target.value;
                setStyleName(nextName);
                setTable((current) => rewriteStyleVisualGenre(current, nextName || '自定义风格提示词', inferStyleTag(nextName || '自定义风格提示词', current)));
                setCustomOpen(true);
                setLocalLocked(false);
              }} placeholder="输入导演风格名称" />
              <button type="button" onClick={() => onLibraryOpenChange(true)}>选择风格</button>
            </div>
          </label>
          <label>
            <span>视频类型</span>
            <select value={videoType} onChange={(event) => changeProduction('videoType', event.target.value)}>
              {videoTypeOptions.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>画面比例</span>
            <select value={aspectRatio} onChange={(event) => changeProduction('aspectRatio', event.target.value)}>
              {ratioOptions.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <button onClick={() => saveStyle(false)}>保存为当前风格</button>
          <button className="primary" onClick={() => saveStyle(true)}>确认锁定</button>
          {localLocked && <button onClick={() => setLocalLocked(false)}>我要微调</button>}
        </div>
        <div className="style-direction-grid">
          {styleDirectionGroups.map((group) => (
            <button
              key={group.key}
              className={activeGroup === group.key ? 'active' : ''}
              onClick={() => {
                setActiveGroup(group.key);
                setActiveDimension(group.dimensions[0]);
              }}
            >
              <b>{group.title}</b>
              <span>{group.desc}</span>
            </button>
          ))}
        </div>
        <div className="style-table-layout">
          <aside className="style-dimension-list">
            {dimensionKeys.map((key) => {
              const dimension = styleDimensions[key];
              return (
                <button key={key} className={activeDimension === key ? 'active' : ''} onClick={() => setActiveDimension(key)}>
                  <span>{dimension.number}</span>
                  <b>{dimension.title}</b>
                </button>
              );
            })}
          </aside>
          <div className="style-field-panel">
            <div className="style-field-head">
              <h3>{currentDimension.number} {currentDimension.title}</h3>
              <p>视觉画风 / 流派由当前风格自动重写，其余字段可继续按项目需要微调。</p>
            </div>
            <div className="style-field-grid">
              {currentDimension.fields.map((field) => (
                <label key={field.path}>
                  <span>{field.label}</span>
                  <input
                    value={getStyleValue(table, field.path)}
                    onChange={(event) => {
                      if (field.path !== 'style_words.genre') changeField(field.path, event.target.value, field.multi);
                    }}
                    readOnly={field.path === 'style_words.genre'}
                    placeholder={field.multi ? '多个值用顿号分隔' : field.path === 'style_words.genre' ? '自动生成' : '填写具体风格取值'}
                  />
                </label>
              ))}
              {activeDimension === 'cut' && (
                <label>
                  <span>风格红线</span>
                  <input
                    value={(table.redlines || []).join('、')}
                    onChange={(event) => {
                      setTable((current) => ({ ...cloneStyleTable(current), redlines: event.target.value.split(/[、,，]/).map((item) => item.trim()).filter(Boolean) }));
                      setLocalLocked(false);
                    }}
                    placeholder="多个红线用顿号分隔"
                  />
                </label>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function StoryboardView({
  project,
  onStoryboardChange,
  onStoryboardVersionsChange,
  onDraftPatch,
  onAction,
}: {
  project: FilmProject;
  onStoryboardChange: (storyboard: StoryboardDraft, episodeIndex: number) => void;
  onStoryboardVersionsChange: (versions: StoryboardVersion[], storyboard: StoryboardDraft, episodeIndex: number) => void;
  onDraftPatch: (draftPatch: Partial<NonNullable<FilmProject['draft']>>) => void;
  onAction: (message: string) => void;
}) {
  const projectEpisodes = project.draft?.episodes || [];
  const episodeKeyFor = (index: number) => `episode-${index + 1}`;
  const lastStoryboardEpisodeStorageKey = `shulu_storyboard_last_episode:${project.localId}`;
  const readLastStoryboardEpisodeIndex = () => {
    try {
      const saved = Number(window.localStorage?.getItem(lastStoryboardEpisodeStorageKey));
      return Number.isInteger(saved) && saved >= 0 && saved < projectEpisodes.length ? saved : null;
    } catch {
      return null;
    }
  };
  const writeLastStoryboardEpisodeIndex = (index: number | null) => {
    try {
      if (index === null) window.localStorage?.removeItem(lastStoryboardEpisodeStorageKey);
      else window.localStorage?.setItem(lastStoryboardEpisodeStorageKey, String(index));
    } catch {
      /* best effort */
    }
  };
  const storyboardForEpisode = (index: number) => (
    preferStoryboardDraftSnapshot(
      project.draft?.storyboardsByEpisode?.[episodeKeyFor(index)],
      readStoryboardBackup(project, episodeKeyFor(index)) || undefined,
    ) || emptyStoryboardDraft()
  );
  const episodeScopeScenes = (storyboard: StoryboardDraft, index: number) => {
    const scopedRawShots = normalizeRawShotList(storyboard.rawShots);
    const fromRawShots = scenesFromRawShots(scopedRawShots);
    const episode = projectEpisodes[index];
    const fromScript = episode ? makeScenes([episode], scopedRawShots) : [];
    return mergeSceneRows(fromRawShots, fromScript);
  };
  const normalizeEpisodeStoryboard = (storyboard: StoryboardDraft, index: number) => normalizeStoryboardDraft(storyboard, episodeScopeScenes(storyboard, index));
  const initialEpisodeIndex = readLastStoryboardEpisodeIndex();
  const [selectedEpisodeIndex, setSelectedEpisodeIndex] = useState<number | null>(initialEpisodeIndex);
  const initialStoryboardDraft = initialEpisodeIndex === null
    ? normalizeEpisodeStoryboard(storyboardForEpisode(0), 0)
    : normalizeEpisodeStoryboard(storyboardForEpisode(initialEpisodeIndex), initialEpisodeIndex);
  const [draft, setDraft] = useState<StoryboardDraft>(initialStoryboardDraft);
  const storyboardDraftRef = useRef<StoryboardDraft>(initialStoryboardDraft);
  const [cascadePreview, setCascadePreview] = useState<CascadePreviewItem[] | null>(null);
  const [cascadeSource, setCascadeSource] = useState<{ table: StoryboardTableKey; rowIndex: number; field: string } | null>(null);
  const [insertShotText, setInsertShotText] = useState('');
  const [insertAfterIndex, setInsertAfterIndex] = useState(-1);
  const [deleteFinalIndex, setDeleteFinalIndex] = useState(0);
  const [selectedStoryboardVersionId, setSelectedStoryboardVersionId] = useState(project.draft?.storyboardVersions?.[0]?.id || '');
  const [storyboardVersionDialogOpen, setStoryboardVersionDialogOpen] = useState(false);
  const [storyboardVersionName, setStoryboardVersionName] = useState('');
  const [storyboardVersionDeleteId, setStoryboardVersionDeleteId] = useState('');
  const [tableZoom, setTableZoom] = useState(1);
  const [storyRunMenu, setStoryRunMenu] = useState<'model' | 'effort' | null>(null);
  const [textModels, setTextModels] = useState<TextModelOption[]>([]);
  const [textModel, setTextModel] = useState(project.draft?.textModel || 'deepseek-v4-flash');
  const [reasoningEffort, setReasoningEffort] = useState<'high' | 'max'>(project.draft?.reasoningEffort || 'max');
  const [rowRewriteDialog, setRowRewriteDialog] = useState<{ table: StoryboardTableKey; rowIndex: number } | null>(null);
  const [rowRewriteText, setRowRewriteText] = useState('');
  const [rowRewriteRunning, setRowRewriteRunning] = useState(false);
  const [v3ShotRewriteIndex, setV3ShotRewriteIndex] = useState<number | null>(null);
  const [v3ShotRewriteText, setV3ShotRewriteText] = useState('');
  const [v3ShotRewriteRunning, setV3ShotRewriteRunning] = useState(false);
  const [v3ShotRewriteMinimized, setV3ShotRewriteMinimized] = useState(false);
  const [storyboardViewMode, setStoryboardViewMode] = useState<'classic' | 'v3'>('v3');
  const [storyboardV3Table, setStoryboardV3Table] = useState<StoryboardTableKey>('T6');
  const [storyboardV3Panel, setStoryboardV3Panel] = useState<'storyboard' | 'prompts' | 'assets'>('storyboard');
  const [promptSegmentDuration, setPromptSegmentDuration] = useState<15 | 30>(15);
  const [storyboardV3Status, setStoryboardV3Status] = useState('');
  const [storyboardV3Generating, setStoryboardV3Generating] = useState(false);
  const [storyboardAgentRunning, setStoryboardAgentRunning] = useState<StoryboardAgentRunKind | null>(null);
  const [storyboardAgentJob, setStoryboardAgentJob] = useState<FilmJob | null>(null);
  const [storyboardAgentStartedAt, setStoryboardAgentStartedAt] = useState<number | null>(null);
  const [storyboardAgentLastElapsedMs, setStoryboardAgentLastElapsedMs] = useState<number | null>(null);
  const [storyboardAgentTimerNow, setStoryboardAgentTimerNow] = useState(() => Date.now());
  const [storyboardSegmentAgentStatus, setStoryboardSegmentAgentStatus] = useState('');
  const [storyboardDynamicAgentStatus, setStoryboardDynamicAgentStatus] = useState('');
  const [storyboardAgentProgressItems, setStoryboardAgentProgressItems] = useState<StoryboardAgentProgressItem[]>([]);
  const storyboardV3AbortRef = useRef<AbortController | null>(null);
  const storyboardAgentAbortRef = useRef<AbortController | null>(null);
  const storyboardAgentTimerServerSyncRef = useRef(0);
  const generationAbortRef = useRef<AbortController | null>(null);
  const activeStoryboardProjectRef = useRef(project.localId);
  const [generationProgress, setGenerationProgress] = useState<StoryboardGenerationProgress | null>(() => {
    const saved = readStoryboardRunBackup(project);
    if (!saved) return null;
    if (!saved.active) return saved;
    return {
      ...saved,
      active: false,
      restored: true,
      updatedAt: new Date().toISOString(),
      message: `${saved.message}。页面刷新后已断开实时连接，请查看表格是否已更新；如未更新，可重新生成 T1 或继续生成。`,
      error: saved.error || '刷新导致前端无法继续接收本次任务结果',
    };
  });
  useEffect(() => {
    storyboardDraftRef.current = draft;
  }, [draft]);
  const selectedEpisode = selectedEpisodeIndex === null ? null : projectEpisodes[selectedEpisodeIndex];
  const selectedEpisodeNumber = (selectedEpisodeIndex ?? 0) + 1;
  const selectedEpisodeProductionSetting = (project.draft?.episodeProductionSettings || []).find(
    (item) => item.episodeNumber === selectedEpisodeNumber
  );
  const effectiveCharacterSetting = selectedEpisodeProductionSetting?.characterSetting?.trim()
    || project.draft?.characterSetting
    || '';
  const effectivePropsSetting = selectedEpisodeProductionSetting?.propsSetting?.trim()
    || project.draft?.propsSetting
    || '';
  const storyboardAgentOperationKey = selectedEpisodeIndex === null
    ? ''
    : `shulu-v3:${project.localId}:${selectedEpisodeIndex}`;
  const storyboardAgentProgressStorageKey = storyboardAgentOperationKey ? `shulu_storyboard_agent_progress:${storyboardAgentOperationKey}` : '';
  const storyboardAgentJobStorageKey = storyboardAgentOperationKey ? `shulu_storyboard_agent_job:${storyboardAgentOperationKey}` : '';
  const storyboardAgentTimerStorageKey = storyboardAgentOperationKey ? `shulu_storyboard_agent_timer:${storyboardAgentOperationKey}` : '';
  const currentEpisodeKey = selectedEpisodeIndex === null ? '' : episodeKeyFor(selectedEpisodeIndex);
  const hasSource = selectedEpisode
    ? !!(selectedEpisode.scriptLines?.length || selectedEpisode.shots.length)
    : projectEpisodes.some((episode) => (episode.scriptLines?.length || episode.shots.length));
  const modelOptions = textModels.length ? textModels : [
    { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  ];
  const textModelLabel = (id: string) => modelOptions.find((item) => item.id === id)?.name || id;
  const effortLabel = reasoningEffort === 'max' ? '深度思考' : '标准思考';
  const upstreamItems = [
    { label: '剧本正文', value: hasSource ? `${projectEpisodes.length} 集` : '' },
    { label: '导演风格', value: project.style || '' },
    { label: '世界观', value: project.draft?.worldview || '' },
    { label: '逻辑规则', value: project.draft?.logicRules || '' },
    { label: selectedEpisode ? `第 ${selectedEpisodeNumber} 集人物设定` : '人物设定', value: effectiveCharacterSetting },
    { label: selectedEpisode ? `第 ${selectedEpisodeNumber} 集道具设定` : '道具设定', value: effectivePropsSetting },
    { label: '故事大纲', value: project.draft?.storyOutline || '' },
  ];
  const tableLogicChecks = Array.isArray((draft.handoff as any)?.tableLogicChecks) ? (draft.handoff as any).tableLogicChecks : [];
  const tableLogicIssueCount = tableLogicChecks.filter((item: any) => item.status !== '通过').length;
  const handoffAssets = Array.isArray((draft.handoff as any)?.assetNeeds)
    ? (draft.handoff as any).assetNeeds.filter((item: any) => item.type === '角色' || item.type === '场景')
    : [];
  const storyboardVersions = project.draft?.storyboardVersions || [];
  const episodeStoryboardVersions = storyboardVersions.filter((version) => (
    !currentEpisodeKey || !version.episodeKey || version.episodeKey === currentEpisodeKey
  ));
  const progressPhases = [
    {
      step: 1,
      label: '分镜拆分专家',
      detail: '读取分集剧本正文，排除设定/大纲等非剧本段落，拆成 T1 原始分镜表',
      checks: ['输入：完整分集剧本正文', '输出：T1 镜头段落、角色/对白、节奏倾向', '校验：每条 sceneRef 必须能回指剧本段落'],
    },
    {
      step: 2,
      label: '人物形象专家',
      detail: '结合人物设定与 T1 出场信息，生成 T2 角色外形、身份锚点和资产交接线索',
      checks: ['输入：人物设定、世界观、T1', '输出：角色名、简单外形、一致性锚点', '校验：角色需保留出场镜头引用，便于交接管理'],
    },
    {
      step: 2,
      label: '场景布置专家',
      detail: '读取剧本空间描写与 T1 镜头文本，拆出 T3 可复用拍摄场景和空间锚点',
      checks: ['输入：完整剧本、T1、世界观/逻辑规则', '输出：场景名、内外景、时间、空间布置', '校验：同一集不同拍摄区域不强行合并'],
    },
    {
      step: 3,
      label: '分镜依据专家',
      detail: '逐条对齐 T1/T2/T3，生成 T4 镜头任务、人物内核、空间连续性和叙事信息',
      checks: ['输入：T1 原始分镜、T2 角色、T3 场景', '输出：六列任务依据 + film-agent 九维补齐', '校验：T4 rawShotId 必须命中 T1'],
    },
    {
      step: 4,
      label: '分镜切分专家',
      detail: '按导演风格和镜头任务拆 T5，补充空镜、反应镜、艺术表达镜与资产需求',
      checks: ['输入：T1/T4/T2/T3、导演风格', '输出：镜头序号、镜头类型、内容、切分理由', '校验：T5 只能引用已有剧情，不新增剧本外事件'],
    },
    {
      step: 5,
      label: '视觉设计专家',
      detail: '为 T6 填充景别、初始帧、关键帧、结束空间、光影、运镜和时长',
      checks: ['输入：T3 空间锚点、T4 依据、T5 镜头内容、导演风格表', '输出：可拍摄的视觉字段', '校验：空间、光源、站位能与前后镜衔接'],
    },
    {
      step: 5,
      label: '表演设计专家',
      detail: '为 T6 补足人物动作、微表情、对白和语气，确保表演可见、可拍、可执行',
      checks: ['输入：T2 人物锚点、T4 人物内核、T5 镜头任务', '输出：动作、微表情、台词、语气', '校验：不写不可见心理，只写镜头能拍到的表演'],
    },
    {
      step: 6,
      label: '交接整理',
      detail: '整理模块4资产、模块5视频提示种子、连续性检查和六表关系',
      checks: ['输入：T1-T6 完整六表', '输出：角色/场景出场集数、镜头标志、模块5提示种子', '校验：角色/场景交接项必须带 episodeRefs 与 shotMarks'],
    },
  ];
  const phasesForGeneration = (targetStep = 5, targetTable?: StoryboardTableKey) => {
    if (!targetTable) return progressPhases.filter((phase) => phase.step <= targetStep);
    if (targetTable === 'T1') return progressPhases.filter((phase) => phase.label === '分镜拆分专家');
    if (targetTable === 'T2') return progressPhases.filter((phase) => phase.label === '人物形象专家');
    if (targetTable === 'T3') return progressPhases.filter((phase) => phase.label === '场景布置专家');
    if (targetTable === 'T4') return progressPhases.filter((phase) => phase.label === '分镜依据专家');
    if (targetTable === 'T5') return progressPhases.filter((phase) => phase.label === '分镜切分专家');
    return progressPhases.filter((phase) => phase.label === '视觉设计专家' || phase.label === '表演设计专家');
  };
  const setPersistedGenerationProgress = (next: StoryboardGenerationProgress | null | ((current: StoryboardGenerationProgress | null) => StoryboardGenerationProgress | null)) => {
    setGenerationProgress((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      const withTimestamp = resolved ? { ...resolved, updatedAt: new Date().toISOString() } : null;
      writeStoryboardRunBackup(project, withTimestamp);
      return withTimestamp;
    });
  };
  const visiblePhases = generationProgress
    ? phasesForGeneration(generationProgress.targetStep, generationProgress.targetTable)
    : phasesForGeneration(5);
  const activeProgressPhase = generationProgress ? visiblePhases[generationProgress.phaseIndex] || visiblePhases[0] : undefined;
  const progressPercent = generationProgress
    ? Math.min(100, Math.round(((generationProgress.phaseIndex + (generationProgress.active ? 0.35 : 1)) / Math.max(visiblePhases.length, 1)) * 100))
    : 0;
  const storyboardAgentTimerStartMs = parseFilmJobTimestamp(storyboardAgentJob?.startedAt)
    || parseFilmJobTimestamp(storyboardAgentJob?.createdAt)
    || storyboardAgentStartedAt;
  const storyboardAgentTimerEndMs = parseFilmJobTimestamp(storyboardAgentJob?.finishedAt);
  const storyboardAgentIsActive = !!storyboardAgentRunning || !!storyboardAgentJob;
  const storyboardAgentElapsedMs = storyboardAgentIsActive
    ? (storyboardAgentTimerStartMs
      ? Math.max(0, (storyboardAgentTimerEndMs || storyboardAgentTimerNow) - storyboardAgentTimerStartMs)
      : storyboardAgentLastElapsedMs)
    : (storyboardAgentLastElapsedMs ?? (
      storyboardAgentTimerStartMs && storyboardAgentTimerEndMs
        ? Math.max(0, storyboardAgentTimerEndMs - storyboardAgentTimerStartMs)
        : null
    ));
  const storyboardAgentTimerText = storyboardAgentElapsedMs == null
    ? ''
    : `${storyboardAgentIsActive ? '已用时' : '总用时'} ${formatRunDuration(storyboardAgentElapsedMs)}`;
  const storyboardAgentStartText = formatRunClock(storyboardAgentTimerStartMs);
  const storyboardAgentCurrentProgress = storyboardAgentProgressItems[storyboardAgentProgressItems.length - 1];
  const storyboardAgentHistoryProgress = storyboardAgentProgressItems.slice(0, -1);
  const agentProgressKind = (kind: StoryboardAgentRunKind): 'segment' | 'dynamic' | 'asset' => {
    if (kind === 'segment' || kind === 'segmentReview' || kind === 'rewriteShot') return 'segment';
    return kind === 'asset' ? 'asset' : 'dynamic';
  };
  const readStoredStoryboardAgentProgress = () => {
    if (!storyboardAgentProgressStorageKey) return [] as StoryboardAgentProgressItem[];
    try {
      const parsed = JSON.parse(localStorage.getItem(storyboardAgentProgressStorageKey) || '[]');
      if (!Array.isArray(parsed)) return [] as StoryboardAgentProgressItem[];
      return (parsed as StoryboardAgentProgressItem[])
        .filter((item) => !(item.status === 'failed' && /登录|未登录|过期/.test(item.message || '')))
        .slice(-10);
    } catch {
      return [] as StoryboardAgentProgressItem[];
    }
  };
  const writeStoredStoryboardAgentProgress = (items: StoryboardAgentProgressItem[]) => {
    if (!storyboardAgentProgressStorageKey) return;
    try {
      localStorage.setItem(storyboardAgentProgressStorageKey, JSON.stringify(items.slice(-10)));
    } catch {
      /* best effort */
    }
  };
  const readStoredStoryboardAgentTimer = (): StoryboardAgentTimerSnapshot | null => {
    if (!storyboardAgentTimerStorageKey) return null;
    try {
      const parsed = JSON.parse(localStorage.getItem(storyboardAgentTimerStorageKey) || 'null');
      if (!parsed || typeof parsed !== 'object') return null;
      const startedAt = Number((parsed as StoryboardAgentTimerSnapshot).startedAt);
      const finishedAt = Number((parsed as StoryboardAgentTimerSnapshot).finishedAt);
      const elapsedMs = Number((parsed as StoryboardAgentTimerSnapshot).elapsedMs);
      return {
        startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
        finishedAt: Number.isFinite(finishedAt) && finishedAt > 0 ? finishedAt : null,
        elapsedMs: Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : null,
        updatedAt: Date.now(),
      };
    } catch {
      return null;
    }
  };
  const writeStoredStoryboardAgentTimer = (snapshot: StoryboardAgentTimerSnapshot | null) => {
    if (!storyboardAgentTimerStorageKey) return;
    try {
      if (!snapshot) {
        localStorage.removeItem(storyboardAgentTimerStorageKey);
        return;
      }
      localStorage.setItem(storyboardAgentTimerStorageKey, JSON.stringify({ ...snapshot, updatedAt: Date.now() }));
    } catch {
      /* best effort */
    }
  };
  const writeStoredStoryboardAgentJob = (job: FilmJob | null, kind?: StoryboardAgentRunKind) => {
    if (!storyboardAgentJobStorageKey) return;
    try {
      if (!job || (job.status !== 'queued' && job.status !== 'running')) {
        localStorage.removeItem(storyboardAgentJobStorageKey);
      } else {
        localStorage.setItem(storyboardAgentJobStorageKey, JSON.stringify({ id: job.id, type: job.type, kind, operationKey: storyboardAgentOperationKey }));
      }
    } catch {
      /* best effort */
    }
  };
  const pushStoryboardAgentProgress = (kind: 'segment' | 'dynamic' | 'asset', progress: number, message: string, status?: FilmJob['status']) => {
    const fallbackMessage = kind === 'segment' ? '拆境分镜智能体运行中' : kind === 'asset' ? '本集资产提示词智能体运行中' : '分段智能体运行中';
    const cleanMessage = String(message || fallbackMessage).trim();
    setStoryboardAgentProgressItems((current) => {
      const last = current[current.length - 1];
      if (last && last.kind === kind && last.progress === progress && last.message === cleanMessage && last.status === status) return current;
      const next = [
        ...current,
        {
          id: `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind,
          progress,
          message: cleanMessage,
          status,
          at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        },
      ].slice(-10);
      writeStoredStoryboardAgentProgress(next);
      return next;
    });
  };
  const resetStoryboardAgentProgress = (kind: 'segment' | 'dynamic' | 'asset', message: string) => {
    const startedAt = Date.now();
    storyboardAgentTimerServerSyncRef.current = 0;
    setStoryboardAgentStartedAt(startedAt);
    setStoryboardAgentLastElapsedMs(null);
    setStoryboardAgentTimerNow(startedAt);
    writeStoredStoryboardAgentTimer({ startedAt, elapsedMs: null, finishedAt: null });
    setStoryboardAgentProgressItems(() => {
      writeStoredStoryboardAgentProgress([]);
      return [];
    });
    pushStoryboardAgentProgress(kind, 0, message, 'queued');
  };
  const syncStoryboardAgentTimerFromJob = (job?: FilmJob | null, options?: { force?: boolean }) => {
    if (!job) return;
    const now = Date.now();
    const terminal = job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled';
    const shouldSync = !!options?.force
      || terminal
      || !storyboardAgentTimerServerSyncRef.current
      || now - storyboardAgentTimerServerSyncRef.current >= STORYBOARD_AGENT_TIMER_SYNC_INTERVAL_MS;
    if (!shouldSync) return;
    storyboardAgentTimerServerSyncRef.current = now;
    const serverStart = parseFilmJobTimestamp(job.startedAt) || parseFilmJobTimestamp(job.createdAt);
    const serverEnd = parseFilmJobTimestamp(job.finishedAt);
    if (serverStart) setStoryboardAgentStartedAt(serverStart);
    if (serverStart && serverEnd) {
      const elapsedMs = Math.max(0, serverEnd - serverStart);
      setStoryboardAgentLastElapsedMs(elapsedMs);
      writeStoredStoryboardAgentTimer({ startedAt: serverStart, finishedAt: serverEnd, elapsedMs });
    } else if (serverStart) {
      writeStoredStoryboardAgentTimer({ startedAt: serverStart, elapsedMs: null, finishedAt: null });
    }
    setStoryboardAgentTimerNow(now);
  };
  const finishStoryboardAgentTimer = (job?: FilmJob | null) => {
    const start = parseFilmJobTimestamp(job?.startedAt) || parseFilmJobTimestamp(job?.createdAt) || storyboardAgentStartedAt;
    const end = parseFilmJobTimestamp(job?.finishedAt) || Date.now();
    if (start) {
      const elapsedMs = Math.max(0, end - start);
      setStoryboardAgentStartedAt(start);
      setStoryboardAgentLastElapsedMs(elapsedMs);
      writeStoredStoryboardAgentTimer({ startedAt: start, finishedAt: end, elapsedMs });
    }
    storyboardAgentTimerServerSyncRef.current = Date.now();
    setStoryboardAgentTimerNow(Date.now());
  };
  const persist = (next: StoryboardDraft, message?: string) => {
    const episodeIndex = selectedEpisodeIndex ?? 0;
    const withRunConfig = {
      ...normalizeEpisodeStoryboard(next, episodeIndex),
      textModel: next.textModel || textModel,
      reasoningEffort: next.reasoningEffort || reasoningEffort,
    };
    writeStoryboardBackup(project, withRunConfig, episodeKeyFor(episodeIndex));
    storyboardDraftRef.current = withRunConfig;
    setDraft(withRunConfig);
    onStoryboardChange(withRunConfig, episodeIndex);
    if (message) onAction(message);
  };
  const storyboardRunKindForJob = (job: FilmJob): StoryboardAgentRunKind | null => {
    if (job.type === 'storyboard_segment_agent') return 'segment';
    if (job.type === 'storyboard_segment_review_agent') return 'segmentReview';
    if (job.type === 'storyboard_shot_rewrite_agent') return 'rewriteShot';
    if (job.type === 'storyboard_dynamic_agent') return 'dynamic';
    if (job.type === 'storyboard_dynamic_review_agent') return 'dynamicReview';
    if (job.type === 'storyboard_asset_prompt_agent') return 'asset';
    return null;
  };
  const applySegmentAgentResult = (
    result: { segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any },
    actionMessage: string,
  ) => {
    const segmentAgent = result.segmentAgent || {
      segments: result.segments || [],
      storyboard_content_table: result.storyboardContentTable || result.segments || [],
      scene_definitions: result.sceneDefinitions || {},
      toolkit_storyboard: result.toolkitStoryboard || null,
    };
    const segmentCount = Array.isArray(segmentAgent?.storyboard_content_table)
      ? segmentAgent.storyboard_content_table.length
      : Array.isArray(segmentAgent?.segments)
        ? segmentAgent.segments.length
        : 0;
    if (!segmentCount) throw new Error('拆境分镜智能体没有返回有效镜头');
    const currentDraft = storyboardDraftRef.current;
    persist({
      ...currentDraft,
      v3Agents: {
        ...(currentDraft.v3Agents || {}),
        segment: segmentAgent,
      },
      textModel,
      reasoningEffort,
      updatedAt: new Date().toISOString(),
    }, actionMessage);
    setStoryboardV3Panel('storyboard');
    return { segmentAgent, segmentCount };
  };
  const applyDynamicAgentResult = (
    result: { dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number },
    actionMessage: string,
  ) => {
    const duration: 15 | 30 = Number(result.segmentDuration || promptSegmentDuration) === 30 ? 30 : 15;
    const dynamicAgent = result.dynamicAgent || {
      dynamic_shots: result.dynamicShots || [],
      prompt_segments: result.promptSegments || (duration === 30 ? result.segments30s : result.segments15s) || [],
      segments_15s: result.segments15s || [],
      segments_30s: result.segments30s || [],
      segment_duration: duration,
    };
    const shotCount = Array.isArray(dynamicAgent?.dynamic_shots) ? dynamicAgent.dynamic_shots.length : 0;
    if (!shotCount) throw new Error('分段智能体没有返回有效镜头');
    const promptCount = Array.isArray(dynamicAgent?.prompt_segments) ? dynamicAgent.prompt_segments.length : 0;
    if (!promptCount) throw new Error('继续');
    const durationKey = String(duration);
    const retimedSegments = Array.isArray(dynamicAgent?.retimed_segments) ? dynamicAgent.retimed_segments : [];
    const currentDraft = storyboardDraftRef.current;
    const currentSegmentAgent = currentDraft.v3Agents?.segment;
    const currentRows = Array.isArray(currentSegmentAgent?.storyboard_content_table)
      ? currentSegmentAgent.storyboard_content_table
      : Array.isArray(currentSegmentAgent?.segments)
        ? currentSegmentAgent.segments
        : [];
    const retimedByShotId = new Map<string, any>();
    const retimedByShotNumber = new Map<string, any>();
    const retimedByBeatIds = new Map<string, any>();
    retimedSegments.forEach((row: any) => {
      const shotId = String(row?.shot_id || '').trim();
      const shotNumber = String(row?.shot_number ?? '').trim();
      const beatIds = Array.isArray(row?.source_beat_ids) ? row.source_beat_ids.map(String).join('|') : '';
      if (shotId) retimedByShotId.set(shotId, row);
      if (shotNumber) retimedByShotNumber.set(shotNumber, row);
      if (beatIds) retimedByBeatIds.set(beatIds, row);
    });
    const retimedRows = retimedSegments.length
      ? (currentRows.length
        ? currentRows.map((row: any, index: number) => {
          const shotId = String(row?.shot_id || '').trim();
          const shotNumber = String(row?.shot_number ?? '').trim();
          const beatIds = Array.isArray(row?.source_beat_ids) ? row.source_beat_ids.map(String).join('|') : '';
          const timed = (shotId ? retimedByShotId.get(shotId) : undefined)
            || (shotNumber ? retimedByShotNumber.get(shotNumber) : undefined)
            || (beatIds ? retimedByBeatIds.get(beatIds) : undefined)
            || retimedSegments[index]
            || {};
          return {
            ...row,
            duration_seconds: timed.duration_seconds ?? row.duration_seconds,
            duration_source: timed.duration_source ?? row.duration_source,
            duration_basis: timed.duration_basis ?? row.duration_basis,
            shot_timer: timed.shot_timer ?? row.shot_timer,
          };
        })
        : retimedSegments)
      : [];
    const segmentAgentWithTimer = retimedRows.length && currentSegmentAgent
      ? {
        ...currentSegmentAgent,
        segments: retimedRows,
        storyboard_content_table: retimedRows,
        shot_timer: dynamicAgent.shot_timer || currentSegmentAgent.shot_timer,
      }
      : currentSegmentAgent;
    persist({
      ...currentDraft,
      v3Agents: {
        ...(currentDraft.v3Agents || {}),
        ...(segmentAgentWithTimer ? { segment: segmentAgentWithTimer } : {}),
        dynamic: dynamicAgent,
        dynamicByDuration: {
          ...(currentDraft.v3Agents?.dynamicByDuration || {}),
          [durationKey]: dynamicAgent,
        },
      },
      textModel,
      reasoningEffort,
      updatedAt: new Date().toISOString(),
    }, actionMessage);
    setStoryboardV3Panel('prompts');
    return { dynamicAgent, shotCount, promptCount, duration };
  };
  const assetAgentForDuration = (duration = promptSegmentDuration) => (
    storyboardDraftRef.current.v3Agents?.assetByDuration?.[String(duration)]
    || (storyboardDraftRef.current.v3Agents?.asset?.segment_duration === duration ? storyboardDraftRef.current.v3Agents.asset : undefined)
  );
  const assetPromptRowsFromResult = (
    result: { assetAgent?: any; extractedAssets?: any[]; reusedAssets?: any[]; generatedAssets?: any[]; summary?: any },
  ): StoryboardAssetPromptRow[] => {
    const assetAgent = result.assetAgent || result;
    const extractedAssets = Array.isArray(result.extractedAssets)
      ? result.extractedAssets
      : Array.isArray(assetAgent?.extracted_assets) ? assetAgent.extracted_assets : [];
    const reusedAssets = Array.isArray(result.reusedAssets)
      ? result.reusedAssets
      : Array.isArray(assetAgent?.reused_assets) ? assetAgent.reused_assets : [];
    const generatedAssets = Array.isArray(result.generatedAssets)
      ? result.generatedAssets
      : Array.isArray(assetAgent?.generated_assets) ? assetAgent.generated_assets : [];
    const merged = new Map<string, any>();
    [...extractedAssets, ...reusedAssets, ...generatedAssets].forEach((item: any) => {
      const category = item?.category as AssetCategory;
      const name = String(item?.name || '').trim();
      if (!name || !['角色', '场景', '道具'].includes(category)) return;
      const key = `${category}:${assetLibraryMatchKey(name, category)}`;
      const previous = merged.get(key) || {};
      merged.set(key, {
        ...previous,
        ...item,
        aliases: Array.from(new Set([...(previous.aliases || []), ...(Array.isArray(item.aliases) ? item.aliases : [])].map(String).filter(Boolean))),
        source_segment_ids: Array.from(new Set([...(previous.source_segment_ids || []), ...(Array.isArray(item.source_segment_ids) ? item.source_segment_ids : [])].map(String).filter(Boolean))),
        source_shot_numbers: Array.from(new Set([...(previous.source_shot_numbers || []), ...(Array.isArray(item.source_shot_numbers) ? item.source_shot_numbers : [])]
          .map(Number).filter((shotNumber) => Number.isInteger(shotNumber) && shotNumber > 0))).sort((a, b) => a - b),
      });
    });
    return Array.from(merged.entries()).map(([key, item]) => {
      const category = item.category as '角色' | '场景' | '道具';
      const aliases = Array.isArray(item.aliases) ? item.aliases.map(String).filter(Boolean) : [];
      const existing = item.existing_asset_id
        ? (project.draft?.assetLibrary || []).find((asset) => asset.id === String(item.existing_asset_id))
        : (project.draft?.assetLibrary || []).find((asset) => assetLibraryNamesMatch(asset, category, item.name, aliases));
      const existingPrompt = existing?.mjPrompt?.english
        || (category === '角色' ? existing?.promptSet?.faceCloseupPrompt : category === '场景' ? existing?.promptSet?.scenePrompt : existing?.promptSet?.propPrompt)
        || existing?.promptDraft
        || '';
      return {
        id: `asset-prompt-${hashText(`${promptSegmentDuration}:${key}`).slice(0, 10)}`,
        category,
        name: String(item.name || '').trim(),
        aliases,
        anchors: String(item.anchors || item.brief_cn || existing?.anchors || '').trim(),
        prompt_cn: String(item.prompt_cn || item.brief_cn || existing?.mjPrompt?.chinese || '').trim(),
        prompt_en: String(item.prompt_en || existingPrompt).trim(),
        parameters: String(item.parameters || existing?.mjPrompt?.parameters || (category === '角色' ? '--ar 9:16' : category === '场景' ? '--ar 16:9 --no human' : '--ar 1:1')).trim(),
        negative_prompt: String(item.negative_prompt || existing?.mjPrompt?.negative || '').trim(),
        variants: item.variants && typeof item.variants === 'object' ? item.variants : undefined,
        character_role_type: String(item.character_role_type || existing?.characterRoleType || '').trim() || undefined,
        source_segment_ids: Array.isArray(item.source_segment_ids) ? item.source_segment_ids.map(String) : [],
        source_shot_numbers: Array.isArray(item.source_shot_numbers) ? item.source_shot_numbers.map(Number).filter(Number.isFinite) : [],
        profile_key: String(item.profile_key || existing?.mjPrompt?.profileKey || '').trim() || undefined,
        profile_title: String(item.profile_title || existing?.mjPrompt?.profileTitle || '').trim() || undefined,
        profile_code: String(item.profile_code || existing?.mjPrompt?.profileCode || '').trim() || undefined,
        profile_vibe: String(item.profile_vibe || existing?.mjPrompt?.profileVibe || '').trim() || undefined,
        ...(existing ? { existing_asset_id: existing.id, existing_asset_name: existing.name } : {}),
        library_action: existing ? 'reuse' : 'create',
      };
    });
  };
  const saveStoryboardAssetAgentResult = (
    result: { assetAgent?: any; extractedAssets?: any[]; reusedAssets?: any[]; generatedAssets?: any[]; summary?: any },
    actionMessage = '本集资产提示词表已生成',
  ) => {
    const assetAgent = result.assetAgent || result;
    const resultDuration = Number(assetAgent?.segment_duration || promptSegmentDuration) === 30 ? 30 : 15;
    const rows = assetPromptRowsFromResult(result);
    if (!rows.length) throw new Error('资产提示词智能体没有返回有效资产');
    const tableAgent = {
      ...assetAgent,
      table_rows: rows,
      segment_duration: resultDuration,
      generated_at: new Date().toISOString(),
    };
    const currentDraft = storyboardDraftRef.current;
    persist({
      ...currentDraft,
      v3Agents: {
        ...(currentDraft.v3Agents || {}),
        asset: tableAgent,
        assetByDuration: {
          ...(currentDraft.v3Agents?.assetByDuration || {}),
          [String(resultDuration)]: tableAgent,
        },
      },
      textModel,
      reasoningEffort,
      updatedAt: new Date().toISOString(),
    }, `${actionMessage}：共 ${rows.length} 项，尚未写入资产库`);
    setStoryboardV3Panel('assets');
    return {
      rows,
      reused: rows.filter((row) => row.library_action === 'reuse').length,
      created: rows.filter((row) => row.library_action !== 'reuse').length,
    };
  };
  const persistStoryboardAssetPromptRows = (rows: StoryboardAssetPromptRow[], actionMessage?: string) => {
    const currentAgent = assetAgentForDuration() || {};
    const nextAgent = { ...currentAgent, table_rows: rows, updated_at: new Date().toISOString() };
    const currentDraft = storyboardDraftRef.current;
    persist({
      ...currentDraft,
      v3Agents: {
        ...(currentDraft.v3Agents || {}),
        asset: nextAgent,
        assetByDuration: {
          ...(currentDraft.v3Agents?.assetByDuration || {}),
          [String(promptSegmentDuration)]: nextAgent,
        },
      },
      updatedAt: new Date().toISOString(),
    }, actionMessage);
  };
  const updateStoryboardAssetPromptRow = (rowId: string, patch: Partial<StoryboardAssetPromptRow>) => {
    const rows = Array.isArray(assetAgentForDuration()?.table_rows) ? assetAgentForDuration().table_rows as StoryboardAssetPromptRow[] : [];
    persistStoryboardAssetPromptRows(rows.map((row) => row.id === rowId ? { ...row, ...patch } : row));
  };
  const addStoryboardAssetPromptRow = () => {
    const rows = Array.isArray(assetAgentForDuration()?.table_rows) ? assetAgentForDuration().table_rows as StoryboardAssetPromptRow[] : [];
    const row: StoryboardAssetPromptRow = {
      id: `asset-prompt-manual-${Date.now()}`,
      category: '道具',
      name: '',
      aliases: [],
      anchors: '',
      prompt_cn: '',
      prompt_en: '',
      parameters: '--ar 1:1',
      negative_prompt: '',
      source_segment_ids: [],
      source_shot_numbers: [],
      library_action: 'manual',
    };
    persistStoryboardAssetPromptRows([...rows, row], '已增加一条待填写资产');
    setStoryboardV3Panel('assets');
  };
  const deleteStoryboardAssetPromptRow = (rowId: string) => {
    const rows = Array.isArray(assetAgentForDuration()?.table_rows) ? assetAgentForDuration().table_rows as StoryboardAssetPromptRow[] : [];
    persistStoryboardAssetPromptRows(rows.filter((row) => row.id !== rowId), '已从资产提示词表移除一项');
  };
  const applyStoryboardAssetAgentResult = (
    result: { assetAgent?: any; extractedAssets?: any[]; reusedAssets?: any[]; generatedAssets?: any[]; summary?: any },
    actionMessage = '本集资产提示词已写入资产库',
  ) => {
    const assetAgent = result.assetAgent || result;
    const reusedAssets = Array.isArray(result.reusedAssets)
      ? result.reusedAssets
      : Array.isArray(assetAgent?.reused_assets) ? assetAgent.reused_assets : [];
    const generatedAssets = Array.isArray(result.generatedAssets)
      ? result.generatedAssets
      : Array.isArray(assetAgent?.generated_assets) ? assetAgent.generated_assets : [];
    const episodeRef = `第${selectedEpisodeNumber}集`;
    const nextAssets = [...(project.draft?.assetLibrary || [])];
    const touchedAssetIds = new Set<string>();
    let reused = 0;
    let created = 0;

    const markExistingForEpisode = (candidate: any) => {
      const category = candidate?.category as AssetCategory;
      if (!['角色', '场景', '道具'].includes(category)) return false;
      const aliases = Array.isArray(candidate?.aliases) ? candidate.aliases.map(String) : [];
      const byId = candidate?.existing_asset_id
        ? nextAssets.findIndex((asset) => asset.id === String(candidate.existing_asset_id))
        : -1;
      const existingIndex = byId >= 0
        ? byId
        : nextAssets.findIndex((asset) => assetLibraryNamesMatch(asset, category, String(candidate?.name || ''), aliases));
      if (existingIndex < 0) return false;
      const existing = nextAssets[existingIndex];
      const variants = candidate?.variants && typeof candidate.variants === 'object' ? candidate.variants : {};
      const promptCn = String(candidate?.prompt_cn || candidate?.brief_cn || '').trim();
      const promptEn = String(candidate?.prompt_en || '').trim();
      const parameters = String(candidate?.parameters || existing.mjPrompt?.parameters || defaultAssetPromptParameters(category)).trim();
      const negativePrompt = String(candidate?.negative_prompt || existing.mjPrompt?.negative || '').trim();
      const hasStoryboardPrompt = Boolean(promptCn || promptEn || candidate?.parameters || candidate?.negative_prompt);
      const nextPromptSet: FilmAssetPromptSet | undefined = hasStoryboardPrompt ? {
        ...(existing.promptSet || { generatedBy: '资产生成智能体', updatedAt: new Date().toISOString() }),
        ...(category === '角色' ? {
          faceCloseupPrompt: String(variants.face_closeup_en || promptEn || existing.promptSet?.faceCloseupPrompt || '').trim(),
          hairstylePrompt: String(variants.hairstyle_en || promptEn || existing.promptSet?.hairstylePrompt || '').trim(),
          costumePrompt: String(variants.costume_en || promptEn || existing.promptSet?.costumePrompt || '').trim(),
        } : category === '场景' ? {
          scenePrompt: promptEn || promptCn || existing.promptSet?.scenePrompt || '',
        } : {
          propPrompt: promptEn || promptCn || existing.promptSet?.propPrompt || '',
        }),
        ...(negativePrompt ? { negativePrompt } : {}),
        generatedBy: '资产生成智能体',
        updatedAt: new Date().toISOString(),
      } : existing.promptSet;
      nextAssets[existingIndex] = {
        ...existing,
        aliases: Array.from(new Set([...(existing.aliases || []), ...aliases])).filter((name) => name !== existing.name),
        episodeRefs: Array.from(new Set([...(existing.episodeRefs || []), episodeRef])),
        ...(hasStoryboardPrompt ? {
          promptDraft: promptEn || promptCn || existing.promptDraft,
          promptSet: nextPromptSet,
          mjPrompt: {
            chinese: promptCn || existing.mjPrompt?.chinese || '',
            english: promptEn || existing.mjPrompt?.english || '',
            parameters,
            ...(negativePrompt ? { negative: negativePrompt } : {}),
            includeParameters: existing.mjPrompt?.includeParameters ?? true,
            includeNegative: existing.mjPrompt?.includeNegative ?? Boolean(negativePrompt),
            sourceSegmentIds: Array.from(new Set([...(existing.mjPrompt?.sourceSegmentIds || []), ...(Array.isArray(candidate?.source_segment_ids) ? candidate.source_segment_ids.map(String) : [])])),
            sourceShotNumbers: Array.from(new Set([...(existing.mjPrompt?.sourceShotNumbers || []), ...(Array.isArray(candidate?.source_shot_numbers) ? candidate.source_shot_numbers.map(Number).filter(Number.isFinite) : [])])).sort((a, b) => a - b),
            profileKey: String(candidate?.profile_key || existing.mjPrompt?.profileKey || '').trim() || undefined,
            profileTitle: String(candidate?.profile_title || existing.mjPrompt?.profileTitle || '').trim() || undefined,
            profileCode: String(candidate?.profile_code || existing.mjPrompt?.profileCode || '').trim() || undefined,
            profileVibe: String(candidate?.profile_vibe || existing.mjPrompt?.profileVibe || '').trim() || undefined,
          },
        } : {}),
      };
      touchedAssetIds.add(existing.id);
      reused += 1;
      return true;
    };

    reusedAssets.forEach(markExistingForEpisode);
    generatedAssets.forEach((item: any) => {
      const category = item?.category as AssetCategory;
      const name = String(item?.name || '').trim();
      if (!name || !['角色', '场景', '道具'].includes(category)) return;
      if (markExistingForEpisode(item)) return;
      const aliases = Array.isArray(item.aliases) ? item.aliases.map(String).filter(Boolean) : [];
      const variants = item.variants && typeof item.variants === 'object' ? item.variants : {};
      const promptCn = String(item.prompt_cn || item.brief_cn || '').trim();
      const promptEn = String(item.prompt_en || '').trim();
      const parameters = String(item.parameters || (category === '角色' ? '--ar 9:16' : category === '场景' ? '--ar 16:9 --no human' : '--ar 1:1')).trim();
      const negativePrompt = String(item.negative_prompt || '').trim();
      const role = ['主角', '配角', '反派', '路人'].includes(item.character_role_type) ? item.character_role_type : undefined;
      const idPrefix = category === '角色' ? 'asset-char-mj' : category === '场景' ? 'asset-scene-mj' : 'asset-prop-mj';
      const promptDraft = [
        '中文版：',
        promptCn,
        '',
        'English MJ-ready prompt:',
        promptEn,
        '',
        '参数/码建议：',
        parameters,
        negativePrompt ? `排除项：${negativePrompt}` : '',
      ].filter((line, index, lines) => line || (index > 0 && lines[index - 1])).join('\n').trim();
      const asset: FilmAsset = {
        id: assetId(idPrefix, `${project.localId}-${category}-${name}`),
        projectId: project.localId,
        category,
        cardType: category === '角色' ? '角色卡' : category === '场景' ? '场景卡' : '道具卡',
        name,
        aliases,
        categoryL1: category === '角色' ? '人物' : category === '场景' ? '空间' : '关键道具',
        categoryL2: category === '角色' ? (role || '配角') : `MJ-${category}`,
        episodeRefs: [episodeRef],
        status: '待补充',
        images: [],
        anchors: String(item.anchors || item.brief_cn || name).trim(),
        promptDraft,
        promptSet: {
          ...(category === '角色' ? {
            faceCloseupPrompt: String(variants.face_closeup_en || promptEn).trim(),
            hairstylePrompt: String(variants.hairstyle_en || promptEn).trim(),
            costumePrompt: String(variants.costume_en || promptEn).trim(),
          } : category === '场景' ? { scenePrompt: promptEn } : { propPrompt: promptEn }),
          ...(negativePrompt ? { negativePrompt } : {}),
          generatedBy: '资产生成智能体',
          updatedAt: new Date().toISOString(),
        },
        mjPrompt: {
          chinese: promptCn,
          english: promptEn,
          parameters,
          ...(negativePrompt ? { negative: negativePrompt } : {}),
          includeParameters: true,
          includeNegative: Boolean(negativePrompt),
          sourceSegmentIds: Array.isArray(item.source_segment_ids) ? item.source_segment_ids.map(String) : [],
          sourceShotNumbers: Array.isArray(item.source_shot_numbers) ? item.source_shot_numbers.map(Number).filter(Number.isFinite) : [],
          profileKey: String(item.profile_key || '').trim() || undefined,
          profileTitle: String(item.profile_title || '').trim() || undefined,
          profileCode: String(item.profile_code || '').trim() || undefined,
          profileVibe: String(item.profile_vibe || '').trim() || undefined,
        },
        ...(role ? { characterRoleType: role } : {}),
        groupId: 'group-storyboard-v3',
        expert: category === '角色' ? '人物形象专家' : category === '场景' ? '场景布置专家' : '道具专家',
      };
      nextAssets.push(asset);
      touchedAssetIds.add(asset.id);
      created += 1;
    });

    const touchedAssets = nextAssets.filter((asset) => touchedAssetIds.has(asset.id));
    const roleIds = touchedAssets.filter((asset) => asset.category === '角色').map((asset) => asset.id);
    const scenePropIds = touchedAssets.filter((asset) => asset.category === '场景' || asset.category === '道具').map((asset) => asset.id);
    const baseCanvas = project.draft?.assetCanvas || buildDefaultCanvas(nextAssets);
    const missingCanvasAssets = touchedAssets.filter((asset) => !baseCanvas.nodes.some((node) => node.assetId === asset.id));
    const importedNodes = missingCanvasAssets.map((asset, index) => {
      const categoryOffset = baseCanvas.nodes.filter((node) => node.type === asset.category).length + index;
      return {
        id: `node-${asset.id}`,
        type: asset.category,
        title: asset.name,
        assetId: asset.id,
        x: 120 + (categoryOffset % 3) * 250,
        y: 115 + Math.floor(categoryOffset / 3) * 170,
        groupId: asset.groupId,
        prompt: asset.promptDraft,
      } as AssetCanvasNode;
    });
    const canvasWithNodes: AssetCanvasState = {
      ...baseCanvas,
      nodes: [...baseCanvas.nodes, ...importedNodes],
    };
    const nextCanvas = canvasWithNodes.groups.some((group) => group.id === 'group-storyboard-v3')
      ? canvasWithNodes
      : {
        ...canvasWithNodes,
        groups: [...canvasWithNodes.groups, {
          id: 'group-storyboard-v3',
          name: '分段提示词资产组',
          color: '#e8f6f1',
          layout: '自由' as const,
          x: 118,
          y: 96,
          width: 920,
          height: 380,
        }],
      };
    const dedupeCanvasAssetIds = (assetIds: string[]) => {
      const seen = new Set<string>();
      return assetIds.filter((id) => {
        const asset = nextAssets.find((item) => item.id === id);
        if (!asset) return false;
        const keys = [asset.name, ...(asset.aliases || [])]
          .map((value) => `${asset.category}:${assetLibraryMatchKey(value, asset.category)}`)
          .filter((key) => !key.endsWith(':'));
        if (seen.has(`id:${id}`) || keys.some((key) => seen.has(key))) return false;
        seen.add(`id:${id}`);
        keys.forEach((key) => seen.add(key));
        return true;
      });
    };
    const now = new Date().toISOString();
    let nextCanvasLists = project.draft?.assetCanvasLists?.length
      ? [...project.draft.assetCanvasLists]
      : buildDefaultCanvasLists(nextAssets).map((list) => list.kind === '分集场景道具画布' ? {
        ...list,
        assetIds: list.assetIds.filter((id) => {
          const asset = nextAssets.find((item) => item.id === id);
          return !asset?.episodeRefs?.length || asset.episodeRefs.includes(list.episode || '第1集');
        }),
      } : list);
    const roleCanvasIndex = nextCanvasLists.findIndex((list) => list.kind === '角色画布');
    if (roleCanvasIndex >= 0) {
      nextCanvasLists = nextCanvasLists.map((list, index) => index === roleCanvasIndex ? {
        ...list,
        assetIds: dedupeCanvasAssetIds([
          ...roleIds,
          ...(list.assetIds || []).filter((id) => nextAssets.find((asset) => asset.id === id)?.category === '角色'),
        ]),
        updatedAt: now,
      } : list);
    } else if (roleIds.length) {
      nextCanvasLists.push({
        id: 'canvas-roles',
        title: '角色画布',
        kind: '角色画布',
        category: '角色',
        assetIds: dedupeCanvasAssetIds(roleIds),
        nodeIds: [],
        updatedAt: now,
      });
    }
    const episodeCanvasIndex = nextCanvasLists.findIndex((list) => (
      list.kind === '分集场景道具画布'
      && (list.episode === episodeRef || list.title.startsWith(`${episodeRef} ·`))
    ));
    if (episodeCanvasIndex >= 0) {
      nextCanvasLists = nextCanvasLists.map((list, index) => {
        if (index !== episodeCanvasIndex) return list;
        const scopedExistingIds = (list.assetIds || []).filter((id) => {
          const asset = nextAssets.find((item) => item.id === id);
          if (!asset || (asset.category !== '场景' && asset.category !== '道具')) return false;
          return !asset.episodeRefs?.length || asset.episodeRefs.includes(episodeRef);
        });
        return {
          ...list,
          episode: episodeRef,
          assetIds: dedupeCanvasAssetIds([...scenePropIds, ...scopedExistingIds]),
          updatedAt: now,
        };
      });
    } else if (scenePropIds.length) {
      nextCanvasLists.push({
        id: `canvas-episode-${selectedEpisodeNumber}-scene-props`,
        title: `${episodeRef} · 场景道具画布`,
        kind: '分集场景道具画布',
        episode: episodeRef,
        assetIds: dedupeCanvasAssetIds(scenePropIds),
        nodeIds: [],
        updatedAt: now,
      });
    }
    onDraftPatch({ assetLibrary: nextAssets, assetCanvas: nextCanvas, assetCanvasLists: nextCanvasLists });
    onAction(`${actionMessage}：复用 ${reused} 项，新建 ${created} 项`);
    return { reused, created, total: touchedAssetIds.size };
  };
  const commitStoryboardAssetPromptRows = () => {
    const rows = Array.isArray(assetAgentForDuration()?.table_rows) ? assetAgentForDuration().table_rows as StoryboardAssetPromptRow[] : [];
    if (!rows.length) {
      onAction('请先生成或增加资产提示词');
      return;
    }
    const preparedRows = rows.map((row) => {
      const existing = row.existing_asset_id
        ? (project.draft?.assetLibrary || []).find((asset) => asset.id === row.existing_asset_id)
        : (project.draft?.assetLibrary || []).find((asset) => assetLibraryNamesMatch(asset, row.category, row.name, row.aliases));
      return existing
        ? { ...row, existing_asset_id: existing.id, existing_asset_name: existing.name, library_action: 'reuse' as const }
        : row;
    });
    const dedupedRows = preparedRows.reduce<StoryboardAssetPromptRow[]>((items, row) => {
      const rowKeys = [row.name, ...(row.aliases || [])]
        .map((value) => assetLibraryMatchKey(value, row.category))
        .filter(Boolean);
      const duplicateIndex = items.findIndex((item) => {
        if (item.category !== row.category) return false;
        if (item.existing_asset_id && row.existing_asset_id) return item.existing_asset_id === row.existing_asset_id;
        const itemKeys = [item.name, ...(item.aliases || [])]
          .map((value) => assetLibraryMatchKey(value, item.category))
          .filter(Boolean);
        return rowKeys.some((key) => itemKeys.includes(key));
      });
      if (duplicateIndex < 0) return [...items, row];
      const existing = items[duplicateIndex];
      const merged: StoryboardAssetPromptRow = {
        ...existing,
        aliases: Array.from(new Set([...(existing.aliases || []), ...(row.aliases || []), row.name])).filter((name) => name && name !== existing.name),
        anchors: existing.anchors || row.anchors,
        prompt_cn: existing.prompt_cn || row.prompt_cn,
        prompt_en: existing.prompt_en || row.prompt_en,
        parameters: existing.parameters || row.parameters,
        negative_prompt: existing.negative_prompt || row.negative_prompt,
        source_segment_ids: Array.from(new Set([...(existing.source_segment_ids || []), ...(row.source_segment_ids || [])])),
        source_shot_numbers: Array.from(new Set([...(existing.source_shot_numbers || []), ...(row.source_shot_numbers || [])])).sort((a, b) => a - b),
        existing_asset_id: existing.existing_asset_id || row.existing_asset_id,
        existing_asset_name: existing.existing_asset_name || row.existing_asset_name,
        library_action: existing.existing_asset_id || row.existing_asset_id ? 'reuse' : existing.library_action,
      };
      return items.map((item, index) => index === duplicateIndex ? merged : item);
    }, []);
    const missingNameIndex = dedupedRows.findIndex((row) => !row.name.trim());
    if (missingNameIndex >= 0) {
      onAction(`资产提示词表第 ${missingNameIndex + 1} 行还没有填写资产名称`);
      return;
    }
    const missingPromptIndex = dedupedRows.findIndex((row) => !row.existing_asset_id && !row.prompt_en.trim());
    if (missingPromptIndex >= 0) {
      onAction(`资产提示词表第 ${missingPromptIndex + 1} 行还没有填写 English MJ-ready prompt`);
      return;
    }
    const summary = applyStoryboardAssetAgentResult({
      reusedAssets: dedupedRows.filter((row) => row.existing_asset_id),
      generatedAssets: dedupedRows.filter((row) => !row.existing_asset_id),
    }, '已手动填入资产库');
    const duplicateCount = preparedRows.length - dedupedRows.length;
    setStoryboardV3Status(`已手动填入资产库：复用 ${summary.reused} 项，新建 ${summary.created} 项${duplicateCount ? `，合并重复 ${duplicateCount} 项` : ''}`);
  };
  const persistVersions = (versions: StoryboardVersion[], message?: string, storyboard = storyboardDraftRef.current) => {
    onStoryboardVersionsChange(versions, storyboard, selectedEpisodeIndex ?? 0);
    if (message) onAction(message);
  };
  const saveStoryboardVersion = () => {
    const defaultName = `第${selectedEpisodeNumber}集 分镜版本 ${episodeStoryboardVersions.length + 1}`;
    setStoryboardVersionName(defaultName);
    setStoryboardVersionDialogOpen(true);
  };
  const confirmSaveStoryboardVersion = () => {
    const name = storyboardVersionName.trim();
    if (!name) return;
    const timestamp = new Date().toISOString();
    const snapshot = structuredClone({ ...storyboardDraftRef.current, updatedAt: timestamp }) as StoryboardDraft;
    const segmentCount = storyboardV3SegmentRows(snapshot).length;
    const promptCount = storyboardV3PromptRows(snapshot).length;
    const assetCount = storyboardV3AssetRows(snapshot).length;
    const version: StoryboardVersion = {
      id: `storyboard-version-${Date.now()}`,
      name,
      episodeKey: currentEpisodeKey || undefined,
      episodeTitle: selectedEpisode?.title || `第${selectedEpisodeNumber}集`,
      storyboard: snapshot,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    setSelectedStoryboardVersionId(version.id);
    persistVersions(
      [version, ...storyboardVersions],
      `已保存版本「${name}」：分镜 ${segmentCount} 镜、分段提示词 ${promptCount} 段、资产提示词 ${assetCount} 项`,
      snapshot,
    );
    setStoryboardVersionDialogOpen(false);
  };
  const restoreStoryboardVersion = (versionId = selectedStoryboardVersionId) => {
    const version = episodeStoryboardVersions.find((item) => item.id === versionId) || storyboardVersions.find((item) => item.id === versionId);
    if (!version) {
      onAction('请先选择要切换的分镜版本');
      return;
    }
    const restored = structuredClone(version.storyboard) as StoryboardDraft;
    persist({ ...restored, updatedAt: new Date().toISOString() }, `已切换到分镜表版本「${version.name}」`);
    setSelectedStoryboardVersionId(version.id);
  };
  const deleteStoryboardVersion = (versionId = selectedStoryboardVersionId) => {
    const version = episodeStoryboardVersions.find((item) => item.id === versionId) || storyboardVersions.find((item) => item.id === versionId);
    if (!version) {
      onAction('请先选择要删除的分镜版本');
      return;
    }
    setStoryboardVersionDeleteId(version.id);
  };
  const confirmDeleteStoryboardVersion = () => {
    const version = episodeStoryboardVersions.find((item) => item.id === storyboardVersionDeleteId)
      || storyboardVersions.find((item) => item.id === storyboardVersionDeleteId);
    if (!version) {
      setStoryboardVersionDeleteId('');
      return;
    }
    const nextVersions = storyboardVersions.filter((item) => item.id !== version.id);
    setSelectedStoryboardVersionId(nextVersions[0]?.id || '');
    persistVersions(nextVersions, `已删除分镜表版本「${version.name}」`);
    setStoryboardVersionDeleteId('');
  };
  const storyboardRowCount = (storyboard: StoryboardDraft): number => (
    storyboardTotalRowCount(storyboard)
  );
  const shouldAcceptIncomingStoryboard = (incoming: StoryboardDraft, current: StoryboardDraft) => {
    const incomingTime = incoming.updatedAt ? Date.parse(incoming.updatedAt) || 0 : 0;
    const currentTime = current.updatedAt ? Date.parse(current.updatedAt) || 0 : 0;
    if (incomingTime || currentTime) return incomingTime > currentTime;
    return storyboardRowCount(incoming) > storyboardRowCount(current);
  };
  useEffect(() => {
    const incomingDraft = selectedEpisodeIndex === null
      ? emptyStoryboardDraft()
      : normalizeEpisodeStoryboard(storyboardForEpisode(selectedEpisodeIndex), selectedEpisodeIndex);
    if (activeStoryboardProjectRef.current !== project.localId) {
      activeStoryboardProjectRef.current = project.localId;
      const restoredEpisodeIndex = readLastStoryboardEpisodeIndex();
      const restoredDraft = restoredEpisodeIndex === null
        ? emptyStoryboardDraft()
        : normalizeEpisodeStoryboard(storyboardForEpisode(restoredEpisodeIndex), restoredEpisodeIndex);
      setSelectedEpisodeIndex(restoredEpisodeIndex);
      setDraft(restoredDraft);
      setTextModel(incomingDraft.textModel || project.draft?.textModel || 'deepseek-v4-flash');
      setReasoningEffort(incomingDraft.reasoningEffort || project.draft?.reasoningEffort || 'max');
      setCascadePreview(null);
      setCascadeSource(null);
      setInsertShotText('');
      setInsertAfterIndex(-1);
      setDeleteFinalIndex(0);
      setV3ShotRewriteIndex(null);
      setV3ShotRewriteText('');
      setV3ShotRewriteRunning(false);
      setV3ShotRewriteMinimized(false);
      setStoryboardViewMode('v3');
      setStoryboardV3Table('T6');
      setStoryboardV3Panel('storyboard');
      setStoryboardV3Status('');
      setStoryboardV3Generating(false);
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      setStoryboardAgentStartedAt(null);
      setStoryboardAgentLastElapsedMs(null);
      setStoryboardSegmentAgentStatus('');
      setStoryboardDynamicAgentStatus('');
      setStoryboardAgentProgressItems(readStoredStoryboardAgentProgress());
      storyboardV3AbortRef.current?.abort();
      storyboardV3AbortRef.current = null;
      storyboardAgentAbortRef.current?.abort();
      storyboardAgentAbortRef.current = null;
      setSelectedStoryboardVersionId(project.draft?.storyboardVersions?.[0]?.id || '');
      setGenerationProgress(() => {
        const saved = readStoryboardRunBackup(project);
        if (!saved) return null;
        if (!saved.active) return saved;
        return {
          ...saved,
          active: false,
          restored: true,
          updatedAt: new Date().toISOString(),
          message: `${saved.message}。页面刷新或切换项目后已断开实时连接，请查看表格是否已更新；如未更新，可重新生成或继续生成。`,
          error: saved.error || '前端已断开本次任务连接',
        };
      });
      return;
    }
    if (!generationProgress?.active) {
      setDraft((current) => (shouldAcceptIncomingStoryboard(incomingDraft, current) ? incomingDraft : current));
    }
  }, [project.localId, project.draft?.storyboardsByEpisode, selectedEpisodeIndex, generationProgress?.active]);

  useEffect(() => {
    if (selectedEpisodeIndex === null) return;
    const incomingDraft = normalizeEpisodeStoryboard(storyboardForEpisode(selectedEpisodeIndex), selectedEpisodeIndex);
    setDraft(incomingDraft);
    setTextModel(incomingDraft.textModel || project.draft?.textModel || 'deepseek-v4-flash');
    setReasoningEffort(incomingDraft.reasoningEffort || project.draft?.reasoningEffort || 'max');
    setCascadePreview(null);
    setCascadeSource(null);
    setInsertShotText('');
    setInsertAfterIndex(-1);
    setDeleteFinalIndex(0);
    setV3ShotRewriteIndex(null);
    setV3ShotRewriteText('');
    setV3ShotRewriteRunning(false);
    setV3ShotRewriteMinimized(false);
    setStoryboardViewMode('v3');
    setStoryboardV3Table('T6');
    setStoryboardV3Panel('storyboard');
    setStoryboardV3Status('');
    setStoryboardV3Generating(false);
    setStoryboardAgentRunning(null);
    setStoryboardAgentJob(null);
    setStoryboardAgentStartedAt(null);
    setStoryboardAgentLastElapsedMs(null);
    setStoryboardSegmentAgentStatus('');
    setStoryboardDynamicAgentStatus('');
    setStoryboardAgentProgressItems(readStoredStoryboardAgentProgress());
    storyboardV3AbortRef.current?.abort();
    storyboardV3AbortRef.current = null;
    storyboardAgentAbortRef.current?.abort();
    storyboardAgentAbortRef.current = null;
  }, [selectedEpisodeIndex, project.localId]);

  useEffect(() => {
    if (selectedEpisodeIndex === null) return;
    setSelectedStoryboardVersionId((current) => (
      episodeStoryboardVersions.some((version) => version.id === current)
        ? current
        : episodeStoryboardVersions[0]?.id || ''
    ));
  }, [currentEpisodeKey, project.draft?.storyboardVersions, selectedEpisodeIndex]);

  useEffect(() => () => {
    storyboardV3AbortRef.current?.abort();
    storyboardAgentAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!storyboardAgentRunning && !storyboardAgentJob) return;
    setStoryboardAgentTimerNow(Date.now());
    const timer = window.setInterval(() => {
      setStoryboardAgentTimerNow(Date.now());
    }, STORYBOARD_AGENT_LOCAL_TIMER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [storyboardAgentRunning, storyboardAgentJob?.id]);

  useEffect(() => {
    if (!storyboardAgentOperationKey || selectedEpisodeIndex === null) return;
    setStoryboardAgentProgressItems(readStoredStoryboardAgentProgress());
    const timerSnapshot = readStoredStoryboardAgentTimer();
    setStoryboardAgentStartedAt(timerSnapshot?.startedAt ?? null);
    setStoryboardAgentLastElapsedMs(timerSnapshot?.elapsedMs ?? null);
    setStoryboardAgentTimerNow(Date.now());
    let cancelled = false;
    let activeJob: FilmJob | null = null;
    const controller = new AbortController();
    const hydrateCurrentStoryboardFromServer = async () => {
      if (!project.code || selectedEpisodeIndex === null) return;
      const response = await api.get<{ project: { metadata?: string } }>(`/projects/code/${encodeURIComponent(project.code)}`);
      if (cancelled) return;
      let metadata: any = {};
      try { metadata = response.project?.metadata ? JSON.parse(response.project.metadata) : {}; } catch { metadata = {}; }
      const remoteStoryboard = metadata?.draft?.storyboardsByEpisode?.[episodeKeyFor(selectedEpisodeIndex)] as StoryboardDraft | undefined;
      if (!remoteStoryboard) return;
      const normalizedRemote = normalizeEpisodeStoryboard(remoteStoryboard, selectedEpisodeIndex);
      const currentStoryboard = storyboardDraftRef.current;
      const picked = preferStoryboardDraftSnapshot(currentStoryboard, normalizedRemote);
      if (picked === normalizedRemote) persist(normalizedRemote);
    };
    const recoverLatestDynamicTable = async () => {
      if (storyboardV3PromptRows(storyboardDraftRef.current).length) return;
      const params = new URLSearchParams({
        types: 'storyboard_dynamic_agent,storyboard_dynamic_review_agent',
        statuses: 'succeeded',
        operationKey: storyboardAgentOperationKey,
        limit: '1',
      });
      const response = await api.get<{ jobs: FilmJob[] }>(`/jobs?${params.toString()}`);
      if (cancelled) return;
      const finishedJob = response.jobs?.[0];
      if (!finishedJob) return;
      const result = parseFilmJobResult<{
        dynamicAgent?: any;
        dynamicShots?: any[];
        promptSegments?: any[];
        segments15s?: any[];
        segments30s?: any[];
        segmentDuration?: number;
      }>(finishedJob);
      const { promptCount, duration } = applyDynamicAgentResult(result, '已从服务器恢复本集分段提示词表');
      setPromptSegmentDuration(duration);
      setStoryboardDynamicAgentStatus(`已恢复：${promptCount} 个 ${duration}s 分段`);
    };
    const recoverLatestFinishedTimer = async () => {
      const params = new URLSearchParams({
        types: 'storyboard_segment_agent,storyboard_segment_review_agent,storyboard_shot_rewrite_agent,storyboard_dynamic_agent,storyboard_dynamic_review_agent,storyboard_asset_prompt_agent',
        statuses: 'succeeded,failed,cancelled',
        operationKey: storyboardAgentOperationKey,
        limit: '1',
      });
      const response = await api.get<{ jobs: FilmJob[] }>(`/jobs?${params.toString()}`);
      if (cancelled) return;
      const finishedJob = response.jobs?.[0];
      const finishedKind = finishedJob ? storyboardRunKindForJob(finishedJob) : null;
      if (!finishedJob || !finishedKind) return;
      syncStoryboardAgentTimerFromJob(finishedJob, { force: true });
      finishStoryboardAgentTimer(finishedJob);
      if (finishedKind === 'rewriteShot' && finishedJob.status === 'succeeded') {
        try {
          const result = parseFilmJobResult<{ row?: any; segment?: any; shot?: any; rowIndex?: number; shotIndex?: number }>(finishedJob);
          const targetIndex = Number.isFinite(Number(result.rowIndex ?? result.shotIndex)) ? Number(result.rowIndex ?? result.shotIndex) : null;
          const nextRow = result.row || result.segment || result.shot;
          if (nextRow && targetIndex !== null) {
            replaceV3StoryboardShot(Number(targetIndex), nextRow, `已单独修改第 ${Number(targetIndex) + 1} 镜`);
            setStoryboardSegmentAgentStatus(`完成：已单独修改第 ${Number(targetIndex) + 1} 镜`);
            pushStoryboardAgentProgress('segment', 100, `完成：已单独修改第 ${Number(targetIndex) + 1} 镜`, 'succeeded');
          }
        } catch {
          /* keep timer recovery even if an old job result cannot be applied */
        }
      } else if (finishedKind === 'asset' && finishedJob.status === 'succeeded') {
        try {
          const result = parseFilmJobResult<{ assetAgent?: any; extractedAssets?: any[]; reusedAssets?: any[]; generatedAssets?: any[]; summary?: any }>(finishedJob);
          const summary = saveStoryboardAssetAgentResult(result, '已从服务器恢复本集资产提示词表');
          setStoryboardV3Status(`完成：资产提示词表 ${summary.rows.length} 项，尚未写入资产库`);
          pushStoryboardAgentProgress('asset', 100, `完成：资产提示词表 ${summary.rows.length} 项，尚未写入资产库`, 'succeeded');
        } catch {
          /* keep timer recovery even if an old job result cannot be applied */
        }
      }
    };
    const recover = async () => {
      try {
        await hydrateCurrentStoryboardFromServer();
        if (cancelled) return;
        await recoverLatestDynamicTable();
        if (cancelled) return;
        const params = new URLSearchParams({
          types: 'storyboard_segment_agent,storyboard_segment_review_agent,storyboard_shot_rewrite_agent,storyboard_dynamic_agent,storyboard_dynamic_review_agent,storyboard_asset_prompt_agent',
          statuses: 'queued,running',
          operationKey: storyboardAgentOperationKey,
          limit: '1',
        });
        const response = await api.get<{ jobs: FilmJob[] }>(`/jobs?${params.toString()}`);
        if (cancelled) return;
        const job = response.jobs?.[0];
        if (!job) {
          if (timerSnapshot?.elapsedMs == null) await recoverLatestFinishedTimer();
          return;
        }
        const kind = storyboardRunKindForJob(job);
        if (!kind) return;
        activeJob = job;
        const progressKind = agentProgressKind(kind);
        storyboardAgentAbortRef.current = controller;
        setStoryboardAgentJob(job);
        setStoryboardAgentRunning(kind);
        if (kind === 'rewriteShot') setV3ShotRewriteRunning(true);
        syncStoryboardAgentTimerFromJob(job);
        if (progressKind === 'segment') setStoryboardSegmentAgentStatus(`${job.message || '分镜任务运行中'} · ${job.progress || 0}%`);
        else if (progressKind === 'asset') setStoryboardV3Status(`${job.message || '资产提示词任务运行中'} · ${job.progress || 0}%`);
        else setStoryboardDynamicAgentStatus(`${job.message || '动态任务运行中'} · ${job.progress || 0}%`);
        pushStoryboardAgentProgress(progressKind, job.progress || 0, `已从服务器恢复：${job.message || '任务运行中'}`, job.status);
        const result = await pollFilmJob<any>(job, (nextJob) => {
          if (cancelled) return;
          activeJob = nextJob;
          setStoryboardAgentJob(nextJob);
          syncStoryboardAgentTimerFromJob(nextJob);
          writeStoredStoryboardAgentJob(nextJob, kind);
          if (progressKind === 'segment') setStoryboardSegmentAgentStatus(`${nextJob.message || '分镜任务运行中'} · ${nextJob.progress || 0}%`);
          else if (progressKind === 'asset') setStoryboardV3Status(`${nextJob.message || '资产提示词任务运行中'} · ${nextJob.progress || 0}%`);
          else setStoryboardDynamicAgentStatus(`${nextJob.message || '动态任务运行中'} · ${nextJob.progress || 0}%`);
          pushStoryboardAgentProgress(progressKind, nextJob.progress || 0, nextJob.message || '任务运行中', nextJob.status);
        }, controller.signal);
        if (cancelled) return;
        if (kind === 'rewriteShot') {
          const targetIndex = Number.isFinite(Number(result.rowIndex ?? result.shotIndex)) ? Number(result.rowIndex ?? result.shotIndex) : v3ShotRewriteIndex;
          const nextRow = result.row || result.segment || result.shot;
          if (nextRow && targetIndex !== null) replaceV3StoryboardShot(Number(targetIndex), nextRow, `已单独修改第 ${Number(targetIndex) + 1} 镜`);
          finishStoryboardAgentTimer(activeJob || job);
          const message = targetIndex !== null ? `完成：已单独修改第 ${Number(targetIndex) + 1} 镜` : '完成：单镜修改已完成';
          setStoryboardSegmentAgentStatus(message);
          pushStoryboardAgentProgress('segment', 100, message, 'succeeded');
          setV3ShotRewriteRunning(false);
          setV3ShotRewriteIndex(null);
          setV3ShotRewriteText('');
          setV3ShotRewriteMinimized(false);
        } else if (kind === 'segment' || kind === 'segmentReview') {
          const { segmentCount } = applySegmentAgentResult(result, kind === 'segmentReview' ? '分镜内容表审核完成' : '分镜内容表已生成');
          finishStoryboardAgentTimer(activeJob || job);
          const message = kind === 'segmentReview' ? `完成：分镜内容表已审核 ${segmentCount} 镜` : `完成：分镜内容表 ${segmentCount} 镜，待手动审核`;
          setStoryboardSegmentAgentStatus(message);
          pushStoryboardAgentProgress('segment', 100, message, 'succeeded');
        } else if (kind === 'asset') {
          const summary = saveStoryboardAssetAgentResult(result);
          finishStoryboardAgentTimer(activeJob || job);
          const message = `完成：资产提示词表 ${summary.rows.length} 项，尚未写入资产库`;
          setStoryboardV3Status(message);
          pushStoryboardAgentProgress('asset', 100, message, 'succeeded');
        } else {
          const { shotCount, promptCount, duration } = applyDynamicAgentResult(result, kind === 'dynamicReview' ? `${promptSegmentDuration}s 分段提示词表审核完成` : `${promptSegmentDuration}s 分段提示词表已生成`);
          finishStoryboardAgentTimer(activeJob || job);
          const message = kind === 'dynamicReview'
            ? `完成：已审核 ${promptCount} 个 ${duration}s 分段`
            : `完成：已生成 ${shotCount} 条分段时间轴与 ${promptCount} 个 ${duration}s 分段，待手动审核`;
          setStoryboardDynamicAgentStatus(message);
          pushStoryboardAgentProgress('dynamic', 100, message, 'succeeded');
        }
      } catch (error: any) {
        if (cancelled || error?.name === 'AbortError') return;
        if (error?.status === 401 || error?.status === 403) return;
        const message = friendlyFilmJobError(error?.message, '恢复服务器任务失败');
        finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
        const failedKind = activeJob ? storyboardRunKindForJob(activeJob) : null;
        pushStoryboardAgentProgress(failedKind ? agentProgressKind(failedKind) : 'segment', 100, message, 'failed');
      } finally {
        if (!cancelled) {
          setStoryboardAgentRunning(null);
          setStoryboardAgentJob(null);
          storyboardAgentAbortRef.current = null;
          writeStoredStoryboardAgentJob(null);
        }
      }
    };
    void recover();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [storyboardAgentOperationKey]);

  useEffect(() => {
    setDeleteFinalIndex((current) => Math.max(0, Math.min(current, Math.max(draft.finalShots.length - 1, 0))));
  }, [draft.finalShots.length]);

  useEffect(() => {
    api.get<{ models: TextModelOption[]; default?: string }>('/models')
      .then((response) => {
        setTextModels(response.models || []);
        if (!project.draft?.textModel && response.default) setTextModel(response.default);
      })
      .catch(() => setTextModels([]));
  }, [project.localId, project.draft?.assetLibrary, project.draft?.assetCanvas, project.draft?.assetCanvasLists]);

  useEffect(() => {
    if (!generationProgress?.active) return;
    const timer = window.setInterval(() => {
      setPersistedGenerationProgress((current) => {
        if (!current?.active) return current;
        const currentPhases = phasesForGeneration(current.targetStep, current.targetTable);
        const phaseCount = currentPhases.length;
        const nextIndex = Math.min(current.phaseIndex + 1, Math.max(phaseCount - 1, 0));
        const phase = currentPhases[nextIndex];
        return {
          ...current,
          phaseIndex: nextIndex,
          message: phase ? `正在执行 ${phase.label}：${phase.detail}` : current.message,
        };
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [generationProgress?.active, generationProgress?.targetStep, generationProgress?.targetTable]);

  const storyboardPayload = (lockThroughStep = Math.max(0, draft.step || 0), baseDraft = draft, targetTable?: StoryboardTableKey) => {
    const draftData = project.draft || {};
    const scriptSource = selectedEpisode
      ? projectEpisodeToText(selectedEpisode, selectedEpisodeIndex ?? 0)
      : projectEpisodeScriptText(project);
    return {
      script: scriptSource,
      styleName: project.style,
      styleTable: draftData.styleTable,
      assetLibrary: draftData.assetLibrary || [],
      model: textModel,
      reasoningEffort,
      currentDraft: {
        rawShots: baseDraft.rawShots,
        characters: baseDraft.characters,
        scenes: baseDraft.scenes,
        bases: baseDraft.bases,
        contents: baseDraft.contents,
        finalShots: baseDraft.finalShots,
      },
      lockThroughStep,
      targetTable,
      upstream: {
        projectTitle: project.title,
        worldview: draftData.worldview,
        logicRules: draftData.logicRules,
        propsSetting: effectivePropsSetting,
        characterSetting: effectiveCharacterSetting,
        globalPropsSetting: draftData.propsSetting,
        globalCharacterSetting: draftData.characterSetting,
        episodeProductionSetting: selectedEpisodeProductionSetting,
        storyOutline: draftData.storyOutline,
      },
    };
  };
  const generateToStep = async (step: number, lockThroughStep = Math.min(Math.max(0, draft.step || 0), step - 1), baseDraft = draft, targetTable?: StoryboardTableKey) => {
    if (!hasSource) {
      onAction('请先在剧本大纲页生成或导入剧本');
      return;
    }
    generationAbortRef.current?.abort();
    const controller = new AbortController();
    generationAbortRef.current = controller;
    const currentPhases = phasesForGeneration(step, targetTable);
    const firstPhase = currentPhases[0] || progressPhases[0];
    setPersistedGenerationProgress({
      active: true,
      targetStep: step,
      targetTable,
      phaseIndex: 0,
      startedAt: new Date().toISOString(),
      message: `正在执行 ${firstPhase.label}：${firstPhase.detail}`,
    });
    try {
      const endpoint = step === 5 ? '/storyboard/generate-all' : `/storyboard/step/${step}`;
      const response = await api.post<{ storyboard?: any; job?: FilmJob }>(endpoint, storyboardPayload(lockThroughStep, baseDraft, targetTable), { signal: controller.signal });
      const result = response.storyboard
        ? { storyboard: response.storyboard }
        : response.job
          ? await pollFilmJob<{ storyboard?: any }>(response.job, (job) => {
            setPersistedGenerationProgress((current) => current ? {
              ...current,
              message: `${job.message || '枢鹿分镜引擎生成中'} · ${job.progress || 0}%`,
            } : current);
          }, controller.signal)
          : {};
      if (!result.storyboard) throw new Error('枢鹿分镜引擎没有返回分镜表结果');
      const phaseCount = phasesForGeneration(step, targetTable).length;
      setPersistedGenerationProgress({
        active: false,
        targetStep: step,
        targetTable,
        phaseIndex: Math.max(phaseCount - 1, 0),
        message: step === 6
          ? '交接整理已完成：角色/场景出场集数、镜头标志、模块4/5交接数据已写入'
          : step === 5
            ? 'T1-T6 已生成：原始分镜、人物、场景、依据、切分、最终分镜均已更新，交接整理待手动确认'
            : `步骤 ${step} 已生成：已保留本步骤产物和上游引用关系`,
      });
      const generatedDraft = storyboardDraftFromPackage(result.storyboard, step);
      persist(
        mergeTargetTableDraft(generatedDraft, baseDraft, targetTable),
        targetTable
          ? `${targetTable} 已基于前置表生成，未重跑其它表`
          : step === 6
            ? '交接整理已完成，可查看模块4/5交接数据'
            : step === 5
              ? '项目页专家团已生成 T1-T6，交接整理待手动确认'
              : `项目页专家团已生成步骤 ${step}`
      );
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        setPersistedGenerationProgress((current) => current ? {
          ...current,
          active: false,
          message: '已停止生成',
          error: '用户已停止当前生成任务',
        } : null);
        onAction('已停止当前生成任务，已有表格未被覆盖');
        return;
      }
      const phaseCount = phasesForGeneration(step, targetTable).length;
      setPersistedGenerationProgress({
        active: false,
        targetStep: step,
        targetTable,
        phaseIndex: Math.max(phaseCount - 1, 0),
        message: '后端专家团暂不可用：已用本地规则生成兜底草稿，并保留已完成表格',
        error: error?.message || '生成失败',
      });
      if (step === 6) {
        onAction(`${error?.message || '交接整理失败'}，T1-T6 已保留`);
      } else {
        persist(mergeGeneratedDraft(generateStoryboardDraft(projectEpisodes, project.draft?.styleTable, step), baseDraft, lockThroughStep), `${error?.message || '后端专家团暂不可用'}，已使用本地草稿兜底`);
      }
    } finally {
      if (generationAbortRef.current === controller) generationAbortRef.current = null;
    }
  };
  const stopGeneration = () => {
    if (!generationProgress?.active) return;
    generationAbortRef.current?.abort();
  };
  const stopStoryboardV3Generation = () => {
    storyboardV3AbortRef.current?.abort();
  };
  const stopStoryboardAgent = async () => {
    storyboardAgentAbortRef.current?.abort();
    const job = storyboardAgentJob;
    const runningKind = storyboardAgentRunning;
    if (!job || (job.status !== 'queued' && job.status !== 'running')) {
      if (runningKind === 'rewriteShot') setV3ShotRewriteRunning(false);
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      return;
    }
    try {
      const response = await api.post<{ job: FilmJob }>(`/jobs/${job.id}/cancel`, {});
      const nextJob = response.job || { ...job, status: 'cancelled' as const, progress: 100, message: '任务已取消' };
      setStoryboardAgentJob(nextJob);
      syncStoryboardAgentTimerFromJob(nextJob);
      finishStoryboardAgentTimer(nextJob);
      const kind = storyboardRunKindForJob(nextJob) || storyboardAgentRunning || 'segment';
      const progressKind = agentProgressKind(kind);
      pushStoryboardAgentProgress(progressKind, 100, nextJob.message || '任务已取消', 'cancelled');
      if (progressKind === 'segment') setStoryboardSegmentAgentStatus(nextJob.message || '任务已取消');
      else if (progressKind === 'asset') setStoryboardV3Status(nextJob.message || '任务已取消');
      else setStoryboardDynamicAgentStatus(nextJob.message || '任务已取消');
      writeStoredStoryboardAgentJob(null);
    } catch (error: any) {
      onAction(error?.message || '停止任务失败');
    } finally {
      if (runningKind === 'rewriteShot') {
        setV3ShotRewriteRunning(false);
      }
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
    }
  };
  const generateStoryboardV3 = async () => {
    if (!hasSource) {
      onAction('请先在剧本大纲页生成或导入剧本');
      return;
    }
    storyboardV3AbortRef.current?.abort();
    const controller = new AbortController();
    storyboardV3AbortRef.current = controller;
    setStoryboardViewMode('v3');
    setStoryboardV3Generating(true);
    setStoryboardV3Status('枢鹿分镜引擎正在生成第三版分镜');
    try {
      const response = await api.post<{ storyboard?: any; job?: FilmJob }>('/storyboard/generate-all', {
        ...storyboardPayload(0, draft),
        model: textModel,
        reasoningEffort,
        upstream: {
          ...storyboardPayload(0, draft).upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      const result = response.storyboard
        ? { storyboard: response.storyboard }
        : response.job
          ? await pollFilmJob<{ storyboard?: any }>(response.job, (job) => {
            setStoryboardV3Status(`${job.message || '枢鹿分镜引擎生成中'} · ${job.progress || 0}%`);
          }, controller.signal)
          : {};
      if (!result.storyboard) throw new Error('枢鹿分镜引擎没有返回第三版分镜表');
      const generated = normalizeStoryboardDraft(storyboardDraftFromPackage(result.storyboard, 5));
      const nextV3: StoryboardDraft = {
        ...generated,
        source: {
          ...(generated.source || {}),
          version: 'v3',
          engine: '枢鹿分镜引擎',
          model: textModel,
          reasoningEffort,
        },
        textModel,
        reasoningEffort,
        updatedAt: new Date().toISOString(),
      };
      persist({
        ...draft,
        v3: nextV3,
        textModel,
        reasoningEffort,
        updatedAt: new Date().toISOString(),
      }, `第三版已生成：T1 ${nextV3.rawShots.length} 条，T6 ${nextV3.finalShots.length} 镜`);
      setStoryboardV3Table('T6');
      setStoryboardV3Status(`生成完成：枢鹿分镜引擎 · ${textModelLabel(textModel)} · ${effortLabel}`);
    } catch (error: any) {
      const message = error?.name === 'AbortError' ? '已停止第三版生成' : (error?.message || '第三版生成失败');
      setStoryboardV3Status(message);
      onAction(message);
    } finally {
      if (storyboardV3AbortRef.current === controller) storyboardV3AbortRef.current = null;
      setStoryboardV3Generating(false);
    }
  };
  const runStoryboardSegmentAgent = async () => {
    if (!hasSource) {
      onAction('请先在剧本大纲页生成或导入剧本');
      return;
    }
    storyboardAgentAbortRef.current?.abort();
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setStoryboardViewMode('v3');
    setStoryboardAgentRunning('segment');
    setStoryboardSegmentAgentStatus('拆境分镜智能体正在读取完整规则并分析剧本');
    resetStoryboardAgentProgress('segment', '拆境分镜智能体正在读取完整规则并分析剧本');
    let activeJob: FilmJob | null = null;
    try {
      const basePayload = storyboardPayload(0, draft);
      const response = await api.post<{ job?: FilmJob; segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any }>('/storyboard/segment-agent', {
        ...basePayload,
        model: textModel,
        reasoningEffort,
        operationKey: storyboardAgentOperationKey,
        operationKind: 'segment',
        batchConcurrency: 10,
        maxBatchConcurrency: 10,
        upstream: {
          ...basePayload.upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any } = {};
      if (response.segmentAgent) {
        result = response;
      } else if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'segment');
        result = await pollFilmJob<{ segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any }>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'segment');
          const progressMessage = `${job.message || '拆境分镜智能体运行中'} · ${job.progress || 0}%`;
          setStoryboardSegmentAgentStatus(progressMessage);
          pushStoryboardAgentProgress('segment', job.progress || 0, job.message || '拆境分镜智能体运行中', job.status);
        }, controller.signal);
      }
      const { segmentCount } = applySegmentAgentResult(result, '分镜内容表已生成，待审核');
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      setStoryboardSegmentAgentStatus(`完成：分镜内容表 ${segmentCount} 镜，待手动审核`);
      pushStoryboardAgentProgress('segment', 100, `完成：分镜内容表 ${segmentCount} 镜，待手动审核`, 'succeeded');
    } catch (error: any) {
      const rawMessage = error?.message || '拆境分镜智能体失败';
      const message = error?.name === 'AbortError'
        ? '已停止拆境分镜智能体'
        : (/LLM did not return|没有回传|尚未产出正文|深度思考|JSON object/.test(rawMessage) ? '继续' : rawMessage);
      setStoryboardSegmentAgentStatus(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('segment', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(message);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const runStoryboardSegmentReviewAgent = async () => {
    const segmentAgent = draft.v3Agents?.segment;
    const storyboardContentTable = Array.isArray(segmentAgent?.storyboard_content_table)
      ? segmentAgent.storyboard_content_table
      : Array.isArray(segmentAgent?.segments)
        ? segmentAgent.segments
        : [];
    if (!storyboardContentTable.length) {
      onAction('请先生成分镜内容表');
      return;
    }
    storyboardAgentAbortRef.current?.abort();
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setStoryboardViewMode('v3');
    setStoryboardAgentRunning('segmentReview');
    setStoryboardSegmentAgentStatus('分镜审核智能体正在读取分镜内容表');
    resetStoryboardAgentProgress('segment', '分镜审核智能体正在读取分镜内容表');
    let activeJob: FilmJob | null = null;
    try {
      const basePayload = storyboardPayload(0, draft);
      const response = await api.post<{ job?: FilmJob; segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any }>('/storyboard/segment-review-agent', {
        ...basePayload,
        model: textModel,
        reasoningEffort,
        operationKey: storyboardAgentOperationKey,
        operationKind: 'segmentReview',
        segments: storyboardContentTable,
        storyboard_content_table: storyboardContentTable,
        global_atmosphere: segmentAgent?.global_atmosphere,
        scene_definitions: segmentAgent?.scene_definitions,
        upstream: {
          ...basePayload.upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { segmentAgent?: any; segments?: any[]; storyboardContentTable?: any[]; sceneDefinitions?: any; toolkitStoryboard?: any } = {};
      if (response.segmentAgent) {
        result = response;
      } else if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'segmentReview');
        result = await pollFilmJob<typeof result>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'segmentReview');
          setStoryboardSegmentAgentStatus(`${job.message || '分镜审核智能体运行中'} · ${job.progress || 0}%`);
          pushStoryboardAgentProgress('segment', job.progress || 0, job.message || '分镜审核智能体运行中', job.status);
        }, controller.signal);
      }
      const { segmentCount } = applySegmentAgentResult(result, '分镜内容表审核完成');
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      setStoryboardSegmentAgentStatus(`完成：分镜内容表已审核 ${segmentCount} 镜`);
      pushStoryboardAgentProgress('segment', 100, `完成：分镜内容表已审核 ${segmentCount} 镜`, 'succeeded');
    } catch (error: any) {
      const message = error?.name === 'AbortError' ? '已停止分镜审核智能体' : (error?.message || '分镜审核失败');
      setStoryboardSegmentAgentStatus(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('segment', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(message);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const runStoryboardDynamicAgent = async () => {
    const segmentAgent = draft.v3Agents?.segment;
    const storyboardContentTable = Array.isArray(segmentAgent?.storyboard_content_table)
      ? segmentAgent.storyboard_content_table
      : Array.isArray(segmentAgent?.segments)
        ? segmentAgent.segments
        : [];
    if (!storyboardContentTable.length) {
      onAction('请先运行拆境分镜智能体，生成分镜内容表');
      return;
    }
    storyboardAgentAbortRef.current?.abort();
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setStoryboardViewMode('v3');
    setStoryboardAgentRunning('dynamic');
    setStoryboardDynamicAgentStatus(`分段智能体正在生成 ${promptSegmentDuration}s 分段提示词表`);
    resetStoryboardAgentProgress('dynamic', `分段智能体正在生成 ${promptSegmentDuration}s 分段提示词表`);
    let activeJob: FilmJob | null = null;
    try {
      const basePayload = storyboardPayload(0, draft);
      const response = await api.post<{ job?: FilmJob; dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number }>('/storyboard/dynamic-agent', {
        ...basePayload,
        model: textModel,
        reasoningEffort,
        operationKey: storyboardAgentOperationKey,
        operationKind: 'dynamic',
        dynamicConcurrency: 10,
        maxDynamicConcurrency: 10,
        segmentDuration: promptSegmentDuration,
        segments: storyboardContentTable,
        storyboard: draft.v3 || draft,
        global_atmosphere: segmentAgent?.global_atmosphere,
        scene_definitions: segmentAgent?.scene_definitions,
        toolkit_storyboard: segmentAgent?.toolkit_storyboard,
        upstream: {
          ...basePayload.upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number } = {};
      if (response.dynamicAgent) {
        result = response;
      } else if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'dynamic');
        result = await pollFilmJob<{ dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number }>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'dynamic');
          const progressMessage = `${job.message || '分段智能体运行中'} · ${job.progress || 0}%`;
          setStoryboardDynamicAgentStatus(progressMessage);
          pushStoryboardAgentProgress('dynamic', job.progress || 0, job.message || '分段智能体运行中', job.status);
        }, controller.signal);
      }
      const { shotCount, promptCount, duration } = applyDynamicAgentResult(result, `${promptSegmentDuration}s 分段提示词表已生成，待审核`);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      setStoryboardDynamicAgentStatus(`完成：已生成 ${shotCount} 条分段时间轴与 ${promptCount} 个 ${duration}s 分段，待手动审核`);
      pushStoryboardAgentProgress('dynamic', 100, `完成：已生成 ${shotCount} 条分段时间轴与 ${promptCount} 个 ${duration}s 分段，待手动审核`, 'succeeded');
    } catch (error: any) {
      const rawMessage = error?.message || '分段智能体失败';
      const message = error?.name === 'AbortError'
        ? '已停止分段智能体'
        : (/LLM did not return|没有回传|尚未产出正文|深度思考|JSON object|继续/.test(rawMessage) ? '继续' : rawMessage);
      setStoryboardDynamicAgentStatus(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('dynamic', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(message);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const runStoryboardDynamicReviewAgent = async () => {
    const dynamicAgentOutput = draft.v3Agents?.dynamicByDuration?.[String(promptSegmentDuration)] || (
      draft.v3Agents?.dynamic?.segment_duration === promptSegmentDuration ? draft.v3Agents.dynamic : undefined
    );
    const dynamicShots = Array.isArray(dynamicAgentOutput?.dynamic_shots) ? dynamicAgentOutput.dynamic_shots : [];
    const promptSegments = Array.isArray(dynamicAgentOutput?.prompt_segments)
      ? dynamicAgentOutput.prompt_segments
      : promptSegmentDuration === 30 && Array.isArray(dynamicAgentOutput?.segments_30s)
        ? dynamicAgentOutput.segments_30s
        : Array.isArray(dynamicAgentOutput?.segments_15s)
          ? dynamicAgentOutput.segments_15s
          : [];
    if (!dynamicShots.length || !promptSegments.length) {
      onAction('请先生成分段提示词表');
      return;
    }
    storyboardAgentAbortRef.current?.abort();
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setStoryboardViewMode('v3');
    setStoryboardAgentRunning('dynamicReview');
    setStoryboardDynamicAgentStatus(`动态提示词审核智能体正在读取 ${promptSegmentDuration}s 分段提示词表`);
    resetStoryboardAgentProgress('dynamic', `动态提示词审核智能体正在读取 ${promptSegmentDuration}s 分段提示词表`);
    let activeJob: FilmJob | null = null;
    try {
      const basePayload = storyboardPayload(0, draft);
      const response = await api.post<{ job?: FilmJob; dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number }>('/storyboard/dynamic-review-agent', {
        ...basePayload,
        model: textModel,
        reasoningEffort,
        operationKey: storyboardAgentOperationKey,
        operationKind: 'dynamicReview',
        segmentDuration: promptSegmentDuration,
        dynamic_shots: dynamicShots,
        prompt_segments: promptSegments,
        assetLibrary: project.draft?.assetLibrary || [],
        upstream: {
          ...basePayload.upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { dynamicAgent?: any; dynamicShots?: any[]; promptSegments?: any[]; segments15s?: any[]; segments30s?: any[]; segmentDuration?: number } = {};
      if (response.dynamicAgent) {
        result = response;
      } else if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'dynamicReview');
        result = await pollFilmJob<typeof result>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'dynamicReview');
          setStoryboardDynamicAgentStatus(`${job.message || '动态提示词审核智能体运行中'} · ${job.progress || 0}%`);
          pushStoryboardAgentProgress('dynamic', job.progress || 0, job.message || '动态提示词审核智能体运行中', job.status);
        }, controller.signal);
      }
      const { promptCount, duration } = applyDynamicAgentResult(result, `${promptSegmentDuration}s 分段提示词表审核完成`);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      setStoryboardDynamicAgentStatus(`完成：已审核 ${promptCount} 个 ${duration}s 分段`);
      pushStoryboardAgentProgress('dynamic', 100, `完成：已审核 ${promptCount} 个 ${duration}s 分段`, 'succeeded');
    } catch (error: any) {
      const message = error?.name === 'AbortError' ? '已停止动态提示词审核智能体' : (error?.message || '动态提示词审核失败');
      setStoryboardDynamicAgentStatus(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('dynamic', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(message);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const confirmHandoff = () => {
    if (!draft.finalShots.length) {
      onAction('请先生成 T6 最终分镜表');
      return;
    }
    const ok = window.confirm('交接整理会生成模块4/5交接、连续性检查和六表关系。确认后才继续执行。');
    if (!ok) {
      onAction('已取消交接整理');
      return;
    }
    void generateToStep(6, 5, draft);
  };
  const createEmptyFinal = () => {
    if (!draft.contents.length) {
      onAction('请先生成 T5 分镜内容表');
      return;
    }
    persist({
      ...draft,
      step: Math.max(draft.step, 5),
      activeTable: 'T6',
      finalShots: draft.contents.map((shot) => ({
        shotContentId: shot.id,
        shotSize: '',
        initFrame: '',
        keyFrame: '',
        endSpatial: '',
        lighting: '',
        camera: '',
        duration: 0,
        performance: { action: '', microExpression: '', dialogue: '', tone: '' },
        visualExpert: '视觉设计专家',
        perfExpert: '表演设计专家',
      })),
      updatedAt: new Date().toISOString(),
    }, '已根据 T5 生成 T6 空表');
  };
  const fillFinal = () => {
    if (!draft.contents.length) {
      onAction('请先生成 T5 分镜内容表');
      return;
    }
    const checked = appendMissingScenesFromFinalShots({ ...draft, finalShots: makeFinalShots(draft.contents, project.draft?.styleTable), activeTable: 'T6', step: 5, updatedAt: new Date().toISOString() });
    persist(checked.draft, checked.added ? `已填充 T6，并反向补入 ${checked.added} 个 T3 新场景` : '已填充 T6，反向检查未发现缺失场景');
  };
  const buildEmptyRow = (table: StoryboardTableKey, insertAt = 0): any => {
    const timestamp = Date.now();
    if (table === 'T1') return { id: `raw-manual-${timestamp}`, index: insertAt + 1, sceneRef: '手动新增场景', sourceType: '动作', content: '请填写原始分镜段落', character: '', dialogue: '', rhythmHint: buildRhythmHint('动作', '请填写原始分镜段落', project.draft?.styleTable) };
    if (table === 'T2') return { id: `char-manual-${timestamp}`, name: '新角色', appearance: '请填写简单外形', anchors: '请填写一致性锚点', note: '手动新增', linkedAssetId: '', expert: '人物形象专家' };
    if (table === 'T3') return { id: `scene-manual-${timestamp}`, name: '新场景', intExt: '外景', time: '日/夜待定', layout: '请填写空间布置', anchors: '请填写一致性锚点', linkedAssetId: '', expert: '场景布置专家' };
    if (table === 'T4') return { rawShotId: draft.rawShots[0]?.id || `raw-manual-${timestamp}`, task_aesthetic: '请填写任务/美学', task_main: '请填写主任务', character_core: '请填写人物内核', character_goal_emotion: '请填写目的/情绪', space_consistency: '请填写空间一致性', blocking_consistency: '请填写站位一致性', plot_node: '请填写剧情节点', core_information: '请填写核心信息', elements: '请填写视听元素', narrative_viewpoint: '请填写叙事视点', shot_interest: '请填写镜头趣味', expert: '分镜依据专家' };
    if (table === 'T5') return { id: `shot-manual-${timestamp}`, index: insertAt + 1, rawShotId: draft.rawShots[0]?.id || '', basisRef: draft.bases[0]?.rawShotId || draft.rawShots[0]?.id || '', shotKind: '叙事镜', content: '请填写镜头内容', splitReason: '手动新增', assetNeeds: [], expert: '分镜切分专家' };
    return { shotContentId: draft.contents[0]?.id || `shot-manual-${timestamp}`, shotSize: '', initFrame: '请填写初始帧', keyFrame: '', endSpatial: '请填写结束空间', lighting: '', camera: '', duration: 0, performance: { action: '', microExpression: '', dialogue: '', tone: '' }, visualExpert: '视觉设计专家', perfExpert: '表演设计专家' };
  };
  const normalizeInsertedRows = (table: StoryboardTableKey, rows: any[]) => {
    if (table === 'T1' || table === 'T5') return rows.map((row, index) => ({ ...row, index: index + 1 }));
    return rows;
  };
  const addTableRow = (table: StoryboardTableKey, insertAt?: number) => {
    const next = structuredClone(draft) as StoryboardDraft;
    const rows = table === 'T1' ? next.rawShots : table === 'T2' ? next.characters : table === 'T3' ? next.scenes : table === 'T4' ? next.bases : table === 'T5' ? next.contents : next.finalShots;
    const safeInsertAt = Math.max(0, Math.min(insertAt ?? rows.length, rows.length));
    const row = buildEmptyRow(table, safeInsertAt);
    rows.splice(safeInsertAt, 0, row);
    const normalizedRows = normalizeInsertedRows(table, rows);
    if (table === 'T1') next.rawShots = normalizedRows;
    if (table === 'T5') next.contents = normalizedRows;
    next.activeTable = table;
    next.step = Math.max(next.step || 0, tableStepForKey(table));
    next.updatedAt = new Date().toISOString();
    persist(next, `已在 ${table} ${safeInsertAt === 0 ? '最前面' : `第 ${safeInsertAt} 行后`}新增一行`);
  };
  const deleteTableRow = (table: StoryboardTableKey, rowIndex: number) => {
    const next = structuredClone(draft) as StoryboardDraft;
    const rows = table === 'T1' ? next.rawShots : table === 'T2' ? next.characters : table === 'T3' ? next.scenes : table === 'T4' ? next.bases : table === 'T5' ? next.contents : next.finalShots;
    if (!rows[rowIndex]) return;
    const ok = window.confirm(`确认删除 ${table} 第 ${rowIndex + 1} 行？`);
    if (!ok) return;
    rows.splice(rowIndex, 1);
    const normalizedRows = normalizeInsertedRows(table, rows);
    if (table === 'T1') next.rawShots = normalizedRows;
    if (table === 'T5') next.contents = normalizedRows;
    next.activeTable = table;
    next.updatedAt = new Date().toISOString();
    persist(table === 'T6' ? appendMissingScenesFromFinalShots(next).draft : next, `已删除 ${table} 第 ${rowIndex + 1} 行`);
  };
  const updateRow = (table: StoryboardTableKey, rowIndex: number, updater: (row: any) => any, message?: string) => {
    const next = structuredClone(draft) as StoryboardDraft;
    const rows = table === 'T1' ? next.rawShots : table === 'T2' ? next.characters : table === 'T3' ? next.scenes : table === 'T4' ? next.bases : table === 'T5' ? next.contents : next.finalShots;
    if (!rows[rowIndex]) return;
    rows[rowIndex] = updater(rows[rowIndex]);
    next.updatedAt = new Date().toISOString();
    persist(table === 'T6' ? appendMissingScenesFromFinalShots(next).draft : next, message);
  };
  const rowsForTable = (storyboard: StoryboardDraft, table: StoryboardTableKey): any[] => (
    table === 'T1' ? storyboard.rawShots : table === 'T2' ? storyboard.characters : table === 'T3' ? storyboard.scenes : table === 'T4' ? storyboard.bases : table === 'T5' ? storyboard.contents : storyboard.finalShots
  );
  const rowEditExpertLabel = (table: StoryboardTableKey) => (table === 'T6' ? '视觉设计专家、表演设计专家' : storyboardExperts[table]);
  const stringifyRowField = (value: unknown): string => {
    if (Array.isArray(value)) return value.join('、');
    if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>)
      .map(([key, item]: [string, unknown]) => `${key}：${stringifyRowField(item)}`)
      .filter(Boolean)
      .join('；');
    return value === undefined || value === null ? '' : String(value);
  };
  const openWholeRowEditor = (table: StoryboardTableKey, rowIndex: number) => {
    const current = rowsForTable(draft, table)[rowIndex];
    if (!current || rowRewriteRunning) return;
    setRowRewriteDialog({ table, rowIndex });
    setRowRewriteText('');
  };
  const closeWholeRowEditor = () => {
    if (rowRewriteRunning) return;
    setRowRewriteDialog(null);
    setRowRewriteText('');
  };
  const submitWholeRowEdit = async () => {
    if (!rowRewriteDialog) return;
    const { table, rowIndex } = rowRewriteDialog;
    const rows = table === 'T1' ? draft.rawShots : table === 'T2' ? draft.characters : table === 'T3' ? draft.scenes : table === 'T4' ? draft.bases : table === 'T5' ? draft.contents : draft.finalShots;
    const current = rows[rowIndex];
    if (!current) return;
    const expertLabel = rowEditExpertLabel(table);
    const instruction = rowRewriteText.trim();
    if (!instruction) {
      onAction('请先输入整行修改想法');
      return;
    }
    onAction(`${expertLabel} 正在根据你的想法修改 ${table} 第 ${rowIndex + 1} 行`);
    setRowRewriteRunning(true);
    try {
      const response = await api.post<{ row: any; experts?: string[] }>('/storyboard/rewrite-row', {
        ...storyboardPayload(Math.max(0, draft.step || 0), draft, table),
        table,
        rowIndex,
        row: current,
        instruction,
      });
      if (!response.row) {
        onAction('整行修改失败：智能体没有返回有效行');
        return;
      }
      updateRow(table, rowIndex, (row) => ({ ...row, ...response.row }), `${response.experts?.join(' → ') || expertLabel} 已完成 ${table} 第 ${rowIndex + 1} 行修改`);
      setRowRewriteDialog(null);
      setRowRewriteText('');
    } catch (error: any) {
      onAction(`整行修改失败：${error?.message || '智能体暂不可用'}`);
    } finally {
      setRowRewriteRunning(false);
    }
  };
  const v3StoryboardContentRowsFor = (storyboard: StoryboardDraft): any[] => {
    const segmentAgent = storyboard.v3Agents?.segment;
    return Array.isArray(segmentAgent?.storyboard_content_table)
      ? segmentAgent.storyboard_content_table
      : Array.isArray(segmentAgent?.segments)
        ? segmentAgent.segments
        : [];
  };
  const markDynamicAgentStale = (agent: any, reason: string) => (
    agent && typeof agent === 'object'
      ? {
        ...agent,
        audit_status: agent.audit_status === 'reviewed' ? 'stale' : agent.audit_status || 'stale',
        stale_reason: reason,
      }
      : agent
  );
  const replaceV3StoryboardShot = (rowIndex: number, nextRow: any, message: string) => {
    const segmentAgent = draft.v3Agents?.segment || {};
    const contentRows = v3StoryboardContentRowsFor(draft);
    const currentRow = contentRows[rowIndex];
    if (!currentRow) return false;
    const preserveIdentity = (candidate: any) => ({
      ...currentRow,
      ...candidate,
      shot_number: currentRow.shot_number ?? candidate?.shot_number ?? rowIndex + 1,
      shot_id: currentRow.shot_id || candidate?.shot_id,
      source_beat_ids: Array.isArray(currentRow.source_beat_ids) && currentRow.source_beat_ids.length
        ? currentRow.source_beat_ids
        : candidate?.source_beat_ids,
      source_text: currentRow.source_text || candidate?.source_text,
    });
    const replacedRow = preserveIdentity(nextRow || {});
    const replaceAt = (rows: any[]) => rows.map((row, index) => (index === rowIndex ? preserveIdentity(replacedRow) : row));
    const nextContentRows = replaceAt(contentRows);
    const existingSegmentRows = Array.isArray(segmentAgent.segments) ? segmentAgent.segments : contentRows;
    const nextSegmentRows = replaceAt(existingSegmentRows.length ? existingSegmentRows : contentRows);
    const staleReason = `第 ${rowIndex + 1} 镜已单独修改，分段提示词建议重新生成或审核。`;
    const dynamicByDuration = draft.v3Agents?.dynamicByDuration || {};
    const nextDynamicByDuration = Object.fromEntries(
      Object.entries(dynamicByDuration).map(([key, agent]) => [key, markDynamicAgentStale(agent, staleReason)]),
    );
    const nextSegmentAgent = {
      ...segmentAgent,
      audit_status: 'pending',
      segments: nextSegmentRows,
      storyboard_content_table: nextContentRows,
      internal_storyboard: segmentAgent.internal_storyboard && typeof segmentAgent.internal_storyboard === 'object'
        ? {
          ...segmentAgent.internal_storyboard,
          分镜列表: nextContentRows,
        }
        : segmentAgent.internal_storyboard,
      logs: [
        ...(Array.isArray(segmentAgent.logs) ? segmentAgent.logs : []),
        { level: 'info', message: staleReason, at: new Date().toISOString() },
      ],
    };
    persist({
      ...draft,
      v3Agents: {
        ...(draft.v3Agents || {}),
        segment: nextSegmentAgent,
        dynamic: markDynamicAgentStale(draft.v3Agents?.dynamic, staleReason),
        dynamicByDuration: nextDynamicByDuration,
      },
      textModel,
      reasoningEffort,
      updatedAt: new Date().toISOString(),
    }, message);
    setStoryboardV3Panel('storyboard');
    setStoryboardSegmentAgentStatus(staleReason);
    if (Object.keys(nextDynamicByDuration).length || draft.v3Agents?.dynamic) {
      setStoryboardDynamicAgentStatus(staleReason);
    }
    return true;
  };
  const openV3ShotRewrite = (rowIndex: number) => {
    if (v3ShotRewriteRunning || storyboardAgentRunning) return;
    const current = v3StoryboardContentRowsFor(draft)[rowIndex];
    if (!current) return;
    setV3ShotRewriteIndex(rowIndex);
    setV3ShotRewriteText('');
    setV3ShotRewriteMinimized(false);
  };
  const closeV3ShotRewrite = () => {
    if (v3ShotRewriteRunning) return;
    setV3ShotRewriteIndex(null);
    setV3ShotRewriteText('');
    setV3ShotRewriteMinimized(false);
  };
  const submitV3ShotRewrite = async () => {
    const rowIndex = v3ShotRewriteIndex;
    if (rowIndex === null) return;
    const rows = v3StoryboardContentRowsFor(draft);
    const current = rows[rowIndex];
    if (!current) return;
    const instruction = v3ShotRewriteText.trim();
    if (!instruction) {
      onAction('请先输入这一镜的修改要求');
      return;
    }
    const segmentAgent = draft.v3Agents?.segment || {};
    const basePayload = storyboardPayload(0, draft);
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setV3ShotRewriteRunning(true);
    setV3ShotRewriteMinimized(false);
    setStoryboardAgentRunning('rewriteShot');
    setStoryboardSegmentAgentStatus(`单镜修改智能体正在修改第 ${rowIndex + 1} 镜`);
    resetStoryboardAgentProgress('segment', `单镜修改智能体正在修改第 ${rowIndex + 1} 镜`);
    onAction(`单镜修改智能体正在修改第 ${rowIndex + 1} 镜`);
    let activeJob: FilmJob | null = null;
    try {
      const response = await api.post<{ job?: FilmJob; row?: any; segment?: any; shot?: any; logs?: any[]; rowIndex?: number; shotIndex?: number }>('/storyboard/rewrite-shot', {
        ...basePayload,
        model: textModel,
        reasoningEffort,
        thinking: reasoningEffort === 'max',
        operationKey: storyboardAgentOperationKey,
        operationKind: 'rewriteShot',
        rowIndex,
        shotIndex: rowIndex,
        row: current,
        shot: current,
        previousRow: rows[rowIndex - 1] || null,
        nextRow: rows[rowIndex + 1] || null,
        segments: rows,
        storyboard_content_table: rows,
        global_atmosphere: segmentAgent?.global_atmosphere,
        scene_definitions: segmentAgent?.scene_definitions,
        instruction,
        upstream: {
          ...basePayload.upstream,
          videoType: project.draft?.styleTable?.production?.videoType || project.draft?.videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { row?: any; segment?: any; shot?: any; logs?: any[]; rowIndex?: number; shotIndex?: number } = response;
      if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'rewriteShot');
        result = await pollFilmJob<typeof result>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'rewriteShot');
          const progressMessage = `${job.message || `单镜修改智能体正在修改第 ${rowIndex + 1} 镜`} · ${job.progress || 0}%`;
          setStoryboardSegmentAgentStatus(progressMessage);
          pushStoryboardAgentProgress('segment', job.progress || 0, job.message || `单镜修改智能体正在修改第 ${rowIndex + 1} 镜`, job.status);
        }, controller.signal);
      }
      const targetIndex = Number.isFinite(Number(result.rowIndex ?? result.shotIndex)) ? Number(result.rowIndex ?? result.shotIndex) : rowIndex;
      const nextRow = result.row || result.segment || result.shot;
      if (!nextRow) throw new Error('智能体没有返回有效镜头');
      const saved = replaceV3StoryboardShot(targetIndex, nextRow, `已单独修改第 ${targetIndex + 1} 镜`);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      const doneMessage = `完成：已单独修改第 ${targetIndex + 1} 镜`;
      setStoryboardSegmentAgentStatus(doneMessage);
      pushStoryboardAgentProgress('segment', 100, doneMessage, 'succeeded');
      if (saved) {
        setV3ShotRewriteIndex(null);
        setV3ShotRewriteText('');
        setV3ShotRewriteMinimized(false);
      }
    } catch (error: any) {
      const rawMessage = error?.message || '单镜修改失败';
      const message = error?.name === 'AbortError'
        ? '已停止单镜修改智能体'
        : (/LLM did not return|没有回传|尚未产出正文|深度思考|JSON object|继续/.test(rawMessage) ? '继续' : rawMessage);
      setStoryboardSegmentAgentStatus(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('segment', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(`单镜修改失败：${message}`);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setV3ShotRewriteRunning(false);
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const tableStep = (table: StoryboardTableKey) => {
    return tableStepForKey(table);
  };
  const generateTable = (table: StoryboardTableKey) => {
    const step = tableStep(table);
    void generateToStep(step, step - 1, draft, table);
  };
  const resplitRawShots = () => {
    const resetDraft: StoryboardDraft = {
      ...draft,
      step: 0,
      activeTable: 'T1',
      rawShots: [],
      characters: [],
      scenes: [],
      bases: [],
      contents: [],
      finalShots: [],
      experts: undefined,
      handoff: undefined,
      updatedAt: new Date().toISOString(),
    };
    persist(resetDraft, '已清空旧分镜链路，正在重新拆分 T1 原始分镜表');
    void generateToStep(1, 0, resetDraft);
  };
  const addShotAndFillWithAi = () => {
    const description = insertShotText.trim();
    if (!description) {
      onAction('请先写入要添加的镜头描述');
      return;
    }
    const timestamp = Date.now();
    const rawRef = draft.rawShots[Math.max(0, Math.min(insertAfterIndex, draft.rawShots.length - 1))]?.id || draft.rawShots[0]?.id || `manual-raw-${timestamp}`;
    const shotId = `manual-shot-${timestamp}`;
    const insertAt = Math.max(0, Math.min(insertAfterIndex + 1, draft.contents.length));
    const nextContents = [...draft.contents];
    nextContents.splice(insertAt, 0, {
      id: shotId,
      index: insertAt + 1,
      rawShotId: rawRef,
      basisRef: rawRef,
      shotKind: '叙事镜',
      content: description,
      splitReason: '人工插入镜头，由智能体补全最终分镜字段',
      assetNeeds: [],
      expert: '分镜切分专家',
    });
    const normalizedContents = nextContents.map((item, index) => ({ ...item, index: index + 1 }));
    const nextFinalShots = [...draft.finalShots];
    nextFinalShots.splice(insertAt, 0, {
      shotContentId: shotId,
      shotSize: '',
      initFrame: description,
      keyFrame: '',
      endSpatial: '',
      lighting: '',
      camera: '',
      duration: 0,
      performance: { action: '', microExpression: '', dialogue: '', tone: '' },
      visualExpert: '视觉设计专家',
      perfExpert: '表演设计专家',
    });
    const nextRawShots = draft.rawShots.some((item) => item.id === rawRef)
      ? draft.rawShots
      : [...draft.rawShots, {
        id: rawRef,
        index: draft.rawShots.length + 1,
        sceneRef: '人工插入镜头',
        sourceType: '动作' as const,
        content: description,
        character: '',
        dialogue: '',
        rhythmHint: buildRhythmHint('动作', description, project.draft?.styleTable),
      }];
    const nextBases = draft.bases.some((item) => item.rawShotId === rawRef)
      ? draft.bases
      : [...draft.bases, {
        rawShotId: rawRef,
        task_aesthetic: '人工插入镜头，需服从导演风格和上下文连续性',
        task_main: description,
        character_core: '按本镜出场人物目的补全',
        character_goal_emotion: '按上下文情绪线补全',
        space_consistency: '衔接前后镜空间方位',
        blocking_consistency: '衔接前后镜站位、朝向和视线',
        plot_node: description,
        core_information: description,
        elements: '人物、场景、关键动作、道具按描述补全',
        narrative_viewpoint: '按上下文视点补全',
        shot_interest: '由智能体补足可拍记忆点',
        expert: '分镜依据专家' as const,
      }];
    const nextDraft = {
      ...draft,
      step: Math.max(draft.step, 4),
      activeTable: 'T6' as StoryboardTableKey,
      rawShots: nextRawShots,
      bases: nextBases,
      contents: normalizedContents,
      finalShots: nextFinalShots,
      updatedAt: new Date().toISOString(),
    };
    setInsertShotText('');
    setInsertAfterIndex(insertAt);
    persist(nextDraft, '已插入镜头，正在让智能体补全该镜头的最终整合字段');
    void generateToStep(5, 4, nextDraft);
  };
  const updateCell = (table: StoryboardTableKey, rowIndex: number, field: string, value: string) => {
    const next = structuredClone(draft) as StoryboardDraft;
    const setValue = (row: any) => {
      if (!row) return;
      if (field === 'assetNeeds') row.assetNeeds = value.split(/[、,\n]/).map((item) => item.trim()).filter(Boolean);
      else if (field === 'duration') row.duration = Number(value) || 0;
      else if (field.startsWith('performance.')) row.performance[field.replace('performance.', '')] = value;
      else row[field] = value;
    };
    if (table === 'T1') setValue(next.rawShots[rowIndex]);
    if (table === 'T2') setValue(next.characters[rowIndex]);
    if (table === 'T3') setValue(next.scenes[rowIndex]);
    if (table === 'T4') setValue(next.bases[rowIndex]);
    if (table === 'T5') setValue(next.contents[rowIndex]);
    if (table === 'T6') setValue(next.finalShots[rowIndex]);
    next.updatedAt = new Date().toISOString();
    persist(next);
  };
  const expertRewrite = (table: StoryboardTableKey, rowIndex: number, field: string, value: string) => {
    const expert = table === 'T6' && field.startsWith('performance.') ? '表演设计专家' : storyboardExperts[table];
    updateCell(table, rowIndex, field, value ? `${value}\n（${expert}润色：补足可见细节、风格约束与前后镜衔接。）` : `由${expert}生成：请结合上游剧本、导演风格和相邻镜头填写本格。`);
    onAction(`已让${expert}润色本格`);
  };
  const previewCascade = (table: StoryboardTableKey, rowIndex: number, field: string) => {
    const row = `${rowIndex + 1}`;
    const affected: CascadePreviewItem[] = [];
    if (table === 'T1') affected.push({ id: 't4', table: 'T4 分镜依据表', row, field: '全行依据', mode: 'ignore' }, { id: 't5', table: 'T5 分镜内容表', row, field: 'content / splitReason', mode: 'ignore' });
    if (table === 'T2') {
      draft.finalShots.forEach((_, index) => affected.push({ id: `t6-char-${index}`, table: 'T6 最终分镜表', row: `${index + 1}`, field: '表演/形象一致性', mode: 'ignore' }));
      affected.push({ id: 'm4-char', table: '模块4 资产库', row, field: '角色资产卡', mode: 'ignore' });
    }
    if (table === 'T3') {
      draft.finalShots.forEach((_, index) => affected.push({ id: `t6-scene-${index}`, table: 'T6 最终分镜表', row: `${index + 1}`, field: 'initFrame / endSpatial', mode: 'ignore' }));
      affected.push({ id: 'm4-scene', table: '模块4 资产库', row, field: '场景资产卡', mode: 'ignore' });
    }
    if (table === 'T4') affected.push({ id: 't5-basis', table: 'T5 分镜内容表', row, field: '切分与资产需求', mode: 'ignore' }, { id: 't6-basis', table: 'T6 最终分镜表', row, field: '视觉/表演字段', mode: 'ignore' });
    if (table === 'T5') affected.push({ id: 't6-content', table: 'T6 最终分镜表', row, field: '全行镜头设计', mode: 'ignore' });
    if (table === 'T6') affected.push({ id: 'm5-video', table: '模块5 分集视频', row, field, mode: 'ignore' });
    setCascadeSource({ table, rowIndex, field });
    setCascadePreview(affected.length ? affected : [{ id: 'none', table: '无下游表', row: '-', field: '仅应用本格', mode: 'ignore' }]);
  };
  const setPreviewMode = (id: string, mode: CascadePreviewItem['mode']) => {
    setCascadePreview((items) => items?.map((item) => item.id === id ? { ...item, mode } : item) || null);
  };
  const lockStepForCascade = (table: StoryboardTableKey) => {
    if (table === 'T1') return 1;
    if (table === 'T2' || table === 'T3') return 2;
    if (table === 'T4') return 3;
    if (table === 'T5') return 4;
    return 5;
  };
  const syncModule4AssetsFromStoryboard = () => {
    const generatedAssets = buildAssetsFromStoryboard({ ...project, draft: { ...(project.draft || {}), storyboard: draft } });
    const currentAssets = project.draft?.assetLibrary || [];
    const generatedById = new Map(generatedAssets.map((asset) => [asset.id, asset]));
    const mergedAssets = [
      ...currentAssets.map((asset) => generatedById.has(asset.id) ? {
        ...asset,
        ...generatedById.get(asset.id),
        status: asset.status,
        images: asset.images,
        voiceConfig: asset.voiceConfig,
        voiceSampleIds: asset.voiceSampleIds,
      } : asset),
      ...generatedAssets.filter((asset) => !currentAssets.some((current) => current.id === asset.id)),
    ];
    const nextCanvas = project.draft?.assetCanvas || buildDefaultCanvas(mergedAssets);
    const nextCanvasLists = project.draft?.assetCanvasLists?.length
      ? project.draft.assetCanvasLists.map((item) => {
        if (item.kind === '角色画布') return { ...item, assetIds: mergedAssets.filter((asset) => asset.category === '角色').map((asset) => asset.id), updatedAt: new Date().toISOString() };
        if (item.kind === '分集场景道具画布') return { ...item, assetIds: mergedAssets.filter((asset) => asset.category === '场景' || asset.category === '道具').map((asset) => asset.id), updatedAt: new Date().toISOString() };
        return item;
      })
      : buildDefaultCanvasLists(mergedAssets);
    onDraftPatch({ assetLibrary: mergedAssets, assetCanvas: nextCanvas, assetCanvasLists: nextCanvasLists });
    return mergedAssets.length;
  };
  const submitStoryboardV3Assets = async () => {
    const dynamicAgentOutput = draft.v3Agents?.dynamicByDuration?.[String(promptSegmentDuration)] || (
      draft.v3Agents?.dynamic?.segment_duration === promptSegmentDuration ? draft.v3Agents.dynamic : undefined
    );
    const promptSegments = Array.isArray(dynamicAgentOutput?.prompt_segments)
      ? dynamicAgentOutput.prompt_segments
      : promptSegmentDuration === 30 && Array.isArray(dynamicAgentOutput?.segments_30s)
        ? dynamicAgentOutput.segments_30s
        : Array.isArray(dynamicAgentOutput?.segments_15s) ? dynamicAgentOutput.segments_15s : [];
    if (!promptSegments.length) {
      onAction(`请先生成当前 ${promptSegmentDuration}s 的分段提示词表`);
      return;
    }
    storyboardAgentAbortRef.current?.abort();
    const controller = new AbortController();
    storyboardAgentAbortRef.current = controller;
    setStoryboardAgentRunning('asset');
    setStoryboardV3Status('正在读取分段提示词表并检查资产库已有卡片');
    resetStoryboardAgentProgress('asset', '正在读取分段提示词表并检查资产库已有卡片');
    let activeJob: FilmJob | null = null;
    try {
      const existingAssets = (project.draft?.assetLibrary || []).map((asset) => ({
        id: asset.id,
        category: asset.category,
        name: asset.name,
        aliases: asset.aliases || [],
      }));
      const videoType = project.draft?.styleTable?.production?.videoType || project.draft?.videoType || project.style;
      const response = await api.post<{
        job?: FilmJob;
        assetAgent?: any;
        extractedAssets?: any[];
        reusedAssets?: any[];
        generatedAssets?: any[];
        summary?: any;
      }>('/storyboard/asset-prompt-agent', {
        project_id: project.localId,
        model: textModel,
        reasoningEffort,
        operationKey: storyboardAgentOperationKey,
        operationKind: 'asset',
        segmentDuration: promptSegmentDuration,
        prompt_segments: promptSegments,
        existingAssets,
        styleTable: project.draft?.styleTable,
        style_context: stylePrefixForAsset(project.draft?.styleTable),
        realismMode: /真人|写实|实拍|live.?action|photoreal/i.test(String(videoType || '')),
        upstream: {
          videoType,
          episodeTitle: selectedEpisode ? `第 ${selectedEpisodeNumber} 集 · ${selectedEpisode.title || '未命名分集'}` : `第 ${selectedEpisodeNumber} 集`,
        },
      }, { signal: controller.signal });
      let result: { assetAgent?: any; extractedAssets?: any[]; reusedAssets?: any[]; generatedAssets?: any[]; summary?: any } = response;
      if (response.job) {
        activeJob = response.job;
        setStoryboardAgentJob(response.job);
        syncStoryboardAgentTimerFromJob(response.job);
        writeStoredStoryboardAgentJob(response.job, 'asset');
        result = await pollFilmJob<typeof result>(response.job, (job) => {
          activeJob = job;
          setStoryboardAgentJob(job);
          syncStoryboardAgentTimerFromJob(job);
          writeStoredStoryboardAgentJob(job, 'asset');
          const message = `${job.message || '本集资产提示词智能体运行中'} · ${job.progress || 0}%`;
          setStoryboardV3Status(message);
          pushStoryboardAgentProgress('asset', job.progress || 0, job.message || '本集资产提示词智能体运行中', job.status);
        }, controller.signal);
      }
      const summary = saveStoryboardAssetAgentResult(result);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      const message = `完成：资产提示词表 ${summary.rows.length} 项，尚未写入资产库`;
      setStoryboardV3Status(message);
      pushStoryboardAgentProgress('asset', 100, message, 'succeeded');
    } catch (error: any) {
      const message = error?.name === 'AbortError'
        ? '已停止本集资产提示词智能体'
        : friendlyFilmJobError(error?.message, '本集资产提示词生成失败');
      setStoryboardV3Status(message);
      finishStoryboardAgentTimer(activeJob || storyboardAgentJob);
      pushStoryboardAgentProgress('asset', 100, message, error?.name === 'AbortError' ? 'cancelled' : 'failed');
      onAction(message);
    } finally {
      if (storyboardAgentAbortRef.current === controller) storyboardAgentAbortRef.current = null;
      setStoryboardAgentRunning(null);
      setStoryboardAgentJob(null);
      writeStoredStoryboardAgentJob(null);
    }
  };
  const confirmCascade = () => {
    const aiCount = cascadePreview?.filter((item) => item.mode === 'ai').length || 0;
    const manualCount = cascadePreview?.filter((item) => item.mode === 'manual').length || 0;
    const shouldSyncModule4 = !!cascadePreview?.some((item) => item.table === '模块4 资产库' && item.mode !== 'ignore');
    const source = cascadeSource;
    setCascadePreview(null);
    setCascadeSource(null);
    if (source && aiCount > 0 && source.table !== 'T6') {
      const lockStep = lockStepForCascade(source.table);
      onAction(`已锁定 ${source.table} 及其上游，开始专家重算下游`);
      void generateToStep(5, lockStep);
      return;
    }
    if (shouldSyncModule4) {
      const count = syncModule4AssetsFromStoryboard();
      onAction(`已确认模块3反向联动：模块4资产库同步 ${count} 张资产卡`);
      return;
    }
    onAction(`已应用修改：${manualCount} 项标记手动处理，${aiCount} 项标记专家重算，其余忽略`);
  };
  const Cell = ({ table, rowIndex, field, value, showRowEdit }: { table: StoryboardTableKey; rowIndex: number; field: string; value: string | number | string[] | undefined; showRowEdit?: boolean }) => {
    const text = Array.isArray(value) ? value.join('、') : value == null ? '' : String(value);
    return (
      <label className="story-cell">
        <textarea value={text} onChange={(event) => updateCell(table, rowIndex, field, event.target.value)} />
        <span>
          <button type="button" onClick={() => expertRewrite(table, rowIndex, field, text)}>专家改</button>
          <button type="button" onClick={() => previewCascade(table, rowIndex, field)}>应用修改</button>
          {showRowEdit && <button type="button" onClick={() => openWholeRowEditor(table, rowIndex)}>整行修改</button>}
        </span>
      </label>
    );
  };
  const rowRewriteTarget = rowRewriteDialog ? rowsForTable(draft, rowRewriteDialog.table)[rowRewriteDialog.rowIndex] : null;
  const rowRewriteFields = rowRewriteTarget
    ? Object.entries(rowRewriteTarget)
      .map(([key, value]) => [key, stringifyRowField(value)] as [string, string])
      .filter(([, value]) => value.trim())
      .slice(0, 14)
    : [];
  const statRows: [StoryboardTableKey, string, string][] = [
    ['T1', `${draft.rawShots.length} 条`, draft.rawShots.length ? '已生成' : '待生成'],
    ['T2', `${draft.characters.length} 人`, draft.characters.length ? '已生成' : '等待 T1'],
    ['T3', `${draft.scenes.length} 场`, draft.scenes.length ? '已生成' : '等待 T1'],
    ['T4', `${draft.bases.length} 条依据`, draft.bases.length ? '待确认' : '等待 T2/T3'],
    ['T5', `${draft.contents.length} 镜`, draft.contents.length ? '待确认' : '等待 T4'],
    ['T6', `${draft.finalShots.length} 镜`, draft.finalShots.length ? '可编辑' : '等待 T5'],
  ];
  const actionButtons: Array<{ label: string; icon: LineIconName; primary?: boolean; disabled: boolean; onClick: () => void }> = [
    { label: '下一步', icon: 'play', disabled: !hasSource || draft.step >= 5 || !!generationProgress?.active, onClick: () => generateToStep(Math.min(draft.step + 1 || 1, 5)) },
    { label: '停止生成', icon: 'stop', disabled: !generationProgress?.active, onClick: stopGeneration },
  ];
  const globalActionButtons: Array<{ label: string; primary?: boolean; disabled: boolean; onClick: () => void }> = [
    { label: '一键生成 T1-T6', primary: true, disabled: !hasSource || !!generationProgress?.active, onClick: () => generateToStep(5) },
    { label: '交接管理', disabled: !draft.finalShots.length || !!generationProgress?.active, onClick: confirmHandoff },
  ];
  const tableIcons: Record<StoryboardTableKey, LineIconName> = {
    T1: 'scissors',
    T2: 'users',
    T3: 'globe',
    T4: 'bulb',
    T5: 'table',
    T6: 'film',
  };
  const canGenerateTable = (table: StoryboardTableKey) => {
    if (!hasSource || !!generationProgress?.active) return false;
    if (table === 'T1') return true;
    if (table === 'T2' || table === 'T3') return draft.rawShots.length > 0;
    if (table === 'T4') return draft.rawShots.length > 0 && draft.characters.length > 0 && draft.scenes.length > 0;
    if (table === 'T5') return draft.bases.length > 0;
    return draft.contents.length > 0;
  };
  const tableGenerateDisabledReason = (table: StoryboardTableKey) => {
    if (!hasSource) return '请先在剧本大纲页生成或导入剧本';
    if (generationProgress?.active) return '生成中，请等待或停止当前任务';
    if (table === 'T2' || table === 'T3') return '请先完成 T1 原始分镜表';
    if (table === 'T4') return '请先完成 T2 人物表和 T3 场景表';
    if (table === 'T5') return '请先完成 T4 分镜依据表';
    if (table === 'T6') return '请先完成 T5 分镜内容表';
    return '';
  };
  const changeTableZoom = (next: number) => setTableZoom(Math.max(0.7, Math.min(1.35, Number(next.toFixed(2)))));
  const selectActiveTable = (table: StoryboardTableKey) => {
    if (draft.activeTable === table) return;
    setDraft((current) => {
      const next = { ...current, activeTable: table };
      writeStoryboardBackup(project, next, episodeKeyFor(selectedEpisodeIndex ?? 0));
      return next;
    });
  };
  const changeStoryboardModel = (modelId: string) => {
    setTextModel(modelId);
    setStoryRunMenu(null);
    persist({ ...draft, textModel: modelId, reasoningEffort, updatedAt: new Date().toISOString() });
  };
  const changeStoryboardEffort = (effort: 'high' | 'max') => {
    setReasoningEffort(effort);
    setStoryRunMenu(null);
    persist({ ...draft, textModel, reasoningEffort: effort, updatedAt: new Date().toISOString() });
  };

  const episodeStoryboardSummary = (episodeIndex: number) => {
    const storyboard = normalizeEpisodeStoryboard(storyboardForEpisode(episodeIndex), episodeIndex);
    const segmentRows = Array.isArray(storyboard.v3Agents?.segment?.storyboard_content_table)
      ? storyboard.v3Agents?.segment?.storyboard_content_table
      : Array.isArray(storyboard.v3Agents?.segment?.segments)
        ? storyboard.v3Agents?.segment?.segments
        : [];
    const promptRows15 = Array.isArray(storyboard.v3Agents?.dynamicByDuration?.['15']?.prompt_segments)
      ? storyboard.v3Agents?.dynamicByDuration?.['15']?.prompt_segments
      : [];
    const promptRows30 = Array.isArray(storyboard.v3Agents?.dynamicByDuration?.['30']?.prompt_segments)
      ? storyboard.v3Agents?.dynamicByDuration?.['30']?.prompt_segments
      : [];
    return {
      rows: storyboardRowCount(storyboard),
      rawShots: storyboard.rawShots.length,
      finalShots: storyboard.finalShots.length,
      v3Segments: segmentRows.length,
      v3Prompts: promptRows15.length + promptRows30.length,
      step: storyboard.step || 0,
      updatedAt: storyboard.updatedAt,
    };
  };
  const openEpisodeStoryboard = (episodeIndex: number) => {
    writeLastStoryboardEpisodeIndex(episodeIndex);
    setSelectedEpisodeIndex(episodeIndex);
    const nextDraft = normalizeEpisodeStoryboard(storyboardForEpisode(episodeIndex), episodeIndex);
    setDraft(nextDraft);
    onAction(`已进入第 ${episodeIndex + 1} 集分镜表`);
  };
  const closeEpisodeStoryboard = () => {
    writeLastStoryboardEpisodeIndex(null);
    setSelectedEpisodeIndex(null);
  };

  if (selectedEpisodeIndex === null) {
    const episodeCards = projectEpisodes.map((episode, episodeIndex) => {
      const summary = episodeStoryboardSummary(episodeIndex);
      const lineCount = episode.scriptLines?.length || episode.shots.reduce((total, [, lines]) => total + lines.length, 0);
      return { episode, episodeIndex, lineCount, summary };
    });
    const totalScriptLines = episodeCards.reduce((total, item) => total + item.lineCount, 0);
    const totalV3Segments = episodeCards.reduce((total, item) => total + item.summary.v3Segments, 0);
    const totalV3Prompts = episodeCards.reduce((total, item) => total + item.summary.v3Prompts, 0);
    return (
      <section className="filmapp-panel storyboard-episode-index">
        <div className="story-episode-index-head">
          <div>
            <span>模块3 · 分集分镜</span>
            <h2>选择要制作分镜表的分集</h2>
          </div>
          <small>每一集独立保存版本3分镜内容表和分段提示词表。</small>
          <div className="story-episode-index-stats" aria-label="分集分镜统计">
            <span><strong>{episodeCards.length}</strong><em>分集</em></span>
            <span><strong>{totalScriptLines}</strong><em>剧本行</em></span>
            <span><strong>{totalV3Segments}</strong><em>V3镜头</em></span>
            <span><strong>{totalV3Prompts}</strong><em>提示词段</em></span>
          </div>
        </div>
        {projectEpisodes.length ? (
          <div className="story-episode-grid">
            {episodeCards.map(({ episode, episodeIndex, lineCount, summary }) => {
              const cardStatus = summary.v3Prompts ? 'complete' : summary.v3Segments ? 'active' : 'idle';
              const cardStatusText = summary.v3Prompts ? '提示词已生成' : summary.v3Segments ? '分镜已生成' : '待生成';
              return (
                <article className="story-episode-card" key={`${episode.title}-${episodeIndex}`}>
                  <div className="story-episode-card-head">
                    <div>
                      <span>第 {episodeIndex + 1} 集</span>
                      <h3>{episode.title || `未命名分集 ${episodeIndex + 1}`}</h3>
                    </div>
                    <em className={`story-episode-status ${cardStatus}`}>{cardStatusText}</em>
                    <p>{episode.scene || '未填写场景摘要'}</p>
                  </div>
                  <dl>
                    <div className={lineCount ? 'ready' : ''}><dt>剧本正文</dt><dd>{lineCount} 行</dd></div>
                    <div className={summary.v3Segments ? 'ready' : ''}><dt>分镜内容</dt><dd>{summary.v3Segments ? `${summary.v3Segments} 镜` : '未生成'}</dd></div>
                    <div className={summary.v3Prompts ? 'ready' : ''}><dt>分段提示词</dt><dd>{summary.v3Prompts ? `${summary.v3Prompts} 段` : '未生成'}</dd></div>
                    <div className="ready"><dt>版本</dt><dd>V3</dd></div>
                  </dl>
                  {summary.updatedAt && <small>更新时间：{new Date(summary.updatedAt).toLocaleString()}</small>}
                  <button type="button" onClick={() => openEpisodeStoryboard(episodeIndex)}>
                    {summary.v3Segments || summary.v3Prompts ? '继续制作' : '进入分镜表'}
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="story-episode-empty">
            <h3>暂无分集剧本</h3>
            <p>请先在剧本大纲页生成或导入分集剧本，再进入模块3制作分镜表。</p>
          </div>
        )}
      </section>
    );
  }

  const storyboardVersionDialog = storyboardVersionDialogOpen ? (
    <div className="story-cascade-mask" role="dialog" aria-modal="true" aria-label="保存三个分镜表版本">
      <section className="story-cascade-dialog story-version-save-dialog">
        <div className="filmapp-panel-head"><h2>保存三个表</h2><span>当前分集版本</span></div>
        <label>
          版本名称
          <input
            autoFocus
            value={storyboardVersionName}
            onChange={(event) => setStoryboardVersionName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && storyboardVersionName.trim()) confirmSaveStoryboardVersion();
            }}
          />
        </label>
        <div className="story-version-save-summary">
          <span><strong>{storyboardV3SegmentRows(storyboardDraftRef.current).length}</strong><em>分镜</em></span>
          <span><strong>{storyboardV3PromptRows(storyboardDraftRef.current).length}</strong><em>分段提示词</em></span>
          <span><strong>{storyboardV3AssetRows(storyboardDraftRef.current).length}</strong><em>资产提示词</em></span>
        </div>
        <div className="story-cascade-actions">
          <button type="button" onClick={() => setStoryboardVersionDialogOpen(false)}>取消</button>
          <button type="button" className="primary" disabled={!storyboardVersionName.trim()} onClick={confirmSaveStoryboardVersion}>保存版本</button>
        </div>
      </section>
    </div>
  ) : null;
  const storyboardVersionDeleteTarget = episodeStoryboardVersions.find((item) => item.id === storyboardVersionDeleteId)
    || storyboardVersions.find((item) => item.id === storyboardVersionDeleteId);
  const storyboardVersionDeleteDialog = storyboardVersionDeleteTarget ? (
    <div className="story-cascade-mask" role="dialog" aria-modal="true" aria-label="删除分镜表版本">
      <section className="story-cascade-dialog story-version-save-dialog">
        <div className="filmapp-panel-head"><h2>删除版本</h2><span>当前表不受影响</span></div>
        <p>确定删除「{storyboardVersionDeleteTarget.name}」吗？</p>
        <div className="story-cascade-actions">
          <button type="button" onClick={() => setStoryboardVersionDeleteId('')}>取消</button>
          <button type="button" className="danger" onClick={confirmDeleteStoryboardVersion}>删除版本</button>
        </div>
      </section>
    </div>
  ) : null;

  if (storyboardViewMode === 'v3') {
    const segmentAgentOutput = draft.v3Agents?.segment;
    const storyboardContentRows = Array.isArray(segmentAgentOutput?.storyboard_content_table)
      ? segmentAgentOutput.storyboard_content_table
      : Array.isArray(segmentAgentOutput?.segments)
        ? segmentAgentOutput.segments
        : [];
    const dynamicAgentOutput = draft.v3Agents?.dynamicByDuration?.[String(promptSegmentDuration)] || (
      draft.v3Agents?.dynamic?.segment_duration === promptSegmentDuration ? draft.v3Agents.dynamic : undefined
    );
    const segmentAgentCount = storyboardContentRows.length;
    const dynamicShotRows = Array.isArray(dynamicAgentOutput?.dynamic_shots) ? dynamicAgentOutput.dynamic_shots : [];
    const promptSegmentRows = Array.isArray(dynamicAgentOutput?.prompt_segments)
      ? dynamicAgentOutput.prompt_segments
      : promptSegmentDuration === 30 && Array.isArray(dynamicAgentOutput?.segments_30s)
        ? dynamicAgentOutput.segments_30s
        : Array.isArray(dynamicAgentOutput?.segments_15s)
          ? dynamicAgentOutput.segments_15s
          : [];
    const assetAgentOutput = draft.v3Agents?.assetByDuration?.[String(promptSegmentDuration)] || (
      draft.v3Agents?.asset?.segment_duration === promptSegmentDuration ? draft.v3Agents.asset : undefined
    );
    const assetPromptRows = Array.isArray(assetAgentOutput?.table_rows)
      ? assetAgentOutput.table_rows as StoryboardAssetPromptRow[]
      : [];
    const storyboardContentColumns: [string, string][] = [
      ['shot_number', '镜号'],
      ['source_beat_ids', '剧本事件ID'],
      ['scene_name', '场景'],
      ['duration_seconds', '时长'],
      ['visual_core', '画面核心'],
      ['visual_content', '分镜内容'],
      ['characters', '人物'],
      ['shot_size', '景别'],
      ['camera_position', '机位'],
      ['composition', '构图'],
      ['camera_movement', '运镜'],
    ];
    const v3ShotRewriteTarget = v3ShotRewriteIndex === null ? null : storyboardContentRows[v3ShotRewriteIndex];
    const v3ShotRewriteFields = v3ShotRewriteTarget
      ? storyboardContentColumns
        .map(([field, label]) => [label, readStoryboardValue(v3ShotRewriteTarget, field)] as [string, string])
        .filter(([, value]) => value)
      : [];
    return (
      <div className="storyboard-studio">
        <aside className="storyboard-side storyboard-float-left">
          <button className="story-back-episodes" type="button" onClick={closeEpisodeStoryboard}>
            返回分集列表
          </button>
          <div className="filmapp-panel-head"><h2>版本3分镜</h2><span>网页智能体</span></div>
          <small>当前：第 {selectedEpisodeNumber} 集 · {selectedEpisode?.title || '未命名分集'}</small>
          <p>版本3按分镜内容表、分段提示词表、资产提示词表依次生成。资产提示词审核后再由用户手动填入资产库。</p>
          <button
            type="button"
            disabled={!promptSegmentRows.length || !!storyboardAgentRunning}
            onClick={() => void submitStoryboardV3Assets()}
          >
            {storyboardAgentRunning === 'asset' ? '资产提示词表生成中' : '生成资产提示词表'}
          </button>
          {storyboardV3Status && <small>{storyboardV3Status}</small>}
          <div className="story-version-panel story-agent-panel">
            <b>网页智能体流程</b>
            <button className="primary" type="button" disabled={!hasSource || !!storyboardAgentRunning} onClick={runStoryboardSegmentAgent}>
              {storyboardAgentRunning === 'segment' ? '拆境分镜运行中' : '拆境分镜智能体'}
            </button>
            <button type="button" disabled={!segmentAgentCount || !!storyboardAgentRunning} onClick={runStoryboardSegmentReviewAgent}>
              {storyboardAgentRunning === 'segmentReview' ? '分镜审核中' : '审核分镜内容表'}
            </button>
            <div className="story-segment-toggle" aria-label="分段时长">
              <button type="button" disabled={!!storyboardAgentRunning} className={promptSegmentDuration === 15 ? 'active' : ''} onClick={() => setPromptSegmentDuration(15)}>15s</button>
              <button type="button" disabled={!!storyboardAgentRunning} className={promptSegmentDuration === 30 ? 'active' : ''} onClick={() => setPromptSegmentDuration(30)}>30s</button>
            </div>
            <button type="button" disabled={!segmentAgentCount || !!storyboardAgentRunning} onClick={runStoryboardDynamicAgent}>
              {storyboardAgentRunning === 'dynamic' ? `${promptSegmentDuration}s 提示词生成中` : `生成 ${promptSegmentDuration}s 分段提示词`}
            </button>
            <button type="button" disabled={!promptSegmentRows.length || !!storyboardAgentRunning} onClick={runStoryboardDynamicReviewAgent}>
              {storyboardAgentRunning === 'dynamicReview' ? '提示词审核中' : `审核 ${promptSegmentDuration}s 提示词`}
            </button>
            {(storyboardAgentRunning || storyboardAgentJob) && <button type="button" onClick={stopStoryboardAgent}>停止当前智能体</button>}
            <span>分镜内容表：{segmentAgentCount ? `${segmentAgentCount} 镜` : '未生成'}</span>
            <span>{promptSegmentDuration}s 提示词表：{promptSegmentRows.length ? `${promptSegmentRows.length} 段` : '未生成'}</span>
            <span>资产提示词表：{assetPromptRows.length ? `${assetPromptRows.length} 项` : '未生成'}</span>
            {storyboardSegmentAgentStatus && <small>{storyboardSegmentAgentStatus}</small>}
            {storyboardDynamicAgentStatus && <small>{storyboardDynamicAgentStatus}</small>}
            {storyboardAgentProgressItems.length > 0 && (
              <div className="story-agent-progress" aria-label="智能体生成进度">
                <div className="story-agent-progress-head">
                  <b>生成进度</b>
                  {storyboardAgentTimerText && (
                    <span>
                      <strong>{storyboardAgentTimerText}</strong>
                      {storyboardAgentStartText && <em>开始 {storyboardAgentStartText}</em>}
                    </span>
                  )}
                </div>
                {storyboardAgentCurrentProgress && (
                  <div className={`story-agent-progress-current ${storyboardAgentCurrentProgress.status || 'running'}`}>
                    <div>
                      <i>{storyboardAgentCurrentProgress.progress}%</i>
                      <em>{storyboardAgentCurrentProgress.at}</em>
                    </div>
                    <strong>{storyboardAgentCurrentProgress.message}</strong>
                  </div>
                )}
                {storyboardAgentHistoryProgress.length > 0 && (
                  <details className="story-agent-progress-history">
                    <summary>历史记录 {storyboardAgentHistoryProgress.length} 条</summary>
                    <ol>
                      {storyboardAgentHistoryProgress.map((item) => (
                        <li key={item.id} className={item.status || 'running'}>
                          <i>{item.progress}%</i>
                          <span title={item.message}>{item.message}</span>
                          <em>{item.at}</em>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            )}
          </div>
          <div className="story-version-panel story-episode-version-panel">
            <b>当前集分镜版本</b>
            <button type="button" disabled={!storyboardRowCount(draft)} onClick={saveStoryboardVersion}>保存当前分镜表</button>
            <label>
              选择版本
              <select
                value={selectedStoryboardVersionId}
                onChange={(event) => setSelectedStoryboardVersionId(event.target.value)}
              >
                <option value="">未选择</option>
                {episodeStoryboardVersions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {version.name} · {new Date(version.updatedAt || version.createdAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <button type="button" disabled={!selectedStoryboardVersionId} onClick={() => restoreStoryboardVersion()}>切换</button>
              <button type="button" disabled={!selectedStoryboardVersionId} onClick={() => deleteStoryboardVersion()}>删除</button>
            </div>
            <small>版本保存在当前项目的第 {selectedEpisodeNumber} 集，包含分镜内容表、分段提示词表、资产提示词表、模型和思考配置。</small>
          </div>
          <div className="story-upstream-meta">
            <b>运行配置</b>
            <span className="ready"><strong>模型</strong><em>{textModelLabel(textModel)}</em></span>
            <span className="ready"><strong>思考</strong><em>{effortLabel}</em></span>
            <span className={project.style ? 'ready' : ''}><strong>导演风格</strong><em>{project.style ? '已接入' : '待补充'}</em></span>
            <span className={hasSource ? 'ready' : ''}><strong>剧本正文</strong><em>{hasSource ? '已接入' : '待补充'}</em></span>
            <span className={project.draft?.styleTable ? 'ready' : ''}><strong>风格表</strong><em>{project.draft?.styleTable ? '已接入' : '待补充'}</em></span>
            <span className={project.draft?.assetLibrary?.length ? 'ready' : ''}><strong>资产库</strong><em>{project.draft?.assetLibrary?.length ? `${project.draft.assetLibrary.length} 项` : '可选'}</em></span>
          </div>
        </aside>

        <section className="filmapp-panel storyboard-console storyboard-pipeline-top">
          <div className="story-pipeline-head story-v3-pipeline-head">
            <div>
              <b>版本3 双智能体工作台</b>
              <span>旧版本已隐藏；当前展示分镜内容表、分段提示词表与资产提示词表。</span>
            </div>
            <div className="story-v3-runbar" aria-label="V3 智能体运行设置">
              <span>DeepSeek 运行设置</span>
              <div className="story-run-settings">
                <div className={`script-control${storyRunMenu === 'model' ? ' open' : ''}`}>
                  <button
                    type="button"
                    disabled={!!storyboardAgentRunning}
                    onClick={() => setStoryRunMenu(storyRunMenu === 'model' ? null : 'model')}
                    title="选择网页智能体调用的 DeepSeek 模型"
                  >
                    {textModelLabel(textModel)}⌄
                  </button>
                  {storyRunMenu === 'model' && (
                    <div className="script-control-menu story-run-menu">
                      {modelOptions.map((item) => (
                        <button key={item.id} className={textModel === item.id ? 'active' : ''} onClick={() => changeStoryboardModel(item.id)}>
                          {textModelLabel(item.id)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className={`script-control${storyRunMenu === 'effort' ? ' open' : ''}`}>
                  <button
                    type="button"
                    disabled={!!storyboardAgentRunning}
                    onClick={() => setStoryRunMenu(storyRunMenu === 'effort' ? null : 'effort')}
                    title="选择网页智能体思考强度"
                  >
                    {effortLabel}⌄
                  </button>
                  {storyRunMenu === 'effort' && (
                    <div className="script-control-menu story-run-menu">
                      <button className={reasoningEffort === 'high' ? 'active' : ''} onClick={() => changeStoryboardEffort('high')}>标准思考</button>
                      <button className={reasoningEffort === 'max' ? 'active' : ''} onClick={() => changeStoryboardEffort('max')}>深度思考</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="story-status-row" aria-label="版本3表格">
              <button className={storyboardV3Panel === 'storyboard' ? 'active' : ''} type="button" onClick={() => setStoryboardV3Panel('storyboard')}>
                <b>V3-A</b>
                <strong>分镜内容表</strong>
                <span>{segmentAgentCount ? `${segmentAgentCount} 镜` : '待生成'}</span>
                <em>拆境分镜智能体</em>
              </button>
              <button className={storyboardV3Panel === 'prompts' ? 'active' : ''} type="button" onClick={() => setStoryboardV3Panel('prompts')}>
                <b>V3-B</b>
                <strong>分段提示词表</strong>
                <span>{promptSegmentRows.length ? `${promptSegmentRows.length} 段` : '待生成'}</span>
                <em>{promptSegmentDuration}s</em>
              </button>
              <button className={storyboardV3Panel === 'assets' ? 'active' : ''} type="button" onClick={() => setStoryboardV3Panel('assets')}>
                <b>V3-C</b>
                <strong>资产提示词表</strong>
                <span>{assetPromptRows.length ? `${assetPromptRows.length} 项` : '待生成'}</span>
                <em>手动入库</em>
              </button>
            </div>
          </div>
        </section>

        <section className="storyboard-workbench" style={{ '--story-table-zoom': tableZoom } as CSSProperties}>
          <div className="story-workbench-toolbar">
            <div>
              <b>{storyboardV3Panel === 'storyboard' ? '分镜内容表' : storyboardV3Panel === 'prompts' ? `${promptSegmentDuration}s 分段提示词表` : '资产提示词表'}</b>
              <span>{storyboardV3Panel === 'storyboard' ? '拆境分镜智能体输出' : storyboardV3Panel === 'prompts' ? '分段智能体输出' : '本集资产提取与 MJ 提示词预览'}</span>
            </div>
            <div className="story-v3-toolbar-actions">
              {storyboardV3Panel === 'storyboard' ? (
                <>
                  <button className="primary" type="button" disabled={!hasSource || !!storyboardAgentRunning} onClick={runStoryboardSegmentAgent} title="生成分镜内容表">
                    <LineIcon name={storyboardAgentRunning === 'segment' ? 'refresh' : 'scissors'} size={16} />
                    <span>{storyboardAgentRunning === 'segment' ? '生成中' : segmentAgentCount ? '重新生成' : '生成表'}</span>
                  </button>
                  <button type="button" disabled={!segmentAgentCount || !!storyboardAgentRunning} onClick={runStoryboardSegmentReviewAgent} title="审核分镜内容表">
                    <LineIcon name="eye" size={16} />
                    <span>{storyboardAgentRunning === 'segmentReview' ? '审核中' : '审核'}</span>
                  </button>
                </>
              ) : storyboardV3Panel === 'prompts' ? (
                <>
                  <button className="primary" type="button" disabled={!segmentAgentCount || !!storyboardAgentRunning} onClick={runStoryboardDynamicAgent} title="生成分段提示词">
                    <LineIcon name={storyboardAgentRunning === 'dynamic' ? 'refresh' : 'play'} size={16} />
                    <span>{storyboardAgentRunning === 'dynamic' ? '生成中' : promptSegmentRows.length ? '重新生成' : '生成提示词'}</span>
                  </button>
                  <button type="button" disabled={!promptSegmentRows.length || !!storyboardAgentRunning} onClick={runStoryboardDynamicReviewAgent} title="审核分段提示词">
                    <LineIcon name="eye" size={16} />
                    <span>{storyboardAgentRunning === 'dynamicReview' ? '审核中' : '审核'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button className="primary" type="button" disabled={!promptSegmentRows.length || !!storyboardAgentRunning} onClick={() => void submitStoryboardV3Assets()} title="生成资产提示词表">
                    <LineIcon name={storyboardAgentRunning === 'asset' ? 'refresh' : 'spark'} size={16} />
                    <span>{storyboardAgentRunning === 'asset' ? '生成中' : assetPromptRows.length ? '重新生成' : '生成提示词表'}</span>
                  </button>
                  <button type="button" disabled={!promptSegmentRows.length || !!storyboardAgentRunning} onClick={addStoryboardAssetPromptRow} title="增加资产">
                    <Plus size={16} />
                    <span>增加资产</span>
                  </button>
                  <button type="button" disabled={!assetPromptRows.length || !!storyboardAgentRunning} onClick={commitStoryboardAssetPromptRows} title="手动填入资产库">
                    <LibraryBig size={16} />
                    <span>手动填入资产库</span>
                  </button>
                </>
              )}
              {(storyboardAgentRunning || storyboardAgentJob) && (
                <button className="danger" type="button" onClick={stopStoryboardAgent} title="停止当前智能体">
                  <LineIcon name="stop" size={16} />
                  <span>停止</span>
                </button>
              )}
            </div>
          </div>
          {storyboardV3Panel === 'storyboard' && (storyboardContentRows.length ? (
            <div className="story-v3-output-panel">
              <div className="story-v3-output-summary">
                <span><strong>{segmentAgentCount}</strong><em>镜头</em></span>
                <span><strong>{selectedEpisodeNumber}</strong><em>当前集</em></span>
                <span><strong>{draft.v3Agents?.segment?.audit_status === 'reviewed' ? '已审' : '待审'}</strong><em>审核状态</em></span>
              </div>
              <ReadonlyStoryboardTable
                rows={storyboardContentRows}
                columns={storyboardContentColumns}
                onRewriteRow={openV3ShotRewrite}
                rewriteDisabled={!!storyboardAgentRunning || v3ShotRewriteRunning}
              />
            </div>
          ) : (
            <div className="story-v3-empty-state">
              <div className="story-v3-empty-icon"><LineIcon name="table" size={28} /></div>
              <div className="story-v3-empty-copy">
                <b>等待生成分镜内容表</b>
                <p>拆境分镜智能体将读取当前集剧本、设定和导演风格，输出镜号、场景、时长、景别、机位、构图、运镜和画面内容。</p>
              </div>
              <div className="story-v3-readiness">
                <span className={hasSource ? 'ready' : ''}>剧本正文</span>
                <span className={project.style ? 'ready' : ''}>导演风格</span>
                <span className={project.draft?.styleTable ? 'ready' : ''}>风格表</span>
              </div>
              <button className="primary" type="button" disabled={!hasSource || !!storyboardAgentRunning} onClick={runStoryboardSegmentAgent}>
                <LineIcon name={storyboardAgentRunning === 'segment' ? 'refresh' : 'scissors'} size={17} />
                <span>{storyboardAgentRunning === 'segment' ? '生成中' : '生成分镜内容表'}</span>
              </button>
            </div>
          ))}
          {storyboardV3Panel === 'prompts' && (
            promptSegmentRows.length ? (
              <div className="story-agent-output story-v3-output-panel">
                <div className="story-v3-output-actions">
                  <button type="button" disabled={!!storyboardAgentRunning} onClick={runStoryboardDynamicReviewAgent}>
                    <LineIcon name="eye" size={16} />
                    <span>{storyboardAgentRunning === 'dynamicReview' ? '审核中' : '审核当前提示词'}</span>
                  </button>
                </div>
                <div className="story-agent-output-grid prompt-segment-grid">
                  {promptSegmentRows.map((segment: any, index: number) => (
                    <article key={`${segment.segment_id || index}`}>
                      <strong>{segment.segment_id || `分段 ${index + 1}`} · {segment.time_range || `${promptSegmentDuration}s`}</strong>
                      <small>{Array.isArray(segment.shot_ids) ? `包含分镜：${segment.shot_ids.join('、')}` : `${promptSegmentDuration}s 分段提示词`}</small>
                      <pre>{segment.prompt || '暂无提示词'}</pre>
                    </article>
                  ))}
                </div>
                {dynamicShotRows.length > 0 && <small>分段时间轴：{dynamicShotRows.length} 镜；分段：{promptSegmentRows.length} 段。</small>}
              </div>
            ) : (
              <div className="story-v3-empty-state story-v3-empty-state-plain story-v3-prompt-empty">
                <div className="story-v3-empty-copy">
                  <b>等待生成 {promptSegmentDuration}s 分段提示词</b>
                  <p>{segmentAgentCount ? '分段智能体会按镜头时长组合分段，并补齐风格光影与资产引用。' : '分镜内容表生成后，可继续生成分段提示词。'}</p>
                </div>
                <button className="primary" type="button" disabled={!segmentAgentCount || !!storyboardAgentRunning} onClick={runStoryboardDynamicAgent}>
                  <span>{storyboardAgentRunning === 'dynamic' ? '生成中' : `生成 ${promptSegmentDuration}s 分段提示词`}</span>
                </button>
              </div>
            )
          )}
          {storyboardV3Panel === 'assets' && (
            assetPromptRows.length ? (
              <div className="story-v3-output-panel story-asset-prompt-panel">
                <div className="story-v3-output-summary story-asset-prompt-summary">
                  <span><strong>{assetPromptRows.filter((row) => row.category === '角色').length}</strong><em>人物</em></span>
                  <span><strong>{assetPromptRows.filter((row) => row.category === '场景').length}</strong><em>场景</em></span>
                  <span><strong>{assetPromptRows.filter((row) => row.category === '道具').length}</strong><em>道具</em></span>
                  <span><strong>{assetPromptRows.filter((row) => row.library_action === 'reuse').length}</strong><em>复用已有</em></span>
                </div>
                <div className="story-v3-output-actions story-asset-prompt-actions">
                  <button type="button" disabled={!!storyboardAgentRunning} onClick={addStoryboardAssetPromptRow}>
                    <Plus size={16} />
                    <span>增加资产</span>
                  </button>
                  <button className="primary" type="button" disabled={!!storyboardAgentRunning} onClick={commitStoryboardAssetPromptRows}>
                    <LibraryBig size={16} />
                    <span>手动填入资产库</span>
                  </button>
                </div>
                <div className="story-asset-prompt-table-wrap">
                  <table className="story-asset-prompt-table">
                    <thead>
                      <tr>
                        <th>操作</th>
                        <th>类型</th>
                        <th>资产名称</th>
                        <th>出现位置</th>
                        <th>入库方式</th>
                        <th>中文提示词</th>
                        <th>English MJ-ready prompt</th>
                        <th>参数与排除项</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assetPromptRows.map((row) => (
                        <tr key={row.id}>
                          <td className="story-asset-prompt-delete">
                            <button type="button" onClick={() => deleteStoryboardAssetPromptRow(row.id)} title={`删除${row.name || '这项资产'}`}>
                              <Trash2 size={16} />
                              <span>删除</span>
                            </button>
                          </td>
                          <td>
                            <select
                              value={row.category}
                              onChange={(event) => {
                                const category = event.target.value as StoryboardAssetPromptRow['category'];
                                updateStoryboardAssetPromptRow(row.id, {
                                  category,
                                  parameters: category === '角色' ? '--ar 9:16' : category === '场景' ? '--ar 16:9 --no human' : '--ar 1:1',
                                  existing_asset_id: undefined,
                                  existing_asset_name: undefined,
                                  library_action: 'manual',
                                });
                              }}
                            >
                              <option value="角色">人物</option>
                              <option value="场景">场景</option>
                              <option value="道具">道具</option>
                            </select>
                          </td>
                          <td>
                            <input
                              value={row.name}
                              placeholder="填写规范名称"
                              onChange={(event) => updateStoryboardAssetPromptRow(row.id, {
                                name: event.target.value,
                                existing_asset_id: undefined,
                                existing_asset_name: undefined,
                                library_action: 'manual',
                              })}
                            />
                          </td>
                          <td>
                            <label>
                              <span>分镜号</span>
                              <input
                                value={row.source_shot_numbers.join('、')}
                                placeholder="如 3、8、12"
                                onChange={(event) => updateStoryboardAssetPromptRow(row.id, {
                                  source_shot_numbers: Array.from(new Set(event.target.value.split(/[、,，\s]+/).map(Number).filter((value) => Number.isInteger(value) && value > 0))).sort((a, b) => a - b),
                                })}
                              />
                            </label>
                            <label>
                              <span>分段号</span>
                              <input
                                value={row.source_segment_ids.join('、')}
                                placeholder="如 S01、S03"
                                onChange={(event) => updateStoryboardAssetPromptRow(row.id, {
                                  source_segment_ids: Array.from(new Set(event.target.value.split(/[、,，\s]+/).map((value) => value.trim()).filter(Boolean))),
                                })}
                              />
                            </label>
                            <small>{row.source_shot_numbers.length} 镜 · {row.source_segment_ids.length} 段</small>
                          </td>
                          <td>
                            <span className={`story-asset-library-action ${row.library_action}`}>
                              {row.library_action === 'reuse' ? `复用${row.existing_asset_name ? `：${row.existing_asset_name}` : '已有资产'}` : row.library_action === 'manual' ? '手动增加' : '待新建'}
                            </span>
                          </td>
                          <td>
                            <textarea
                              value={row.prompt_cn}
                              placeholder="中文理解版提示词"
                              onChange={(event) => updateStoryboardAssetPromptRow(row.id, { prompt_cn: event.target.value })}
                            />
                          </td>
                          <td>
                            <textarea
                              value={row.prompt_en}
                              placeholder="English MJ-ready prompt"
                              onChange={(event) => updateStoryboardAssetPromptRow(row.id, { prompt_en: event.target.value })}
                            />
                          </td>
                          <td>
                            {row.profile_code ? (
                              <div className="story-asset-profile" title={row.profile_vibe || row.profile_title || row.profile_code}>
                                <span>风格库</span>
                                <strong>{row.profile_title || row.profile_key || '已匹配'}</strong>
                                <code>{row.profile_code}</code>
                              </div>
                            ) : null}
                            <label>
                              <span>参数</span>
                              <input value={row.parameters} onChange={(event) => updateStoryboardAssetPromptRow(row.id, { parameters: event.target.value })} />
                            </label>
                            <label>
                              <span>排除项</span>
                              <textarea value={row.negative_prompt} onChange={(event) => updateStoryboardAssetPromptRow(row.id, { negative_prompt: event.target.value })} />
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <small>生成结果只保存在当前分集的资产提示词表中。确认增删和提示词后，点击“手动填入资产库”才会更新模块4。</small>
              </div>
            ) : (
              <div className="story-v3-empty-state story-v3-empty-state-plain story-v3-prompt-empty">
                <div className="story-v3-empty-copy">
                  <b>等待生成资产提示词表</b>
                  <p>{promptSegmentRows.length ? '智能体将以当前分段提示词表为准，记录人物、场景、道具出现的分镜号与分段号，并生成缺失资产的 MJ 提示词。' : '请先生成当前时长的分段提示词表。'}</p>
                </div>
                <button className="primary" type="button" disabled={!promptSegmentRows.length || !!storyboardAgentRunning} onClick={() => void submitStoryboardV3Assets()}>
                  <span>{storyboardAgentRunning === 'asset' ? '生成中' : '生成资产提示词表'}</span>
                </button>
              </div>
            )
          )}
        </section>
        {v3ShotRewriteTarget && v3ShotRewriteMinimized && (
          <div className="story-row-rewrite-mini" role="status" aria-label="单镜修改已缩小">
            <div>
              <b>单镜修改</b>
              <span>第 {v3ShotRewriteIndex! + 1} 镜 · {v3ShotRewriteRunning ? (storyboardAgentCurrentProgress?.message || '修改中') : '已缩小'}</span>
            </div>
            <button type="button" onClick={() => setV3ShotRewriteMinimized(false)}>展开</button>
            {v3ShotRewriteRunning && <button className="danger" type="button" onClick={() => { void stopStoryboardAgent(); }}>停止任务</button>}
          </div>
        )}
        {v3ShotRewriteTarget && !v3ShotRewriteMinimized && (
          <div className="story-cascade-mask story-row-rewrite-mask" role="dialog" aria-modal="true" aria-label="单镜修改" onClick={closeV3ShotRewrite}>
            <section className="story-cascade-dialog story-row-rewrite-dialog story-v3-shot-rewrite-dialog" onClick={(event) => event.stopPropagation()}>
              <div className="filmapp-panel-head">
                <div>
                  <h2>单镜修改</h2>
                  <span>V3 第 {v3ShotRewriteIndex! + 1} 镜 · 拆境分镜智能体</span>
                </div>
                <div className="story-row-rewrite-head-actions">
                  <button type="button" onClick={() => setV3ShotRewriteMinimized(true)}>缩小</button>
                  {v3ShotRewriteRunning && <button className="danger" type="button" onClick={() => { void stopStoryboardAgent(); }}>停止任务</button>}
                </div>
              </div>
              {v3ShotRewriteRunning && (
                <div className="story-row-rewrite-taskline">
                  <strong>{storyboardAgentCurrentProgress?.progress ?? 0}%</strong>
                  <span>{storyboardAgentCurrentProgress?.message || `单镜修改智能体正在修改第 ${v3ShotRewriteIndex! + 1} 镜`}</span>
                </div>
              )}
              <div className="story-row-rewrite-current">
                <b>当前镜头内容</b>
                <div>
                  {v3ShotRewriteFields.map(([key, value]) => (
                    <span key={key}>
                      <strong>{key}</strong>
                      <em>{value}</em>
                    </span>
                  ))}
                </div>
              </div>
              <label className="story-row-rewrite-input">
                <span>修改要求</span>
                <textarea
                  value={v3ShotRewriteText}
                  onChange={(event) => setV3ShotRewriteText(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') void submitV3ShotRewrite();
                  }}
                  placeholder="例如：保留这一镜的剧情功能，但把画面改成女主站在门边听见屋内声音，景别改中景，运镜改为缓慢推近，补充门缝冷光和现场环境声。"
                  autoFocus
                />
              </label>
              <div className="story-row-rewrite-note">
                <b>只修改这一镜</b>
                <span>智能体会读取当前集剧本、设定、风格表、资产库和前后镜头，只替换本镜字段；已有分段提示词会保留并标记为需重新生成或审核。</span>
              </div>
              <div className="story-cascade-actions">
                <button type="button" onClick={closeV3ShotRewrite} disabled={v3ShotRewriteRunning}>取消</button>
                <button type="button" className="primary" onClick={() => { void submitV3ShotRewrite(); }} disabled={v3ShotRewriteRunning || !v3ShotRewriteText.trim()}>
                  {v3ShotRewriteRunning ? '修改中...' : '让智能体修改本镜'}
                </button>
              </div>
            </section>
          </div>
        )}
        {storyboardVersionDialog}
        {storyboardVersionDeleteDialog}
      </div>
    );
  }

  return (
    <div className="storyboard-studio">
      <aside className="storyboard-side storyboard-float-left">
        <button className="story-back-episodes" type="button" onClick={closeEpisodeStoryboard}>
          返回分集列表
        </button>
        <button type="button" onClick={() => setStoryboardViewMode('v3')}>查看第三版双智能体</button>
        <button type="button" disabled={!hasSource || storyboardV3Generating} onClick={generateStoryboardV3}>
          {storyboardV3Generating ? '第三版生成中' : draft.v3 ? '重新生成第三版' : '生成第三版'}
        </button>
        {storyboardV3Status && <small>{storyboardV3Status}</small>}
        <div className="filmapp-panel-head"><h2>{storyboardTableNames[draft.activeTable]}</h2><span>负责人</span></div>
        <small>当前：第 {selectedEpisodeNumber} 集 · {selectedEpisode?.title || '未命名分集'}</small>
        <p>{storyboardExperts[draft.activeTable]}</p>
        <button onClick={() => onAction(`已打开「让${storyboardExperts[draft.activeTable]}整体修改」入口`)}>让专家改本表</button>
        <small>字段固定，内容可自由填写。修改上游表时先预览影响范围，下游默认忽略。</small>
        <div className="story-upstream-meta">
          <b>上游输入</b>
          {upstreamItems.map((item) => (
            <span className={item.value ? 'ready' : ''} key={item.label}>
              <strong>{item.label}</strong>
              <em>{item.value ? '已接入' : '待补充'}</em>
            </span>
          ))}
        </div>
        {(draft.experts || draft.handoff || draft.source) && (
          <div className="story-package-meta">
            <b>完整产物包</b>
            <span>专家记录：{draft.experts ? Object.keys(draft.experts).length : 0}</span>
            <span>资产交接：{Array.isArray((draft.handoff as any)?.assetNeeds) ? (draft.handoff as any).assetNeeds.length : 0}</span>
            <span>模块5交接：{Array.isArray((draft.handoff as any)?.module5) ? (draft.handoff as any).module5.length : 0}</span>
            <span>连续性检查：{Array.isArray((draft.handoff as any)?.continuityChecks) ? (draft.handoff as any).continuityChecks.length : 0}</span>
            <span>六表关系：{tableLogicChecks.length ? `${tableLogicChecks.length} 项 / ${tableLogicIssueCount} 异常` : '待生成'}</span>
            {handoffAssets.length > 0 && (
              <div className="story-handoff-assets">
                {handoffAssets.slice(0, 8).map((asset: any) => (
                  <article key={`${asset.type}-${asset.name}`}>
                    <strong>{asset.type} · {asset.name}</strong>
                    <small>出场集数：{asset.episodeRefs?.length ? asset.episodeRefs.join('、') : '待标注'}</small>
                    <small>镜头标志：{asset.shotMarks?.length ? asset.shotMarks.map((item: any) => item.mark).join('、') : '待标注'}</small>
                  </article>
                ))}
                {handoffAssets.length > 8 && <em>另有 {handoffAssets.length - 8} 项已写入交接包</em>}
              </div>
            )}
          </div>
        )}
        <div className="story-version-panel">
          <b>分镜表版本</b>
          <button type="button" onClick={saveStoryboardVersion}>保存当前分镜表</button>
          <label>
            选择版本
            <select
              value={selectedStoryboardVersionId}
              onChange={(event) => setSelectedStoryboardVersionId(event.target.value)}
            >
              <option value="">未选择</option>
              {episodeStoryboardVersions.map((version) => (
                <option key={version.id} value={version.id}>
                  {version.name} · {new Date(version.updatedAt || version.createdAt).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button type="button" disabled={!selectedStoryboardVersionId} onClick={() => restoreStoryboardVersion()}>切换</button>
            <button type="button" disabled={!selectedStoryboardVersionId} onClick={() => deleteStoryboardVersion()}>删除</button>
          </div>
          <small>版本会保存在当前项目的当前分集中，包含 T1-T6、V3 表、交接包、模型和思考配置。</small>
        </div>
      </aside>

      <section className="filmapp-panel storyboard-console storyboard-pipeline-top">
        <div className="story-pipeline-head">
          <div className="story-icon-row" aria-label="流水线操作">
            {actionButtons.map((item) => (
              <button
                className={item.primary ? 'primary' : ''}
                key={item.label}
                onClick={item.onClick}
                disabled={item.disabled}
                title={item.label}
                aria-label={item.label}
              >
                <LineIcon name={item.icon} size={19} />
              </button>
            ))}
          </div>
          <div className="story-icon-row table-icons" aria-label="单表生成">
            {(['T1', 'T2', 'T3', 'T4', 'T5', 'T6'] as StoryboardTableKey[]).map((table) => {
              const label = table === 'T1' ? '重拆 T1 原始分镜' : `生成 ${table} ${storyboardTableNames[table]}`;
              const enabled = canGenerateTable(table);
              return (
                <button
                  key={table}
                  onClick={() => generateTable(table)}
                  disabled={!enabled}
                  title={enabled ? label : tableGenerateDisabledReason(table)}
                  aria-label={label}
                >
                  <LineIcon name={tableIcons[table]} size={18} />
                </button>
              );
            })}
          </div>
          <div className="story-run-settings" aria-label="分镜运行设置">
            <div className={`script-control${storyRunMenu === 'model' ? ' open' : ''}`}>
              <button
                type="button"
                disabled={!!generationProgress?.active}
                onClick={() => setStoryRunMenu(storyRunMenu === 'model' ? null : 'model')}
                title="选择分镜生成模型"
              >
                {textModelLabel(textModel)}⌄
              </button>
              {storyRunMenu === 'model' && (
                <div className="script-control-menu story-run-menu">
                  {modelOptions.map((item) => (
                    <button key={item.id} className={textModel === item.id ? 'active' : ''} onClick={() => changeStoryboardModel(item.id)}>
                      {textModelLabel(item.id)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className={`script-control${storyRunMenu === 'effort' ? ' open' : ''}`}>
              <button
                type="button"
                disabled={!!generationProgress?.active}
                onClick={() => setStoryRunMenu(storyRunMenu === 'effort' ? null : 'effort')}
                title="选择分镜专家思考强度"
              >
                {effortLabel}⌄
              </button>
              {storyRunMenu === 'effort' && (
                <div className="script-control-menu story-run-menu">
                  <button className={reasoningEffort === 'high' ? 'active' : ''} onClick={() => changeStoryboardEffort('high')}>标准思考</button>
                  <button className={reasoningEffort === 'max' ? 'active' : ''} onClick={() => changeStoryboardEffort('max')}>深度思考</button>
                </div>
              )}
            </div>
          </div>
          <div className="story-global-actions" aria-label="全局生成操作">
            {globalActionButtons.map((item) => (
              <button
                className={item.primary ? 'primary' : ''}
                key={item.label}
                onClick={item.onClick}
                disabled={item.disabled}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="story-status-row" aria-label="六表状态">
            {statRows.map(([id, desc, state]) => (
              <button
                className={draft.activeTable === id ? 'active' : ''}
                key={id}
                onClick={() => selectActiveTable(id)}
                title={`${id} ${storyboardTableNames[id]}：${desc}，${state}`}
                aria-label={`${id} ${storyboardTableNames[id]}：${desc}，${state}`}
              >
                <b>{id}</b>
                <strong>{storyboardTableNames[id]}</strong>
                <span>{desc}</span>
                <em>{state}</em>
              </button>
            ))}
          </div>
        </div>
        {generationProgress && (
          <section className={`story-progress${generationProgress.active ? ' running' : ''}${generationProgress.error ? ' error' : ''}`}>
            <div className="story-progress-head">
              <div>
                <b>{generationProgress.active ? '专家团生成中' : generationProgress.restored ? '已恢复上次进度' : generationProgress.error ? '生成已兜底' : '生成完成'}</b>
                <span>{generationProgress.message}</span>
              </div>
              <em>{progressPercent}%</em>
            </div>
            <div className="story-progress-bar"><i style={{ width: `${progressPercent}%` }} /></div>
            {activeProgressPhase && (
              <div className="story-progress-detail">
                <strong>{activeProgressPhase.label}</strong>
                <p>{activeProgressPhase.detail}</p>
                <ul>
                  {activeProgressPhase.checks.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            )}
            <div className="story-progress-steps">
              {visiblePhases.map((phase, index) => (
                <span
                  key={`${phase.label}-${index}`}
                  className={index < generationProgress.phaseIndex || (!generationProgress.active && !generationProgress.error) ? 'done' : index === generationProgress.phaseIndex ? 'active' : ''}
                >
                  <b>{phase.label}</b>
                  <small>{phase.detail}</small>
                </span>
              ))}
            </div>
            {generationProgress.error && <p>{generationProgress.error}</p>}
          </section>
        )}
      </section>

      <section className="storyboard-workbench" style={{ '--story-table-zoom': tableZoom } as CSSProperties}>
        <div className="story-workbench-toolbar">
          <div>
            <b>{storyboardTableNames[draft.activeTable]}</b>
            <span>{draft.activeTable} · 中央表格工作台</span>
          </div>
          <div className="story-zoom-controls" aria-label="表格缩放">
            <button type="button" onClick={() => changeTableZoom(tableZoom - 0.1)} disabled={tableZoom <= 0.7}>-</button>
            <input
              type="range"
              min="0.7"
              max="1.35"
              step="0.05"
              value={tableZoom}
              onChange={(event) => changeTableZoom(Number(event.target.value))}
            />
            <button type="button" onClick={() => changeTableZoom(tableZoom + 0.1)} disabled={tableZoom >= 1.35}>+</button>
            <button type="button" onClick={() => changeTableZoom(1)}>{Math.round(tableZoom * 100)}%</button>
          </div>
        </div>
        <div className="story-workbench-scale">
          {draft.activeTable === 'T6' && (
            <div className="story-final-list">
              <section className="story-t6-actions">
                <div>
                  <b>T6 最终分镜表</b>
                  <span>先生成空表，再由视觉设计专家和表演设计专家填充字段。</span>
                </div>
                <div>
                  <button onClick={createEmptyFinal} disabled={!draft.contents.length || !!generationProgress?.active}>生成 T6 空表</button>
                  <button className="primary" onClick={fillFinal} disabled={!draft.contents.length || !!generationProgress?.active}>填充 T6</button>
                  <button onClick={() => addTableRow('T6', draft.finalShots.length)} disabled={!!generationProgress?.active}>新增 T6 行</button>
                  {draft.finalShots.length > 0 && (
                    <>
                      <select value={deleteFinalIndex} onChange={(event) => setDeleteFinalIndex(Number(event.target.value))} disabled={!!generationProgress?.active}>
                        {draft.finalShots.map((shot, index) => <option key={shot.shotContentId || index} value={index}>第 {index + 1} 行</option>)}
                      </select>
                      <button className="danger" onClick={() => deleteTableRow('T6', deleteFinalIndex)} disabled={!!generationProgress?.active}>删除行</button>
                    </>
                  )}
                </div>
              </section>
              <section className="story-insert-panel">
                <div>
                  <b>手动插入镜头</b>
                  <span>写一句镜头描述，智能体会补全景别、构图、光影、运镜、时长和表演。</span>
                </div>
                <textarea
                  value={insertShotText}
                  onChange={(event) => setInsertShotText(event.target.value)}
                  placeholder="例如：女主停在门口，听见屋内旧收音机忽然播放她童年的录音。"
                />
                <div className="story-insert-actions">
                  <label>
                    插入位置
                    <select value={insertAfterIndex} onChange={(event) => setInsertAfterIndex(Number(event.target.value))}>
                      <option value={-1}>最前面</option>
                      {draft.contents.map((item, index) => (
                        <option key={item.id} value={index}>镜头 {index + 1} 后</option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" onClick={addShotAndFillWithAi} disabled={!!generationProgress?.active}>添加并智能补镜头</button>
                </div>
              </section>
              {draft.finalShots.length ? draft.finalShots.map((shot, index) => {
                const source = draft.contents.find((item) => item.id === shot.shotContentId);
                return (
                  <article className="story-shot-card" key={shot.shotContentId}>
                    <header>
                      <b>镜头 {index + 1}</b>
                      <span>{source?.shotKind || '待定'} · {source?.content || 'T5 内容待填'}</span>
                    </header>
                    <div className="story-shot-grid">
                      <div><strong>景别</strong><Cell table="T6" rowIndex={index} field="shotSize" value={shot.shotSize} showRowEdit /></div>
                      <div><strong>初始帧</strong><Cell table="T6" rowIndex={index} field="initFrame" value={shot.initFrame} /></div>
                      <div><strong>关键帧</strong><Cell table="T6" rowIndex={index} field="keyFrame" value={shot.keyFrame} /></div>
                      <div><strong>结束空间</strong><Cell table="T6" rowIndex={index} field="endSpatial" value={shot.endSpatial} /></div>
                      <div><strong>光影</strong><Cell table="T6" rowIndex={index} field="lighting" value={shot.lighting} /></div>
                      <div><strong>运镜</strong><Cell table="T6" rowIndex={index} field="camera" value={shot.camera} /></div>
                      <div><strong>时长</strong><Cell table="T6" rowIndex={index} field="duration" value={shot.duration} /></div>
                      <div><strong>动作</strong><Cell table="T6" rowIndex={index} field="performance.action" value={shot.performance.action} /></div>
                      <div><strong>微表情</strong><Cell table="T6" rowIndex={index} field="performance.microExpression" value={shot.performance.microExpression} /></div>
                      <div><strong>台词</strong><Cell table="T6" rowIndex={index} field="performance.dialogue" value={shot.performance.dialogue} /></div>
                      <div><strong>语气</strong><Cell table="T6" rowIndex={index} field="performance.tone" value={shot.performance.tone} /></div>
                    </div>
                  </article>
                );
              }) : <div className="story-empty">T6 还没有镜头。先生成 T5，再创建 T6 空表或一键生成全部。</div>}
            </div>
          )}
          {draft.activeTable === 'T1' && (
            <>
              <section className="story-resplit-panel">
                <div>
                  <b>重新拆分原始分镜</b>
                  <span>从当前剧本重新生成 T1；这是唯一会重置 T2-T6 的重拆入口。普通改单元格、整行修改和单表生成都不会清空下游。</span>
                </div>
                <button onClick={resplitRawShots} disabled={!hasSource || !!generationProgress?.active}>重拆 T1 原始分镜</button>
              </section>
              <StoryboardTable rows={draft.rawShots} columns={[['index', '序号'], ['sceneRef', '剧本场景'], ['sourceType', '类型'], ['content', '原始段落'], ['character', '角色'], ['dialogue', '台词'], ['visualCore', '画面核心'], ['segmentationReason', '拆分理由'], ['rhythmHint', '节奏倾向']]} table="T1" Cell={Cell} onAddRow={addTableRow} onDeleteRow={deleteTableRow} />
            </>
          )}
          {draft.activeTable === 'T2' && <StoryboardTable rows={draft.characters} columns={[['name', '角色名'], ['appearance', '简单外形'], ['anchors', '一致性锚点'], ['note', '备注'], ['linkedAssetId', '资产ID']]} table="T2" Cell={Cell} onAddRow={addTableRow} onDeleteRow={deleteTableRow} />}
          {draft.activeTable === 'T3' && <StoryboardTable rows={draft.scenes} columns={[['name', '场景名'], ['intExt', '内外景'], ['time', '时间'], ['layout', '空间布置'], ['anchors', '一致性锚点'], ['linkedAssetId', '资产ID']]} table="T3" Cell={Cell} onAddRow={addTableRow} onDeleteRow={deleteTableRow} />}
          {draft.activeTable === 'T4' && <StoryboardTable rows={draft.bases} columns={[['task_aesthetic', '任务/美学'], ['task_main', '主任务'], ['character_core', '人物内核'], ['character_goal_emotion', '目的/情绪'], ['space_consistency', '空间一致性'], ['blocking_consistency', '站位一致性'], ['plot_node', '剧情节点'], ['core_information', '核心信息'], ['elements', '视听元素'], ['narrative_viewpoint', '叙事视点'], ['shot_interest', '镜头趣味']]} table="T4" Cell={Cell} onAddRow={addTableRow} onDeleteRow={deleteTableRow} />}
          {draft.activeTable === 'T5' && <StoryboardTable rows={draft.contents} columns={[['index', '镜头序号'], ['rawShotId', '源分镜'], ['shotKind', '镜头类型'], ['content', '镜头内容'], ['splitReason', '切分理由'], ['assetNeeds', '资产需求']]} table="T5" Cell={Cell} onAddRow={addTableRow} onDeleteRow={deleteTableRow} />}
        </div>
      </section>

      {rowRewriteDialog && rowRewriteTarget && (
        <div className="story-cascade-mask story-row-rewrite-mask" role="dialog" aria-modal="true" aria-label="整行修改" onClick={closeWholeRowEditor}>
          <section className="story-cascade-dialog story-row-rewrite-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="filmapp-panel-head">
              <h2>整行修改</h2>
              <span>{rowRewriteDialog.table} 第 {rowRewriteDialog.rowIndex + 1} 行 · {rowEditExpertLabel(rowRewriteDialog.table)}</span>
            </div>
            <div className="story-row-rewrite-current">
              <b>当前行内容</b>
              <div>
                {rowRewriteFields.map(([key, value]) => (
                  <span key={key}>
                    <strong>{key}</strong>
                    <em>{value}</em>
                  </span>
                ))}
              </div>
            </div>
            <label className="story-row-rewrite-input">
              <span>修改想法</span>
              <textarea
                value={rowRewriteText}
                onChange={(event) => setRowRewriteText(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') void submitWholeRowEdit();
                }}
                placeholder="写下你希望这一整行怎么改，例如：保留动作，但把画面核心改成角色听见门外声音后的回头反应，台词只保留画外声。"
                autoFocus
              />
            </label>
            <div className="story-row-rewrite-note">
              <b>{rowEditExpertLabel(rowRewriteDialog.table)}</b>
              <span>会基于当前表、上游剧本和已有 T1-T6 上下文补全本行字段，不重跑整表。</span>
            </div>
            <div className="story-cascade-actions">
              <button type="button" onClick={closeWholeRowEditor} disabled={rowRewriteRunning}>取消</button>
              <button type="button" className="primary" onClick={() => { void submitWholeRowEdit(); }} disabled={rowRewriteRunning || !rowRewriteText.trim()}>
                {rowRewriteRunning ? '修改中...' : '让专家修改本行'}
              </button>
            </div>
          </section>
        </div>
      )}

      {cascadePreview && (
        <div className="story-cascade-mask" role="dialog" aria-modal="true" aria-label="应用修改影响预览">
          <section className="story-cascade-dialog">
            <div className="filmapp-panel-head"><h2>影响预览</h2><span>默认忽略</span></div>
            {cascadePreview.map((item) => (
              <div className="story-cascade-row" key={item.id}>
                <div><b>{item.table}</b><span>第 {item.row} 行 · {item.field}</span></div>
                <select value={item.mode} onChange={(event) => setPreviewMode(item.id, event.target.value as CascadePreviewItem['mode'])}>
                  <option value="ignore">忽略</option>
                  <option value="manual">手动改</option>
                  <option value="ai">专家重算</option>
                </select>
              </div>
            ))}
            <div className="story-cascade-actions">
              <button onClick={() => setCascadePreview(null)}>取消</button>
              <button className="primary" onClick={confirmCascade}>确认应用</button>
            </div>
          </section>
        </div>
      )}
      {storyboardVersionDialog}
      {storyboardVersionDeleteDialog}
    </div>
  );
}

function StoryboardTable({
  rows,
  columns,
  table,
  Cell,
  onAddRow,
  onDeleteRow,
}: {
  rows: any[];
  columns: [string, string][];
  table: StoryboardTableKey;
  Cell: (props: { table: StoryboardTableKey; rowIndex: number; field: string; value: string | number | string[] | undefined; showRowEdit?: boolean }) => JSX.Element;
  onAddRow: (table: StoryboardTableKey, insertAt?: number) => void;
  onDeleteRow: (table: StoryboardTableKey, rowIndex: number) => void;
}) {
  const [insertAt, setInsertAt] = useState(0);
  const [deleteIndex, setDeleteIndex] = useState(0);
  const safeInsertAt = Math.max(0, Math.min(insertAt, rows.length));
  const safeDeleteIndex = Math.max(0, Math.min(deleteIndex, Math.max(rows.length - 1, 0)));
  useEffect(() => {
    setInsertAt((current) => Math.max(0, Math.min(current, rows.length)));
    setDeleteIndex((current) => Math.max(0, Math.min(current, Math.max(rows.length - 1, 0))));
  }, [rows.length]);
  const addAtSelectedPosition = () => onAddRow(table, safeInsertAt);
  if (!rows.length) return (
    <div className="story-empty story-empty-actions">
      <span>暂无数据。请从上方流水线按钮生成本表，或手动新增一行。</span>
      <button type="button" onClick={() => onAddRow(table, 0)}>新增一行</button>
    </div>
  );
  return (
    <div className="story-table-wrap">
      <div className="story-table-actions">
        <label>
          <span>新增位置</span>
          <select value={safeInsertAt} onChange={(event) => setInsertAt(Number(event.target.value))}>
            <option value={0}>最前面</option>
            {rows.map((row, index) => (
              <option key={row.id || row.rawShotId || row.shotContentId || index} value={index + 1}>第 {index + 1} 行后</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={addAtSelectedPosition}>新增一行</button>
        <label>
          <span>删除行</span>
          <select value={safeDeleteIndex} onChange={(event) => setDeleteIndex(Number(event.target.value))}>
            {rows.map((row, index) => (
              <option key={row.id || row.rawShotId || row.shotContentId || index} value={index}>第 {index + 1} 行</option>
            ))}
          </select>
        </label>
        <button type="button" className="danger" onClick={() => onDeleteRow(table, safeDeleteIndex)}>删除行</button>
      </div>
      <table className="story-data-table">
        <thead>
          <tr>
            {columns.map(([, label]) => <th key={label}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={row.id || row.rawShotId || row.shotContentId || rowIndex}>
              {columns.map(([field], columnIndex) => (
                <td key={field}>
                  <Cell table={table} rowIndex={rowIndex} field={field} value={row[field]} showRowEdit={columnIndex === 0} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const readStoryboardValue = (row: any, field: string) => {
  const value = field.split('.').reduce((current, key) => current?.[key], row);
  if (Array.isArray(value)) return value.join('、');
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([key, item]) => `${key}：${String(item ?? '')}`).join('；');
  }
  return value == null ? '' : String(value);
};

const readStoryboardTableValue = (row: any, field: string) => {
  return readStoryboardValue(row, field);
};

function ReadonlyStoryboardTable({
  rows,
  columns,
  onRewriteRow,
  rewriteDisabled = false,
}: {
  rows: any[];
  columns: [string, string][];
  onRewriteRow?: (rowIndex: number) => void;
  rewriteDisabled?: boolean;
}) {
  if (!rows.length) return <div className="story-empty">第三版当前表暂无数据。</div>;
  return (
    <div className="story-table-wrap">
      <table className="story-data-table">
        <thead>
          <tr>
            {onRewriteRow && <th className="story-table-action-col">操作</th>}
            {columns.map(([, label]) => <th key={label}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={row.id || row.rawShotId || row.shotContentId || rowIndex}>
              {onRewriteRow && (
                <td className="story-table-action-col">
                  <button
                    type="button"
                    className="story-shot-rewrite-button"
                    onClick={() => onRewriteRow(rowIndex)}
                    disabled={rewriteDisabled}
                    title={`单独修改第 ${rowIndex + 1} 镜`}
                  >
                    <LineIcon name="edit" size={15} />
                    <span>单镜修改</span>
                  </button>
                </td>
              )}
              {columns.map(([field]) => (
                <td key={field}>
                  <pre className="story-readonly-cell">{readStoryboardTableValue(row, field) || '—'}</pre>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssetsView({
  project,
  serverSyncReady,
  routeCanvasId,
  onCanvasRouteChange,
  onCanvasListRoute,
  onProjectPatch,
  onAction,
}: {
  project: FilmProject;
  serverSyncReady: boolean;
  routeCanvasId?: string;
  onCanvasRouteChange: (canvasId: string) => void;
  onCanvasListRoute: () => void;
  onProjectPatch: (
    draftPatch: Pick<NonNullable<FilmProject['draft']>, 'assetLibrary' | 'assetCanvas' | 'assetCanvasLists'>,
    options?: { deletedNodeIds?: string[] },
  ) => void;
  onAction: (message: string) => void;
}) {
  const initialAssets = useMemo(() => project.draft?.assetLibrary?.length ? project.draft.assetLibrary : buildAssetsFromStoryboard(project), [project.localId]);
  const initialCanvasLists = useMemo(() => project.draft?.assetCanvasLists?.length ? project.draft.assetCanvasLists : buildDefaultCanvasLists(initialAssets), [project.localId]);
  const [library, setLibrary] = useState<FilmAsset[]>(initialAssets);
  const [canvas, setCanvas] = useState<AssetCanvasState>(project.draft?.assetCanvas || buildDefaultCanvas(initialAssets));
  const [canvasLists, setCanvasLists] = useState<AssetCanvasListItem[]>(initialCanvasLists);
  const [activeCanvasListId, setActiveCanvasListId] = useState(
    routeCanvasId && initialCanvasLists.some((item) => item.id === routeCanvasId)
      ? routeCanvasId
      : initialCanvasLists[0]?.id || 'canvas-roles',
  );
  const [activeCategory, setActiveCategory] = useState<AssetCategory>('角色');
  const [mode, setMode] = useState<'list' | 'detail' | 'canvas'>(routeCanvasId ? 'canvas' : 'list');
  const [selectedId, setSelectedId] = useState(initialAssets[0]?.id || '');
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [assetWindowOpen, setAssetWindowOpen] = useState(false);
  const [newNodeOpen, setNewNodeOpen] = useState(false);
  const [derivativeOpen, setDerivativeOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [atOpen, setAtOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSourceNodeId, setEditorSourceNodeId] = useState('');
  const [imageNodeMenuId, setImageNodeMenuId] = useState('');
  const [metaEditorOpen, setMetaEditorOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [angleOpen, setAngleOpen] = useState(false);
  const [directorDeskNode, setDirectorDeskNode] = useState<AssetCanvasNode | null>(null);
  const [promptText, setPromptText] = useState('');
  const [assetPromptLanguage, setAssetPromptLanguage] = useState<AssetPromptLanguage>('zh');
  const [mjStylePresets, setMjStylePresets] = useState<MjStylePreset[]>([]);
  const [mjStyleLoading, setMjStyleLoading] = useState(false);
  const [mjStyleError, setMjStyleError] = useState('');
  const [mjStyleTarget, setMjStyleTarget] = useState<MjStyleTarget | null>(null);
  const [mjStyleGroup, setMjStyleGroup] = useState<'all' | MjStyleGroup>('all');
  const [mjStyleCategory, setMjStyleCategory] = useState('全部');
  const [mjStyleSearch, setMjStyleSearch] = useState('');
  const [mjStyleLimit, setMjStyleLimit] = useState(48);
  const [styleId, setStyleId] = useState('项目锁定风格');
  const [ratio, setRatio] = useState(project.ratio || '16:9');
  const [quality, setQuality] = useState('高清');
  const [model, setModel] = useState('grsai gpt-image2api');
  const [angle, setAngle] = useState({ x: 8, y: 30, z: 0, focal: 35, distance: 6 });
  const [gridCrop, setGridCrop] = useState({ rows: 2, columns: 2, vertical: 50, horizontal: 50 });
  const [cropDragAxis, setCropDragAxis] = useState<'vertical' | 'horizontal' | null>(null);
  const cropDragAxisRef = useRef<'vertical' | 'horizontal' | null>(null);
  const [imageEditTool, setImageEditTool] = useState<'grid' | 'free' | 'annotate'>('grid');
  const [freeCrop, setFreeCrop] = useState({ x: 18, y: 18, width: 64, height: 64 });
  const [freeCropDrag, setFreeCropDrag] = useState<null | {
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    base: { x: number; y: number; width: number; height: number };
  }>(null);
  const [annotationText, setAnnotationText] = useState('重点标注');
  const [annotationTool, setAnnotationTool] = useState<ImageAnnotationTool>('brush');
  const [annotationColor, setAnnotationColor] = useState('#ef4444');
  const [annotations, setAnnotations] = useState<ImageAnnotation[]>([]);
  const [drawingAnnotation, setDrawingAnnotation] = useState<(ImageAnnotation & { pointerId: number }) | null>(null);
  const [draggingAnnotationPin, setDraggingAnnotationPin] = useState<AnnotationPinDragState | null>(null);
  const annotationPinDragRef = useRef<AnnotationPinDragState | null>(null);
  const annotationPinDragCleanupRef = useRef<(() => void) | null>(null);
  const [generationSlot, setGenerationSlot] = useState<AssetImageSlotType | undefined>(undefined);
  const [draggingNode, setDraggingNode] = useState<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const [draggingGroup, setDraggingGroup] = useState<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const [resizingGroup, setResizingGroup] = useState<{
    id: string;
    direction: CanvasGroupResizeDirection;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    baseWidth: number;
    baseHeight: number;
  } | null>(null);
  const [canvasPan, setCanvasPan] = useState<CanvasPanState>({ x: 0, y: 0 });
  const [canvasScale, setCanvasScale] = useState(1);
  const [panningCanvas, setPanningCanvas] = useState<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectionBox, setSelectionBox] = useState<{ startX: number; startY: number; x: number; y: number; width: number; height: number } | null>(null);
  const [lastSelectionBox, setLastSelectionBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [canvasContextMenu, setCanvasContextMenu] = useState<{ x: number; y: number; worldX: number; worldY: number; mode: 'node' | 'background' | 'selection' } | null>(null);
  const [connectionMenu, setConnectionMenu] = useState<{ nodeId: string; side: 'left' | 'right'; x: number; y: number; worldX?: number; worldY?: number } | null>(null);
  const [connectionDraft, setConnectionDraft] = useState<CanvasConnectionDraft | null>(null);
  const [pendingAssetConnection, setPendingAssetConnection] = useState<{ nodeId: string; side: 'left' | 'right'; worldX?: number; worldY?: number } | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const dragFrameRef = useRef<number | null>(null);
  const dragPointRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const groupDragFrameRef = useRef<number | null>(null);
  const groupDragPointRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const groupResizeFrameRef = useRef<number | null>(null);
  const groupResizePointRef = useRef<{ id: string; x: number; y: number; width: number; height: number } | null>(null);
  const connectionDraftRef = useRef<CanvasConnectionDraft | null>(null);
  const connectionWindowCleanupRef = useRef<(() => void) | null>(null);
  const suppressPortClickRef = useRef(false);
  const onProjectPatchRef = useRef(onProjectPatch);
  const libraryRef = useRef(library);
  const canvasRef = useRef(canvas);
  const canvasListsRef = useRef(canvasLists);
  const assetCanvasSaveTimerRef = useRef<number | null>(null);
  const canvasElementRef = useRef<HTMLDivElement | null>(null);
  const panFrameRef = useRef<number | null>(null);
  const panPointRef = useRef<CanvasPanState | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const importAssetIdRef = useRef('');
  const voiceInputRef = useRef<HTMLInputElement | null>(null);
  const cropPreviewRef = useRef<HTMLDivElement | null>(null);
  const selectedAsset = library.find((asset) => asset.id === selectedId) || library[0];
  const activeCanvasList = canvasLists.find((item) => item.id === activeCanvasListId) || canvasLists[0];
  const categoryAssets = library.filter((asset) => asset.category === activeCategory && (!assetSearch.trim() || `${asset.name} ${asset.anchors} ${asset.categoryL1 || ''} ${asset.categoryL2 || ''}`.toLowerCase().includes(assetSearch.trim().toLowerCase())));
  const counts = assetCategories.reduce((acc, category) => ({ ...acc, [category]: library.filter((asset) => asset.category === category).length }), {} as Record<AssetCategory, number>);
  libraryRef.current = library;
  canvasRef.current = canvas;
  canvasListsRef.current = canvasLists;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelectedNodeIds([]);
      setSelectionBox(null);
      setLastSelectionBox(null);
      setCanvasContextMenu(null);
      setConnectionMenu(null);
      connectionWindowCleanupRef.current?.();
      connectionWindowCleanupRef.current = null;
      connectionDraftRef.current = null;
      setConnectionDraft(null);
      setSelectedEdgeId('');
      setDerivativeOpen(false);
      setNewNodeOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      connectionWindowCleanupRef.current?.();
      connectionWindowCleanupRef.current = null;
    };
  }, []);
  const persist = (
    nextLibrary = library,
    nextCanvas = canvas,
    nextCanvasLists = canvasLists,
    options?: { deletedNodeIds?: string[] },
  ) => {
    libraryRef.current = nextLibrary;
    canvasRef.current = nextCanvas;
    canvasListsRef.current = nextCanvasLists;
    onProjectPatch({ assetLibrary: nextLibrary, assetCanvas: nextCanvas, assetCanvasLists: nextCanvasLists }, options);
  };
  const schedulePersist = (nextLibrary: FilmAsset[], nextCanvas: AssetCanvasState, nextCanvasLists: AssetCanvasListItem[]) => {
    libraryRef.current = nextLibrary;
    canvasRef.current = nextCanvas;
    canvasListsRef.current = nextCanvasLists;
    if (assetCanvasSaveTimerRef.current != null) window.clearTimeout(assetCanvasSaveTimerRef.current);
    assetCanvasSaveTimerRef.current = window.setTimeout(() => {
      assetCanvasSaveTimerRef.current = null;
      onProjectPatchRef.current({ assetLibrary: libraryRef.current, assetCanvas: canvasRef.current, assetCanvasLists: canvasListsRef.current });
    }, 350);
  };
  useEffect(() => {
    onProjectPatchRef.current = onProjectPatch;
  }, [onProjectPatch]);
  useEffect(() => () => {
    if (assetCanvasSaveTimerRef.current != null) window.clearTimeout(assetCanvasSaveTimerRef.current);
  }, []);
  const defaultNodeParams = (type: CanvasNodeKind): CanvasNodeParams => {
    if (type === '文本') return {
      text: '',
      fontSize: 16,
      textColor: '#111827',
      backgroundColor: '#ffffff',
      textAlign: 'left',
    };
    if (type === '图片') return {
      model: 'grsai gpt-image2api',
      ratio: project.ratio || '16:9',
      quality: '高清',
      styleId: '项目锁定风格',
      backgroundColor: '#ffffff',
      fit: '完整显示',
      mjParameters: '',
      mjNegative: '',
    };
    if (type === '视频') return {
      model: 'Seedance2',
      ratio: project.ratio || '16:9',
      styleId: '项目锁定风格',
      mode: '全能参考',
      duration: '15s',
      quality: '1080p',
      presetPrompt: '电影感镜头',
      cameraMove: '推近',
      referenceSource: '资产库参考',
    };
    if (type === '音频') return {
      model: 'Audio API 预留',
      audioType: '角色对白',
      voiceSource: '从角色音色选择',
      emotion: '自然',
      soundStyle: '项目声音风格',
      durationSec: 8,
      speed: 1,
      volume: 80,
      loop: false,
      presetPrompt: '自然对白',
      referenceSource: '本地音频/资产库音频',
      text: '输入对白、旁白或声音描述',
    };
    if (type === '3D导演台') return { focal: 35, height: '低机位', light: '主光', lightIntensity: 70, cameraMove: '推近', x: 8, y: 30, z: 0, distance: 6 };
    if (type === '图片宫格组装' || type === '输出型宫格卡') return { rows: 3, columns: 3, gap: 8, padding: 12, backgroundColor: '#000000', fit: '填满', vertical: 50, horizontal: 50 };
    return {};
  };
  const updateCanvasNode = (nodeId: string, updater: (node: AssetCanvasNode) => AssetCanvasNode, message?: string) => {
    const current = canvasRef.current;
    let changed = false;
    const nextNodes = current.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const nextNode = updater(node);
      if (nextNode !== node) changed = true;
      return nextNode;
    });
    if (changed) {
      const nextCanvas = { ...current, nodes: nextNodes };
      canvasRef.current = nextCanvas;
      setCanvas(nextCanvas);
      schedulePersist(libraryRef.current, nextCanvas, canvasListsRef.current);
    }
    if (message) onAction(message);
  };
  const updateCanvasNodeParams = (nodeId: string, patch: CanvasNodeParams) => {
    updateCanvasNode(nodeId, (node) => ({ ...node, params: { ...defaultNodeParams(node.type), ...(node.params || {}), ...patch } }));
  };
  const uploadCanvasImageNode = (nodeId: string, file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      updateCanvasNode(nodeId, (node) => ({
        ...node,
        title: node.title.startsWith('图片 ') ? file.name.replace(/\.[^.]+$/, '') || node.title : node.title,
        runStatus: 'done',
        runMessage: `已载入 ${file.name}`,
        result: {
          ...(node.result || {}),
          url: reader.result,
          fileName: file.name,
          source: '本地上传',
          usedWhiteBackground: false,
        },
      }));
      onAction(`已上传「${file.name}」到图片节点并保存`);
    };
    reader.onerror = () => onAction(`「${file.name}」读取失败`);
    reader.readAsDataURL(file);
  };
  const resetCanvasImageNode = (nodeId: string) => {
    updateCanvasNode(nodeId, (node) => ({
      ...node,
      runStatus: 'idle',
      runMessage: '已恢复白色背景',
      result: {
        ...(node.result || {}),
        url: BLANK_CANVAS_IMAGE_URL,
        fileName: undefined,
        source: '空白图片',
        usedWhiteBackground: true,
      },
    }));
    onAction('图片节点已恢复为白色背景');
  };
  const updateDirectorDeskProject = (nodeId: string, directorDeskProject: DirectorProject) => {
    updateCanvasNode(nodeId, (node) => {
      const previousJson = node.directorDeskProject ? JSON.stringify(node.directorDeskProject) : '';
      const nextJson = JSON.stringify(directorDeskProject);
      if (previousJson === nextJson) return node;
      return { ...node, directorDeskProject };
    });
  };
  const sendDirectorDeskCapturesToCanvas = (captures: DirectorDeskCanvasCapture[]) => {
    const sourceNode = directorDeskNode
      ? canvas.nodes.find((node) => node.id === directorDeskNode.id)
      : undefined;
    const validCaptures = captures.filter((capture) => capture.dataUrl.trim());
    if (!sourceNode || !validCaptures.length) {
      onAction(sourceNode ? '没有可发送的机位截图' : '3D导演台节点已不存在');
      return;
    }

    const nextNodes = [...canvas.nodes];
    const nextEdges = [...canvas.edges];
    const selectedCaptureNodeIds: string[] = [];
    const existingCaptureNodeCount = nextNodes.filter((node) => node.result?.sourceNodeId === sourceNode.id).length;
    let createdCount = 0;
    let updatedCount = 0;

    validCaptures.forEach((capture, index) => {
      const captureIdentity = capture.captureId
        ? `${capture.cameraId || 'camera'}:${capture.captureId}`
        : `image:${hashText(capture.dataUrl)}`;
      const captureKey = `${sourceNode.id}:${captureIdentity}`;
      const title = capture.fileName.replace(/\.[a-z0-9]+$/i, '').trim() || `机位截图 ${index + 1}`;
      const result = {
        url: capture.dataUrl,
        title,
        source: '3D导演台',
        directorDeskCaptureKey: captureKey,
        captureId: capture.captureId,
        cameraId: capture.cameraId,
        cameraName: capture.cameraName,
        sourceNodeId: sourceNode.id,
        sentAt: new Date().toISOString(),
      };
      const existingIndex = nextNodes.findIndex((node) => node.result?.directorDeskCaptureKey === captureKey);
      let targetNodeId: string;

      if (existingIndex >= 0) {
        const existingNode = nextNodes[existingIndex];
        targetNodeId = existingNode.id;
        nextNodes[existingIndex] = {
          ...existingNode,
          title,
          prompt: `${capture.cameraName || '当前机位'}截图，来自3D导演台。`,
          result,
          runStatus: 'done',
          runMessage: '已从3D导演台更新',
        };
        updatedCount += 1;
      } else {
        targetNodeId = `node-director-capture-${hashText(captureKey)}`;
        const placementIndex = existingCaptureNodeCount + createdCount;
        const column = placementIndex % 3;
        const row = Math.floor(placementIndex / 3);
        nextNodes.push({
          id: targetNodeId,
          type: '图片',
          title,
          x: sourceNode.x + 270 + column * 300,
          y: sourceNode.y + row * 250,
          groupId: sourceNode.groupId,
          prompt: `${capture.cameraName || '当前机位'}截图，来自3D导演台。`,
          result,
          runStatus: 'done',
          runMessage: '已从3D导演台发送到画布',
        });
        createdCount += 1;
      }

      selectedCaptureNodeIds.push(targetNodeId);
      if (!nextEdges.some((edge) => edge.from === sourceNode.id && edge.to === targetNodeId)) {
        nextEdges.push({
          id: `edge-director-capture-${hashText(`${sourceNode.id}:${targetNodeId}`)}`,
          from: sourceNode.id,
          to: targetNodeId,
        });
      }
    });

    const targetList = canvasLists.find((item) => (item.nodeIds || []).includes(sourceNode.id)) || activeCanvasList;
    const nextCanvasLists = targetList
      ? canvasLists.map((item) => item.id === targetList.id ? {
        ...item,
        nodeIds: Array.from(new Set([...(item.nodeIds || []), ...selectedCaptureNodeIds])),
        updatedAt: new Date().toISOString(),
      } : item)
      : canvasLists;
    let nextCanvas = { ...canvas, nodes: nextNodes, edges: nextEdges };
    if (sourceNode.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [sourceNode.groupId]);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setSelectedNodeIds(selectedCaptureNodeIds);
    setSelectedId(selectedCaptureNodeIds[0] || sourceNode.id);
    persist(library, nextCanvas, nextCanvasLists);
    onAction(`3D导演台已发送 ${validCaptures.length} 张截图到画布：新增 ${createdCount} 张，更新 ${updatedCount} 张`);
  };
  const swapGridCells = (node: AssetCanvasNode, fromIndex: number, toIndex: number) => {
    const params = { ...defaultNodeParams(node.type), ...(node.params || {}) };
    const total = Math.max(1, Number(params.rows || 3) * Number(params.columns || 3));
    const order = params.gridOrder?.length === total ? [...params.gridOrder] : Array.from({ length: total }, (_, index) => index);
    [order[fromIndex], order[toIndex]] = [order[toIndex], order[fromIndex]];
    updateCanvasNodeParams(node.id, { gridOrder: order });
    onAction('宫格位置已交换并保存');
  };
  const updateCropFromPointer = (event: ReactPointerEvent<HTMLElement>, axis: 'vertical' | 'horizontal') => {
    const rect = cropPreviewRef.current?.getBoundingClientRect();
    if (!rect) return;
    const percent = axis === 'vertical'
      ? ((event.clientX - rect.left) / rect.width) * 100
      : ((event.clientY - rect.top) / rect.height) * 100;
    setGridCrop((value) => ({ ...value, [axis]: Math.min(90, Math.max(10, Math.round(percent))) }));
  };
  const startFreeCropDrag = (event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setFreeCropDrag({ mode, startX: event.clientX, startY: event.clientY, base: freeCrop });
  };
  const updateFreeCropFromPointer = (event: ReactPointerEvent<HTMLElement>) => {
    if (!freeCropDrag) return;
    const rect = cropPreviewRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = ((event.clientX - freeCropDrag.startX) / rect.width) * 100;
    const dy = ((event.clientY - freeCropDrag.startY) / rect.height) * 100;
    if (freeCropDrag.mode === 'move') {
      setFreeCrop((value) => ({
        ...value,
        x: Math.min(100 - value.width, Math.max(0, Math.round(freeCropDrag.base.x + dx))),
        y: Math.min(100 - value.height, Math.max(0, Math.round(freeCropDrag.base.y + dy))),
      }));
      return;
    }
    setFreeCrop((value) => ({
      ...value,
      width: Math.min(100 - value.x, Math.max(12, Math.round(freeCropDrag.base.width + dx))),
      height: Math.min(100 - value.y, Math.max(12, Math.round(freeCropDrag.base.height + dy))),
    }));
  };
  const getAnnotationPointFromClient = (clientX: number, clientY: number): ImageAnnotationPoint | null => {
    const rect = cropPreviewRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.min(100, Math.max(0, Number((((clientX - rect.left) / rect.width) * 100).toFixed(2)))),
      y: Math.min(100, Math.max(0, Number((((clientY - rect.top) / rect.height) * 100).toFixed(2)))),
    };
  };
  const getAnnotationPoint = (event: ReactPointerEvent<HTMLElement>): ImageAnnotationPoint | null => getAnnotationPointFromClient(event.clientX, event.clientY);
  const getNextAnnotationNumber = (items: ImageAnnotation[]) => {
    const usedNumbers = new Set(items
      .filter((item) => item.tool === 'pin' && typeof item.number === 'number')
      .map((item) => item.number as number));
    let nextNumber = 1;
    while (usedNumbers.has(nextNumber)) nextNumber += 1;
    return nextNumber;
  };
  const startAnnotationPinDrag = (event: ReactPointerEvent<HTMLButtonElement>, item: ImageAnnotation) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const point = getAnnotationPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const dragState = {
      id: item.id,
      pointerId: event.pointerId,
      offsetX: point.x - item.x,
      offsetY: point.y - item.y,
    };
    annotationPinDragCleanupRef.current?.();
    annotationPinDragRef.current = dragState;
    setDraggingAnnotationPin(dragState);
    const cleanup = () => {
      window.removeEventListener('pointermove', movePin);
      window.removeEventListener('pointerup', finishPin);
      window.removeEventListener('pointercancel', finishPin);
      annotationPinDragRef.current = null;
      annotationPinDragCleanupRef.current = null;
      setDraggingAnnotationPin(null);
    };
    const movePin = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== dragState.pointerId) return;
      const nextPoint = getAnnotationPointFromClient(moveEvent.clientX, moveEvent.clientY);
      if (!nextPoint) return;
      setAnnotations((items) => items.map((annotation) => annotation.id === dragState.id ? {
        ...annotation,
        x: Math.min(100, Math.max(0, Number((nextPoint.x - dragState.offsetX).toFixed(2)))),
        y: Math.min(100, Math.max(0, Number((nextPoint.y - dragState.offsetY).toFixed(2)))),
      } : annotation));
    };
    const finishPin = (finishEvent: PointerEvent) => {
      if (finishEvent.pointerId !== dragState.pointerId) return;
      cleanup();
    };
    annotationPinDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', movePin);
    window.addEventListener('pointerup', finishPin);
    window.addEventListener('pointercancel', finishPin);
  };
  const startAnnotationDrawing = (event: ReactPointerEvent<HTMLElement>) => {
    if (imageEditTool !== 'annotate') return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea, select')) return;
    const point = getAnnotationPoint(event);
    if (!point) return;
    if (annotationTool === 'pin') {
      setAnnotations((items) => {
        const number = getNextAnnotationNumber(items);
        return [...items, {
          id: `annotation-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          tool: 'pin',
          color: annotationColor,
          number,
          ...point,
          text: annotationText.trim() || `标注 ${number}`,
        }];
      });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrawingAnnotation({
      id: `annotation-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      tool: annotationTool,
      color: annotationColor,
      x: point.x,
      y: point.y,
      endX: point.x,
      endY: point.y,
      points: annotationTool === 'brush' ? [point] : undefined,
      pointerId: event.pointerId,
    });
  };
  const updateAnnotationDrawing = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drawingAnnotation || drawingAnnotation.pointerId !== event.pointerId) return;
    const point = getAnnotationPoint(event);
    if (!point) return;
    setDrawingAnnotation((current) => {
      if (!current) return null;
      if (current.tool !== 'brush') return { ...current, endX: point.x, endY: point.y };
      const points = current.points || [];
      const previous = points[points.length - 1];
      if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.35) return current;
      return { ...current, endX: point.x, endY: point.y, points: [...points, point] };
    });
  };
  const finishAnnotationDrawing = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drawingAnnotation || drawingAnnotation.pointerId !== event.pointerId) return;
    const point = getAnnotationPoint(event);
    const completed: ImageAnnotation = drawingAnnotation.tool === 'brush'
      ? {
        ...drawingAnnotation,
        points: point ? [...(drawingAnnotation.points || []), point] : drawingAnnotation.points,
      }
      : {
        ...drawingAnnotation,
        endX: point?.x ?? drawingAnnotation.endX,
        endY: point?.y ?? drawingAnnotation.endY,
      };
    const distance = Math.hypot((completed.endX ?? completed.x) - completed.x, (completed.endY ?? completed.y) - completed.y);
    if ((completed.tool === 'brush' && (completed.points?.length || 0) > 1) || (completed.tool !== 'brush' && distance > 0.8)) {
      const { pointerId: _pointerId, ...annotation } = completed as ImageAnnotation & { pointerId?: number };
      setAnnotations((items) => [...items, annotation]);
    }
    setDrawingAnnotation(null);
  };
  const renderAnnotationShape = (item: ImageAnnotation, preview = false) => {
    if (item.tool === 'pin') return null;
    const endX = item.endX ?? item.x;
    const endY = item.endY ?? item.y;
    const commonProps = {
      stroke: item.color,
      strokeWidth: preview ? 3 : 2.6,
      vectorEffect: 'non-scaling-stroke' as const,
      fill: 'none',
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
      opacity: preview ? 0.75 : 1,
    };
    if (item.tool === 'brush') {
      return <polyline key={item.id} points={(item.points || []).map((point) => `${point.x},${point.y}`).join(' ')} {...commonProps} />;
    }
    if (item.tool === 'line') {
      return <line key={item.id} x1={item.x} y1={item.y} x2={endX} y2={endY} {...commonProps} />;
    }
    if (item.tool === 'arrow') {
      const markerId = `annotation-arrow-${item.id}`;
      return <g key={item.id} opacity={commonProps.opacity}>
        <defs>
          <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
            <path d="M 0 0 L 8 4 L 0 8 z" fill={item.color} />
          </marker>
        </defs>
        <line x1={item.x} y1={item.y} x2={endX} y2={endY} {...commonProps} opacity={1} markerEnd={`url(#${markerId})`} />
      </g>;
    }
    if (item.tool === 'ellipse') {
      return <ellipse
        key={item.id}
        cx={(item.x + endX) / 2}
        cy={(item.y + endY) / 2}
        rx={Math.abs(endX - item.x) / 2}
        ry={Math.abs(endY - item.y) / 2}
        {...commonProps}
      />;
    }
    return <rect
      key={item.id}
      x={Math.min(item.x, endX)}
      y={Math.min(item.y, endY)}
      width={Math.abs(endX - item.x)}
      height={Math.abs(endY - item.y)}
      {...commonProps}
    />;
  };
  const finishImageEditPrompt = (targetAsset: FilmAsset) => {
    if (imageEditTool === 'free') {
      return `自由裁剪输出：${targetAsset.name}，裁剪框 x=${freeCrop.x}%，y=${freeCrop.y}%，宽=${freeCrop.width}%，高=${freeCrop.height}%。`;
    }
    if (imageEditTool === 'annotate') {
      const marks = annotations.length
        ? annotations.map((item, index) => {
          if (item.tool === 'pin') return `${item.number ?? index + 1}. 文字标注“${item.text}”（${item.color}，x=${item.x}%，y=${item.y}%）`;
          if (item.tool === 'brush') return `${index + 1}. 画笔（${item.color}，${item.points?.length || 0} 个路径点）`;
          const toolName = ({ line: '直线', arrow: '箭头', ellipse: '圆圈', rectangle: '方框' } as const)[item.tool];
          return `${index + 1}. ${toolName}（${item.color}，从 x=${item.x}%、y=${item.y}% 到 x=${item.endX}%、y=${item.endY}%）`;
        }).join('；')
        : '无标注';
      return `图片标注输出：${targetAsset.name}，标注内容：${marks}。`;
    }
    return `宫格裁剪输出：${gridCrop.rows} 行 ${gridCrop.columns} 列，纵向线 ${gridCrop.vertical}%，横向线 ${gridCrop.horizontal}%，支持单格输出、全部输出、打包下载。`;
  };
  const getRenderableAssetImageUrl = (targetAsset: FilmAsset) => {
    const image = targetAsset.images.find((item) => item.isPrimary) || targetAsset.images[0];
    const url = image?.url?.trim();
    return url && !url.startsWith('asset://') ? url : '';
  };
  const buildImageEditResultUrl = (targetAsset: FilmAsset) => {
    const escapeXml = (value: string) => value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
    const sourceUrl = getRenderableAssetImageUrl(targetAsset);
    const viewBox = imageEditTool === 'free'
      ? `${freeCrop.x} ${freeCrop.y} ${freeCrop.width} ${freeCrop.height}`
      : '0 0 100 100';
    const sourceMarkup = sourceUrl
      ? `<image href="${escapeXml(sourceUrl)}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice"/>`
      : '';
    const gridMarkup = imageEditTool === 'grid'
      ? `<line x1="${gridCrop.vertical}" y1="0" x2="${gridCrop.vertical}" y2="100" stroke="#6b5cff" stroke-width="0.7"/><line x1="0" y1="${gridCrop.horizontal}" x2="100" y2="${gridCrop.horizontal}" stroke="#6b5cff" stroke-width="0.7"/>`
      : '';
    const annotationMarkup = imageEditTool === 'annotate'
      ? annotations.map((item, index) => {
        const color = escapeXml(item.color);
        const endX = item.endX ?? item.x;
        const endY = item.endY ?? item.y;
        if (item.tool === 'pin') {
          const number = item.number ?? index + 1;
          return `<g><circle cx="${item.x}" cy="${item.y}" r="2.5" fill="${color}"/><text x="${item.x}" y="${item.y + 0.9}" text-anchor="middle" font-family="Arial,sans-serif" font-size="2.5" font-weight="700" fill="#ffffff">${number}</text><text x="${item.x + 3.4}" y="${item.y + 0.9}" font-family="Arial,sans-serif" font-size="3" font-weight="700" fill="${color}">${escapeXml(item.text || `标注 ${number}`)}</text></g>`;
        }
        if (item.tool === 'brush') {
          const points = (item.points || []).map((point) => `${point.x},${point.y}`).join(' ');
          return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="0.8" stroke-linecap="round" stroke-linejoin="round"/>`;
        }
        if (item.tool === 'line') {
          return `<line x1="${item.x}" y1="${item.y}" x2="${endX}" y2="${endY}" stroke="${color}" stroke-width="0.8" stroke-linecap="round"/>`;
        }
        if (item.tool === 'arrow') {
          const markerId = `edit-arrow-${index}`;
          return `<defs><marker id="${markerId}" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L5,2.5 L0,5 Z" fill="${color}"/></marker></defs><line x1="${item.x}" y1="${item.y}" x2="${endX}" y2="${endY}" stroke="${color}" stroke-width="0.8" stroke-linecap="round" marker-end="url(#${markerId})"/>`;
        }
        if (item.tool === 'ellipse') {
          return `<ellipse cx="${(item.x + endX) / 2}" cy="${(item.y + endY) / 2}" rx="${Math.abs(endX - item.x) / 2}" ry="${Math.abs(endY - item.y) / 2}" fill="none" stroke="${color}" stroke-width="0.8"/>`;
        }
        return `<rect x="${Math.min(item.x, endX)}" y="${Math.min(item.y, endY)}" width="${Math.abs(endX - item.x)}" height="${Math.abs(endY - item.y)}" fill="none" stroke="${color}" stroke-width="0.8"/>`;
      }).join('')
      : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="${viewBox}" preserveAspectRatio="none"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/>${sourceMarkup}${gridMarkup}${annotationMarkup}</svg>`;
    return {
      url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
      usedWhiteBackground: !sourceUrl,
      sourceUrl,
    };
  };
  const createImageEditResultNode = (targetAsset: FilmAsset, sourceImageNode?: AssetCanvasNode) => {
    const resultImage = buildImageEditResultUrl(targetAsset);
    const editLabel = ({ grid: '宫格裁剪', free: '自由裁剪', annotate: '图片标注' } as const)[imageEditTool];
    const sourceNode = sourceImageNode || [...canvas.nodes].reverse().find((node) => node.assetId === targetAsset.id);
    const targetList = sourceImageNode ? activeCanvasList : findCanvasListForAsset(targetAsset);
    if (!targetList) {
      onAction('当前没有可保存图片编辑结果的画布');
      return;
    }
    const node: AssetCanvasNode = {
      id: `node-image-edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: '图片',
      title: `${targetAsset.name} · ${editLabel}结果`,
      x: sourceNode ? sourceNode.x + 420 : 160 - canvasPan.x + canvas.nodes.length * 28,
      y: sourceNode?.y ?? 180 - canvasPan.y + canvas.nodes.length * 18,
      groupId: sourceNode?.groupId,
      prompt: finishImageEditPrompt(targetAsset),
      params: { ...defaultNodeParams('图片'), mode: '图片编辑结果', backgroundColor: '#ffffff' },
      runStatus: 'done',
      result: {
        url: resultImage.url,
        sourceAssetId: targetAsset.id,
        sourceImageUrl: resultImage.sourceUrl || undefined,
        usedWhiteBackground: resultImage.usedWhiteBackground,
        editTool: imageEditTool,
      },
    };
    const edge = sourceNode
      ? { id: `edge-image-edit-${Date.now()}`, from: sourceNode.id, to: node.id }
      : null;
    let nextCanvas = {
      ...canvas,
      nodes: [...canvas.nodes, node],
      edges: edge ? [...canvas.edges, edge] : canvas.edges,
    };
    if (node.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [node.groupId]);
    const nextCanvasLists = canvasLists.map((item) => item.id === targetList.id ? {
      ...item,
      assetIds: sourceImageNode || item.assetIds.includes(targetAsset.id) ? item.assetIds : [...item.assetIds, targetAsset.id],
      nodeIds: [...new Set([...(item.nodeIds || []), node.id])],
      updatedAt: new Date().toISOString(),
    } : item);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setActiveCanvasListId(targetList.id);
    setSelectedId(node.id);
    setSelectedNodeIds([node.id]);
    setMode('canvas');
    onCanvasRouteChange(targetList.id);
    setEditorOpen(false);
    setEditorSourceNodeId('');
    persist(library, nextCanvas, nextCanvasLists);
    onAction(`已生成新的「${node.title}」图片节点${resultImage.usedWhiteBackground ? '，原图为空，已使用白色背景' : ''}`);
  };
  useEffect(() => {
    const nextAssets = project.draft?.assetLibrary?.length ? project.draft.assetLibrary : buildAssetsFromStoryboard(project);
    const nextCanvas = project.draft?.assetCanvas || buildDefaultCanvas(nextAssets);
    const nextCanvasLists = project.draft?.assetCanvasLists?.length ? project.draft.assetCanvasLists : buildDefaultCanvasLists(nextAssets);
    setLibrary(nextAssets);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setActiveCanvasListId((current) => {
      if (routeCanvasId && nextCanvasLists.some((item) => item.id === routeCanvasId)) return routeCanvasId;
      if (nextCanvasLists.some((item) => item.id === current)) return current;
      return nextCanvasLists[0]?.id || 'canvas-roles';
    });
    setSelectedId(nextAssets[0]?.id || '');
    setPromptText(nextAssets[0]?.promptDraft || '');
    if (serverSyncReady && (!project.draft?.assetLibrary?.length || !project.draft?.assetCanvasLists?.length)) {
      onProjectPatch({ assetLibrary: nextAssets, assetCanvas: nextCanvas, assetCanvasLists: nextCanvasLists });
    }
  }, [
    project.localId,
    project.draft?.assetLibrary,
    project.draft?.assetCanvas,
    project.draft?.assetCanvasLists,
    serverSyncReady,
    routeCanvasId,
  ]);
  useEffect(() => {
    if (!routeCanvasId) {
      setMode((current) => current === 'canvas' ? 'list' : current);
      return;
    }
    const target = canvasLists.find((item) => item.id === routeCanvasId);
    if (!target) {
      if (serverSyncReady) {
        onCanvasListRoute();
        onAction('未找到该画布，已返回画布列表');
      }
      return;
    }
    setActiveCanvasListId(target.id);
    setMode('canvas');
    const firstAsset = library.find((asset) => target.assetIds.includes(asset.id));
    if (firstAsset) {
      setSelectedId(firstAsset.id);
      setActiveCategory(firstAsset.category);
    }
  }, [routeCanvasId, canvasLists, library, serverSyncReady]);
  useEffect(() => {
    if (selectedAsset) {
      setAssetPromptLanguage('zh');
      setPromptText(composeAssetPrompt(selectedAsset, 'zh') || selectedAsset.promptSet?.propPrompt || '');
    }
  }, [selectedId]);
  useEffect(() => {
    if (!mjStyleTarget || mjStylePresets.length || mjStyleLoading || mjStyleError) return;
    setMjStyleLoading(true);
    setMjStyleError('');
    loadMjStylePresets()
      .then(setMjStylePresets)
      .catch((error) => setMjStyleError(error?.message || 'MJ 风格库加载失败'))
      .finally(() => setMjStyleLoading(false));
  }, [mjStyleTarget, mjStylePresets.length, mjStyleLoading, mjStyleError]);
  useEffect(() => () => annotationPinDragCleanupRef.current?.(), []);
  useEffect(() => {
    if (mode !== 'canvas') return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.scrollTo({ top: 0, left: 0 });
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mode]);
  useEffect(() => {
    if (mode !== 'canvas') return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setSelectedNodeIds([]);
      connectionWindowCleanupRef.current?.();
      connectionWindowCleanupRef.current = null;
      connectionDraftRef.current = null;
      setConnectionDraft(null);
      setSelectedEdgeId('');
    }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);
  const updateAsset = (id: string, updater: (asset: FilmAsset) => FilmAsset, message?: string) => {
    setLibrary((current) => {
      const next = current.map((asset) => asset.id === id ? updater(asset) : asset);
      persist(next, canvas);
      return next;
    });
    if (message) onAction(message);
  };
  const updateAssetMjPrompt = (assetId: string, patch: Partial<NonNullable<FilmAsset['mjPrompt']>>) => {
    updateAsset(assetId, (asset) => ({
      ...asset,
      mjPrompt: {
        chinese: asset.mjPrompt?.chinese || assetPromptEditorValue(asset, 'zh'),
        english: asset.mjPrompt?.english || '',
        parameters: asset.mjPrompt?.parameters || defaultAssetPromptParameters(asset.category),
        includeParameters: asset.mjPrompt?.includeParameters || false,
        includeNegative: asset.mjPrompt?.includeNegative || false,
        ...asset.mjPrompt,
        ...patch,
      },
    }));
  };
  const updateSelectedAssetMjPrompt = (patch: Partial<NonNullable<FilmAsset['mjPrompt']>>) => {
    if (!selectedAsset || !['角色', '场景', '素材'].includes(selectedAsset.category)) return;
    updateAssetMjPrompt(selectedAsset.id, patch);
  };
  const openMjStyleLibrary = (target: MjStyleTarget, preferredGroup: 'all' | MjStyleGroup = 'all') => {
    setMjStyleTarget(target);
    setMjStyleGroup(preferredGroup);
    setMjStyleCategory('全部');
    setMjStyleSearch('');
    setMjStyleLimit(48);
    setMjStyleError('');
  };
  const applyMjStylePreset = (preset: MjStylePreset) => {
    if (!mjStyleTarget) return;
    if (mjStyleTarget.kind === 'asset') {
      updateAssetMjPrompt(mjStyleTarget.assetId, {
        parameters: preset.parameters,
        negative: preset.negative,
        includeParameters: true,
        includeNegative: true,
        profileKey: preset.key,
        profileTitle: preset.title,
        profileCode: preset.profileCode,
        profileVibe: preset.vibe,
      });
    } else {
      updateCanvasNodeParams(mjStyleTarget.nodeId, {
        styleId: preset.title,
        mjParameters: preset.parameters,
        mjNegative: preset.negative,
        mjProfileKey: preset.key,
        mjProfileTitle: preset.title,
        mjProfileCode: preset.profileCode,
        mjProfileVibe: preset.vibe,
      });
    }
    setMjStyleTarget(null);
    onAction(`已应用 MJ 风格「${preset.title}」并写入 profile、参数和禁止项`);
  };
  const renderMjStyleLibrary = () => {
    if (!mjStyleTarget) return null;
    const groupPresets = mjStyleGroup === 'all' ? mjStylePresets : mjStylePresets.filter((preset) => preset.group === mjStyleGroup);
    const categories = ['全部', ...Array.from(new Set(groupPresets.map((preset) => preset.category)))];
    const keyword = mjStyleSearch.trim().toLowerCase();
    const filteredPresets = groupPresets.filter((preset) => (
      (mjStyleCategory === '全部' || preset.category === mjStyleCategory)
      && (!keyword || `${preset.title} ${preset.category} ${preset.vibe} ${preset.profileCode}`.toLowerCase().includes(keyword))
    ));
    const visiblePresets = filteredPresets.slice(0, mjStyleLimit);
    const selectedProfileKey = mjStyleTarget.kind === 'asset'
      ? library.find((asset) => asset.id === mjStyleTarget.assetId)?.mjPrompt?.profileKey
      : canvas.nodes.find((node) => node.id === mjStyleTarget.nodeId)?.params?.mjProfileKey;
    return <div className="mj-style-library-mask" role="dialog" aria-modal="true" aria-label="MJ风格库" onClick={() => setMjStyleTarget(null)}>
      <section className="mj-style-library" onClick={(event) => event.stopPropagation()}>
        <header className="mj-style-library-head">
          <div><LibraryBig size={20} /><h2>MJ 风格库</h2><span>{mjStylePresets.length || 493} 个风格</span></div>
          <label><Search size={16} /><input value={mjStyleSearch} onChange={(event) => { setMjStyleSearch(event.target.value); setMjStyleLimit(48); }} placeholder="搜索风格、分类或 profile" /></label>
          <button className="mj-style-close" onClick={() => setMjStyleTarget(null)} title="关闭" aria-label="关闭MJ风格库"><X size={19} /></button>
        </header>
        <div className="mj-style-group-tabs" role="tablist" aria-label="MJ风格类型">
          {([['all', '全部'], ['char', '人物'], ['scene', '场景'], ['juwu', '巨物']] as const).map(([value, label]) => <button key={value} className={mjStyleGroup === value ? 'active' : ''} onClick={() => { setMjStyleGroup(value); setMjStyleCategory('全部'); setMjStyleLimit(48); }}>{label}</button>)}
        </div>
        <div className="mj-style-library-body">
          <aside>{categories.map((category) => <button key={category} className={mjStyleCategory === category ? 'active' : ''} onClick={() => { setMjStyleCategory(category); setMjStyleLimit(48); }}>{category}<span>{category === '全部' ? groupPresets.length : groupPresets.filter((preset) => preset.category === category).length}</span></button>)}</aside>
          <div className="mj-style-results">
            {mjStyleLoading && <div className="mj-style-empty">正在载入 MJ 风格库...</div>}
            {mjStyleError && <div className="mj-style-empty error">{mjStyleError}</div>}
            {!mjStyleLoading && !mjStyleError && !filteredPresets.length && <div className="mj-style-empty">没有匹配的风格</div>}
            {visiblePresets.map((preset) => <article className={`mj-style-card ${selectedProfileKey === preset.key ? 'selected' : ''}`} key={preset.key}>
              <div className="mj-style-preview"><img src={preset.image} alt={preset.title} loading="lazy" /><span>{mjStyleGroupLabel(preset.group)}</span></div>
              <div className="mj-style-card-body">
                <div><b>{preset.title}</b><em>{preset.type}</em></div>
                <code>--profile {preset.profileCode}</code>
                <p>{preset.vibe}</p>
                <small>{preset.parameters}</small>
                <button onClick={() => applyMjStylePreset(preset)}>{selectedProfileKey === preset.key ? <><Check size={15} />已选择</> : '选择风格'}</button>
              </div>
            </article>)}
            {visiblePresets.length < filteredPresets.length && <button className="mj-style-load-more" onClick={() => setMjStyleLimit((value) => value + 48)}>
              加载更多（已显示 {visiblePresets.length} / {filteredPresets.length}）
            </button>}
          </div>
        </div>
      </section>
    </div>;
  };
  const openAsset = (asset: FilmAsset) => {
    setSelectedId(asset.id);
    setActiveCategory(asset.category);
    setMode('detail');
    onAction(`已打开「${asset.name}」${asset.cardType}`);
  };
  const findCanvasListForAsset = (asset: FilmAsset, lists = canvasLists) => {
    if (asset.category === '角色') return lists.find((item) => item.kind === '角色画布') || lists[0];
    if (asset.category === '场景' || asset.category === '道具') return lists.find((item) => item.kind === '分集场景道具画布') || lists[0];
    return lists.find((item) => item.kind === '自由画布') || lists[0];
  };
  const saveCanvasLists = (nextCanvasLists: AssetCanvasListItem[], message?: string) => {
    setCanvasLists(nextCanvasLists);
    persist(library, canvas, nextCanvasLists);
    if (message) onAction(message);
  };
  const createCanvasList = (kind: AssetCanvasListKind) => {
    const index = canvasLists.filter((item) => item.kind === kind).length + 1;
    const id = `canvas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const assetIds = kind === '角色画布'
      ? library.filter((asset) => asset.category === '角色').map((asset) => asset.id)
      : kind === '分集场景道具画布'
        ? library.filter((asset) => asset.category === '场景' || asset.category === '道具').map((asset) => asset.id)
        : [];
    const nextItem: AssetCanvasListItem = {
      id,
      title: kind === '分集场景道具画布' ? `第${index}集 · 场景道具画布` : index > 1 ? `${kind} ${index}` : kind,
      kind,
      category: kind === '角色画布' ? '角色' : undefined,
      episode: kind === '分集场景道具画布' ? `第${index}集` : undefined,
      assetIds,
      nodeIds: [],
      updatedAt: new Date().toISOString(),
    };
    saveCanvasLists([...canvasLists, nextItem], `已新增「${nextItem.title}」`);
  };
  const deleteCanvasList = (id: string) => {
    if (canvasLists.length <= 1) {
      onAction('至少保留一个画布列表');
      return;
    }
    const target = canvasLists.find((item) => item.id === id);
    const nextCanvasLists = canvasLists.filter((item) => item.id !== id);
    setActiveCanvasListId((current) => current === id ? nextCanvasLists[0]?.id || '' : current);
    saveCanvasLists(nextCanvasLists, `已删除「${target?.title || '画布'}」`);
  };
  const openCanvasList = (item: AssetCanvasListItem) => {
    setActiveCanvasListId(item.id);
    setMode('canvas');
    const firstAsset = library.find((asset) => item.assetIds.includes(asset.id));
    if (firstAsset) {
      setSelectedId(firstAsset.id);
      setActiveCategory(firstAsset.category);
    }
    onCanvasRouteChange(item.id);
    onAction(`已进入「${item.title}」`);
  };
  const openAssetCanvas = (asset: FilmAsset, canvasListId?: string) => {
    const targetList = canvasLists.find((item) => item.id === canvasListId) || findCanvasListForAsset(asset);
    if (targetList) setActiveCanvasListId(targetList.id);
    setSelectedId(asset.id);
    setActiveCategory(asset.category);
    setMode('canvas');
    if (targetList) onCanvasRouteChange(targetList.id);
    const nextCanvasLists = targetList && !targetList.assetIds.includes(asset.id)
      ? canvasLists.map((item) => item.id === targetList.id ? { ...item, assetIds: [...item.assetIds, asset.id], updatedAt: new Date().toISOString() } : item)
      : canvasLists;
    if (nextCanvasLists !== canvasLists) setCanvasLists(nextCanvasLists);
    setCanvas((current) => {
      const existingNode = current.nodes.find((node) => node.assetId === asset.id);
      const nextCanvas = {
        ...current,
        nodes: existingNode ? current.nodes.map((node) => (
          node.id === existingNode.id ? { ...node, x: 330, y: 180 } : node
        )) : [...current.nodes, {
          id: `node-${asset.id}`,
          type: asset.category,
          title: asset.name,
          assetId: asset.id,
          x: 330,
          y: 180,
          groupId: asset.groupId,
          prompt: asset.promptDraft,
        }],
      };
      persist(library, nextCanvas, nextCanvasLists);
      return nextCanvas;
    });
    onAction(`已进入「${targetList?.title || '画布'}」并定位「${asset.name}」`);
  };
  const openAssetFromList = (asset: FilmAsset) => {
    openAsset(asset);
  };
  const simulateImage = (asset: FilmAsset, slotType?: AssetImageSlotType, source: FilmAssetImage['source'] = 'AI生成') => {
    const nextImage: FilmAssetImage = {
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: `asset://${asset.category}/${asset.name}/${Date.now()}`,
      source,
      isPrimary: asset.images.length === 0 || slotType === '拼接角色图',
      slotType: slotType || (asset.category === '场景' ? '场景资产图' : asset.category === '道具' ? '道具资产图' : '衍生图'),
      name: slotType || `${asset.name}参考图`,
    };
    const imageNode: AssetCanvasNode = {
      id: `node-${nextImage.id}`,
      type: '图片',
      title: nextImage.name || `${asset.name}图片`,
      assetId: asset.id,
      x: 180 + canvas.nodes.length * 18,
      y: 320 + canvas.nodes.length * 12,
      prompt: promptText,
    };
    const nextCanvas = {
      ...canvas,
      nodes: [...canvas.nodes, imageNode],
      edges: [...canvas.edges, { id: `edge-${Date.now()}`, from: `node-${asset.id}`, to: imageNode.id }],
    };
    const nextLibrary = library.map((item) => item.id === asset.id ? {
      ...item,
      status: '已生成' as const,
      promptDraft: promptText || item.promptDraft,
      images: [...item.images.map((image) => ({ ...image, isPrimary: nextImage.isPrimary ? false : image.isPrimary })), nextImage],
    } : item);
    setLibrary(nextLibrary);
    setCanvas(nextCanvas);
    persist(nextLibrary, nextCanvas);
    onAction(`已生成「${asset.name}」${nextImage.slotType}，并回写资产库与画布节点`);
  };
  const batchGenerate = () => {
    const targets = library.filter((asset) => (selectedAssetIds.length ? selectedAssetIds.includes(asset.id) : asset.category === activeCategory && asset.status === '待补充'));
    const nextLibrary: FilmAsset[] = library.map((asset) => {
      const slotType: AssetImageSlotType = asset.category === '角色' ? '拼接角色图' : asset.category === '场景' ? '场景资产图' : asset.category === '道具' ? '道具资产图' : '衍生图';
      return targets.some((target) => target.id === asset.id)
        ? {
        ...asset,
        status: '已生成' as const,
        images: asset.images.length ? asset.images : [{
          id: `img-${asset.id}`,
          url: `asset://${asset.category}/${asset.name}/batch`,
          source: 'AI生成' as const,
          isPrimary: true,
          slotType,
          name: `${asset.name}主图`,
        }],
      }
        : asset;
    });
    setLibrary(nextLibrary);
    setSelectedAssetIds([]);
    persist(nextLibrary, canvas);
    onAction(`已批量生成 ${targets.length} 个待补充资产`);
  };
  const deleteAssets = (assetIds: string[], message: string) => {
    const assetIdSet = new Set(assetIds);
    const deletedNodeIds = canvas.nodes.filter((node) => node.assetId && assetIdSet.has(node.assetId)).map((node) => node.id);
    const deletedNodeIdSet = new Set(deletedNodeIds);
    const nextLibrary = library.filter((asset) => !assetIdSet.has(asset.id));
    const nextCanvas = {
      ...canvas,
      nodes: canvas.nodes.filter((node) => !deletedNodeIdSet.has(node.id)),
      edges: canvas.edges.filter((edge) => !deletedNodeIdSet.has(edge.from) && !deletedNodeIdSet.has(edge.to)),
    };
    const nextCanvasLists = canvasLists.map((item) => ({
      ...item,
      assetIds: item.assetIds.filter((id) => !assetIdSet.has(id)),
      nodeIds: (item.nodeIds || []).filter((id) => !deletedNodeIdSet.has(id)),
      updatedAt: new Date().toISOString(),
    }));
    setLibrary(nextLibrary);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setSelectedAssetIds([]);
    setSelectedId((current) => assetIdSet.has(current) ? nextLibrary[0]?.id || '' : current);
    persist(nextLibrary, nextCanvas, nextCanvasLists, { deletedNodeIds });
    onAction(message);
  };
  const deleteSingleAsset = (asset: FilmAsset) => {
    if (!window.confirm(`确定删除「${asset.name}」及其画布节点吗？`)) return;
    deleteAssets([asset.id], `已删除「${asset.name}」，并同步清理画布节点`);
  };
  const deleteSelectedAssets = () => {
    if (!selectedAssetIds.length) {
      onAction('请先多选资产');
      return;
    }
    deleteAssets(selectedAssetIds, '已批量删除所选资产，并同步清理画布节点');
  };
  const exportSelectedAssets = () => {
    const targets = library.filter((asset) => selectedAssetIds.includes(asset.id));
    onAction(`已导出 ${targets.length || library.length} 个资产清单`);
  };
  const createCanvasNode = (type: CanvasNodeKind, asset?: FilmAsset, prompt?: string, position?: { x: number; y: number }) => {
    const targetList = asset ? findCanvasListForAsset(asset) : activeCanvasList;
    const typeIndex = canvas.nodes.filter((item) => item.type === type && !item.assetId).length + 1;
    const defaultTitle = type === '文本' ? `文本 ${typeIndex}` : type === '图片' ? `图片 ${typeIndex}` : type;
    const node: AssetCanvasNode = {
      id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      title: asset?.name || defaultTitle,
      assetId: asset?.id,
      x: position?.x ?? 120 - canvasPan.x + canvas.nodes.length * 28,
      y: position?.y ?? 120 - canvasPan.y + canvas.nodes.length * 18,
      groupId: asset?.groupId,
      prompt: prompt ?? (type === '文本' ? '输入文本内容' : type === '图片' ? '' : undefined),
      params: defaultNodeParams(type),
      runStatus: 'idle',
      result: type === '图片' && !asset ? {
        url: BLANK_CANVAS_IMAGE_URL,
        source: '空白图片',
        usedWhiteBackground: true,
      } : undefined,
    };
    const nextCanvasLists = targetList
      ? canvasLists.map((item) => item.id === targetList.id ? {
        ...item,
        assetIds: asset && !item.assetIds.includes(asset.id) ? [...item.assetIds, asset.id] : item.assetIds,
        nodeIds: asset ? item.nodeIds || [] : [...new Set([...(item.nodeIds || []), node.id])],
        updatedAt: new Date().toISOString(),
      } : item)
      : canvasLists;
    if (targetList) setActiveCanvasListId(targetList.id);
    if (nextCanvasLists !== canvasLists) setCanvasLists(nextCanvasLists);
    const nextCanvas = { ...canvas, nodes: [...canvas.nodes, node] };
    setCanvas(nextCanvas);
    persist(library, nextCanvas, nextCanvasLists);
    setSelectedId(asset?.id || node.id);
    setSelectedNodeIds([node.id]);
    setMode('canvas');
    if (targetList) onCanvasRouteChange(targetList.id);
    setNewNodeOpen(false);
    onAction(`已创建「${node.title}」${type}节点，自动保存`);
  };
  const createCanvasAssetCard = (
    category: Exclude<AssetCategory, '素材'>,
    options?: {
      position?: { x: number; y: number };
      sourceNode?: AssetCanvasNode;
      side?: 'left' | 'right';
      worldX?: number;
      worldY?: number;
    },
  ) => {
    const index = library.filter((asset) => asset.category === category && asset.name.startsWith('未命名')).length + 1;
    const now = new Date().toISOString();
    const stylePrefix = stylePrefixForAsset(project.draft?.styleTable);
    const role = '配角' as const;
    const name = category === '角色' ? `未命名角色${index}` : category === '场景' ? `未命名场景${index}` : `未命名道具${index}`;
    const anchors = category === '角色'
      ? '补充角色身份、脸型、发型、服装、体态、表演气质和一致性锚点'
      : category === '场景'
        ? '补充地点、时间、空间结构、光源方向、材质和可复用空间锚点'
        : '补充道具外形、材质、尺寸感、磨损痕迹和剧情功能线索';
    const promptDraft = category === '角色' || category === '场景'
      ? ''
      : `${stylePrefix}。${propAssetPrompt(name)}`;
    const asset: FilmAsset = {
      id: `asset-manual-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.localId,
      category,
      cardType: category === '角色' ? '角色卡' : category === '场景' ? '场景卡' : '道具卡',
      name,
      categoryL1: category === '角色' ? '人物' : category === '场景' ? '空间' : '关键道具',
      categoryL2: category === '角色' ? role : category === '场景' ? '待定' : '待定',
      episodeRefs: ['第1集'],
      status: '待补充',
      images: [],
      anchors,
      promptDraft,
      promptSet: category === '角色'
        ? {
          faceCloseupPrompt: promptDraft,
          hairstylePrompt: `${stylePrefix}。${characterHairPrompt(name, anchors)}`,
          costumePrompt: `${stylePrefix}。${characterCostumePrompt(name, anchors, role)}`,
          generatedBy: '用户',
          updatedAt: now,
        }
        : category === '场景'
          ? { scenePrompt: promptDraft, generatedBy: '用户', updatedAt: now }
          : { propPrompt: promptDraft, generatedBy: '用户', updatedAt: now },
      mjPrompt: category === '角色' || category === '场景' ? {
        chinese: '',
        english: '',
        parameters: defaultAssetPromptParameters(category),
        includeParameters: false,
        includeNegative: false,
      } : undefined,
      characterRoleType: category === '角色' ? role : undefined,
      expert: category === '角色' ? '人物形象专家' : category === '场景' ? '场景布置专家' : '道具专家',
    };
    const targetList = activeCanvasList || findCanvasListForAsset(asset);
    const side = options?.side;
    const sourceNode = options?.sourceNode;
    const dropX = options?.worldX ?? options?.position?.x;
    const dropY = options?.worldY ?? options?.position?.y;
    const node: AssetCanvasNode = {
      id: `node-${asset.id}`,
      type: category,
      title: asset.name,
      assetId: asset.id,
      x: dropX != null ? (side === 'left' ? dropX - 352 : dropX) : sourceNode ? sourceNode.x + (side === 'left' ? -430 : 430) : 120 - canvasPan.x + canvas.nodes.length * 28,
      y: dropY ?? sourceNode?.y ?? 120 - canvasPan.y + canvas.nodes.length * 18,
      groupId: sourceNode?.groupId,
      prompt: asset.promptDraft,
    };
    const edge = sourceNode && side
      ? side === 'left'
        ? { id: `edge-${Date.now()}`, from: node.id, to: sourceNode.id }
        : { id: `edge-${Date.now()}`, from: sourceNode.id, to: node.id }
      : null;
    const nextLibrary = [...library, asset];
    let nextCanvas = { ...canvas, nodes: [...canvas.nodes, node], edges: edge ? [...canvas.edges, edge] : canvas.edges };
    if (node.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [node.groupId]);
    const nextCanvasLists = canvasLists.map((item) => item.id === targetList.id ? {
      ...item,
      assetIds: item.assetIds.includes(asset.id) ? item.assetIds : [...item.assetIds, asset.id],
      updatedAt: now,
    } : item);
    setLibrary(nextLibrary);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setActiveCanvasListId(targetList.id);
    setSelectedId(asset.id);
    setSelectedNodeIds([node.id]);
    setActiveCategory(category);
    setMode('canvas');
    onCanvasRouteChange(targetList.id);
    setNewNodeOpen(false);
    setConnectionMenu(null);
    setCanvasContextMenu(null);
    persist(nextLibrary, nextCanvas, nextCanvasLists);
    onAction(`已新建「${asset.name}」${asset.cardType}并放入画布`);
  };
  const placeOrFocusAssetOnCanvas = (asset: FilmAsset) => {
    const existingNode = canvas.nodes.find((node) => node.assetId === asset.id);
    if (existingNode) {
      setSelectedId(asset.id);
      setSelectedNodeIds([existingNode.id]);
      setCanvasPan({ x: Math.max(-existingNode.x + 360, -1200), y: Math.max(-existingNode.y + 180, -900) });
      onAction(`已定位到「${asset.name}」已有画布节点`);
      return;
    }
    createCanvasNode(asset.category, asset, asset.promptDraft);
  };
  const moveCanvasNode = (id: string, x: number, y: number, shouldPersist = false) => {
    setCanvas((current) => {
      const siblings = current.nodes.filter((node) => node.id !== id);
      const snap = (value: number, axis: 'x' | 'y') => {
        const target = siblings.find((node) => Math.abs(node[axis] - value) <= 8);
        return target ? target[axis] : value;
      };
      const nextCanvas = {
        ...current,
        nodes: current.nodes.map((node) => node.id === id ? {
          ...node,
          x: Math.max(32, Math.round(snap(x, 'x'))),
          y: Math.max(78, Math.round(snap(y, 'y'))),
        } : node),
      };
      if (shouldPersist) persist(library, nextCanvas);
      return nextCanvas;
    });
  };
  const startNodeDrag = (event: ReactPointerEvent<HTMLElement>, node: AssetCanvasNode) => {
    if (event.button === 2) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, textarea')) return;
    setCanvasContextMenu(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    setSelectedId(node.assetId || node.id);
    setSelectedNodeIds((current) => event.shiftKey ? Array.from(new Set([...current, node.id])) : [node.id]);
    setDraggingNode({ id: node.id, offsetX: (event.clientX - rect.left) / canvasScale, offsetY: (event.clientY - rect.top) / canvasScale });
  };
  const dragCanvasNode = (event: ReactPointerEvent<HTMLElement>) => {
    if (!draggingNode) return;
    const canvasRect = event.currentTarget.getBoundingClientRect();
    dragPointRef.current = {
      id: draggingNode.id,
      x: (event.clientX - canvasRect.left - canvasPan.x) / canvasScale - draggingNode.offsetX,
      y: (event.clientY - canvasRect.top - canvasPan.y) / canvasScale - draggingNode.offsetY,
    };
    if (dragFrameRef.current != null) return;
    dragFrameRef.current = window.requestAnimationFrame(() => {
      dragFrameRef.current = null;
      const point = dragPointRef.current;
      if (point) moveCanvasNode(point.id, point.x, point.y);
    });
  };
  const stopNodeDrag = () => {
    if (!draggingNode) return;
    if (dragFrameRef.current != null) {
      window.cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
    const point = dragPointRef.current;
    dragPointRef.current = null;
    setCanvas((current) => {
      let nextCanvas = point ? {
        ...current,
        nodes: current.nodes.map((node) => node.id === point.id ? {
          ...node,
          x: Math.max(32, Math.round(point.x)),
          y: Math.max(78, Math.round(point.y)),
        } : node),
      } : current;
      if (point) {
        const movedNode = nextCanvas.nodes.find((node) => node.id === point.id);
        if (movedNode) {
          const nodeSize = canvasNodeSize(movedNode);
          const nodeLeft = movedNode.x;
          const nodeTop = movedNode.y;
          const nodeRight = movedNode.x + nodeSize.width;
          const nodeBottom = movedNode.y + nodeSize.height;
          const centerX = movedNode.x + nodeSize.width / 2;
          const centerY = movedNode.y + nodeSize.height / 2;
          const intersectingGroups = [...nextCanvas.groups].reverse().filter((group) => {
            const groupX = group.x ?? 88;
            const groupY = group.y ?? 70;
            const groupRight = groupX + (group.width ?? 820);
            const groupBottom = groupY + (group.height ?? 330);
            return nodeRight > groupX && nodeLeft < groupRight && nodeBottom > groupY && nodeTop < groupBottom;
          });
          const targetGroup = intersectingGroups.find((group) => {
            const groupX = group.x ?? 88;
            const groupY = group.y ?? 70;
            return centerX >= groupX
              && centerX <= groupX + (group.width ?? 820)
              && centerY >= groupY
              && centerY <= groupY + (group.height ?? 330);
          }) || intersectingGroups.find((group) => group.id === movedNode.groupId) || intersectingGroups[0];
          const targetGroupId = targetGroup?.id;
          nextCanvas = {
            ...nextCanvas,
            nodes: nextCanvas.nodes.map((node) => node.id === movedNode.id ? { ...node, groupId: targetGroupId } : node),
          };
          if (targetGroupId) {
            nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [targetGroupId]);
          }
        }
      }
      persist(library, nextCanvas);
      return nextCanvas;
    });
    setDraggingNode(null);
    onAction('画布节点位置与分组范围已保存');
  };
  const moveCanvasGroup = (id: string, x: number, y: number, shouldPersist = false) => {
    setCanvas((current) => {
      const currentGroup = current.groups.find((group) => group.id === id);
      const nextX = Math.max(20, Math.round(x));
      const nextY = Math.max(40, Math.round(y));
      const deltaX = currentGroup ? nextX - (currentGroup.x ?? 88) : 0;
      const deltaY = currentGroup ? nextY - (currentGroup.y ?? 70) : 0;
      const nextCanvas = {
        ...current,
        groups: current.groups.map((group) => group.id === id ? {
          ...group,
          x: nextX,
          y: nextY,
        } : group),
        nodes: deltaX || deltaY
          ? current.nodes.map((node) => node.groupId === id ? { ...node, x: node.x + deltaX, y: node.y + deltaY } : node)
          : current.nodes,
      };
      if (shouldPersist) persist(library, nextCanvas);
      return nextCanvas;
    });
  };
  const startGroupDrag = (event: ReactPointerEvent<HTMLElement>, group: AssetCanvasGroup) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, textarea')) return;
    event.stopPropagation();
    setCanvasContextMenu(null);
    setConnectionMenu(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    setDraggingGroup({ id: group.id, offsetX: (event.clientX - rect.left) / canvasScale, offsetY: (event.clientY - rect.top) / canvasScale });
  };
  const dragCanvasGroup = (event: ReactPointerEvent<HTMLElement>) => {
    if (!draggingGroup) return;
    const canvasRect = event.currentTarget.getBoundingClientRect();
    groupDragPointRef.current = {
      id: draggingGroup.id,
      x: (event.clientX - canvasRect.left - canvasPan.x) / canvasScale - draggingGroup.offsetX,
      y: (event.clientY - canvasRect.top - canvasPan.y) / canvasScale - draggingGroup.offsetY,
    };
    if (groupDragFrameRef.current != null) return;
    groupDragFrameRef.current = window.requestAnimationFrame(() => {
      groupDragFrameRef.current = null;
      const point = groupDragPointRef.current;
      if (point) moveCanvasGroup(point.id, point.x, point.y);
    });
  };
  const stopGroupDrag = () => {
    if (!draggingGroup) return;
    if (groupDragFrameRef.current != null) {
      window.cancelAnimationFrame(groupDragFrameRef.current);
      groupDragFrameRef.current = null;
    }
    const point = groupDragPointRef.current;
    groupDragPointRef.current = null;
    if (point) moveCanvasGroup(point.id, point.x, point.y, true);
    else persist(library, canvas);
    setDraggingGroup(null);
    onAction('分组位置已保存');
  };
  const applyCanvasGroupResize = (id: string, x: number, y: number, width: number, height: number, shouldPersist = false) => {
    setCanvas((current) => {
      const nextCanvas = {
        ...current,
        groups: current.groups.map((group) => group.id === id ? {
          ...group,
          x: Math.max(20, Math.round(x)),
          y: Math.max(40, Math.round(y)),
          width: Math.max(220, Math.round(width)),
          height: Math.max(140, Math.round(height)),
        } : group),
      };
      if (shouldPersist) persist(library, nextCanvas);
      return nextCanvas;
    });
  };
  const startGroupResize = (event: ReactPointerEvent<HTMLElement>, group: AssetCanvasGroup, direction: CanvasGroupResizeDirection) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setCanvasContextMenu(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizingGroup({
      id: group.id,
      direction,
      startX: event.clientX,
      startY: event.clientY,
      baseX: group.x ?? 88,
      baseY: group.y ?? 70,
      baseWidth: group.width ?? 820,
      baseHeight: group.height ?? 330,
    });
  };
  const getResizedCanvasGroup = (event: ReactPointerEvent<HTMLElement>) => {
    if (!resizingGroup) return null;
    const deltaX = (event.clientX - resizingGroup.startX) / canvasScale;
    const deltaY = (event.clientY - resizingGroup.startY) / canvasScale;
    let nextX = resizingGroup.baseX;
    let nextY = resizingGroup.baseY;
    let nextWidth = resizingGroup.baseWidth;
    let nextHeight = resizingGroup.baseHeight;
    const minWidth = 220;
    const minHeight = 140;
    if (resizingGroup.direction.includes('e')) nextWidth = resizingGroup.baseWidth + deltaX;
    if (resizingGroup.direction.includes('s')) nextHeight = resizingGroup.baseHeight + deltaY;
    if (resizingGroup.direction.includes('w')) {
      nextX = resizingGroup.baseX + deltaX;
      nextWidth = resizingGroup.baseWidth - deltaX;
      if (nextWidth < minWidth) {
        nextX = resizingGroup.baseX + resizingGroup.baseWidth - minWidth;
        nextWidth = minWidth;
      }
    }
    if (resizingGroup.direction.includes('n')) {
      nextY = resizingGroup.baseY + deltaY;
      nextHeight = resizingGroup.baseHeight - deltaY;
      if (nextHeight < minHeight) {
        nextY = resizingGroup.baseY + resizingGroup.baseHeight - minHeight;
        nextHeight = minHeight;
      }
    }
    return {
      id: resizingGroup.id,
      x: Math.max(20, nextX),
      y: Math.max(40, nextY),
      width: Math.max(minWidth, nextWidth),
      height: Math.max(minHeight, nextHeight),
    };
  };
  const resizeCanvasGroup = (event: ReactPointerEvent<HTMLElement>) => {
    if (!resizingGroup) return;
    groupResizePointRef.current = getResizedCanvasGroup(event);
    if (groupResizeFrameRef.current != null) return;
    groupResizeFrameRef.current = window.requestAnimationFrame(() => {
      groupResizeFrameRef.current = null;
      const point = groupResizePointRef.current;
      if (point) applyCanvasGroupResize(point.id, point.x, point.y, point.width, point.height);
    });
  };
  const stopGroupResize = () => {
    if (!resizingGroup) return;
    if (groupResizeFrameRef.current != null) {
      window.cancelAnimationFrame(groupResizeFrameRef.current);
      groupResizeFrameRef.current = null;
    }
    const point = groupResizePointRef.current;
    groupResizePointRef.current = null;
    if (point) applyCanvasGroupResize(point.id, point.x, point.y, point.width, point.height, true);
    setResizingGroup(null);
    onAction('分组大小已保存');
  };
  const startCanvasPan = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPanningCanvas({ startX: event.clientX, startY: event.clientY, baseX: canvasPan.x, baseY: canvasPan.y });
  };
  const startCanvasSelection = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.canvas-context-menu')) return;
    setCanvasContextMenu(null);
    setConnectionMenu(null);
    if (target.closest('.asset-node, .asset-edge, .canvas-group, .canvas-context-toolbar, .asset-magnet, .new-node-menu, .canvas-generator-dock, button, input, select, textarea')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left - canvasPan.x) / canvasScale;
    const y = (event.clientY - rect.top - canvasPan.y) / canvasScale;
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectionBox({ startX: x, startY: y, x, y, width: 0, height: 0 });
  };
  const dragCanvasSelection = (event: ReactPointerEvent<HTMLElement>) => {
    if (!selectionBox) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const currentX = (event.clientX - rect.left - canvasPan.x) / canvasScale;
    const currentY = (event.clientY - rect.top - canvasPan.y) / canvasScale;
    setSelectionBox({
      ...selectionBox,
      x: Math.min(selectionBox.startX, currentX),
      y: Math.min(selectionBox.startY, currentY),
      width: Math.abs(currentX - selectionBox.startX),
      height: Math.abs(currentY - selectionBox.startY),
    });
  };
  const stopCanvasSelection = (nodes: AssetCanvasNode[]) => {
    if (!selectionBox) return;
    const selectedIds = nodes.filter((node) => {
      const nodeWidth = node.type === '角色' || node.type === '场景' ? 340 : 210;
      const nodeHeight = node.type === '角色' || node.type === '场景' ? 410 : 130;
      const boxRight = selectionBox.x + selectionBox.width;
      const boxBottom = selectionBox.y + selectionBox.height;
      return node.x < boxRight
        && node.x + nodeWidth > selectionBox.x
        && node.y < boxBottom
        && node.y + nodeHeight > selectionBox.y;
    }).map((node) => node.id);
    setSelectedNodeIds(selectedIds);
    const nextBox = { x: selectionBox.x, y: selectionBox.y, width: Math.max(260, selectionBox.width), height: Math.max(170, selectionBox.height) };
    setLastSelectionBox(nextBox);
    if (selectionBox.width > 12 || selectionBox.height > 12) {
      setCanvasContextMenu({
        x: canvasPan.x + (selectionBox.x + selectionBox.width) * canvasScale,
        y: canvasPan.y + selectionBox.y * canvasScale,
        worldX: selectionBox.x,
        worldY: selectionBox.y,
        mode: 'selection',
      });
    }
    setSelectionBox(null);
    if (selectedIds.length) onAction(`已框选 ${selectedIds.length} 个节点`);
  };
  const openCanvasContextMenu = (event: ReactMouseEvent<HTMLElement>, nodes: AssetCanvasNode[]) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const worldX = (event.clientX - rect.left - canvasPan.x) / canvasScale;
    const worldY = (event.clientY - rect.top - canvasPan.y) / canvasScale;
    const target = event.target as HTMLElement;
    if (target.closest('.canvas-context-menu')) return;
    setConnectionMenu(null);
    const nodeElement = target.closest<HTMLElement>('.asset-node');
    if (nodeElement) {
      const nodeId = nodeElement.dataset.nodeId;
      if (nodeId && !selectedNodeIds.includes(nodeId)) setSelectedNodeIds([nodeId]);
      setCanvasContextMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, worldX, worldY, mode: 'node' });
      return;
    }
    setCanvasContextMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, worldX, worldY, mode: 'background' });
    setLastSelectionBox({ x: worldX, y: worldY, width: 420, height: 260 });
    if (nodes.length) setSelectedNodeIds([]);
  };
  const createNodeFromMenu = (item: string) => {
    if (item === '新建角色' || item === '新建场景' || item === '新建道具') {
      createCanvasAssetCard(item === '新建角色' ? '角色' : item === '新建场景' ? '场景' : '道具', {
        position: canvasContextMenu ? { x: canvasContextMenu.worldX, y: canvasContextMenu.worldY } : undefined,
      });
      return;
    }
    createCanvasNode(item.replace('新建', '') as CanvasNodeKind, undefined, undefined, canvasContextMenu ? { x: canvasContextMenu.worldX, y: canvasContextMenu.worldY } : undefined);
    setCanvasContextMenu(null);
    setConnectionMenu(null);
  };
  const panCanvas = (event: ReactPointerEvent<HTMLElement>) => {
    if (!panningCanvas) return;
    panPointRef.current = {
      x: panningCanvas.baseX + event.clientX - panningCanvas.startX,
      y: panningCanvas.baseY + event.clientY - panningCanvas.startY,
    };
    if (panFrameRef.current != null) return;
    panFrameRef.current = window.requestAnimationFrame(() => {
      panFrameRef.current = null;
      const point = panPointRef.current;
      if (point) setCanvasPan(point);
    });
  };
  const stopCanvasPan = () => {
    if (!panningCanvas) return;
    if (panFrameRef.current != null) {
      window.cancelAnimationFrame(panFrameRef.current);
      panFrameRef.current = null;
    }
    if (panPointRef.current) setCanvasPan(panPointRef.current);
    panPointRef.current = null;
    setPanningCanvas(null);
  };
  const zoomCanvas = (event: ReactWheelEvent<HTMLElement>) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setCanvasScale((current) => Math.min(1.8, Math.max(0.45, Number((current - event.deltaY * 0.001).toFixed(2)))));
  };
  const autoLayoutVisibleCanvas = () => {
    const activeCanvasAssetIds = new Set(activeCanvasList?.assetIds || []);
    let visibleIndex = 0;
    const nextCanvas = {
      ...canvas,
      nodes: canvas.nodes.map((node) => {
        if (node.assetId && !activeCanvasAssetIds.has(node.assetId)) return node;
        const nextNode = {
          ...node,
          x: 120 + (visibleIndex % 4) * 260,
          y: 120 + Math.floor(visibleIndex / 4) * 190,
        };
        visibleIndex += 1;
        return nextNode;
      }),
    };
    setCanvas(nextCanvas);
    persist(library, nextCanvas);
    onAction('已按当前画布整理节点');
  };
  const createCanvasGroup = (box?: { x: number; y: number; width: number; height: number }, nodeIds = selectedNodeIds) => {
    const selectedNodes = canvas.nodes.filter((node) => nodeIds.includes(node.id));
    const bounds = selectedNodes.length ? selectedNodes.reduce((acc, node) => ({
      x: Math.min(acc.x, node.x),
      y: Math.min(acc.y, node.y),
      right: Math.max(acc.right, node.x + (node.type === '角色' || node.type === '场景' ? 340 : 210)),
      bottom: Math.max(acc.bottom, node.y + (node.type === '角色' || node.type === '场景' ? 410 : 130)),
    }), { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY, right: 0, bottom: 0 }) : undefined;
    const group: AssetCanvasGroup = {
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `手动分组 ${canvas.groups.length + 1}`,
      color: '#eef7f5',
      layout: '自由',
      x: bounds ? Math.max(20, bounds.x - 28) : box ? box.x : 90 - canvasPan.x,
      y: bounds ? Math.max(20, bounds.y - 42) : box ? box.y : 90 - canvasPan.y,
      width: bounds ? Math.max(280, bounds.right - bounds.x + 56) : box ? Math.max(280, box.width) : 760,
      height: bounds ? Math.max(180, bounds.bottom - bounds.y + 76) : box ? Math.max(180, box.height) : 320,
    };
    let nextCanvas = {
      ...canvas,
      groups: [...canvas.groups, group],
      nodes: canvas.nodes.map((node) => nodeIds.includes(node.id) ? { ...node, groupId: group.id } : node),
    };
    nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [group.id]);
    setCanvas(nextCanvas);
    persist(library, nextCanvas);
    setCanvasContextMenu(null);
    setLastSelectionBox(null);
    onAction(selectedNodes.length ? `已将 ${selectedNodes.length} 个节点放入新分组` : '已按框选范围新建空分组');
  };
  const layoutGroupNodes = (group: AssetCanvasGroup) => {
    const groupNodes = canvas.nodes.filter((node) => node.groupId === group.id);
    if (!groupNodes.length) {
      onAction('该分组暂无节点');
      return;
    }
    const baseX = (group.x ?? 88) + 32;
    const baseY = (group.y ?? 70) + 58;
    let nextCanvas = {
      ...canvas,
      nodes: canvas.nodes.map((node) => {
        const index = groupNodes.findIndex((item) => item.id === node.id);
        if (index < 0) return node;
        if (group.layout === '纵向排列') return { ...node, x: baseX, y: baseY + index * 150 };
        if (group.layout === '网格排列') return { ...node, x: baseX + (index % 3) * 230, y: baseY + Math.floor(index / 3) * 160 };
        return { ...node, x: baseX + index * 230, y: baseY };
      }),
    };
    nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [group.id]);
    setCanvas(nextCanvas);
    persist(library, nextCanvas);
    onAction(`已按「${group.layout}」整理「${group.name}」`);
  };
  const deleteCanvasNode = (node: AssetCanvasNode) => {
    const nextCanvas = {
      ...canvas,
      nodes: canvas.nodes.filter((item) => item.id !== node.id),
      edges: canvas.edges.filter((edge) => edge.from !== node.id && edge.to !== node.id),
    };
    const nextCanvasLists = canvasLists.map((item) => {
      const isActiveList = item.id === activeCanvasListId;
      return {
        ...item,
        nodeIds: (item.nodeIds || []).filter((id) => id !== node.id),
        updatedAt: isActiveList ? new Date().toISOString() : item.updatedAt,
      };
    });
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setSelectedNodeIds((ids) => ids.filter((id) => id !== node.id));
    setCanvasContextMenu(null);
    persist(library, nextCanvas, nextCanvasLists, { deletedNodeIds: [node.id] });
    onAction(`已从当前画布删除「${node.title}」`);
  };
  const deleteCanvasGroup = (group: AssetCanvasGroup) => {
    const nextCanvas = {
      ...canvas,
      groups: canvas.groups.filter((item) => item.id !== group.id),
      nodes: canvas.nodes.map((node) => node.groupId === group.id ? { ...node, groupId: undefined } : node),
    };
    setCanvas(nextCanvas);
    persist(library, nextCanvas);
    onAction(`已删除分组「${group.name}」`);
  };
  const canvasNodeSize = (node: AssetCanvasNode) => {
    const isAssetCard = Boolean(node.assetId);
    if (isAssetCard) return { width: 352, height: node.type === '场景' ? 424 : 448 };
    if (node.type === '3D导演台' || node.type === '音频' || node.type === '视频') return { width: 180, height: 300 };
    if (node.type === '图片') return { width: 352, height: 424 };
    if (node.type === '文本') return { width: 260, height: 240 };
    return { width: 180, height: 150 };
  };
  const expandCanvasGroupsToFitNodes = (state: AssetCanvasState, groupIds?: string[]) => {
    const targetIds = groupIds ? new Set(groupIds) : null;
    let changed = false;
    const groups = state.groups.map((group) => {
      if (targetIds && !targetIds.has(group.id)) return group;
      const groupNodes = state.nodes.filter((node) => node.groupId === group.id);
      if (!groupNodes.length) return group;
      const bounds = groupNodes.reduce((acc, node) => {
        const size = canvasNodeSize(node);
        return {
          left: Math.min(acc.left, node.x),
          top: Math.min(acc.top, node.y),
          right: Math.max(acc.right, node.x + size.width),
          bottom: Math.max(acc.bottom, node.y + size.height),
        };
      }, { left: Number.POSITIVE_INFINITY, top: Number.POSITIVE_INFINITY, right: Number.NEGATIVE_INFINITY, bottom: Number.NEGATIVE_INFINITY });
      const currentX = group.x ?? 88;
      const currentY = group.y ?? 70;
      const currentWidth = group.width ?? 820;
      const currentHeight = group.height ?? 330;
      const nextX = Math.min(currentX, Math.max(20, bounds.left - 28));
      const nextY = Math.min(currentY, Math.max(40, bounds.top - 54));
      const nextRight = Math.max(currentX + currentWidth, bounds.right + 28);
      const nextBottom = Math.max(currentY + currentHeight, bounds.bottom + 28);
      const nextWidth = Math.max(220, nextRight - nextX);
      const nextHeight = Math.max(140, nextBottom - nextY);
      if (nextX === currentX && nextY === currentY && nextWidth === currentWidth && nextHeight === currentHeight) return group;
      changed = true;
      return {
        ...group,
        x: Math.round(nextX),
        y: Math.round(nextY),
        width: Math.round(nextWidth),
        height: Math.round(nextHeight),
      };
    });
    return changed ? { ...state, groups } : state;
  };
  const canvasNodePortPoint = (node: AssetCanvasNode, side: 'left' | 'right') => {
    const fallbackSize = canvasNodeSize(node);
    const element = canvasElementRef.current?.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`);
    const width = element?.offsetWidth || fallbackSize.width;
    const height = element?.offsetHeight || fallbackSize.height;
    return {
      x: node.x + (side === 'left' ? 0 : width),
      y: node.y + height / 2,
    };
  };
  const canvasConnectionCurve = (x1: number, y1: number, x2: number, y2: number) => {
    const bend = Math.max(72, Math.min(260, Math.abs(x2 - x1) * 0.45));
    const control1X = x1 + bend;
    const control2X = x2 - bend;
    const padding = 14;
    const left = Math.min(x1, x2, control1X, control2X) - padding;
    const top = Math.min(y1, y2) - padding;
    const right = Math.max(x1, x2, control1X, control2X) + padding;
    const bottom = Math.max(y1, y2) + padding;
    return {
      left,
      top,
      width: Math.max(28, right - left),
      height: Math.max(28, bottom - top),
      path: `M ${x1 - left} ${y1 - top} C ${control1X - left} ${y1 - top}, ${control2X - left} ${y2 - top}, ${x2 - left} ${y2 - top}`,
    };
  };
  const openConnectionMenu = (event: ReactMouseEvent<HTMLButtonElement>, sourceNode: AssetCanvasNode, side: 'left' | 'right') => {
    event.stopPropagation();
    if (suppressPortClickRef.current) {
      suppressPortClickRef.current = false;
      return;
    }
    const canvasRect = event.currentTarget.closest('.asset-canvas')?.getBoundingClientRect();
    const buttonRect = event.currentTarget.getBoundingClientRect();
    setCanvasContextMenu(null);
    setConnectionMenu({
      nodeId: sourceNode.id,
      side,
      x: canvasRect ? buttonRect.left - canvasRect.left + (side === 'left' ? -210 : 34) : buttonRect.left,
      y: canvasRect ? buttonRect.top - canvasRect.top - 18 : buttonRect.top,
    });
  };
  const updateFreeConnectionFromClient = (clientX: number, clientY: number) => {
    const draft = connectionDraftRef.current;
    const canvasRect = canvasElementRef.current?.getBoundingClientRect();
    if (!draft || !canvasRect) return;
    const x = (clientX - canvasRect.left - canvasPan.x) / canvasScale;
    const y = (clientY - canvasRect.top - canvasPan.y) / canvasScale;
    const nextDraft = { ...draft, x, y, moved: draft.moved || Math.hypot(x - draft.startX, y - draft.startY) > 8 };
    connectionDraftRef.current = nextDraft;
    setConnectionDraft(nextDraft);
  };
  const finishFreeConnectionFromClient = (clientX: number, clientY: number) => {
    const draft = connectionDraftRef.current;
    const canvasRect = canvasElementRef.current?.getBoundingClientRect();
    if (!draft || !canvasRect) return;
    connectionWindowCleanupRef.current?.();
    connectionWindowCleanupRef.current = null;
    connectionDraftRef.current = null;
    setConnectionDraft(null);
    if (!draft.moved) {
      setCanvasContextMenu(null);
      setConnectionMenu({
        nodeId: draft.sourceId,
        side: draft.side,
        x: draft.startX * canvasScale + canvasPan.x + (draft.side === 'left' ? -210 : 34),
        y: draft.startY * canvasScale + canvasPan.y - 18,
      });
      return;
    }
    suppressPortClickRef.current = true;
    const targetElement = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const targetNodeId = targetElement?.closest<HTMLElement>('.asset-node')?.dataset.nodeId;
    if (targetNodeId && targetNodeId !== draft.sourceId) {
      connectCanvasNodes(draft.side === 'left' ? targetNodeId : draft.sourceId, draft.side === 'left' ? draft.sourceId : targetNodeId);
      return;
    }
    const worldX = (clientX - canvasRect.left - canvasPan.x) / canvasScale;
    const worldY = (clientY - canvasRect.top - canvasPan.y) / canvasScale;
    setConnectionMenu({
      nodeId: draft.sourceId,
      side: draft.side,
      x: clientX - canvasRect.left + 10,
      y: clientY - canvasRect.top + 10,
      worldX,
      worldY,
    });
  };
  const startFreeConnection = (event: ReactPointerEvent<HTMLButtonElement>, sourceNode: AssetCanvasNode, side: 'left' | 'right') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const canvasRect = event.currentTarget.closest('.asset-canvas')?.getBoundingClientRect();
    if (!canvasRect) return;
    const start = canvasNodePortPoint(sourceNode, side);
    const x = (event.clientX - canvasRect.left - canvasPan.x) / canvasScale;
    const y = (event.clientY - canvasRect.top - canvasPan.y) / canvasScale;
    event.currentTarget.setPointerCapture(event.pointerId);
    setCanvasContextMenu(null);
    setConnectionMenu(null);
    const draft = { sourceId: sourceNode.id, side, startX: start.x, startY: start.y, x, y, moved: false };
    connectionDraftRef.current = draft;
    setConnectionDraft(draft);
    connectionWindowCleanupRef.current?.();
    const handleMove = (moveEvent: PointerEvent | MouseEvent) => updateFreeConnectionFromClient(moveEvent.clientX, moveEvent.clientY);
    const handleUp = (upEvent: PointerEvent | MouseEvent) => finishFreeConnectionFromClient(upEvent.clientX, upEvent.clientY);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('mouseup', handleUp);
    connectionWindowCleanupRef.current = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('mouseup', handleUp);
    };
  };
  const dragFreeConnection = (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) => {
    const draft = connectionDraftRef.current;
    if (!draft) return;
    const rect = (event.currentTarget.closest('.asset-canvas') || event.currentTarget).getBoundingClientRect();
    const x = (event.clientX - rect.left - canvasPan.x) / canvasScale;
    const y = (event.clientY - rect.top - canvasPan.y) / canvasScale;
    const nextDraft = { ...draft, x, y, moved: draft.moved || Math.hypot(x - draft.startX, y - draft.startY) > 8 };
    connectionDraftRef.current = nextDraft;
    setConnectionDraft(nextDraft);
  };
  const connectCanvasNodes = (from: string, to: string) => {
    if (from === to || canvas.edges.some((edge) => edge.from === from && edge.to === to)) return;
    const nextCanvas = { ...canvas, edges: [...canvas.edges, { id: `edge-${Date.now()}`, from, to }] };
    setCanvas(nextCanvas);
    persist(library, nextCanvas);
    onAction('已建立自由连线');
  };
  const deleteCanvasEdge = (edgeId: string) => {
    const nextCanvas = { ...canvas, edges: canvas.edges.filter((edge) => edge.id !== edgeId) };
    setCanvas(nextCanvas);
    setSelectedEdgeId('');
    persist(library, nextCanvas);
    onAction('已删除连线');
  };
  const stopFreeConnection = (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) => {
    finishFreeConnectionFromClient(event.clientX, event.clientY);
  };
  const createConnectedAssetNode = (sourceNode: AssetCanvasNode, side: 'left' | 'right', asset: FilmAsset) => {
    const dropX = pendingAssetConnection?.worldX ?? connectionMenu?.worldX;
    const dropY = pendingAssetConnection?.worldY ?? connectionMenu?.worldY;
    const x = dropX ?? sourceNode.x + (side === 'left' ? -430 : 430);
    const y = dropY ?? sourceNode.y + 28;
    const node: AssetCanvasNode = {
      id: `node-link-asset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: asset.category,
      title: asset.name,
      assetId: asset.id,
      x: side === 'left' && dropX ? x - 352 : x,
      y,
      groupId: asset.groupId || sourceNode.groupId,
      prompt: asset.promptDraft,
      params: defaultNodeParams(asset.category),
      runStatus: 'idle',
    };
    const edge = side === 'left'
      ? { id: `edge-${Date.now()}`, from: node.id, to: sourceNode.id }
      : { id: `edge-${Date.now()}`, from: sourceNode.id, to: node.id };
    let nextCanvas = { ...canvas, nodes: [...canvas.nodes, node], edges: [...canvas.edges, edge] };
    if (node.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [node.groupId]);
    const nextCanvasLists = activeCanvasList
      ? canvasLists.map((item) => item.id === activeCanvasList.id ? {
        ...item,
        assetIds: item.assetIds.includes(asset.id) ? item.assetIds : [...item.assetIds, asset.id],
        updatedAt: new Date().toISOString(),
      } : item)
      : canvasLists;
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    setSelectedId(asset.id);
    setSelectedNodeIds([node.id]);
    persist(library, nextCanvas, nextCanvasLists);
    onAction(`已在${side === 'left' ? '左侧' : '右侧'}连接「${asset.name}」`);
  };
  const createConnectedNode = (sourceNode: AssetCanvasNode, side: 'left' | 'right', item: string) => {
    const sourceAsset = sourceNode.assetId ? library.find((asset) => asset.id === sourceNode.assetId) : undefined;
    if (item === '新建角色' || item === '新建场景' || item === '新建道具') {
      createCanvasAssetCard(item === '新建角色' ? '角色' : item === '新建场景' ? '场景' : '道具', {
        sourceNode,
        side,
        worldX: connectionMenu?.worldX,
        worldY: connectionMenu?.worldY,
      });
      return;
    }
    const type = item.replace('新建', '') as CanvasNodeKind;
    const defaultTitle = type === '图片宫格组装'
      ? '图片宫格组装'
      : side === 'left'
        ? `${type}参考`
        : `${type}生成`;
    const newNode: AssetCanvasNode = {
      id: `node-link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      title: sourceAsset && type === '图片'
        ? side === 'left' ? `${sourceAsset.name}参考图` : `${sourceAsset.name}衍生图`
        : defaultTitle,
      x: connectionMenu?.worldX ? (side === 'left' ? connectionMenu.worldX - 180 : connectionMenu.worldX) : sourceNode.x + (side === 'left' ? -260 : 390),
      y: connectionMenu?.worldY ?? sourceNode.y + (type === '3D导演台' || type === '视频' || type === '音频' ? 20 : 80),
      groupId: sourceNode.groupId,
      prompt: side === 'left'
        ? `作为 ${sourceNode.title} 的参考素材，可上传或从资产库选择。`
        : type === '视频'
          ? `基于 ${sourceNode.title} 生成视频镜头，继承项目风格、比例和运镜。`
          : type === '音频'
            ? `基于 ${sourceNode.title} 生成对白、旁白、环境声或音效。`
            : type === '3D导演台'
              ? `为 ${sourceNode.title} 建立机位、灯光、站位预演。`
              : sourceAsset?.category === '场景'
                ? `${sourceNode.title} 的不同机位/全景/角度变化生成节点。`
                : `${sourceNode.title} 的三视图、特写、表情或服装衍生图节点。`,
      params: defaultNodeParams(type),
      runStatus: 'idle',
      result: type === '图片' ? {
        url: BLANK_CANVAS_IMAGE_URL,
        source: '空白图片',
        usedWhiteBackground: true,
      } : undefined,
    };
    let nextCanvas = {
      ...canvas,
      nodes: [...canvas.nodes, newNode],
      edges: [...canvas.edges, side === 'left'
        ? { id: `edge-${Date.now()}`, from: newNode.id, to: sourceNode.id }
        : { id: `edge-${Date.now()}`, from: sourceNode.id, to: newNode.id }],
    };
    if (newNode.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [newNode.groupId]);
    const nextCanvasLists = activeCanvasList
      ? canvasLists.map((item) => item.id === activeCanvasList.id ? { ...item, nodeIds: [...(item.nodeIds || []), newNode.id], updatedAt: new Date().toISOString() } : item)
      : canvasLists;
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    persist(library, nextCanvas, nextCanvasLists);
    setSelectedId(newNode.id);
    setSelectedNodeIds([newNode.id]);
    setConnectionMenu(null);
    onAction(`已创建${side === 'left' ? '左侧' : '右侧'}「${type}」节点并连线`);
  };
  const connectedAssetsForNode = (node: AssetCanvasNode) => {
    const connectedNodeIds = new Set(canvas.edges.flatMap((edge) => (
      edge.from === node.id ? [edge.to] : edge.to === node.id ? [edge.from] : []
    )));
    return canvas.nodes
      .filter((item) => connectedNodeIds.has(item.id) && item.assetId)
      .map((item) => library.find((asset) => asset.id === item.assetId))
      .filter(Boolean) as FilmAsset[];
  };
  const applyCanvasRunResult = (node: AssetCanvasNode, result: any) => {
    const createsMaterial = node.type === '音频' || node.type === '视频';
    const outputAsset: FilmAsset | undefined = createsMaterial ? {
      id: `asset-material-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.localId,
      category: '素材',
      cardType: '素材卡',
      name: node.type === '视频' ? 'Seedance2 生成结果' : '音频生成结果',
      categoryL1: node.type === '视频' ? '视频素材' : '音频素材',
      status: '已生成',
      images: result?.url ? [{
        id: `img-result-${Date.now()}`,
        url: result.url,
        source: 'AI生成',
        isPrimary: true,
        slotType: '衍生图',
        name: result.title || (node.type === '视频' ? 'Seedance2 生成结果' : '音频生成结果'),
      }] : [],
      anchors: result?.prompt || node.prompt || `${node.type}模型卡生成素材`,
      promptDraft: result?.prompt || node.prompt,
      expert: '-',
    } : undefined;
    const outputType: CanvasNodeKind = outputAsset ? '素材' : '图片';
    const outputNode: AssetCanvasNode = {
      id: `node-output-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: outputType,
      title: node.type === '3D导演台' ? '机位参考图' : node.type === '图片宫格组装' ? '宫格输出图' : node.type === '视频' ? 'Seedance2 生成结果' : '音频生成结果',
      assetId: outputAsset?.id,
      x: node.x + 270,
      y: node.y + 30,
      groupId: node.groupId,
      prompt: result?.prompt || (node.type === '3D导演台'
        ? '根据当前机位、灯光、站位生成提示词片段和参考图。'
        : node.type === '图片宫格组装'
          ? '已按连接图片顺序生成宫格图。'
          : node.type === '视频'
            ? '根据所连角色/场景/道具、导演风格和运镜库生成视频草稿。'
            : '根据参考音色、文本、情绪和声音风格生成音频素材。'),
      params: result?.metadata || node.params,
      result,
      runStatus: 'done',
    };
    let nextCanvas = {
      ...canvas,
      nodes: canvas.nodes.map((item) => item.id === node.id ? {
        ...item,
        runStatus: 'done' as const,
        runMessage: '执行完成，结果已回写',
        result,
      } : item).concat(outputNode),
      edges: [...canvas.edges, { id: `edge-${Date.now()}`, from: node.id, to: outputNode.id }],
    };
    if (outputNode.groupId) nextCanvas = expandCanvasGroupsToFitNodes(nextCanvas, [outputNode.groupId]);
    const nextCanvasLists = activeCanvasList
      ? canvasLists.map((item) => item.id === activeCanvasList.id ? {
        ...item,
        assetIds: outputAsset && !item.assetIds.includes(outputAsset.id) ? [...item.assetIds, outputAsset.id] : item.assetIds,
        nodeIds: outputAsset ? item.nodeIds || [] : [...(item.nodeIds || []), outputNode.id],
        updatedAt: new Date().toISOString(),
      } : item)
      : canvasLists;
    const nextLibrary = outputAsset ? [...library, outputAsset] : library;
    if (outputAsset) setLibrary(nextLibrary);
    setCanvas(nextCanvas);
    setCanvasLists(nextCanvasLists);
    persist(nextLibrary, nextCanvas, nextCanvasLists);
    onAction(`${node.type}已执行，结果已回写画布${outputAsset ? '并沉淀为素材卡' : ''}`);
  };
  const runCanvasFunctionNode = (node: AssetCanvasNode) => {
    const nodeForRun = { ...node, params: { ...defaultNodeParams(node.type), ...(node.params || {}) } };
    updateCanvasNode(node.id, (item) => ({
      ...item,
      params: nodeForRun.params,
      runStatus: 'running',
      runMessage: '正在提交后端任务...',
    }));
    streamApi('/module4/canvas/run', {
      projectId: project.serverId,
      projectCode: project.code,
      node: {
        id: nodeForRun.id,
        type: nodeForRun.type,
        title: nodeForRun.title,
        prompt: nodeForRun.prompt,
        params: nodeForRun.params,
      },
      linkedAssets: connectedAssetsForNode(nodeForRun).map((asset) => ({
        id: asset.id,
        category: asset.category,
        name: asset.name,
        anchors: asset.anchors,
        promptDraft: asset.promptDraft,
      })),
      storyboard: project.draft?.storyboard,
    }, (event) => {
      if (event.type === 'progress') {
        updateCanvasNode(node.id, (item) => ({ ...item, runStatus: 'running', runMessage: event.message || event.phase || '执行中' }));
      }
      if (event.type === 'result') {
        applyCanvasRunResult(nodeForRun, event.result);
      }
      if (event.type === 'error') {
        updateCanvasNode(node.id, (item) => ({ ...item, runStatus: 'error', runMessage: event.error || '执行失败' }), event.error || '执行失败');
      }
    });
  };
  const runCanvasImageNode = (node: AssetCanvasNode) => {
    const prompt = String(node.prompt || '').trim();
    if (!prompt) {
      onAction('请先输入图片生成提示词');
      return;
    }
    const nodeForRun = {
      ...node,
      prompt,
      params: { ...defaultNodeParams('图片'), ...(node.params || {}) },
    };
    const previewUrl = createCanvasImagePreviewUrl(prompt, nodeForRun.params);
    updateCanvasNode(node.id, (item) => ({
      ...item,
      prompt,
      params: nodeForRun.params,
      result: {
        ...(item.result || {}),
        url: previewUrl,
        source: '画布生成预览',
        usedWhiteBackground: false,
        prompt,
        metadata: nodeForRun.params,
      },
      runStatus: 'done',
      runMessage: `已用 ${nodeForRun.params.model} 生成画布预览`,
    }), '图片预览已生成并回写当前节点');
  };
  const applyDerivative = (type: string) => {
    if (!selectedAsset) return;
    const prompt = selectedAsset.category === '场景' && type === '场景九宫格不同机位'
      ? `${selectedAsset.name}，场景九宫格不同机位：正面、侧面、俯视、仰视、远景、近景、入口方向、出口方向、空间全貌，保持空间布局和光影一致。`
      : selectedAsset.category === '场景'
        ? `以原场景为基础，镜头向右侧偏转约 ${angle.y} 度，略微俯视，保持空间布局、地平线位置和主要元素一致。`
        : `${selectedAsset.name}${type}，保持脸型、发型、服装、材质、色彩和项目导演风格一致，背景简单，便于复用。`;
    setPromptText(prompt);
    createCanvasNode(type.includes('九宫格') ? '图片宫格组装' : '图片', selectedAsset, prompt);
    setDerivativeOpen(false);
  };
  const stitchCharacter = () => {
    if (!selectedAsset) return;
    const hasAllSlots = ['面部特写图', '发型图', '服装资产图'].every((slot) => selectedAsset.images.some((image) => image.slotType === slot));
    if (!hasAllSlots) {
      onAction('请先生成面部特写图、发型图、服装资产图三张图');
      return;
    }
    simulateImage(selectedAsset, '拼接角色图');
  };
  const sceneBlocked = selectedAsset?.category === '场景' && selectedAsset.prerequisiteAssetIds?.some((id) => library.find((asset) => asset.id === id)?.status !== '已生成');
  const creditCost = ({ 标清: 2, 高清: 4, 超清: 6, '2K': 9, '4K': 14 } as Record<string, number>)[quality] || 4;
  const presetPrompts = [
    ['肖像类', '写实肖像', '真实皮肤质感，均匀柔光，五官比例清晰。'],
    ['场景类', '电影空间', '远中近层次明确，空间透视稳定，材质细节丰富。'],
    ['风格类', '复古胶片', '低饱和胶片颗粒，自然高光滚降，暗部保留细节。'],
  ];
  const activeImage = selectedAsset?.images.find((image) => image.isPrimary) || selectedAsset?.images[0];
  const activeImageUrl = assetImagePreviewUrl(activeImage);
  const openAssetImagePicker = (asset: FilmAsset) => {
    importAssetIdRef.current = asset.id;
    setSelectedId(asset.id);
    setActiveCategory(asset.category);
    importInputRef.current?.click();
  };
  const addImportedFile = (file?: File) => {
    if (!file) return;
    const targetAsset = library.find((asset) => asset.id === importAssetIdRef.current) || selectedAsset;
    importAssetIdRef.current = '';
    if (!targetAsset) return;
    if (!file.type.startsWith('image/')) {
      onAction('角色卡和场景卡请上传图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      updateAsset(targetAsset.id, (asset) => ({
        ...asset,
        status: '已生成',
        images: [...asset.images.map((image) => ({ ...image, isPrimary: false })), {
          id: `img-import-${Date.now()}`,
          url: reader.result as string,
          source: '导入',
          isPrimary: true,
          slotType: asset.category === '角色' ? '拼接角色图' : asset.category === '场景' ? '场景资产图' : asset.category === '道具' ? '道具资产图' : '衍生图',
          name: file.name,
        }],
      }), `已导入「${file.name}」作为${targetAsset.name}主图`);
    };
    reader.onerror = () => onAction(`「${file.name}」读取失败`);
    reader.readAsDataURL(file);
  };
  const downloadCanvasImageNode = (node: AssetCanvasNode) => {
    const url = node.result?.url;
    if (!url) {
      onAction('当前图片节点没有可下载的图片');
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = `${node.title || '图片节点'}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    onAction(`已下载「${node.title}」`);
  };
  const canvasToolbarActions = (node?: AssetCanvasNode): { label: string; icon: LineIconName; handler: () => void }[] => [
    {
      label: '编辑',
      icon: 'edit',
      handler: () => {
        setEditorSourceNodeId(node?.type === '图片' && !node.assetId ? node.id : '');
        setEditorOpen(true);
      },
    },
    {
      label: '下载',
      icon: 'download',
      handler: () => node?.type === '图片' && !node.assetId
        ? downloadCanvasImageNode(node)
        : onAction(`已下载当前${selectedAsset?.category || '资产'}卡主图`),
    },
    { label: '放大', icon: 'expand', handler: () => setLightboxOpen(true) },
  ];
  const renderCropEditor = (targetAsset?: FilmAsset, sourceImageNode?: AssetCanvasNode) => targetAsset ? (
    <div className="asset-modal-mask">
      <section className="asset-modal image-editor-modal">
        <header className="image-editor-head">
          <div>
            <h2>图片编辑</h2>
            <p>{targetAsset.name} · 裁剪、宫格切分与画面标注</p>
          </div>
          <div className="image-editor-tabs">
            <button className={imageEditTool === 'grid' ? 'active' : ''} onClick={() => setImageEditTool('grid')}>宫格裁剪</button>
            <button className={imageEditTool === 'free' ? 'active' : ''} onClick={() => setImageEditTool('free')}>自由裁剪</button>
            <button className={imageEditTool === 'annotate' ? 'active' : ''} onClick={() => setImageEditTool('annotate')}>标注</button>
          </div>
        </header>
        <div className="image-editor-layout">
          <div
            ref={cropPreviewRef}
            className={`grid-editor-preview image-editor-preview ${cropDragAxis || freeCropDrag ? 'dragging' : ''} ${imageEditTool}`}
            style={{
              '--grid-rows': gridCrop.rows,
              '--grid-cols': gridCrop.columns,
              '--grid-v': `${gridCrop.vertical}%`,
              '--grid-h': `${gridCrop.horizontal}%`,
              '--crop-x': `${freeCrop.x}%`,
              '--crop-y': `${freeCrop.y}%`,
              '--crop-w': `${freeCrop.width}%`,
              '--crop-h': `${freeCrop.height}%`,
              gridTemplateColumns: imageEditTool === 'grid' && gridCrop.columns === 2
                ? `${gridCrop.vertical}fr ${100 - gridCrop.vertical}fr`
                : undefined,
              gridTemplateRows: imageEditTool === 'grid' && gridCrop.rows === 2
                ? `${gridCrop.horizontal}fr ${100 - gridCrop.horizontal}fr`
                : undefined,
            } as CSSProperties}
            onPointerDown={startAnnotationDrawing}
            onPointerMove={(event) => {
              if (cropDragAxisRef.current) updateCropFromPointer(event, cropDragAxisRef.current);
              if (freeCropDrag) updateFreeCropFromPointer(event);
              updateAnnotationDrawing(event);
            }}
            onPointerUp={(event) => {
              finishAnnotationDrawing(event);
              cropDragAxisRef.current = null;
              setCropDragAxis(null);
              setFreeCropDrag(null);
            }}
            onPointerCancel={() => {
              setDrawingAnnotation(null);
              cropDragAxisRef.current = null;
              setCropDragAxis(null);
              setFreeCropDrag(null);
            }}
          >
            {getRenderableAssetImageUrl(targetAsset)
              ? <img className="image-editor-source" src={getRenderableAssetImageUrl(targetAsset)} alt={targetAsset.name} draggable={false} />
              : <strong>{targetAsset.images.find((image) => image.isPrimary)?.name || `${targetAsset.category}主图`}</strong>}
            {imageEditTool === 'grid' && (
              <>
                <i
                  className={`v ${cropDragAxis === 'vertical' ? 'active' : ''}`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    cropDragAxisRef.current = 'vertical';
                    setCropDragAxis('vertical');
                    updateCropFromPointer(event, 'vertical');
                  }}
                />
                <i
                  className={`h ${cropDragAxis === 'horizontal' ? 'active' : ''}`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    cropDragAxisRef.current = 'horizontal';
                    setCropDragAxis('horizontal');
                    updateCropFromPointer(event, 'horizontal');
                  }}
                />
                {Array.from({ length: gridCrop.rows * gridCrop.columns }).map((_, index) => <span key={index}>{index + 1}</span>)}
              </>
            )}
            {imageEditTool === 'free' && (
              <div className="free-crop-box">
                <button onPointerDown={(event) => startFreeCropDrag(event, 'move')}>裁剪区</button>
                <i onPointerDown={(event) => startFreeCropDrag(event, 'resize')} />
              </div>
            )}
            {imageEditTool === 'annotate' && <svg className="annotation-drawing-layer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {annotations.map((item) => renderAnnotationShape(item))}
              {drawingAnnotation && renderAnnotationShape(drawingAnnotation, true)}
            </svg>}
            {imageEditTool === 'annotate' && annotations.filter((item) => item.tool === 'pin').map((item, index) => (
              <button
                className={`annotation-pin ${draggingAnnotationPin?.id === item.id ? 'dragging' : ''}`}
                key={item.id}
                style={{ left: `${item.x}%`, top: `${item.y}%`, '--annotation-color': item.color } as CSSProperties}
                onPointerDown={(event) => startAnnotationPinDrag(event, item)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setAnnotations((items) => items.filter((mark) => mark.id !== item.id));
                }}
                title="按住拖动，右键删除"
              >
                <b>{item.number ?? index + 1}</b><em>{item.text}</em>
              </button>
            ))}
          </div>
          <aside className="image-editor-side">
            {imageEditTool === 'grid' && <div className="grid-editor-controls">
              <label>行<input type="number" min={1} max={6} value={gridCrop.rows} onChange={(event) => setGridCrop((value) => ({ ...value, rows: Number(event.target.value) }))} /></label>
              <label>列<input type="number" min={1} max={6} value={gridCrop.columns} onChange={(event) => setGridCrop((value) => ({ ...value, columns: Number(event.target.value) }))} /></label>
              <span>纵向 {gridCrop.vertical}%</span>
              <span>横向 {gridCrop.horizontal}%</span>
              <span>拖动画面中的紫色分割线调整位置。</span>
            </div>}
            {imageEditTool === 'free' && <div className="grid-editor-controls">
              <label>X<input type="number" min={0} max={100} value={freeCrop.x} onChange={(event) => setFreeCrop((value) => ({ ...value, x: Number(event.target.value) }))} /></label>
              <label>Y<input type="number" min={0} max={100} value={freeCrop.y} onChange={(event) => setFreeCrop((value) => ({ ...value, y: Number(event.target.value) }))} /></label>
              <label>宽<input type="number" min={12} max={100} value={freeCrop.width} onChange={(event) => setFreeCrop((value) => ({ ...value, width: Number(event.target.value) }))} /></label>
              <label>高<input type="number" min={12} max={100} value={freeCrop.height} onChange={(event) => setFreeCrop((value) => ({ ...value, height: Number(event.target.value) }))} /></label>
            </div>}
            {imageEditTool === 'annotate' && <div className="grid-editor-controls annotate-controls">
              <div className="annotation-toolset" role="group" aria-label="标注工具">
                {([
                  ['pin', '文字', MapPin],
                  ['brush', '画笔', Paintbrush],
                  ['line', '直线', Minus],
                  ['arrow', '箭头', ArrowUpRight],
                  ['ellipse', '圆圈', Circle],
                  ['rectangle', '方框', Square],
                ] as const).map(([tool, label, Icon]) => (
                  <button
                    type="button"
                    key={tool}
                    className={annotationTool === tool ? 'active' : ''}
                    onClick={() => setAnnotationTool(tool)}
                    title={label}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <label className="annotation-color-field">颜色
                <div className="annotation-color-row">
                  {['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ffffff', '#111827'].map((color) => (
                    <button
                      type="button"
                      key={color}
                      className={annotationColor === color ? 'active' : ''}
                      style={{ '--swatch-color': color } as CSSProperties}
                      onClick={() => setAnnotationColor(color)}
                      title={color}
                      aria-label={`选择颜色 ${color}`}
                    />
                  ))}
                  <input type="color" value={annotationColor} onChange={(event) => setAnnotationColor(event.target.value)} title="自定义颜色" />
                </div>
              </label>
              {annotationTool === 'pin' && <label>标注文字<input value={annotationText} onChange={(event) => setAnnotationText(event.target.value)} /></label>}
              <span>{annotationTool === 'pin' ? '点击画面放置文字标注；按住已有标注可拖动，右键删除。' : '在画面上按住并拖动进行标注。'}</span>
              <div className="annotation-history-actions">
                <button type="button" onClick={() => setAnnotations((items) => items.slice(0, -1))} disabled={!annotations.length}>
                  <Undo2 size={15} />撤销上一笔
                </button>
                <button type="button" onClick={() => setAnnotations([])} disabled={!annotations.length}>
                  <Trash2 size={15} />清空标注
                </button>
              </div>
            </div>}
          </aside>
        </div>
        <div className="asset-modal-actions">
          <button onClick={() => { setEditorOpen(false); setEditorSourceNodeId(''); }}>取消</button>
          <button className="primary" onClick={() => createImageEditResultNode(targetAsset, sourceImageNode)}>完成编辑</button>
        </div>
      </section>
    </div>
  ) : null;
  if (mode === 'detail' && selectedAsset) {
    const derivativeOptions = selectedAsset.category === '场景' ? ['场景九宫格不同机位', '自选角度XYZ轴变化'] : ['角色三视图', '角色特写图', '表情九宫格', '服装资产图'];
    return (
      <section className="asset-detail-shell">
        <input ref={importInputRef} className="script-hidden-file" type="file" accept="image/*" onChange={(event) => { addImportedFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
        <input ref={voiceInputRef} className="script-hidden-file" type="file" accept="audio/*" onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          updateAsset(selectedAsset.id, (asset) => ({ ...asset, voiceSampleIds: [...(asset.voiceSampleIds || []), file.name], voiceConfig: `已绑定 ${file.name}` }), `已上传「${selectedAsset.name}」参考音色`);
        }} />
        <div className="asset-detail-toolbar">
          <button onClick={() => { setMode('list'); onCanvasListRoute(); }}>返回资产库</button>
          <button onClick={() => openAssetCanvas(selectedAsset, findCanvasListForAsset(selectedAsset)?.id)}>进入画布</button>
          <button onClick={() => { setEditorSourceNodeId(''); setEditorOpen(true); }}>图片编辑</button>
          <button onClick={() => setDerivativeOpen((open) => !open)}>衍生图</button>
          <button onClick={() => onAction(activeImage ? `已下载「${activeImage.name || selectedAsset.name}」` : '当前没有可下载图片')}>下载</button>
          <button onClick={() => setLightboxOpen(true)}>放大</button>
          {derivativeOpen && <div className="asset-popover derivative">
            {derivativeOptions.map((item) => (
              <button key={item} onClick={() => item === '自选角度XYZ轴变化' ? setAngleOpen(true) : applyDerivative(item)}>{item}</button>
            ))}
          </div>}
        </div>
        <div className="asset-detail-main">
          <div className={`asset-hero-image ${selectedAsset.status === '已生成' ? 'ready' : ''} ${activeImageUrl ? 'has-image' : ''}`}>
            {activeImageUrl
              ? <img
                src={activeImageUrl}
                alt={activeImage?.name || selectedAsset.name}
                onLoad={(event) => event.currentTarget.parentElement?.style.setProperty('--asset-image-ratio', `${event.currentTarget.naturalWidth} / ${event.currentTarget.naturalHeight}`)}
              />
              : <><LineIcon name={selectedAsset.category === '角色' ? 'users' : selectedAsset.category === '场景' ? 'monitor' : 'file'} size={56} /><b>{activeImage?.name || selectedAsset.name}</b><span>{selectedAsset.status === '已生成' ? `${selectedAsset.images.length} 张参考图` : '待补充'}</span></>}
          </div>
          <aside className="asset-meta-panel">
            <div className="asset-meta-title">
              <input value={selectedAsset.name} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, name: event.target.value }))} />
              <button onClick={() => setMetaEditorOpen(true)}>···</button>
            </div>
            <div className="asset-meta-grid">
              <label>一级分类<input value={selectedAsset.categoryL1 || ''} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, categoryL1: event.target.value }))} /></label>
              <label>二级分类<input value={selectedAsset.categoryL2 || ''} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, categoryL2: event.target.value }))} /></label>
              <label>出现集数<input value={(selectedAsset.episodeRefs || []).join('、')} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, episodeRefs: event.target.value.split(/[、,\s]+/).filter(Boolean) }))} /></label>
              <label>一致性锚点<textarea value={selectedAsset.anchors} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, anchors: event.target.value }))} /></label>
            </div>
            {selectedAsset.category === '角色' && <button className="asset-voice-button" onClick={() => setVoiceOpen(true)}>音色配置 · {selectedAsset.voiceSampleIds?.length || 0}</button>}
          </aside>
        </div>
        {selectedAsset.category === '角色' && <div className="asset-slot-row">
          {(['面部特写图', '发型图', '服装资产图'] as AssetImageSlotType[]).map((slot) => (
            <button key={slot} className={selectedAsset.images.some((image) => image.slotType === slot) ? 'done' : ''} onClick={() => {
              const slotPrompt = slot === '面部特写图' ? selectedAsset.promptSet?.faceCloseupPrompt : slot === '发型图' ? selectedAsset.promptSet?.hairstylePrompt : selectedAsset.promptSet?.costumePrompt;
              setGenerationSlot(slot);
              setPromptText(slotPrompt || promptText);
              onAction(`已载入「${slot}」提示词，请确认后点击生成`);
            }}>{slot}<span>{selectedAsset.images.some((image) => image.slotType === slot) ? '已生成' : '待生成'}</span></button>
          ))}
          <button className="stitch" onClick={stitchCharacter}>一键拼接角色图</button>
        </div>}
        {(['角色', '场景', '素材'] as AssetCategory[]).includes(selectedAsset.category) && <section className="asset-main-prompt-editor">
          <header>
            <div>
              <b>{selectedAsset.category === '角色' ? '人物正面提示词' : selectedAsset.category === '场景' ? '场景提示词' : '图片提示词'}</b>
              <span>{selectedAsset.mjPrompt?.sourceShotNumbers?.length ? `来自分镜 ${selectedAsset.mjPrompt.sourceShotNumbers.join('、')}` : '资产库独立提示词'}</span>
            </div>
            <div className="asset-prompt-language" role="group" aria-label="提示词语言">
              <button className={assetPromptLanguage === 'zh' ? 'active' : ''} onClick={() => setAssetPromptLanguage('zh')}>中文</button>
              <button className={assetPromptLanguage === 'en' ? 'active' : ''} onClick={() => setAssetPromptLanguage('en')}>English</button>
            </div>
          </header>
          <textarea
            value={assetPromptEditorValue(selectedAsset, assetPromptLanguage)}
            onChange={(event) => updateSelectedAssetMjPrompt(assetPromptLanguage === 'zh' ? { chinese: event.target.value } : { english: event.target.value })}
            placeholder={selectedAsset.category === '角色'
              ? assetPromptLanguage === 'zh' ? '输入人物正面形象提示词' : 'Enter the front-view character prompt'
              : selectedAsset.category === '场景'
                ? assetPromptLanguage === 'zh' ? '输入场景提示词' : 'Enter the scene prompt'
                : assetPromptLanguage === 'zh' ? '输入图片提示词' : 'Enter the image prompt'}
          />
          <div className="asset-main-prompt-fields">
            <label>
              <span>生成参数</span>
              <input value={selectedAsset.mjPrompt?.parameters || defaultAssetPromptParameters(selectedAsset.category)} onChange={(event) => updateSelectedAssetMjPrompt({ parameters: event.target.value })} />
            </label>
            <label>
              <span>禁止项</span>
              <input value={selectedAsset.mjPrompt?.negative || ''} onChange={(event) => updateSelectedAssetMjPrompt({ negative: event.target.value })} placeholder="不希望出现在画面中的内容" />
            </label>
            <button className="mj-style-button" onClick={() => openMjStyleLibrary(
              { kind: 'asset', assetId: selectedAsset.id },
              selectedAsset.category === '角色' ? 'char' : selectedAsset.category === '场景' ? 'scene' : 'all',
            )}><LibraryBig size={16} />MJ 风格库</button>
          </div>
          <footer>
            <label><input type="checkbox" checked={selectedAsset.mjPrompt?.includeParameters || false} onChange={(event) => updateSelectedAssetMjPrompt({ includeParameters: event.target.checked })} />自动加入参数</label>
            <label><input type="checkbox" checked={selectedAsset.mjPrompt?.includeNegative || false} onChange={(event) => updateSelectedAssetMjPrompt({ includeNegative: event.target.checked })} />自动加入禁止项</label>
            <button onClick={() => {
              setPromptText(composeAssetPrompt(selectedAsset, assetPromptLanguage));
              onAction(`已将${assetPromptLanguage === 'zh' ? '中文' : '英文'}提示词载入生成区`);
            }}>载入生成区</button>
          </footer>
        </section>}
        <div className="asset-generator">
          <div className="asset-prompt-box">
            <button className="expand" onClick={() => setEditorOpen(true)}>放大</button>
            <textarea value={promptText} onChange={(event) => setPromptText(event.target.value)} placeholder="输入或调整资产生成提示词" />
          </div>
          <div className="asset-reference-tags">
            {selectedAsset.images.map((image) => <span key={image.id}>{image.slotType || image.name}</span>)}
          </div>
          <div className="asset-generate-controls">
            <button onClick={() => setReferenceOpen((open) => !open)}>+ 参考文件</button>
            <button onClick={() => {
              setPromptText(`${promptText}@`);
              setAtOpen(true);
            }}>@ 素材引用</button>
            <select value={styleId} onChange={(event) => setStyleId(event.target.value)}><option>项目锁定风格</option><option>复古科幻原子朋克</option><option>冷峻现实悬疑</option><option>日系清新</option></select>
            <select value={model} onChange={(event) => setModel(event.target.value)}><option>grsai gpt-image2api</option></select>
            <select value={ratio} onChange={(event) => setRatio(event.target.value)}>{['1:1', '3:4', '4:3', '9:16', '16:9', '21:9'].map((item) => <option key={item}>{item}</option>)}</select>
            <select value={quality} onChange={(event) => setQuality(event.target.value)}>{['标清', '高清', '超清', '2K', '4K'].map((item) => <option key={item}>{item}</option>)}</select>
            <button onClick={() => setPresetOpen((open) => !open)}>预设提示词</button>
            <span className="asset-credit">积分 {creditCost}</span>
            <button className="primary" disabled={sceneBlocked} title={sceneBlocked ? '前置图未生成' : ''} onClick={() => simulateImage(selectedAsset, generationSlot)}>生成</button>
          </div>
          {referenceOpen && <div className="asset-popover lower"><button onClick={() => openAssetImagePicker(selectedAsset)}>本地上传参考文件</button><button onClick={() => setAssetWindowOpen(true)}>资产库选择参考文件</button></div>}
          {atOpen && <div className="asset-popover lower ref">
            <b>已连接节点</b>
            {canvas.nodes.filter((node) => node.assetId === selectedAsset.id).map((node) => <button key={node.id} onClick={() => { setPromptText(promptText.replace(/@$/, `@${node.title}`)); setAtOpen(false); }}>{node.title}</button>)}
            <b>资产库素材</b>
            {library.slice(0, 8).map((asset) => <button key={asset.id} onClick={() => { setPromptText(promptText.replace(/@$/, `@${asset.name}`)); setAtOpen(false); }}>{asset.category} · {asset.name}</button>)}
          </div>}
          {presetOpen && <div className="asset-popover lower preset">{presetPrompts.map(([group, name, content]) => <button key={name} onClick={() => { setPromptText(`${promptText}\n${content}`.trim()); setPresetOpen(false); }}><b>{group}</b>{name}</button>)}</div>}
        </div>
        {metaEditorOpen && <div className="asset-modal-mask"><section className="asset-modal wide meta-editor">
          <h2>资产元数据</h2>
          <label>图片名称<input value={selectedAsset.name} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, name: event.target.value }))} /></label>
          <label>一级分类<select value={selectedAsset.categoryL1 || ''} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, categoryL1: event.target.value }))}><option>人物</option><option>空间</option><option>关键道具</option><option>素材</option></select></label>
          <label>二级分类<select value={selectedAsset.categoryL2 || ''} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, categoryL2: event.target.value }))}><option>主角</option><option>配角</option><option>反派</option><option>路人</option><option>外景</option><option>内景</option><option>关键道具</option></select></label>
          <div className="episode-checks">
            <b>出现集数</b>
            {['第1集', '第2集', '第3集', '第4集', '第5集'].map((episode) => (
              <label key={episode}><input type="checkbox" checked={(selectedAsset.episodeRefs || []).includes(episode)} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({
                ...asset,
                episodeRefs: event.target.checked ? Array.from(new Set([...(asset.episodeRefs || []), episode])) : (asset.episodeRefs || []).filter((item) => item !== episode),
              }))} />{episode}</label>
            ))}
          </div>
          <label>一致性锚点<textarea value={selectedAsset.anchors} onChange={(event) => updateAsset(selectedAsset.id, (asset) => ({ ...asset, anchors: event.target.value }))} /></label>
          {selectedAsset.category === '角色' && <button onClick={() => setVoiceOpen(true)}>打开音色配置</button>}
          <div className="asset-modal-actions"><button className="primary" onClick={() => setMetaEditorOpen(false)}>保存</button></div>
        </section></div>}
        {editorOpen && renderCropEditor(selectedAsset)}
        {lightboxOpen && <div className="asset-modal-mask" onClick={() => setLightboxOpen(false)}><section className="asset-lightbox">{activeImageUrl ? <img src={activeImageUrl} alt={selectedAsset.name} /> : <div className="asset-hero-image ready"><LineIcon name="monitor" size={72} /><b>{selectedAsset.name}</b></div>}</section></div>}
        {voiceOpen && <div className="asset-modal-mask"><section className="asset-modal"><h2>音色配置</h2><p>{selectedAsset.voiceConfig || '上传参考音色，后续可被音频模型卡引用。'}</p><button onClick={() => voiceInputRef.current?.click()}>上传音频</button><div className="asset-modal-actions"><button className="primary" onClick={() => setVoiceOpen(false)}>完成</button></div></section></div>}
        {angleOpen && <div className="asset-modal-mask"><section className="asset-modal wide"><h2>XYZ 角度变化</h2><div className="angle-preview" style={{ '--rx': `${angle.x}deg`, '--ry': `${angle.y}deg`, '--rz': `${angle.z}deg` } as CSSProperties}><div>{selectedAsset.name}</div></div>{(['x', 'y', 'z', 'focal', 'distance'] as const).map((key) => <label className="asset-slider" key={key}>{key}<input type="range" min={key === 'distance' ? 2 : -60} max={key === 'distance' ? 12 : key === 'focal' ? 80 : 60} value={angle[key]} onChange={(event) => setAngle((current) => ({ ...current, [key]: Number(event.target.value) }))} /><span>{angle[key]}</span></label>)}<div className="asset-modal-actions"><button onClick={() => setAngleOpen(false)}>取消</button><button className="primary" onClick={() => { applyDerivative('自选角度XYZ轴变化'); setAngleOpen(false); }}>确定角度</button></div></section></div>}
        {assetWindowOpen && <AssetMiniWindow assets={library} onClose={() => setAssetWindowOpen(false)} onPick={(asset) => { setPromptText(`${promptText}\n参考 @${asset.name}`.trim()); setAssetWindowOpen(false); }} />}
        {renderMjStyleLibrary()}
      </section>
    );
  }
  if (mode === 'canvas') {
    const selectedCanvasAsset = selectedAsset;
    const activeCanvasAssetIds = new Set(activeCanvasList?.assetIds || []);
    const activeCanvasNodeIds = new Set(activeCanvasList?.nodeIds || []);
    const hasScopedFreeNodes = Boolean(activeCanvasList?.nodeIds?.length);
    const visibleCanvasNodes = canvas.nodes.filter((node) => node.assetId ? activeCanvasAssetIds.has(node.assetId) : hasScopedFreeNodes ? activeCanvasNodeIds.has(node.id) : true);
    const visibleCanvasNodeIds = new Set(visibleCanvasNodes.map((node) => node.id));
    const selectedCanvasNode = visibleCanvasNodes.find((node) => node.id === selectedNodeIds[0])
      || visibleCanvasNodes.find((node) => node.assetId === selectedId)
      || visibleCanvasNodes.find((node) => node.assetId === selectedCanvasAsset?.id);
    const selectedNodeAsset = selectedCanvasNode?.assetId ? library.find((asset) => asset.id === selectedCanvasNode.assetId) : undefined;
    const selectedImageNode = selectedCanvasNode?.type === '图片' && !selectedCanvasNode.assetId ? selectedCanvasNode : undefined;
    const selectedImageParams = selectedImageNode
      ? { ...defaultNodeParams('图片'), ...(selectedImageNode.params || {}) }
      : undefined;
    const selectedGeneratorAsset = selectedNodeAsset && ['角色', '场景', '素材'].includes(selectedNodeAsset.category)
      ? selectedNodeAsset
      : undefined;
    const generatorMjParameters = selectedImageNode
      ? selectedImageParams?.mjParameters || ''
      : selectedGeneratorAsset?.mjPrompt?.parameters || (selectedGeneratorAsset ? defaultAssetPromptParameters(selectedGeneratorAsset.category) : '');
    const generatorMjNegative = selectedImageNode
      ? selectedImageParams?.mjNegative || ''
      : selectedGeneratorAsset?.mjPrompt?.negative || '';
    const generatorPrompt = selectedImageNode ? selectedImageNode.prompt || '' : promptText;
    const updateGeneratorPrompt = (value: string) => {
      if (selectedImageNode) updateCanvasNode(selectedImageNode.id, (node) => ({ ...node, prompt: value }));
      else setPromptText(value);
    };
    const editorSourceNode = editorSourceNodeId
      ? canvas.nodes.find((node) => node.id === editorSourceNodeId && node.type === '图片' && !node.assetId)
      : undefined;
    const editorSourceAsset: FilmAsset | undefined = editorSourceNode ? {
      id: `canvas-image-${editorSourceNode.id}`,
      projectId: project.localId,
      category: '素材',
      cardType: '素材卡',
      name: editorSourceNode.title,
      status: '已生成',
      images: editorSourceNode.result?.url ? [{
        id: `canvas-image-source-${editorSourceNode.id}`,
        url: editorSourceNode.result.url,
        source: '画布',
        isPrimary: true,
        slotType: '衍生图',
        name: editorSourceNode.title,
      }] : [],
      anchors: editorSourceNode.prompt || '画布图片节点',
      promptDraft: editorSourceNode.prompt,
      expert: '-',
    } : undefined;
    const selectedNodeSize = selectedCanvasNode ? canvasNodeSize(selectedCanvasNode) : { width: 180, height: 150 };
    const selectedNodeWidth = selectedNodeSize.width;
    const selectedNodeHeight = selectedNodeSize.height;
    const selectedNodeScreenCenter = selectedCanvasNode ? canvasPan.x + (selectedCanvasNode.x + selectedNodeWidth / 2) * canvasScale : 0;
    const selectedNodeScreenTop = selectedCanvasNode ? canvasPan.y + selectedCanvasNode.y * canvasScale : 0;
    const selectedNodeScreenBottom = selectedCanvasNode ? canvasPan.y + (selectedCanvasNode.y + selectedNodeHeight) * canvasScale : 0;
    const viewportWidth = typeof window === 'undefined' ? 1440 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 900 : window.innerHeight;
    const generatorDockWidth = Math.min(900, viewportWidth - 64);
    const generatorDockHeight = 410;
    const generatorDockLeft = Math.min(
      viewportWidth - generatorDockWidth / 2 - 16,
      Math.max(generatorDockWidth / 2 + 16, selectedNodeScreenCenter),
    );
    const generatorDockTop = selectedNodeScreenBottom + 12 + generatorDockHeight <= viewportHeight - 16
      ? selectedNodeScreenBottom + 12
      : Math.max(76, selectedNodeScreenTop - generatorDockHeight - 12);
    const toolbarStyle: CSSProperties | undefined = selectedCanvasNode ? {
      left: selectedNodeScreenCenter,
      top: Math.max(76, selectedNodeScreenTop - 58),
    } : undefined;
    const dockStyle: CSSProperties | undefined = selectedCanvasNode ? {
      left: generatorDockLeft,
      top: generatorDockTop,
    } : undefined;
    return (
      <section className="asset-canvas-workspace">
        <input ref={importInputRef} className="script-hidden-file" type="file" accept="image/*" onChange={(event) => { addImportedFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
        <input ref={voiceInputRef} className="script-hidden-file" type="file" accept="audio/*" onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file || !selectedCanvasAsset) return;
          updateAsset(selectedCanvasAsset.id, (asset) => ({ ...asset, voiceSampleIds: [...(asset.voiceSampleIds || []), file.name], voiceConfig: `已绑定 ${file.name}` }), `已上传「${selectedCanvasAsset.name}」参考音色`);
        }} />
        <div className="asset-canvas-top">
          <button className="canvas-back" onClick={() => { setMode('list'); onCanvasListRoute(); }}>←</button>
          <div><b>{activeCanvasList?.title || '自由画布'}</b><span>{project.title} · {project.style} · {project.ratio} · 积分 128</span></div>
          <button onClick={() => { setMode('list'); onCanvasListRoute(); }}>画布列表</button>
          <button onClick={() => setAssetWindowOpen(true)}>资产库</button>
          <button onClick={() => {
            autoLayoutVisibleCanvas();
          }}>整理画布</button>
          <button onClick={() => setCanvasScale((value) => Math.max(0.45, Number((value - 0.1).toFixed(2))))}>-</button>
          <span>{Math.round(canvasScale * 100)}%</span>
          <button onClick={() => setCanvasScale((value) => Math.min(1.8, Number((value + 0.1).toFixed(2))))}>+</button>
        </div>
        <div
          ref={canvasElementRef}
          className={`asset-canvas ${draggingNode || draggingGroup || resizingGroup ? 'dragging' : ''} ${panningCanvas ? 'panning' : ''}`}
          onPointerDown={(event) => {
            startCanvasPan(event);
            startCanvasSelection(event);
          }}
          onWheel={zoomCanvas}
          onPointerMove={(event) => {
            dragCanvasNode(event);
            dragCanvasGroup(event);
            resizeCanvasGroup(event);
            dragFreeConnection(event);
            panCanvas(event);
            dragCanvasSelection(event);
          }}
          onMouseMove={dragFreeConnection}
          onPointerUp={(event) => {
            stopFreeConnection(event);
            stopNodeDrag();
            stopGroupDrag();
            stopGroupResize();
            stopCanvasPan();
            stopCanvasSelection(visibleCanvasNodes);
          }}
          onMouseUp={stopFreeConnection}
          onPointerCancel={() => {
            connectionDraftRef.current = null;
            setConnectionDraft(null);
            stopNodeDrag();
            stopGroupDrag();
            stopGroupResize();
            stopCanvasPan();
            setSelectionBox(null);
          }}
          onContextMenu={(event) => openCanvasContextMenu(event, visibleCanvasNodes)}
        >
          {selectedCanvasNode && (selectedCanvasNode.assetId || selectedCanvasNode.type === '图片') && (
            <div className="canvas-context-toolbar" style={toolbarStyle}>
              {canvasToolbarActions(selectedCanvasNode).map(({ label, icon, handler }) => (
                <button key={label} onClick={handler} title={label} aria-label={label}>
                  <LineIcon name={icon} size={18} />
                </button>
              ))}
            </div>
          )}
          {selectedCanvasNode && !selectedCanvasNode.assetId && selectedCanvasNode.type !== '图片' && (
            <div className="canvas-context-toolbar" style={toolbarStyle}>
              <button onClick={() => deleteCanvasNode(selectedCanvasNode)} title="删除节点" aria-label="删除节点">
                <Trash2 size={18} />
              </button>
            </div>
          )}
          <div className="asset-magnet">
            <button onClick={() => setNewNodeOpen((open) => !open)}>+</button>
            <button onClick={() => setAssetWindowOpen(true)}>库</button>
            <button onClick={() => onAction('帮助：支持缩放、平移、框选、多选、小地图、自动保存。')}>?</button>
          </div>
          {newNodeOpen && <div className="new-node-menu">{(['新建角色', '新建场景', '新建道具', '新建文本', '新建图片', '视频', '音频', '3D导演台', '图片宫格组装'] as const).map((item) => <button key={item} onClick={() => {
            if (item === '新建角色' || item === '新建场景' || item === '新建道具') createCanvasAssetCard(item === '新建角色' ? '角色' : item === '新建场景' ? '场景' : '道具');
            else createCanvasNode(item.replace('新建', '') as CanvasNodeKind);
          }}>{item}</button>)}</div>}
          {connectionMenu && <div className="canvas-context-menu connection-node-menu" style={{ left: connectionMenu.x, top: connectionMenu.y }}>
            <b>{connectionMenu.side === 'left' ? '左侧连接参考' : '右侧连接生成'}</b>
            {(['新建角色', '新建场景', '新建道具', '新建文本', '新建图片', '视频', '音频', '3D导演台', '图片宫格组装'] as const).map((item) => {
              const sourceNode = canvas.nodes.find((node) => node.id === connectionMenu.nodeId);
              return <button key={item} onClick={() => sourceNode && createConnectedNode(sourceNode, connectionMenu.side, item)}>{item}</button>;
            })}
          </div>}
          {canvasContextMenu && <div className="canvas-context-menu" style={{ left: canvasContextMenu.x, top: canvasContextMenu.y }}>
            {(canvasContextMenu.mode === 'node' || canvasContextMenu.mode === 'selection') && (
              <>
                <button onClick={() => createCanvasGroup(lastSelectionBox || undefined)}>新建分组</button>
                {selectedNodeIds.length > 0 && <button onClick={() => {
                  const targetNodes = visibleCanvasNodes.filter((node) => selectedNodeIds.includes(node.id));
                  if (!targetNodes.length) return;
                  const nextCanvas = {
                    ...canvas,
                    nodes: canvas.nodes.map((node) => {
                      const index = targetNodes.findIndex((item) => item.id === node.id);
                      return index >= 0 ? { ...node, x: (lastSelectionBox?.x || targetNodes[0].x) + (index % 3) * 230, y: (lastSelectionBox?.y || targetNodes[0].y) + Math.floor(index / 3) * 160 } : node;
                    }),
                  };
                  setCanvas(nextCanvas);
                  persist(library, nextCanvas);
                  setCanvasContextMenu(null);
                  onAction('已整理选中节点');
                }}>整理选中</button>}
              </>
            )}
            {canvasContextMenu.mode === 'background' && (
              <>
                <button onClick={() => createCanvasGroup(lastSelectionBox || { x: canvasContextMenu.worldX, y: canvasContextMenu.worldY, width: 420, height: 260 }, [])}>新建分组</button>
                {(['新建角色', '新建场景', '新建道具', '新建文本', '新建图片', '视频', '音频', '3D导演台', '图片宫格组装'] as const).map((item) => <button key={item} onClick={() => createNodeFromMenu(item)}>{item}</button>)}
              </>
            )}
          </div>}
          <div className="asset-canvas-world" style={{ transform: `translate(${canvasPan.x}px, ${canvasPan.y}px) scale(${canvasScale})` }}>
          {selectionBox && <div className="canvas-selection-box" style={{ left: selectionBox.x, top: selectionBox.y, width: selectionBox.width, height: selectionBox.height }} />}
          {canvas.groups.map((group) => (
            <div
              className={`canvas-group ${draggingGroup?.id === group.id ? 'dragging' : ''} ${resizingGroup?.id === group.id ? 'resizing' : ''}`}
              key={group.id}
              style={{ background: group.color, left: group.x ?? 88, top: group.y ?? 70, width: group.width ?? 820, height: group.height ?? 330 }}
              onPointerDown={(event) => startGroupDrag(event, group)}
            >
              {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as CanvasGroupResizeDirection[]).map((direction) => (
                <i
                  className={`canvas-group-resize ${direction}`}
                  key={direction}
                  onPointerDown={(event) => startGroupResize(event, group, direction)}
                />
              ))}
              <button
                className="canvas-delete-x group-delete"
                title="删除分组"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  deleteCanvasGroup(group);
                }}
              >×</button>
              <div className="canvas-group-tools">
                <input value={group.name} onChange={(event) => {
                  const nextCanvas = { ...canvas, groups: canvas.groups.map((item) => item.id === group.id ? { ...item, name: event.target.value } : item) };
                  setCanvas(nextCanvas);
                  persist(library, nextCanvas);
                }} />
                <input type="color" value={group.color} onChange={(event) => {
                  const nextCanvas = { ...canvas, groups: canvas.groups.map((item) => item.id === group.id ? { ...item, color: event.target.value } : item) };
                  setCanvas(nextCanvas);
                  persist(library, nextCanvas);
                }} />
                <select value={group.layout} onChange={(event) => {
                  const nextCanvas = { ...canvas, groups: canvas.groups.map((item) => item.id === group.id ? { ...item, layout: event.target.value as AssetCanvasGroup['layout'] } : item) };
                  setCanvas(nextCanvas);
                  persist(library, nextCanvas);
                }}><option>自由</option><option>横向排列</option><option>纵向排列</option><option>网格排列</option></select>
                <button onClick={() => layoutGroupNodes(group)}>整理组内</button>
                <button onClick={() => {
                  const nextCanvas = { ...canvas, groups: canvas.groups.filter((item) => item.id !== group.id), nodes: canvas.nodes.map((node) => node.groupId === group.id ? { ...node, groupId: undefined } : node) };
                  setCanvas(nextCanvas);
                  persist(library, nextCanvas);
                }}>解组</button>
              </div>
            </div>
          ))}
          {canvas.edges.filter((edge) => visibleCanvasNodeIds.has(edge.from) && visibleCanvasNodeIds.has(edge.to)).map((edge) => {
            const from = canvas.nodes.find((node) => node.id === edge.from);
            const to = canvas.nodes.find((node) => node.id === edge.to);
            if (!from || !to) return null;
            const fromPort = canvasNodePortPoint(from, 'right');
            const toPort = canvasNodePortPoint(to, 'left');
            const x1 = fromPort.x;
            const y1 = fromPort.y;
            const x2 = toPort.x;
            const y2 = toPort.y;
            const curve = canvasConnectionCurve(x1, y1, x2, y2);
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const selectEdge = () => {
              setSelectedEdgeId(edge.id);
              setSelectedNodeIds([]);
              setConnectionMenu(null);
              setCanvasContextMenu(null);
            };
            return [
                <svg
                  key={`${edge.id}-line`}
                  className={`asset-edge ${selectedEdgeId === edge.id ? 'selected' : ''}`}
                  style={{ left: curve.left, top: curve.top, width: curve.width, height: curve.height }}
                  viewBox={`0 0 ${curve.width} ${curve.height}`}
                  aria-hidden="true"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectEdge();
                  }}
                >
                  <path
                    className="asset-edge-hit"
                    d={curve.path}
                    onPointerDown={(event) => event.stopPropagation()}
                    onPointerUp={(event) => {
                      event.stopPropagation();
                      selectEdge();
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      selectEdge();
                    }}
                  />
                  <path className="asset-edge-line" d={curve.path} />
                </svg>,
                <button
                  key={`${edge.id}-select`}
                  className="edge-select-hit"
                  style={{ left: midX - 16, top: midY - 16 }}
                  title="选择连线"
                  aria-label="选择连线"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectEdge();
                  }}
                />,
                <button
                  key={`${edge.id}-delete`}
                  className={`canvas-delete-x edge-delete ${selectedEdgeId === edge.id ? 'visible' : ''}`}
                  style={{ left: midX - 11, top: midY - 11 }}
                  title="删除连线"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    deleteCanvasEdge(edge.id);
                  }}
                >×</button>,
              ];
          })}
          {connectionDraft && (() => {
            const curve = canvasConnectionCurve(connectionDraft.startX, connectionDraft.startY, connectionDraft.x, connectionDraft.y);
            return <svg
              className="asset-edge draft"
              style={{ left: curve.left, top: curve.top, width: curve.width, height: curve.height }}
              viewBox={`0 0 ${curve.width} ${curve.height}`}
            ><path className="asset-edge-line" d={curve.path} /></svg>;
          })()}
          {visibleCanvasNodes.map((node) => {
            const nodeAsset = node.assetId ? library.find((asset) => asset.id === node.assetId) : undefined;
            const isAssetCard = !!nodeAsset;
            const mainImage = nodeAsset?.images.find((image) => image.isPrimary) || nodeAsset?.images[0];
            const mainImageUrl = assetImagePreviewUrl(mainImage);
            const nodeParams = { ...defaultNodeParams(node.type), ...(node.params || {}) };
            const connectedAssets = connectedAssetsForNode(node);
            return (
              <article
                className={`asset-node ${isAssetCard || node.type === '图片' ? 'asset-canvas-card' : ''} ${node.type} ${node.assetId === selectedId || selectedNodeIds.includes(node.id) ? 'focused' : ''} ${draggingNode?.id === node.id ? 'dragging' : ''}`}
                key={node.id}
                data-node-id={node.id}
                style={{ left: node.x, top: node.y }}
                onPointerDown={(event) => startNodeDrag(event, node)}
              >
                <button
                  className="canvas-delete-x node-delete"
                  title="删除卡"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    deleteCanvasNode(node);
                  }}
                >×</button>
                {!isAssetCard && (
                  <>
                    <button className="canvas-port left" onPointerDown={(event) => startFreeConnection(event, node, 'left')} onPointerMove={dragFreeConnection} onMouseMove={dragFreeConnection} onPointerUp={stopFreeConnection} onMouseUp={stopFreeConnection} onPointerCancel={() => { connectionDraftRef.current = null; setConnectionDraft(null); }} onClick={(event) => openConnectionMenu(event, node, 'left')}>+</button>
                    <button className="canvas-port right" onPointerDown={(event) => startFreeConnection(event, node, 'right')} onPointerMove={dragFreeConnection} onMouseMove={dragFreeConnection} onPointerUp={stopFreeConnection} onMouseUp={stopFreeConnection} onPointerCancel={() => { connectionDraftRef.current = null; setConnectionDraft(null); }} onClick={(event) => openConnectionMenu(event, node, 'right')}>+</button>
                  </>
                )}
                {nodeAsset ? (
                  <>
                    <div className="canvas-node-label"><span>{nodeAsset.category}</span>{nodeAsset.name}</div>
                    <button className="canvas-port left" onPointerDown={(event) => startFreeConnection(event, node, 'left')} onPointerMove={dragFreeConnection} onMouseMove={dragFreeConnection} onPointerUp={stopFreeConnection} onMouseUp={stopFreeConnection} onPointerCancel={() => { connectionDraftRef.current = null; setConnectionDraft(null); }} onClick={(event) => openConnectionMenu(event, node, 'left')}>+</button>
                    <button className="canvas-port right" onPointerDown={(event) => startFreeConnection(event, node, 'right')} onPointerMove={dragFreeConnection} onMouseMove={dragFreeConnection} onPointerUp={stopFreeConnection} onMouseUp={stopFreeConnection} onPointerCancel={() => { connectionDraftRef.current = null; setConnectionDraft(null); }} onClick={(event) => openConnectionMenu(event, node, 'right')}>+</button>
                    <div className={`canvas-card-visual ${mainImage ? 'ready' : ''} ${mainImageUrl ? 'has-image' : ''}`}>
                      {mainImageUrl
                        ? <img src={mainImageUrl} alt={mainImage?.name || nodeAsset.name} draggable={false} />
                        : <><LineIcon name={nodeAsset.category === '角色' ? 'users' : 'monitor'} size={44} /><strong>{mainImage?.name || `${nodeAsset.category}主图待生成`}</strong><small>{nodeAsset.category === '角色' ? '面部/发型/服装三槽位' : nodeAsset.category === '场景' ? '空间结构/光影/机位参考' : '外形材质/使用痕迹/参考素材'}</small></>}
                    </div>
                    <div className="canvas-card-meta">
                      <b>{nodeAsset.name}-{nodeAsset.categoryL2 || nodeAsset.categoryL1 || '基础形象'}</b>
                      <span>{nodeAsset.category === '素材' ? '素材收纳：自由引用' : `出现集数：${nodeAsset.episodeRefs?.join('、') || '第 1 集'}`}</span>
                    </div>
                    <div className="canvas-card-actions">
                      <button className="canvas-card-upload-action" title="上传主图" aria-label="上传主图" onClick={() => openAssetImagePicker(nodeAsset)}>↑</button>
                      {nodeAsset.category === '角色' && <button onClick={() => setVoiceOpen(true)}>音色</button>}
                      <button onClick={() => openAsset(nodeAsset)}>详情</button>
                      <button title="更多衍生图" onClick={() => setDerivativeOpen((open) => !open)}>...</button>
                    </div>
                    {derivativeOpen && node.assetId === selectedId && (
                      <div className="canvas-card-more-menu">
                        {(nodeAsset.category === '场景' ? ['场景九宫格不同机位', '自选角度XYZ轴变化'] : ['角色三视图', '角色特写图', '表情九宫格', '服装资产图']).map((item) => (
                          <button key={item} onClick={() => item === '自选角度XYZ轴变化' ? setAngleOpen(true) : applyDerivative(item)}>{item}</button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {node.type !== '图片' && (node.type === '文本'
                      ? <input
                        className="canvas-node-title-input"
                        value={node.title}
                        onPointerDown={(event) => event.stopPropagation()}
                        onChange={(event) => updateCanvasNode(node.id, (item) => ({ ...item, title: event.target.value }))}
                        aria-label={`${node.type}节点标题`}
                      />
                      : <b>{node.title}</b>)}
                    {node.type !== '图片' && <span>{node.type}</span>}
                    {node.type === '文本' && <div
                      className="function-node-body canvas-text-node-editor"
                      style={{ background: nodeParams.backgroundColor || '#ffffff' }}
                    >
                      <textarea
                        value={nodeParams.text || ''}
                        placeholder="输入文本内容"
                        style={{
                          color: nodeParams.textColor || '#111827',
                          fontSize: nodeParams.fontSize || 16,
                          textAlign: (nodeParams.textAlign || 'left') as CSSProperties['textAlign'],
                        }}
                        onChange={(event) => updateCanvasNodeParams(node.id, { text: event.target.value })}
                        aria-label="文本节点内容"
                      />
                      <div className="canvas-text-node-controls">
                        <label title="字号">字号<input type="number" min={10} max={72} value={nodeParams.fontSize || 16} onChange={(event) => updateCanvasNodeParams(node.id, { fontSize: Number(event.target.value) })} /></label>
                        <label title="文字颜色">文字<input type="color" value={nodeParams.textColor || '#111827'} onChange={(event) => updateCanvasNodeParams(node.id, { textColor: event.target.value })} /></label>
                        <label title="背景颜色">背景<input type="color" value={nodeParams.backgroundColor || '#ffffff'} onChange={(event) => updateCanvasNodeParams(node.id, { backgroundColor: event.target.value })} /></label>
                        <select aria-label="文本对齐" value={nodeParams.textAlign || 'left'} onChange={(event) => updateCanvasNodeParams(node.id, { textAlign: event.target.value })}>
                          <option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option>
                        </select>
                      </div>
                    </div>}
                    {node.type === '视频' && <div className="function-node-body rich">
                      <small>Seedance2 · 视频生成卡</small>
                      <label>模型<select value={nodeParams.model || 'Seedance2'} onChange={(event) => updateCanvasNodeParams(node.id, { model: event.target.value })}><option>Seedance2</option><option>Seedance2 Pro</option></select></label>
                      <label>比例<select value={nodeParams.ratio || '16:9'} onChange={(event) => updateCanvasNodeParams(node.id, { ratio: event.target.value })}>{['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map((item) => <option key={item}>{item}</option>)}</select></label>
                      <label>风格<select value={nodeParams.styleId || '项目锁定风格'} onChange={(event) => updateCanvasNodeParams(node.id, { styleId: event.target.value })}><option>项目锁定风格</option><option>复古科幻原子朋克</option><option>冷峻现实悬疑</option><option>电影感光影</option></select></label>
                      <label>模式<select value={nodeParams.mode || '全能参考'} onChange={(event) => updateCanvasNodeParams(node.id, { mode: event.target.value })}><option>全能参考</option><option>首尾帧</option><option>单图模式</option></select></label>
                      <label>时长<select value={nodeParams.duration || '15s'} onChange={(event) => updateCanvasNodeParams(node.id, { duration: event.target.value })}><option>5s</option><option>8s</option><option>10s</option><option>15s</option></select></label>
                      <label>清晰度<select value={nodeParams.quality || '1080p'} onChange={(event) => updateCanvasNodeParams(node.id, { quality: event.target.value })}><option>720p</option><option>1080p</option><option>4K</option></select></label>
                      <label>运镜库<select value={nodeParams.cameraMove || '推近'} onChange={(event) => updateCanvasNodeParams(node.id, { cameraMove: event.target.value })}><option>固定</option><option>推近</option><option>拉远</option><option>横移</option><option>跟拍</option><option>摇镜</option><option>升降</option><option>环绕</option><option>压迫式推进</option><option>悬疑慢移</option><option>低机位跟拍 + 末尾抬升</option></select></label>
                      <label>预设<select value={nodeParams.presetPrompt || '电影感镜头'} onChange={(event) => updateCanvasNodeParams(node.id, { presetPrompt: event.target.value })}><option>电影感镜头</option><option>慢推 + 轻微手持</option><option>远景横移 + 人物入画</option><option>梦境漂浮</option></select></label>
                      <label>参考<select value={nodeParams.referenceSource || '资产库参考'} onChange={(event) => updateCanvasNodeParams(node.id, { referenceSource: event.target.value })}><option>资产库参考</option><option>本地上传</option><option>首尾帧素材</option><option>所连节点自动引用</option></select></label>
                      <em>积分预估：{nodeParams.quality === '4K' ? 12 : nodeParams.quality === '1080p' ? 8 : 5}</em>
                    </div>}
                    {node.type === '音频' && <div className="function-node-body rich">
                      <small>音频模型卡 · 后端 API</small>
                      <label>模型<select value={nodeParams.model || 'Audio API 预留'} onChange={(event) => updateCanvasNodeParams(node.id, { model: event.target.value })}><option>Audio API 预留</option><option>对白生成</option><option>环境声生成</option></select></label>
                      <label>类型<select value={nodeParams.audioType || '角色对白'} onChange={(event) => updateCanvasNodeParams(node.id, { audioType: event.target.value })}><option>角色对白</option><option>旁白</option><option>环境声</option><option>音效</option><option>配乐</option></select></label>
                      <label>参考音色<select value={nodeParams.voiceSource || '从角色音色选择'} onChange={(event) => updateCanvasNodeParams(node.id, { voiceSource: event.target.value })}><option>从角色音色选择</option><option>本地音频</option><option>资产库音频</option></select></label>
                      <label>声音风格<select value={nodeParams.soundStyle || '项目声音风格'} onChange={(event) => updateCanvasNodeParams(node.id, { soundStyle: event.target.value })}><option>项目声音风格</option><option>低沉克制</option><option>紧张压迫</option><option>明亮自然</option><option>环境氛围</option></select></label>
                      <label>时长<input type="number" min={1} max={120} value={nodeParams.durationSec || 8} onChange={(event) => updateCanvasNodeParams(node.id, { durationSec: Number(event.target.value) })} /></label>
                      <label>情绪<select value={nodeParams.emotion || '自然'} onChange={(event) => updateCanvasNodeParams(node.id, { emotion: event.target.value })}><option>自然</option><option>紧张</option><option>低沉</option><option>明亮</option></select></label>
                      <label>语速<input type="range" min={0.5} max={1.8} step={0.1} value={nodeParams.speed || 1} onChange={(event) => updateCanvasNodeParams(node.id, { speed: Number(event.target.value) })} /></label>
                      <label>音量<input type="range" min={0} max={100} value={nodeParams.volume || 80} onChange={(event) => updateCanvasNodeParams(node.id, { volume: Number(event.target.value) })} /></label>
                      <label>循环<input type="checkbox" checked={Boolean(nodeParams.loop)} onChange={(event) => updateCanvasNodeParams(node.id, { loop: event.target.checked })} /></label>
                      <label>预设<select value={nodeParams.presetPrompt || '自然对白'} onChange={(event) => updateCanvasNodeParams(node.id, { presetPrompt: event.target.value })}><option>自然对白</option><option>紧张脚步声</option><option>远处城市环境声</option><option>低频悬疑铺底</option></select></label>
                      <textarea value={nodeParams.text || node.prompt || ''} onChange={(event) => updateCanvasNodeParams(node.id, { text: event.target.value })} />
                    </div>}
                    {node.type === '3D导演台' && <div className="function-node-body">
                      <small>完整 3D 导演台 · 项目内嵌保存</small>
                      <em>{node.directorDeskProject ? `已保存 ${node.directorDeskProject.objects.length} 个对象 / ${node.directorDeskProject.cameras.length} 个机位` : '打开后会把 3D 场景写入当前画布节点'}</em>
                    </div>}
                    {node.type === '图片宫格组装' && <div className="function-node-body rich grid-node-preview">
                      <small>输入型宫格卡</small>
                      <label>行<input type="number" value={nodeParams.rows || 3} min={1} max={6} onChange={(event) => updateCanvasNodeParams(node.id, { rows: Number(event.target.value) })} /></label>
                      <label>列<input type="number" value={nodeParams.columns || 3} min={1} max={6} onChange={(event) => updateCanvasNodeParams(node.id, { columns: Number(event.target.value) })} /></label>
                      <label>间距<input type="number" min={0} max={40} value={nodeParams.gap || 8} onChange={(event) => updateCanvasNodeParams(node.id, { gap: Number(event.target.value) })} /></label>
                      <label>外边距<input type="number" min={0} max={60} value={nodeParams.padding || 12} onChange={(event) => updateCanvasNodeParams(node.id, { padding: Number(event.target.value) })} /></label>
                      <label>背景<input type="color" value={nodeParams.backgroundColor || '#000000'} onChange={(event) => updateCanvasNodeParams(node.id, { backgroundColor: event.target.value })} /></label>
                      <label>适配<select value={nodeParams.fit || '填满'} onChange={(event) => updateCanvasNodeParams(node.id, { fit: event.target.value })}><option>填满</option><option>完整显示</option><option>居中裁切</option></select></label>
                      <div
                        style={{
                          gridTemplateColumns: `repeat(${nodeParams.columns || 3}, 1fr)`,
                          gap: nodeParams.gap || 8,
                          padding: nodeParams.padding || 12,
                          background: nodeParams.backgroundColor || '#000000',
                        }}
                      >
                        {Array.from({ length: Math.max(1, Number(nodeParams.rows || 3) * Number(nodeParams.columns || 3)) }, (_, index) => {
                          const total = Math.max(1, Number(nodeParams.rows || 3) * Number(nodeParams.columns || 3));
                          const order = nodeParams.gridOrder?.length === total ? nodeParams.gridOrder : Array.from({ length: total }, (_item, orderIndex) => orderIndex);
                          return (
                            <i
                              draggable
                              key={`${index}-${order[index]}`}
                              title={`格子 ${order[index] + 1}`}
                              onDragStart={(event) => event.dataTransfer.setData('text/plain', String(index))}
                              onDragOver={(event) => event.preventDefault()}
                              onDrop={(event) => {
                                event.preventDefault();
                                const fromIndex = Number(event.dataTransfer.getData('text/plain'));
                                if (Number.isFinite(fromIndex) && fromIndex !== index) swapGridCells(node, fromIndex, index);
                              }}
                            >{order[index] + 1}</i>
                          );
                        })}
                      </div>
                      <em>连接图片后按连线顺序入格，空格默认黑色；格子换位/缩放参数已预留保存。</em>
                    </div>}
                    {node.type === '输出型宫格卡' && <div className="function-node-body rich grid-node-preview">
                      <small>宫格裁剪输出</small>
                      <div><i /><i /><i /><i /></div>
                      <em>单格输出 · 全部输出 · 打包下载</em>
                    </div>}
                    {node.type === '图片' && <>
                      <div className={`canvas-card-visual canvas-image-card-visual ${node.result?.url ? 'ready' : ''}`}>
                        <img src={node.result?.url || BLANK_CANVAS_IMAGE_URL} alt={node.title} draggable={false} />
                      </div>
                      <div className="canvas-card-meta canvas-image-card-meta">
                        <input
                          className="canvas-node-title-input"
                          value={node.title}
                          onPointerDown={(event) => event.stopPropagation()}
                          onChange={(event) => updateCanvasNode(node.id, (item) => ({ ...item, title: event.target.value }))}
                          aria-label="图片节点标题"
                        />
                        <span>{node.result?.usedWhiteBackground ? '白色背景' : node.result?.fileName || node.result?.cameraName || '画布图片'}</span>
                      </div>
                      <div className="canvas-card-actions canvas-image-card-actions" onPointerDown={(event) => event.stopPropagation()}>
                        <label className="canvas-card-upload-action canvas-card-upload-label" title="上传图片" aria-label="上传图片">
                          ↑
                          <input type="file" accept="image/*" onChange={(event) => uploadCanvasImageNode(node.id, event.target.files?.[0])} />
                        </label>
                        <button
                          type="button"
                          title="更多"
                          aria-label="更多"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedId(node.id);
                            setSelectedNodeIds([node.id]);
                            setImageNodeMenuId((current) => current === node.id ? '' : node.id);
                          }}
                        >...</button>
                      </div>
                      {imageNodeMenuId === node.id && <div className="canvas-card-more-menu canvas-image-more-menu" onPointerDown={(event) => event.stopPropagation()}>
                        <button type="button" onClick={() => { resetCanvasImageNode(node.id); setImageNodeMenuId(''); }}>恢复白色背景</button>
                        <button type="button" onClick={() => { deleteCanvasNode(node); setImageNodeMenuId(''); }}>删除节点</button>
                      </div>}
                    </>}
                    {node.type !== '图片' && <div className="function-node-actions" onPointerDown={(event) => event.stopPropagation()}>
                      <button onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                        event.stopPropagation();
                        if (node.type === '3D导演台') {
                          setDirectorDeskNode(node);
                          onAction(`已打开「${node.title}」内嵌3D导演台`);
                          return;
                        }
                        node.assetId ? openAsset(library.find((asset) => asset.id === node.assetId) || library[0]) : onAction(`已打开${node.type}卡设置`);
                      }}>{node.type === '3D导演台' ? '打开' : '设置'}</button>
                      {node.type === '视频' && <button onClick={() => { setPromptText(`${node.prompt || ''}\n根据所连角色/场景/道具、项目风格和运镜库生成视频提示词草稿。`.trim()); onAction('已生成视频提示词草稿，等待用户确认生成'); }}>提示词</button>}
                      {node.type === '输出型宫格卡' && <button onClick={() => onAction('已输出选中宫格图片')}>单格输出</button>}
                      {node.type === '输出型宫格卡' && <button onClick={() => onAction('已一键输出全部宫格图片')}>全部输出</button>}
                      {node.type === '输出型宫格卡' && <button onClick={() => onAction('已打包下载选中宫格图片')}>打包下载</button>}
                      {node.type === '输出型宫格卡' && <button onClick={() => onAction('已发送单格图片到资产库素材')}>入资产库</button>}
                      {['视频', '音频', '3D导演台', '图片宫格组装', '输出型宫格卡'].includes(node.type) && (
                        <button disabled={node.runStatus === 'running'} onClick={() => runCanvasFunctionNode(node)}>{node.runStatus === 'running' ? '执行中' : '执行'}</button>
                      )}
                    </div>}
                    {node.runMessage && node.type !== '图片' && <small className={`node-run-message ${node.runStatus || 'idle'}`}>{node.runMessage}</small>}
                  </>
                )}
              </article>
            );
          })}
          </div>
          {(selectedNodeAsset || selectedImageNode) && (
            <section className="canvas-generator-dock" style={dockStyle}>
              <textarea
                value={generatorPrompt}
                onChange={(event) => updateGeneratorPrompt(event.target.value)}
                placeholder={selectedImageNode
                  ? '输入图片生成提示词，可描述主体、场景、构图、光影与材质'
                  : selectedNodeAsset?.category === '角色'
                    ? '描述你想要生成的画面内容，@引用素材'
                    : '输入场景生成提示词，描述空间、天气、光影、材质和机位'}
              />
              {(selectedImageNode || selectedGeneratorAsset) && <div className="canvas-mj-fields">
                <label><span>参数</span><input
                  value={generatorMjParameters}
                  onChange={(event) => selectedImageNode
                    ? updateCanvasNodeParams(selectedImageNode.id, { mjParameters: event.target.value })
                    : selectedGeneratorAsset && updateAssetMjPrompt(selectedGeneratorAsset.id, { parameters: event.target.value })}
                /></label>
                <label><span>禁止项</span><input
                  value={generatorMjNegative}
                  placeholder="不希望出现在画面中的内容"
                  onChange={(event) => selectedImageNode
                    ? updateCanvasNodeParams(selectedImageNode.id, { mjNegative: event.target.value })
                    : selectedGeneratorAsset && updateAssetMjPrompt(selectedGeneratorAsset.id, { negative: event.target.value })}
                /></label>
                <button className="mj-style-button" onClick={() => {
                  if (selectedImageNode) openMjStyleLibrary({ kind: 'image-node', nodeId: selectedImageNode.id }, 'all');
                  else if (selectedGeneratorAsset) openMjStyleLibrary(
                    { kind: 'asset', assetId: selectedGeneratorAsset.id },
                    selectedGeneratorAsset.category === '角色' ? 'char' : selectedGeneratorAsset.category === '场景' ? 'scene' : 'all',
                  );
                }}><LibraryBig size={16} />MJ 风格库</button>
              </div>}
              <div className="canvas-generator-controls">
                {selectedNodeAsset && <button onClick={() => openAssetImagePicker(selectedNodeAsset)} title="上传参考图" aria-label="上传参考图">+</button>}
                <button onClick={() => {
                  updateGeneratorPrompt(`${generatorPrompt}@`);
                  setAtOpen(true);
                }} title="引用资产" aria-label="引用资产">@</button>
                <select
                  aria-label="图片风格"
                  value={selectedImageParams?.styleId || styleId}
                  onChange={(event) => selectedImageNode ? updateCanvasNodeParams(selectedImageNode.id, { styleId: event.target.value }) : setStyleId(event.target.value)}
                ><option>项目锁定风格</option><option>电影感光影</option><option>复古科幻原子朋克</option><option>冷峻现实悬疑</option></select>
                <select
                  aria-label="图片模型"
                  value={selectedImageParams?.model || model}
                  onChange={(event) => selectedImageNode ? updateCanvasNodeParams(selectedImageNode.id, { model: event.target.value }) : setModel(event.target.value)}
                ><option>小云雀 AnyCook</option><option>grsai gpt-image2api</option></select>
                <select
                  aria-label="图片比例"
                  value={selectedImageParams?.ratio || ratio}
                  onChange={(event) => selectedImageNode ? updateCanvasNodeParams(selectedImageNode.id, { ratio: event.target.value }) : setRatio(event.target.value)}
                >{['1:1', '3:4', '4:3', '9:16', '16:9', '21:9'].map((item) => <option key={item}>{item}</option>)}</select>
                <select
                  aria-label="图片画质"
                  value={selectedImageParams?.quality || quality}
                  onChange={(event) => selectedImageNode ? updateCanvasNodeParams(selectedImageNode.id, { quality: event.target.value }) : setQuality(event.target.value)}
                >{['标清', '高清', '超清', '2K', '4K'].map((item) => <option key={item}>{item}</option>)}</select>
                <button onClick={() => setPresetOpen((open) => !open)}>预设</button>
                <span>积分 {selectedImageNode ? ({ 标清: 2, 高清: 4, 超清: 6, '2K': 9, '4K': 14 } as Record<string, number>)[selectedImageParams?.quality || '高清'] || 4 : creditCost}</span>
                <button
                  className="send"
                  disabled={selectedImageNode ? selectedImageNode.runStatus === 'running' : sceneBlocked}
                  title={selectedImageNode ? '提交图片生成' : sceneBlocked ? '前置图未生成' : '提交生成'}
                  aria-label="提交图片生成"
                  onClick={() => selectedImageNode ? runCanvasImageNode(selectedImageNode) : selectedNodeAsset && simulateImage(selectedNodeAsset)}
                >↑</button>
              </div>
              {selectedImageNode?.runMessage && <small className={`canvas-generator-status ${selectedImageNode.runStatus || 'idle'}`}>{selectedImageNode.runMessage}</small>}
              {atOpen && <div className="asset-popover lower ref canvas-ref-pop">
                <b>资产库素材</b>
                {library.slice(0, 10).map((asset) => <button key={asset.id} onClick={() => { updateGeneratorPrompt(generatorPrompt.replace(/@$/, `@${asset.name}`)); setAtOpen(false); }}>{asset.category} · {asset.name}</button>)}
              </div>}
              {presetOpen && <div className="asset-popover lower preset canvas-preset-pop">{presetPrompts.map(([group, name, content]) => <button key={name} onClick={() => { updateGeneratorPrompt(`${generatorPrompt}\n${content}`.trim()); setPresetOpen(false); }}><b>{group}</b>{name}</button>)}</div>}
            </section>
          )}
          <div className="asset-minimap">{visibleCanvasNodes.map((node) => <button
            key={node.id}
            title={node.title}
            aria-label={`定位 ${node.title}`}
            style={{ left: `${Math.min(85, node.x / 9)}%`, top: `${Math.min(82, node.y / 6)}%` }}
            onClick={() => {
              setCanvasPan({ x: Math.max(-node.x + 360, -1600), y: Math.max(-node.y + 220, -1200) });
              setSelectedNodeIds([node.id]);
              setSelectedId(node.assetId || node.id);
              onAction(`已快速定位到「${node.title}」`);
            }}
          />)}</div>
          <span className="asset-save-state">已自动保存</span>
        </div>
        {assetWindowOpen && <AssetMiniWindow assets={library} onClose={() => {
          setAssetWindowOpen(false);
          setPendingAssetConnection(null);
        }} onPick={(asset) => {
          const sourceNode = pendingAssetConnection ? canvas.nodes.find((node) => node.id === pendingAssetConnection.nodeId) : undefined;
          if (sourceNode && pendingAssetConnection) createConnectedAssetNode(sourceNode, pendingAssetConnection.side, asset);
          else placeOrFocusAssetOnCanvas(asset);
          setPendingAssetConnection(null);
          setAssetWindowOpen(false);
        }} />}
        {editorOpen && renderCropEditor(editorSourceAsset || selectedCanvasAsset, editorSourceNode)}
        {renderMjStyleLibrary()}
        {lightboxOpen && (selectedCanvasAsset || selectedCanvasNode?.type === '图片') && <div className="asset-modal-mask" onClick={() => setLightboxOpen(false)}><section className="asset-lightbox">
          {selectedCanvasNode?.type === '图片' && !selectedCanvasNode.assetId
            ? <img src={selectedCanvasNode.result?.url || BLANK_CANVAS_IMAGE_URL} alt={selectedCanvasNode.title} />
            : selectedCanvasAsset && (assetImagePreviewUrl(selectedCanvasAsset.images.find((image) => image.isPrimary) || selectedCanvasAsset.images[0])
              ? <img src={assetImagePreviewUrl(selectedCanvasAsset.images.find((image) => image.isPrimary) || selectedCanvasAsset.images[0])} alt={selectedCanvasAsset.name} />
              : <div className="asset-hero-image ready"><LineIcon name={selectedCanvasAsset.category === '角色' ? 'users' : 'monitor'} size={72} /><b>{selectedCanvasAsset.name}</b></div>)}
        </section></div>}
        {voiceOpen && selectedCanvasAsset && <div className="asset-modal-mask"><section className="asset-modal"><h2>音色配置</h2><p>{selectedCanvasAsset.voiceConfig || '上传参考音色，后续可被音频模型卡引用。'}</p><button onClick={() => voiceInputRef.current?.click()}>上传音频</button><div className="asset-modal-actions"><button className="primary" onClick={() => setVoiceOpen(false)}>完成</button></div></section></div>}
        {angleOpen && selectedCanvasAsset && <div className="asset-modal-mask"><section className="asset-modal wide"><h2>XYZ 角度变化</h2><div className="angle-preview" style={{ '--rx': `${angle.x}deg`, '--ry': `${angle.y}deg`, '--rz': `${angle.z}deg` } as CSSProperties}><div>{selectedCanvasAsset.name}</div></div>{(['x', 'y', 'z', 'focal', 'distance'] as const).map((key) => <label className="asset-slider" key={key}>{key}<input type="range" min={key === 'distance' ? 2 : -60} max={key === 'distance' ? 12 : key === 'focal' ? 80 : 60} value={angle[key]} onChange={(event) => setAngle((current) => ({ ...current, [key]: Number(event.target.value) }))} /><span>{angle[key]}</span></label>)}<div className="asset-modal-actions"><button onClick={() => setAngleOpen(false)}>取消</button><button className="primary" onClick={() => { applyDerivative('自选角度XYZ轴变化'); setAngleOpen(false); }}>确定角度</button></div></section></div>}
        {directorDeskNode && <div
          className="director-desk-modal"
          onPointerDown={(event) => event.stopPropagation()}
          onPointerMove={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.stopPropagation()}
        >
          <DirectorDeskEmbedded
            scopeId={`${project.localId}:${directorDeskNode.id}`}
            title={directorDeskNode.title}
            project={(canvas.nodes.find((node) => node.id === directorDeskNode.id) || directorDeskNode).directorDeskProject}
            onProjectChange={(directorProject) => updateDirectorDeskProject(directorDeskNode.id, directorProject)}
            onCapturesSend={sendDirectorDeskCapturesToCanvas}
            onClose={() => setDirectorDeskNode(null)}
          />
        </div>}
      </section>
    );
  }
  return (
    <section className="asset-library-view">
      <input ref={importInputRef} className="script-hidden-file" type="file" accept="image/*" onChange={(event) => { addImportedFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
      <div className="asset-workflow-strip"><span>剧本大纲 ✓</span><b>② 资产库</b><span>③ 分集视频</span><button onClick={() => openCanvasList(activeCanvasList || canvasLists[0])}>去画布编辑</button></div>
      <section className="asset-canvas-list-panel">
        <div className="filmapp-panel-head">
          <h2>模块4画布列表</h2>
          <span>先选择画布，再进入无限画布编辑</span>
        </div>
        <div className="asset-canvas-list-actions">
          <button onClick={() => createCanvasList('角色画布')}>+ 角色画布</button>
          <button onClick={() => createCanvasList('分集场景道具画布')}>+ 分集场景道具画布</button>
          <button onClick={() => createCanvasList('自由画布')}>+ 自由画布</button>
        </div>
        <div className="asset-canvas-list-grid">
          {canvasLists.map((item) => {
            const itemAssets = library.filter((asset) => item.assetIds.includes(asset.id));
            const kindIcon = item.kind === '角色画布' ? 'users' : item.kind === '分集场景道具画布' ? 'monitor' : 'file';
            return (
              <article className={`asset-canvas-list-card ${activeCanvasListId === item.id ? 'active' : ''}`} key={item.id} onClick={() => openCanvasList(item)}>
                <div>
                  <LineIcon name={kindIcon} size={22} />
                  <span>{item.kind}</span>
                </div>
                <b>{item.title}</b>
                <p>{itemAssets.length ? itemAssets.slice(0, 4).map((asset) => asset.name).join('、') : '空白画布，可手动添加节点'}</p>
                <footer>
                  <span>{itemAssets.length} 个资产节点</span>
                  <button onClick={(event) => {
                    event.stopPropagation();
                    deleteCanvasList(item.id);
                  }}>删除</button>
                </footer>
              </article>
            );
          })}
        </div>
      </section>
      <div className="filmapp-tabs asset-tabs">{assetCategories.map((category) => <button key={category} className={activeCategory === category ? 'active' : ''} onClick={() => setActiveCategory(category)}>{category} {counts[category]}</button>)}</div>
      <div className="asset-search-row">
        <input value={assetSearch} onChange={(event) => setAssetSearch(event.target.value)} placeholder="搜索资产名称、锚点、分类，点击结果可快速定位" />
        {assetSearch && <button onClick={() => setAssetSearch('')}>清空</button>}
      </div>
      <div className="asset-callout">
        <span>{activeCategory === '角色' ? `已识别 ${counts.角色} 个角色，你可以批量生成角色形象图，或者手动上传图片` : `当前有 ${counts[activeCategory]} 个${activeCategory}资产`}</span>
        <div>
          {activeCategory === '角色' && <><button onClick={batchGenerate}>批量生成</button><button onClick={() => {
            const target = categoryAssets.find((asset) => asset.id === selectedId) || categoryAssets[0];
            if (target) openAssetImagePicker(target);
            else onAction('请先创建角色卡');
          }}>手动导入</button></>}
          <button onClick={() => setMultiSelect((value) => !value)}>{multiSelect ? '完成多选' : '多选'}</button>
        </div>
      </div>
      {multiSelect && <div className="asset-callout batch"><span>已选择 {selectedAssetIds.length} 个资产</span><div><button onClick={batchGenerate}>批量重生成</button><button onClick={deleteSelectedAssets}>批量删除</button><button onClick={exportSelectedAssets}>批量导出</button></div></div>}
      <div className="asset-card-grid">
        {categoryAssets.map((asset) => {
          const primaryImage = asset.images.find((image) => image.isPrimary) || asset.images[0];
          const primaryImageUrl = assetImagePreviewUrl(primaryImage);
          return <article className={`asset-card ${asset.status === '已生成' ? 'ready' : 'pending'} ${selectedAssetIds.includes(asset.id) ? 'selected' : ''}`} key={asset.id}>
              {multiSelect && <input type="checkbox" checked={selectedAssetIds.includes(asset.id)} onChange={(event) => setSelectedAssetIds((ids) => event.target.checked ? [...ids, asset.id] : ids.filter((id) => id !== asset.id))} />}
              <button className={`asset-card-thumb ${primaryImageUrl ? 'has-image' : ''}`} onClick={() => openAssetFromList(asset)}>
                {primaryImageUrl ? <img
                  src={primaryImageUrl}
                  alt={primaryImage?.name || asset.name}
                  onLoad={(event) => event.currentTarget.parentElement?.style.setProperty('--asset-image-ratio', `${event.currentTarget.naturalWidth} / ${event.currentTarget.naturalHeight}`)}
                /> : <LineIcon name={asset.category === '角色' ? 'users' : asset.category === '场景' ? 'monitor' : 'file'} size={34} />}
                <span>{asset.status === '待补充' ? '待补充' : `${asset.images.length} 个${asset.category === '场景' ? '场景图' : '形象'}`}</span>
              </button>
              <button className="asset-card-name" onClick={() => openAssetFromList(asset)}>{asset.name}</button>
              <p>{asset.categoryL2 || asset.categoryL1 || asset.cardType} · {asset.expert}</p>
              <div className="asset-card-actions">
                <button onClick={() => openAssetCanvas(asset, findCanvasListForAsset(asset)?.id)}>进画布</button>
                <button onClick={() => simulateImage(asset)}>重新生成</button>
                <button title="资产详情" aria-label="资产详情" onClick={() => openAssetFromList(asset)}>···</button>
                <button className="asset-card-delete" title={`删除${asset.name}`} aria-label={`删除${asset.name}`} onClick={() => deleteSingleAsset(asset)}><Trash2 size={16} /></button>
              </div>
            </article>;
        })}
        <article className="asset-card create"><button className="asset-card-thumb" onClick={() => {
          const nextAsset: FilmAsset = {
            id: `asset-new-${Date.now()}`,
            projectId: project.localId,
            category: activeCategory,
            cardType: `${activeCategory}卡` as FilmAsset['cardType'],
            name: `新创建${activeCategory}`,
            status: '待补充',
            images: [],
            anchors: '请补充可见外观锚点',
            promptDraft: activeCategory === '角色' || activeCategory === '场景' ? '' : '请描述形态、材质、颜色、结构和可见细节。',
            mjPrompt: activeCategory === '角色' || activeCategory === '场景' ? {
              chinese: '',
              english: '',
              parameters: defaultAssetPromptParameters(activeCategory),
              includeParameters: false,
              includeNegative: false,
            } : undefined,
            expert: activeCategory === '角色' ? '人物形象专家' : activeCategory === '场景' ? '场景布置专家' : activeCategory === '道具' ? '道具专家' : '-',
          };
          const nextLibrary = [...library, nextAsset];
          const targetList = findCanvasListForAsset(nextAsset);
          const nextCanvasLists = targetList
            ? canvasLists.map((item) => item.id === targetList.id ? { ...item, assetIds: [...item.assetIds, nextAsset.id], updatedAt: new Date().toISOString() } : item)
            : canvasLists;
          const nextNode: AssetCanvasNode = {
            id: `node-${nextAsset.id}`,
            type: activeCategory,
            title: nextAsset.name,
            assetId: nextAsset.id,
            x: 330 - canvasPan.x,
            y: 180 - canvasPan.y,
            groupId: nextAsset.groupId,
            prompt: nextAsset.promptDraft,
          };
          const nextCanvas = canvas.nodes.some((node) => node.assetId === nextAsset.id) ? canvas : { ...canvas, nodes: [...canvas.nodes, nextNode] };
          setLibrary(nextLibrary);
          setCanvasLists(nextCanvasLists);
          setCanvas(nextCanvas);
          if (targetList) setActiveCanvasListId(targetList.id);
          setSelectedId(nextAsset.id);
          setMode('canvas');
          if (targetList) onCanvasRouteChange(targetList.id);
          persist(nextLibrary, nextCanvas, nextCanvasLists);
          onAction(`已创建「${nextAsset.name}」并进入对应画布`);
        }}>+</button><b>新创建{activeCategory}</b><p>去画布创建</p></article>
      </div>
    </section>
  );
}

function AssetMiniWindow({ assets, onClose, onPick }: { assets: FilmAsset[]; onClose: () => void; onPick: (asset: FilmAsset) => void }) {
  const [tab, setTab] = useState<AssetCategory>('角色');
  return (
    <div className="asset-mini-window">
      <header><b>资产库</b><button onClick={onClose}>×</button></header>
      <div className="mini-tabs">{assetCategories.map((category) => <button key={category} className={tab === category ? 'active' : ''} onClick={() => setTab(category)}>{category} {assets.filter((asset) => asset.category === category).length}</button>)}</div>
      <div className="mini-asset-grid">{assets.filter((asset) => asset.category === tab).map((asset) => <button key={asset.id} onClick={() => onPick(asset)}><span>{asset.status === '已生成' ? '图' : '待'}</span><b>{asset.name}</b><small>共 {asset.images.length} 个形象</small></button>)}</div>
    </div>
  );
}

const episodeVideoDefaultModel = 'Seedance 2.0';

const episodeSegmentDuration = (row: any) => {
  const explicit = Number(row?.duration_sec ?? row?.durationSec ?? row?.duration);
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(15, Math.max(1, explicit));
  const values = String(row?.time_range || row?.timeRange || '').match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (values.length > 1) return Math.min(15, Math.max(1, values[values.length - 1] - values[0]));
  if (values.length === 1) return Math.min(15, Math.max(1, values[0]));
  return 15;
};

const normalizeSeedancePrompt = (value: unknown) => String(value || '')
  .replace(/\[@参考(?:图|图片)(\d+)\]/g, '@图片$1')
  .replace(/@参考(?:图|图片)(\d+)/g, '@图片$1')
  .replace(/\[@参考音频(\d+)\]/g, '@音频$1')
  .replace(/@参考音频(\d+)/g, '@音频$1')
  .replace(/\[@(图片|视频|音频)(\d+)\]/g, '@$1$2');

const episodeAssetPreview = (asset: FilmAsset) => {
  const image = asset.images.find((item) => item.isPrimary) || asset.images[0];
  return assetImagePreviewUrl(image);
};

const episodeAssetReference = (asset: FilmAsset, source: EpisodeVideoReference['source'] = '自动导入'): EpisodeVideoReference => ({
  id: `asset-ref-${asset.id}`,
  sourceId: asset.id,
  name: asset.name,
  category: asset.category === '角色' ? '人物' : asset.category === '场景' ? '场景' : asset.category === '道具' ? '道具' : '图片',
  mediaKind: 'image',
  previewUrl: episodeAssetPreview(asset),
  source,
});

const episodeCanvasReference = (node: AssetCanvasNode): EpisodeVideoReference | null => {
  const resultUrl = String(node.result?.url || node.result?.imageUrl || node.result?.videoUrl || node.result?.audioUrl || node.result?.previewUrl || '').trim();
  const mediaKind: EpisodeVideoReference['mediaKind'] = node.type === '音频' ? 'audio' : node.type === '视频' ? 'video' : 'image';
  if (!resultUrl && !node.assetId) return null;
  return {
    id: `canvas-ref-${node.id}`,
    sourceId: node.id,
    name: node.title,
    category: node.type === '音频' ? '音频' : node.type === '视频' ? '视频' : node.type === '场景' ? '场景' : node.type === '道具' ? '道具' : node.type === '角色' ? '人物' : '图片',
    mediaKind,
    previewUrl: mediaKind === 'image' ? resultUrl : undefined,
    source: '画布',
  };
};

const episodeStoryboardFor = (project: FilmProject, episodeNo: number) => (
  project.draft?.storyboardsByEpisode?.[`episode-${episodeNo}`]
  || (episodeNo === 1 ? project.draft?.storyboard : undefined)
);

const episodePromptRowsFor = (project: FilmProject, episodeNo: number) => {
  const storyboard = episodeStoryboardFor(project, episodeNo);
  const rows15 = storyboard?.v3Agents?.dynamicByDuration?.['15']?.prompt_segments;
  if (Array.isArray(rows15) && rows15.length) return rows15;
  const fallback = storyboard?.v3Agents?.dynamic?.prompt_segments;
  return Array.isArray(fallback) ? fallback : [];
};

const episodeReferencesForPrompt = (project: FilmProject, episodeNo: number, row: any): EpisodeVideoReference[] => {
  const assets = project.draft?.assetLibrary?.length ? project.draft.assetLibrary : buildAssetsFromStoryboard(project);
  const storyboard = episodeStoryboardFor(project, episodeNo);
  const assetRows = storyboardV3AssetRows(storyboard);
  const prompt = String(row?.prompt || row?.finalPromptText || row?.final_prompt_text || '');
  const segmentId = String(row?.segment_id || row?.segmentId || '');
  const shotIds = Array.isArray(row?.shot_ids) ? row.shot_ids.map(String) : [];
  const linkedNames = new Set<string>();
  const linkedIds = new Set<string>();
  assetRows.forEach((assetRow: any) => {
    const segmentIds = Array.isArray(assetRow?.source_segment_ids) ? assetRow.source_segment_ids.map(String) : [];
    const shotNumbers = Array.isArray(assetRow?.source_shot_numbers) ? assetRow.source_shot_numbers.map(String) : [];
    if ((segmentId && segmentIds.includes(segmentId)) || shotIds.some((id: string) => shotNumbers.includes(id))) {
      if (assetRow?.name) linkedNames.add(String(assetRow.name));
      if (assetRow?.existing_asset_id) linkedIds.add(String(assetRow.existing_asset_id));
    }
  });
  const episodeLabels = [`第${episodeNo}集`, `第 ${episodeNo} 集`, `episode-${episodeNo}`];
  let matched = assets.filter((asset) => {
    const names = [asset.name, ...(asset.aliases || [])].filter(Boolean);
    return linkedIds.has(asset.id)
      || names.some((name) => linkedNames.has(name) || prompt.includes(name))
      || (asset.mjPrompt?.sourceSegmentIds || []).map(String).includes(segmentId);
  });
  if (!matched.length) {
    matched = assets.filter((asset) => asset.episodeRefs?.some((ref) => episodeLabels.some((label) => ref.replace(/\s/g, '').includes(label.replace(/\s/g, '')))));
  }
  const references = matched.map((asset) => episodeAssetReference(asset));
  matched.filter((asset) => asset.category === '角色' && (asset.voiceSampleIds?.length || asset.voiceConfig)).forEach((asset) => {
    references.push({
      id: `asset-audio-ref-${asset.id}`,
      sourceId: asset.voiceSampleIds?.[0] || asset.id,
      name: `${asset.name} · 音色参考`,
      category: '音频',
      mediaKind: 'audio',
      source: '自动导入',
    });
  });
  return references.filter((reference, index, list) => list.findIndex((item) => item.id === reference.id) === index);
};

const createEpisodeVideoSegment = (
  project: FilmProject,
  episodeNo: number,
  row: any,
  index: number,
  previous?: EpisodeVideoSegment,
): EpisodeVideoSegment => ({
  id: previous?.id || `episode-${episodeNo}-segment-${Date.now()}-${index + 1}`,
  segmentNo: index + 1,
  sourceSegmentId: String(row?.segment_id || row?.segmentId || `segment-${index + 1}`),
  prompt: normalizeSeedancePrompt(row?.prompt || row?.finalPromptText || row?.final_prompt_text || previous?.prompt || ''),
  durationSec: episodeSegmentDuration(row),
  model: previous?.model || episodeVideoDefaultModel,
  ratio: previous?.ratio || project.ratio || '16:9',
  resolution: previous?.resolution || '1080P',
  status: previous?.status === '已生成' ? '已生成' : '待生成',
  references: episodeReferencesForPrompt(project, episodeNo, row),
  videoUrl: previous?.videoUrl,
  videoName: previous?.videoName,
  thumbnailUrl: previous?.thumbnailUrl,
  volume: previous?.volume ?? 0.8,
});

const buildEpisodeVideoWorkspace = (project: FilmProject): EpisodeVideoWorkspace => {
  const previous = project.draft?.episodeVideoWorkspace;
  const sourceEpisodes = project.draft?.episodes || [];
  const total = Math.max(sourceEpisodes.length, previous?.episodes.length || 0, 1);
  const workspaceEpisodes = Array.from({ length: total }, (_, index) => {
    const episodeNo = index + 1;
    const oldEpisode = previous?.episodes.find((item) => item.episodeNo === episodeNo);
    if (oldEpisode) return {
      ...oldEpisode,
      title: sourceEpisodes[index]?.title || oldEpisode.title,
      status: oldEpisode.segments.length ? oldEpisode.status : '待导入提示词',
    };
    return {
      id: `episode-video-${project.localId}-${episodeNo}`,
      episodeNo,
      title: sourceEpisodes[index]?.title || `未命名分集 ${episodeNo}`,
      status: '待导入提示词' as const,
      segments: [],
      updatedAt: new Date().toISOString(),
    };
  });
  return { episodes: workspaceEpisodes, revision: previous?.revision || 0, updatedAt: previous?.updatedAt || new Date().toISOString() };
};

const seedanceReferenceToken = (reference: EpisodeVideoReference, references: EpisodeVideoReference[]) => {
  const prefix = reference.mediaKind === 'audio' ? '音频' : reference.mediaKind === 'video' ? '视频' : '图片';
  const position = references.filter((item) => item.mediaKind === reference.mediaKind).findIndex((item) => item.id === reference.id);
  return `@${prefix}${Math.max(0, position) + 1}`;
};

function EpisodesView({
  project,
  onProjectPatch,
  onAction,
}: {
  project: FilmProject;
  onProjectPatch: (draftPatch: Partial<NonNullable<FilmProject['draft']>>) => void;
  onAction: (message: string) => void;
}) {
  const [workspace, setWorkspace] = useState<EpisodeVideoWorkspace>(() => buildEpisodeVideoWorkspace(project));
  const [editingEpisodeId, setEditingEpisodeId] = useState<string | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetPickerSource, setAssetPickerSource] = useState<'library' | 'canvas'>('library');
  const [assetSearch, setAssetSearch] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const workspaceRef = useRef(workspace);
  const videoUrlsRef = useRef<Record<string, string>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const editingEpisode = workspace.episodes.find((episode) => episode.id === editingEpisodeId) || null;
  const activeSegment = editingEpisode?.segments.find((segment) => segment.id === activeSegmentId)
    || editingEpisode?.segments[0]
    || null;
  const totalSegments = workspace.episodes.reduce((total, episode) => total + episode.segments.length, 0);
  const generatedSegments = workspace.episodes.reduce((total, episode) => total + episode.segments.filter((segment) => segment.status === '已生成').length, 0);

  const commitWorkspace = (updater: (current: EpisodeVideoWorkspace) => EpisodeVideoWorkspace) => {
    const next = {
      ...updater(workspaceRef.current),
      revision: (workspaceRef.current.revision || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    workspaceRef.current = next;
    setWorkspace(next);
    onProjectPatch({ episodeVideoWorkspace: next });
  };

  const updateSegment = (segmentId: string, patch: Partial<EpisodeVideoSegment>) => {
    commitWorkspace((current) => ({
      ...current,
      episodes: current.episodes.map((episode) => {
        if (episode.id !== editingEpisodeId) return episode;
        const segments = episode.segments.map((segment) => segment.id === segmentId ? { ...segment, ...patch } : segment);
        const status: EpisodeVideoDraft['status'] = segments.every((segment) => segment.status === '已生成')
          ? '已生成'
          : segments.every((segment) => segment.status === '待生成')
            ? '待生成'
            : '制作中';
        return { ...episode, status, updatedAt: new Date().toISOString(), segments };
      }),
    }));
  };

  const importEpisodePrompts = (episodeId: string, silent = false) => {
    const episode = workspace.episodes.find((item) => item.id === episodeId);
    if (!episode) return false;
    const rows = episodePromptRowsFor(project, episode.episodeNo);
    if (!rows.length) {
      if (!silent) onAction(`第 ${episode.episodeNo} 集还没有 15 秒分段提示词，请先在分镜表生成`);
      return false;
    }
    commitWorkspace((current) => ({
      ...current,
      episodes: current.episodes.map((item) => item.id !== episodeId ? item : {
        ...item,
        status: '待生成',
        segments: rows.map((row: any, index: number) => createEpisodeVideoSegment(project, item.episodeNo, row, index, item.segments[index])),
        updatedAt: new Date().toISOString(),
      }),
    }));
    if (!silent) onAction(`已导入第 ${episode.episodeNo} 集的 ${rows.length} 段提示词与对应参考素材`);
    return true;
  };

  const importAllPrompts = () => {
    const imports = workspace.episodes.map((episode) => ({ episode, rows: episodePromptRowsFor(project, episode.episodeNo) })).filter((item) => item.rows.length);
    if (!imports.length) {
      onAction('当前项目还没有可导入的 15 秒分段提示词');
      return;
    }
    commitWorkspace((current) => ({
      ...current,
      episodes: current.episodes.map((episode) => {
        const target = imports.find((item) => item.episode.id === episode.id);
        return target ? {
          ...episode,
          status: '待生成',
          segments: target.rows.map((row: any, index: number) => createEpisodeVideoSegment(project, episode.episodeNo, row, index, episode.segments[index])),
          updatedAt: new Date().toISOString(),
        } : episode;
      }),
    }));
    onAction(`已导入 ${imports.length} 集，共 ${imports.reduce((sum, item) => sum + item.rows.length, 0)} 段提示词`);
  };

  const openEpisodeEditor = (episode: EpisodeVideoDraft) => {
    setEditingEpisodeId(episode.id);
    setActiveSegmentId(episode.segments[0]?.id || null);
    setVideoProgress(0);
    setIsPlaying(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addEpisode = () => {
    const nextNo = Math.max(0, ...workspace.episodes.map((episode) => episode.episodeNo)) + 1;
    commitWorkspace((current) => ({
      ...current,
      episodes: [...current.episodes, {
        id: `episode-video-${project.localId}-${nextNo}-${Date.now()}`,
        episodeNo: nextNo,
        title: `未命名分集 ${nextNo}`,
        status: '待导入提示词',
        segments: [],
        updatedAt: new Date().toISOString(),
      }],
    }));
    onAction(`已新增第 ${nextNo} 集视频草稿`);
  };

  const addEmptySegment = () => {
    if (!editingEpisode) return;
    const index = editingEpisode.segments.length;
    const next = createEpisodeVideoSegment(project, editingEpisode.episodeNo, { prompt: '', duration_sec: 5 }, index);
    commitWorkspace((current) => ({
      ...current,
      episodes: current.episodes.map((episode) => episode.id === editingEpisode.id ? {
        ...episode,
        status: '待生成',
        segments: [...episode.segments, next],
        updatedAt: new Date().toISOString(),
      } : episode),
    }));
    setActiveSegmentId(next.id);
  };

  const deleteSegment = (segmentId: string) => {
    if (!editingEpisode) return;
    const nextSegments = editingEpisode.segments.filter((segment) => segment.id !== segmentId).map((segment, index) => ({ ...segment, segmentNo: index + 1 }));
    commitWorkspace((current) => ({
      ...current,
      episodes: current.episodes.map((episode) => episode.id === editingEpisode.id ? { ...episode, status: nextSegments.length ? episode.status : '待导入提示词', segments: nextSegments, updatedAt: new Date().toISOString() } : episode),
    }));
    setActiveSegmentId(nextSegments[0]?.id || null);
  };

  const availableLibraryReferences = useMemo(() => (
    project.draft?.assetLibrary?.length ? project.draft.assetLibrary : buildAssetsFromStoryboard(project)
  ).map((asset) => episodeAssetReference(asset, '资产库')), [project.localId, project.draft?.assetLibrary, project.draft?.storyboardsByEpisode]);
  const availableCanvasReferences = useMemo(() => (project.draft?.assetCanvas?.nodes || []).map(episodeCanvasReference).filter(Boolean) as EpisodeVideoReference[], [project.draft?.assetCanvas]);
  const pickerReferences = (assetPickerSource === 'library' ? availableLibraryReferences : availableCanvasReferences)
    .filter((reference) => !assetSearch.trim() || reference.name.toLowerCase().includes(assetSearch.trim().toLowerCase()));

  const addReference = (reference: EpisodeVideoReference) => {
    if (!activeSegment) return;
    if (activeSegment.references.some((item) => item.id === reference.id)) {
      onAction('该素材已在当前分段的参考列表中');
      return;
    }
    updateSegment(activeSegment.id, { references: [...activeSegment.references, reference] });
    setAssetPickerOpen(false);
  };

  const removeReference = (reference: EpisodeVideoReference) => {
    if (!activeSegment) return;
    const remaining = activeSegment.references.filter((item) => item.id !== reference.id);
    let nextPrompt = activeSegment.prompt;
    activeSegment.references.forEach((item, index) => {
      nextPrompt = nextPrompt.split(seedanceReferenceToken(item, activeSegment.references)).join(`__SEEDANCE_REF_${index}__`);
    });
    remaining.forEach((item) => {
      const oldIndex = activeSegment.references.findIndex((candidate) => candidate.id === item.id);
      nextPrompt = nextPrompt.split(`__SEEDANCE_REF_${oldIndex}__`).join(seedanceReferenceToken(item, remaining));
    });
    const removedIndex = activeSegment.references.findIndex((item) => item.id === reference.id);
    nextPrompt = nextPrompt.split(`__SEEDANCE_REF_${removedIndex}__`).join('');
    updateSegment(activeSegment.id, {
      references: remaining,
      prompt: nextPrompt.replace(/ {2,}/g, ' ').trimEnd(),
    });
  };

  const insertMention = (reference: EpisodeVideoReference) => {
    if (!activeSegment) return;
    const references = activeSegment.references.some((item) => item.id === reference.id)
      ? activeSegment.references
      : [...activeSegment.references, reference];
    const token = seedanceReferenceToken(reference, references);
    const textarea = promptRef.current;
    const cursor = textarea?.selectionStart ?? activeSegment.prompt.length;
    const before = activeSegment.prompt.slice(0, cursor).replace(/@$/, '');
    const after = activeSegment.prompt.slice(cursor);
    updateSegment(activeSegment.id, { references, prompt: `${before}${token} ${after}` });
    setMentionOpen(false);
    window.setTimeout(() => textarea?.focus(), 0);
  };

  const generateCurrentSegment = () => {
    if (!activeSegment) return;
    if (!activeSegment.prompt.trim()) {
      onAction('请先填写当前分段提示词');
      return;
    }
    updateSegment(activeSegment.id, { status: '生成中' });
    onAction(`已打包 ${activeSegment.references.length} 项参考素材，正在提交 ${activeSegment.model} 任务`);
    window.setTimeout(() => {
      updateSegment(activeSegment.id, { status: '待接入模型' });
      onAction('视频模型服务尚未配置，任务参数已保留；可先上传本地生成结果继续制作');
    }, 900);
  };

  const onVideoUpload = (file?: File) => {
    if (!file || !activeSegment) return;
    if (!file.type.startsWith('video/')) {
      onAction('请选择视频文件');
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoUrls((current) => {
      const old = current[activeSegment.id];
      if (old) URL.revokeObjectURL(old);
      const next = { ...current, [activeSegment.id]: url };
      videoUrlsRef.current = next;
      return next;
    });
    updateSegment(activeSegment.id, { status: '已生成', videoName: file.name });
    setVideoProgress(0);
    setIsPlaying(false);
    onAction(`已将「${file.name}」放入当前分段`);
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      await video.play();
      setIsPlaying(true);
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const captureFrameToCanvas = async (tail = false) => {
    const video = videoRef.current;
    if (!video || !activeSegment || !editingEpisode || video.readyState < 2) {
      onAction('视频加载完成后才能截帧');
      return;
    }
    if (tail && Number.isFinite(video.duration)) {
      video.currentTime = Math.max(0, video.duration - 0.08);
      await new Promise<void>((resolve) => video.addEventListener('seeked', () => resolve(), { once: true }));
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    let imageUrl = '';
    try {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      imageUrl = canvas.toDataURL('image/jpeg', 0.92);
    } catch {
      onAction('该视频受跨域限制，无法在浏览器中截帧；可先上传本地视频后重试');
      return;
    }
    const timestamp = Date.now();
    const nodeId = `episode-frame-${activeSegment.id}-${timestamp}`;
    const nextNode: AssetCanvasNode = {
      id: nodeId,
      type: '图片',
      title: `第${editingEpisode.episodeNo}集 · 分段${String(activeSegment.segmentNo).padStart(2, '0')} · ${tail ? '尾帧' : '当前帧'}`,
      x: 180 + ((project.draft?.assetCanvas?.nodes.length || 0) % 4) * 230,
      y: 160 + Math.floor((project.draft?.assetCanvas?.nodes.length || 0) / 4) * 150,
      result: { url: imageUrl, imageUrl, source: '分集视频截帧', segmentId: activeSegment.id },
    };
    const baseCanvas = project.draft?.assetCanvas || { nodes: [], edges: [], groups: [] };
    const baseLists = project.draft?.assetCanvasLists?.length ? project.draft.assetCanvasLists : buildDefaultCanvasLists(project.draft?.assetLibrary || []);
    const hasFreeList = baseLists.some((list) => list.id === 'canvas-free');
    const nextLists = hasFreeList
      ? baseLists.map((list) => list.id === 'canvas-free' ? { ...list, nodeIds: [...(list.nodeIds || []), nodeId], updatedAt: new Date().toISOString() } : list)
      : [...baseLists, { id: 'canvas-free', title: '自由画布', kind: '自由画布' as const, assetIds: [], nodeIds: [nodeId], updatedAt: new Date().toISOString() }];
    onProjectPatch({ assetCanvas: { ...baseCanvas, nodes: [...baseCanvas.nodes, nextNode] }, assetCanvasLists: nextLists });
    onAction(`${tail ? '尾帧' : '当前帧'}已发送到资产库的自由画布`);
  };

  useEffect(() => {
    setIsPlaying(false);
    setVideoProgress(0);
    if (videoRef.current) videoRef.current.pause();
  }, [activeSegmentId]);

  useEffect(() => () => {
    Object.values(videoUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
  }, []);

  if (!editingEpisode) {
    return (
      <section className="episode-video-index">
        <div className="episode-video-summary">
          <div>
            <span>模块 05 · VIDEO ASSEMBLY</span>
            <h2>分集视频</h2>
            <p>将分镜模块的 15 秒提示词、资产引用与视频片段按集归档。</p>
          </div>
          <div className="episode-video-summary-stats">
            <span><strong>{workspace.episodes.length}</strong><em>分集</em></span>
            <span><strong>{totalSegments}</strong><em>分段</em></span>
            <span><strong>{generatedSegments}</strong><em>已有视频</em></span>
          </div>
          <div className="episode-video-summary-actions">
            <button type="button" onClick={addEpisode}><Plus size={16} />新增一集</button>
            <button className="primary" type="button" onClick={importAllPrompts}><Upload size={16} />导入分段提示词</button>
          </div>
        </div>

        <div className="episode-video-card-grid">
          {workspace.episodes.map((episode) => {
            const readyCount = episode.segments.filter((segment) => segment.status === '已生成').length;
            const assetCount = new Set(episode.segments.flatMap((segment) => segment.references.map((reference) => reference.id))).size;
            return (
              <article className="episode-video-card" key={episode.id}>
                <div className="episode-video-cover">
                  {episode.segments.find((segment) => segment.thumbnailUrl)?.thumbnailUrl
                    ? <img src={episode.segments.find((segment) => segment.thumbnailUrl)?.thumbnailUrl} alt="分集封面" />
                    : <><Video size={30} /><span>{episode.segments.length ? `${episode.segments.length} SEGMENTS` : 'NO SEGMENTS'}</span></>}
                  <em className={`episode-status ${episode.status === '已生成' ? 'done' : episode.segments.length ? 'ready' : ''}`}>{episode.status}</em>
                </div>
                <div className="episode-video-card-body">
                  <small>EPISODE {String(episode.episodeNo).padStart(2, '0')}</small>
                  <h3>{episode.title}</h3>
                  <div className="episode-video-metrics">
                    <span><strong>{episode.segments.length}</strong> 分段</span>
                    <span><strong>{assetCount}</strong> 参考素材</span>
                    <span><strong>{readyCount}</strong> 已生成</span>
                  </div>
                  <div className="episode-video-card-actions">
                    <button type="button" onClick={() => importEpisodePrompts(episode.id)}><Upload size={15} />{episode.segments.length ? '重新导入' : '导入提示词'}</button>
                    <button className="primary" type="button" onClick={() => openEpisodeEditor(episode)}>进入编辑 <ArrowUpRight size={15} /></button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  const videoSource = activeSegment ? videoUrls[activeSegment.id] || activeSegment.videoUrl : '';
  const activeRefs = activeSegment?.references || [];

  return (
    <section className="episode-editor">
      <input ref={videoInputRef} type="file" className="script-hidden-file" accept="video/*" onChange={(event) => { onVideoUpload(event.target.files?.[0]); event.currentTarget.value = ''; }} />
      <header className="episode-editor-head">
        <button className="episode-editor-back" type="button" aria-label="返回分集列表" onClick={() => { setEditingEpisodeId(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><ArrowLeft size={18} /></button>
        <div><small>EPISODE {String(editingEpisode.episodeNo).padStart(2, '0')}</small><h2>{editingEpisode.title}</h2></div>
        <span className="episode-editor-save"><Check size={15} />自动保存</span>
        <button className="episode-editor-more" type="button" aria-label="更多分集操作"><MoreHorizontal size={19} /></button>
      </header>

      <div className="episode-video-workbench">
        <aside className="episode-reference-panel">
          <div className="episode-panel-title">
            <div><small>REFERENCES</small><h3>参考素材 <span>{activeRefs.length}</span></h3></div>
            <button type="button" aria-label="添加参考素材" onClick={() => setAssetPickerOpen(true)}><Plus size={17} /></button>
          </div>
          <p className="episode-panel-note">随当前分段自动切换，生成时一并提交。</p>
          <div className="episode-reference-list">
            {activeRefs.map((reference) => (
              <article key={reference.id}>
                <div className={`episode-reference-thumb ${reference.mediaKind}`}>
                  {reference.mediaKind === 'image' && reference.previewUrl ? <img src={reference.previewUrl} alt="" /> : reference.mediaKind === 'audio' ? <Volume2 size={19} /> : reference.mediaKind === 'video' ? <Video size={19} /> : <ImageIcon size={19} />}
                </div>
                <div><b>{reference.name}</b><span>{reference.category} · {reference.source}</span><code>{seedanceReferenceToken(reference, activeRefs)}</code></div>
                <button type="button" onClick={() => removeReference(reference)} title="移除参考"><X size={14} /></button>
              </article>
            ))}
            {!activeRefs.length && <div className="episode-reference-empty"><LibraryBig size={24} /><b>暂无参考素材</b><span>导入提示词会自动匹配，也可从资产库或画布添加。</span></div>}
          </div>
          <button className="episode-add-reference" type="button" onClick={() => setAssetPickerOpen(true)}><Plus size={15} />从画布或资产库添加</button>
        </aside>

        <main className="episode-prompt-panel">
          {activeSegment ? (
            <>
              <div className="episode-segment-title">
                <div><small>SEGMENT {String(activeSegment.segmentNo).padStart(2, '0')}</small><h3>分段提示词</h3></div>
                <span className={`segment-status ${activeSegment.status}`}>{activeSegment.status}</span>
              </div>
              <div className="episode-prompt-meta">
                <span><Clock3 size={14} />最长 15 秒</span>
                <span>Seedance 2.0 格式：@图片1 / @视频1 / @音频1</span>
              </div>
              <div className="episode-prompt-editor">
                <div className="episode-mention-chips">
                  {activeRefs.map((reference) => (
                    <button type="button" key={reference.id} onClick={() => insertMention(reference)}>
                      {reference.mediaKind === 'image' && reference.previewUrl ? <img src={reference.previewUrl} alt="" /> : reference.mediaKind === 'audio' ? <Volume2 size={13} /> : <Video size={13} />}
                      <span>{seedanceReferenceToken(reference, activeRefs)}</span>
                    </button>
                  ))}
                </div>
                <textarea
                  ref={promptRef}
                  value={activeSegment.prompt}
                  placeholder="输入分段提示词；键入 @ 引用左侧素材……"
                  onChange={(event) => {
                    updateSegment(activeSegment.id, { prompt: event.target.value });
                    setMentionOpen(/@$/.test(event.target.value.slice(0, event.target.selectionStart)));
                  }}
                  onKeyDown={(event) => { if (event.key === 'Escape') setMentionOpen(false); }}
                />
                <div className="episode-prompt-footer"><button type="button" onClick={() => setMentionOpen((open) => !open)}>@ 引用素材</button><span>{activeSegment.prompt.length} 字符</span></div>
                {mentionOpen && (
                  <div className="episode-mention-menu">
                    <b>引用当前分段素材</b>
                    {activeRefs.map((reference) => <button type="button" key={reference.id} onClick={() => insertMention(reference)}>{reference.mediaKind === 'image' && reference.previewUrl ? <img src={reference.previewUrl} alt="" /> : <span className="mention-media-icon">{reference.mediaKind === 'audio' ? '音' : '视'}</span>}<span>{reference.name}<small>{seedanceReferenceToken(reference, activeRefs)}</small></span></button>)}
                    {!activeRefs.length && <p>先从左侧添加参考素材</p>}
                  </div>
                )}
              </div>
              <div className="episode-generation-settings">
                <label><span>模型</span><select value={activeSegment.model} onChange={(event) => updateSegment(activeSegment.id, { model: event.target.value })}><option>Seedance 2.0</option><option>Seedance 2.0 Fast</option><option>Kling 2.6</option><option>Veo 3.1</option></select></label>
                <label><span>时长</span><select value={activeSegment.durationSec} onChange={(event) => updateSegment(activeSegment.id, { durationSec: Math.min(15, Number(event.target.value)) })}>{[3, 4, 5, 6, 7, 8, 10, 15].map((duration) => <option key={duration} value={duration}>{duration}s</option>)}</select></label>
                <label><span>比例</span><select value={activeSegment.ratio} onChange={(event) => updateSegment(activeSegment.id, { ratio: event.target.value })}>{['16:9', '9:16', '1:1', '4:3', '3:4'].map((ratio) => <option key={ratio}>{ratio}</option>)}</select></label>
                <label><span>画质</span><select value={activeSegment.resolution} onChange={(event) => updateSegment(activeSegment.id, { resolution: event.target.value as EpisodeVideoSegment['resolution'] })}><option>720P</option><option>1080P</option><option>4K</option></select></label>
              </div>
              <div className="episode-generate-row"><span>预计消耗 <strong>{Math.max(4, Math.ceil(activeSegment.durationSec * (activeSegment.resolution === '4K' ? 2.2 : activeSegment.resolution === '1080P' ? 1.4 : 1)))}</strong> 积分</span><button type="button" className="primary" disabled={activeSegment.status === '生成中'} onClick={generateCurrentSegment}>{activeSegment.status === '生成中' ? '提交中…' : '生成当前分段'} <ArrowUpRight size={16} /></button></div>
            </>
          ) : (
            <div className="episode-empty-workbench"><Video size={34} /><h3>还没有视频分段</h3><p>从分镜模块导入 15 秒提示词，或先创建空白分段。</p><div><button type="button" onClick={() => importEpisodePrompts(editingEpisode.id)}>导入分段提示词</button><button className="primary" type="button" onClick={addEmptySegment}>新建空白分段</button></div></div>
          )}
        </main>

        <aside className="episode-preview-panel">
          <div className="episode-panel-title"><div><small>PREVIEW</small><h3>视频预览</h3></div>{activeSegment?.videoName && <span>{activeSegment.videoName}</span>}</div>
          <div className={`episode-video-stage ${videoSource ? 'has-video' : ''}`}>
            {videoSource ? (
              <video ref={videoRef} src={videoSource} preload="metadata" playsInline onClick={() => void togglePlayback()} onTimeUpdate={(event) => setVideoProgress(event.currentTarget.duration ? event.currentTarget.currentTime / event.currentTarget.duration * 100 : 0)} onEnded={() => setIsPlaying(false)} />
            ) : (
              <div><Video size={38} /><b>等待视频结果</b><span>生成完成或上传本地视频后在这里预览</span><button type="button" onClick={() => videoInputRef.current?.click()}><Upload size={15} />上传本地视频</button></div>
            )}
          </div>
          {videoSource && activeSegment && (
            <div className="episode-player-controls">
              <button type="button" onClick={() => void togglePlayback()}>{isPlaying ? <Pause size={16} /> : <Play size={16} />}</button>
              <input aria-label="播放进度" type="range" min="0" max="100" value={videoProgress} onChange={(event) => { const video = videoRef.current; if (video?.duration) video.currentTime = Number(event.target.value) / 100 * video.duration; setVideoProgress(Number(event.target.value)); }} />
              <Volume2 size={15} />
              <input aria-label="音量" className="episode-volume" type="range" min="0" max="1" step="0.05" value={activeSegment.volume} onChange={(event) => { const volume = Number(event.target.value); if (videoRef.current) videoRef.current.volume = volume; updateSegment(activeSegment.id, { volume }); }} />
            </div>
          )}
          <div className="episode-preview-actions">
            <button type="button" disabled={!videoSource} onClick={() => void captureFrameToCanvas(false)}><ImageIcon size={15} />截当前帧到画布</button>
            <button type="button" disabled={!videoSource} onClick={() => void captureFrameToCanvas(true)}><ImageIcon size={15} />截尾帧到画布</button>
            <button type="button" onClick={() => videoInputRef.current?.click()}><Upload size={15} />{videoSource ? '替换本地视频' : '上传本地视频'}</button>
          </div>
          <div className="episode-reference-package"><b>生成参考包</b><span>{activeRefs.filter((item) => item.mediaKind === 'image').length} 图片 · {activeRefs.filter((item) => item.mediaKind === 'video').length} 视频 · {activeRefs.filter((item) => item.mediaKind === 'audio').length} 音频</span><small>点击生成时，左侧素材和提示词中的 @ 引用会一起提交。</small></div>
        </aside>

        <footer className="episode-segment-strip">
          <div className="episode-segment-strip-head"><div><b>分段时间线</b><span>{editingEpisode.segments.length} 段 · 共 {editingEpisode.segments.reduce((sum, segment) => sum + segment.durationSec, 0)}s</span></div><button type="button" onClick={addEmptySegment}><Plus size={15} />新增分段</button></div>
          <div className="episode-segment-cards">
            {editingEpisode.segments.map((segment) => (
              <button type="button" key={segment.id} className={activeSegment?.id === segment.id ? 'active' : ''} onClick={() => setActiveSegmentId(segment.id)}>
                <span className="segment-card-thumb">{videoUrls[segment.id] || segment.videoUrl ? <Video size={18} /> : <em>{String(segment.segmentNo).padStart(2, '0')}</em>}</span>
                <span><b>分段 {String(segment.segmentNo).padStart(2, '0')}</b><small>{segment.durationSec}s · {segment.status}</small></span>
                {activeSegment?.id === segment.id && <i role="button" aria-label="删除当前分段" tabIndex={0} onClick={(event) => { event.stopPropagation(); deleteSegment(segment.id); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); deleteSegment(segment.id); } }}><Trash2 size={13} /></i>}
              </button>
            ))}
          </div>
        </footer>
      </div>

      {assetPickerOpen && (
        <div className="episode-asset-picker-mask" role="dialog" aria-modal="true" aria-label="添加参考素材">
          <section className="episode-asset-picker">
            <header><div><small>ADD REFERENCES</small><h3>添加参考素材</h3></div><button type="button" aria-label="关闭素材选择器" onClick={() => setAssetPickerOpen(false)}><X size={18} /></button></header>
            <div className="episode-asset-picker-tools"><div><button className={assetPickerSource === 'library' ? 'active' : ''} onClick={() => setAssetPickerSource('library')}>资产库 {availableLibraryReferences.length}</button><button className={assetPickerSource === 'canvas' ? 'active' : ''} onClick={() => setAssetPickerSource('canvas')}>画布 {availableCanvasReferences.length}</button></div><label><Search size={15} /><input value={assetSearch} onChange={(event) => setAssetSearch(event.target.value)} placeholder="搜索素材" /></label></div>
            <div className="episode-asset-picker-grid">
              {pickerReferences.map((reference) => <button type="button" key={reference.id} onClick={() => addReference(reference)}>{reference.mediaKind === 'image' && reference.previewUrl ? <img src={reference.previewUrl} alt="" /> : <span>{reference.mediaKind === 'audio' ? <Volume2 size={22} /> : reference.mediaKind === 'video' ? <Video size={22} /> : <ImageIcon size={22} />}</span>}<b>{reference.name}</b><small>{reference.category} · {reference.source}</small>{activeRefs.some((item) => item.id === reference.id) && <i><Check size={13} />已添加</i>}</button>)}
              {!pickerReferences.length && <p>没有找到可添加的素材</p>}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function nextView(view: ViewKey): ViewKey {
  const order: ViewKey[] = ['projects', 'script', 'style', 'storyboard', 'assets', 'episodes'];
  return order[Math.min(order.indexOf(view) + 1, order.length - 1)];
}

function nextCopy(view: ViewKey): string {
  const copy: Record<ViewKey, string> = {
    projects: '选择项目后进入剧本大纲',
    script: '剧本内容整理完毕',
    style: '导演风格表已锁定',
    storyboard: '版本3分镜等待确认',
    assets: '资产卡补齐后进入分集视频',
    episodes: '片段确认后可执行生成',
  };
  return copy[view];
}
