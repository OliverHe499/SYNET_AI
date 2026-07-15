import { marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import type { FilmOptions, FilmPart } from '../types';

marked.setOptions({ breaks: true, gfm: true });

// 代码块：语法高亮 + 顶部语言标签 + 一键复制按钮（复制走前端事件委托读取 DOM 文本）
marked.use({
  renderer: {
    code({ text, lang }: { text: string; lang?: string }) {
      const language = (lang || '').trim().split(/\s+/)[0];
      let highlighted: string;
      try {
        highlighted =
          language && hljs.getLanguage(language)
            ? hljs.highlight(text, { language }).value
            : hljs.highlightAuto(text).value;
      } catch {
        highlighted = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
      }
      const label = language || 'code';
      return `<div class="code-block"><div class="code-head"><span class="code-lang">${label}</span><button class="copy-code" type="button">复制</button></div><pre><code class="hljs">${highlighted}</code></pre></div>`;
    },
  },
});

export interface ParsedMessage {
  text: string;            // 去掉 film-options 块后的正文
  options: FilmOptions | null;
  synthesized?: boolean;   // 选项是否由正文启发式推断而来（非模型结构化输出）
}

/** 容错：去掉 JSON 里的尾逗号、// 注释，便于解析模型偶发的不规范输出 */
function cleanJson(s: string): string {
  return s
    .replace(/^﻿/, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
}

function tryParseOptions(raw: string): FilmOptions | null {
  try {
    const obj = JSON.parse(cleanJson(raw));
    if (obj && Array.isArray(obj.options) && obj.options.length && obj.question) return obj as FilmOptions;
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * 从助手回复中解析出 film-options 结构并把该代码块从正文剥掉。
 * 容错：兼容 film-options / film_options / options / json 围栏、尾逗号、注释；
 * 找不到带标签的，则回退扫描任意围栏里"含 question+options"的 JSON。
 */
export function parseFilmOptions(content: string): ParsedMessage {
  // 1) 优先：带 film-options 标签的闭合围栏
  const labeled = content.match(/```\s*film[-_]?options\s*([\s\S]*?)```/i);
  if (labeled) {
    const opts = tryParseOptions(labeled[1]);
    if (opts) return { text: content.replace(labeled[0], '').trim(), options: opts };
  }

  // 2) 回退：任意围栏（```json / ``` 等）里能解析成 {question, options[]} 的块
  const fenceRe = /```[a-zA-Z-]*\s*([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(content))) {
    if (m[1].includes('"options"') && m[1].includes('"question"')) {
      const opts = tryParseOptions(m[1]);
      if (opts) return { text: content.replace(m[0], '').trim(), options: opts };
    }
  }

  // 3) 流式途中：隐藏尚未闭合的 film-options/json 片段，避免原始 JSON 闪现
  const openIdx = content.search(/```\s*(?:film[-_]?options|json)/i);
  if (openIdx !== -1 && !content.slice(openIdx + 3).includes('```')) {
    return { text: content.slice(0, openIdx).trim(), options: null };
  }

  // 4) 兜底：模型没给结构化块，但正文里明显在让用户选（方案一/二/三、A/B/C…）→ 启发式生成按钮
  const prose = extractProseOptions(content);
  if (prose) return { text: content, options: prose, synthesized: true };

  return { text: content, options: null };
}

/** 从正文启发式抽取"请选择"的选项（模型用散文列方案而没给结构化块时的兜底） */
function extractProseOptions(content: string): FilmOptions | null {
  // 必须有明确的"请选择"语气，避免误判普通列表
  if (!/(请.*选|选择哪|哪一[套个种]|哪个方案|选一[套个]|您选|你选|二选一|多选一|选哪|挑一[套个])/.test(content)) return null;

  const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
  const markerRe = /^(?:方案\s*)?([A-Za-z]|[0-9]{1,2}|[一二三四五六七八九十]|[①②③④⑤⑥⑦⑧⑨⑩])\s*[·.、:：)\]]\s*(.+)$/;
  const map = new Map<string, { key: string; label: string; consequence: string }>();

  for (const line of lines) {
    const m = line.match(markerRe);
    if (!m) continue;
    const key = m[1];
    let rest = m[2].trim();
    let label = rest;
    let consequence = '';
    const paren = rest.match(/[（(]([^）)]*)[）)]/);
    if (paren) {
      consequence = paren[1].trim();
      label = rest.slice(0, paren.index).replace(/[·、,，:：\s]+$/, '').trim();
    }
    label = label.replace(/[：:]\s*$/, '').slice(0, 32);
    if (!label) continue;
    const prev = map.get(key);
    // 同一 key 优先保留"带后果说明"的那条（通常是结尾的小结）
    if (!prev || (!prev.consequence && consequence)) map.set(key, { key, label, consequence });
  }

  const opts = [...map.values()];
  if (opts.length < 2 || opts.length > 8) return null;
  return { question: '请选择一项（或点"你来定"）', options: opts, exits: ['你来定'], allowDescribe: true };
}

/** 安全渲染 Markdown -> HTML */
export function renderMarkdown(text: string): string {
  const raw = marked.parse(text, { async: false }) as string;
  return DOMPurify.sanitize(raw);
}

/**
 * 影视工作室：把助手回复按顺序拆成「文本 / 结构化卡片块」。
 * 识别 ```film-style / film-shots / film-shotlist / film-options 围栏；
 * 无结构化选项但正文在请用户选 → 兜底合成 options。
 */
function classifyBlock(tag: string, obj: any): FilmPart | null {
  if (!obj || typeof obj !== 'object') return null;
  if (tag === 'film-options' && Array.isArray(obj.options) && obj.options.length && obj.question)
    return { kind: 'options', data: obj as FilmOptions };
  if (tag === 'film-style' && Array.isArray(obj.dimensions) && obj.dimensions.length)
    return { kind: 'style', data: obj };
  if (tag === 'film-shots' && Array.isArray(obj.shots) && obj.shots.length)
    return { kind: 'shots', data: obj };
  if (tag === 'film-shotlist' && Array.isArray(obj.shots) && obj.shots.length)
    return { kind: 'shotlist', data: obj };
  return null;
}

const FILM_FENCE = /```\s*(film-options|film-style|film-shots|film-shotlist)\s*([\s\S]*?)```/gi;

export function parseFilmContent(content: string): FilmPart[] {
  const parts: FilmPart[] = [];
  let cursor = 0;
  let hasOptions = false;
  FILM_FENCE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FILM_FENCE.exec(content))) {
    const obj = (() => { try { return JSON.parse(cleanJson(m![2])); } catch { return null; } })();
    const part = classifyBlock(m[1].toLowerCase(), obj);
    if (!part) continue; // 解析失败：留在正文里
    const before = content.slice(cursor, m.index);
    if (before.trim()) parts.push({ kind: 'md', text: before });
    parts.push(part);
    if (part.kind === 'options') hasOptions = true;
    cursor = FILM_FENCE.lastIndex;
  }
  let rest = content.slice(cursor);

  // 流式途中：隐藏未闭合的 film-* / json 片段，避免原始 JSON 闪现
  const openIdx = rest.search(/```\s*(?:film[-_]?(?:options|style|shots|shotlist)|json)/i);
  if (openIdx !== -1 && !rest.slice(openIdx + 3).includes('```')) rest = rest.slice(0, openIdx);

  if (rest.trim()) parts.push({ kind: 'md', text: rest });

  // 兜底：没有结构化选项，但正文在请用户选 → 合成 options 接在末尾
  if (!hasOptions) {
    const prose = extractProseOptions(content);
    if (prose) parts.push({ kind: 'options', data: prose, synthesized: true });
  }

  if (parts.length === 0) parts.push({ kind: 'md', text: content });
  return parts;
}
