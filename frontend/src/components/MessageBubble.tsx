import { useState } from 'react';
import type { Agent, Message } from '../types';
import { parseFilmContent, renderMarkdown } from '../lib/message';

// 技能名 → 友好标签
const STEP_LABELS: Record<string, string> = {
  style_direction: '风格定调',
  storyboard_pipeline: '分镜流水线',
  character_core: '人物内核',
  'shot_analyst+segmenter': '九维分析 · 拆分镜',
  asset_prompt: '资产清单',
  review_rubric: '审片打分',
  shot_timer: '镜头计时',
};
function stepLabel(name: string): string {
  if (STEP_LABELS[name]) return STEP_LABELS[name];
  const m = name.match(/^design_shot#(\d+)$/);
  if (m) return `设计分镜 ${m[1]}`;
  return name;
}
import { copyText } from '../lib/clipboard';
import { agentAccent } from '../lib/theme';
import AgentIcon from './AgentIcon';
import OptionsBlock from './OptionsBlock';
import { StyleCard, StoryboardCards, ShotListCard } from './FilmCards';

export default function MessageBubble({
  msg,
  agents,
  streaming,
  onChoose,
  onEditResend,
  onRegenerate,
  busy,
}: {
  msg: Message;
  agents: Agent[];
  streaming?: boolean;
  onChoose?: (message: string) => void;
  onEditResend?: (messageId: number, newText: string) => void;
  onRegenerate?: () => void;
  busy?: boolean;
}) {
  const timeShort = (s?: string | null) => (s ? s.replace(/^\d{4}[-/]/, '').replace(/:\d{2}$/, '') : '');
  const isUser = msg.role === 'user';
  const [showReasoning, setShowReasoning] = useState(false);
  const [showSteps, setShowSteps] = useState(true);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const agent = agents.find((a) => a.id === msg.agent_id);

  if (isUser) {
    const canEdit = !!onEditResend && msg.id > 0 && !busy;
    return (
      <div className="msg user">
        <div className="user-wrap">
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="attach-pills">
              {msg.attachments.map((a) => (
                <span className="pill" key={a.id}>📎 {a.name}</span>
              ))}
            </div>
          )}
          {editing ? (
            <div className="user-edit">
              <textarea
                value={editText}
                autoFocus
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (editText.trim()) { setEditing(false); onEditResend!(msg.id, editText); }
                  }
                  if (e.key === 'Escape') setEditing(false);
                }}
              />
              <div className="user-edit-actions">
                <span className="user-edit-tip">编辑后将从这里重写，并删除其后的对话记忆</span>
                <button className="btn sm" onClick={() => setEditing(false)}>取消</button>
                <button
                  className="btn sm primary"
                  disabled={!editText.trim()}
                  onClick={() => { setEditing(false); onEditResend!(msg.id, editText); }}
                >重写</button>
              </div>
            </div>
          ) : (
            <>
              <div className="content">{msg.content}</div>
              <div className="user-foot">
                {msg.created_at && <span className="msg-time">{timeShort(msg.created_at)}</span>}
                <button className="mini-act" title="复制" onClick={async () => {
                  if (await copyText(msg.content)) { setCopied(true); setTimeout(() => setCopied(false), 1200); }
                }}>{copied ? '✓' : '⧉'}</button>
                {canEdit && (
                  <button className="mini-act" title="编辑并从此处重写"
                    onClick={() => { setEditText(msg.content); setEditing(true); }}>✎ 编辑</button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const parts = parseFilmContent(msg.content);
  const mdText = parts.filter((p) => p.kind === 'md').map((p) => (p as any).text).join('\n\n');
  const hasBody = parts.some((p) => p.kind !== 'md' || (p as any).text.trim());

  const copy = async () => {
    if (await copyText(mdText)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  // 代码块「复制」按钮：事件委托读取该块文本
  const handleContentClick = async (e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest('.copy-code') as HTMLButtonElement | null;
    if (!btn) return;
    const code = btn.closest('.code-block')?.querySelector('code')?.textContent || '';
    if (await copyText(code)) {
      const old = btn.textContent;
      btn.textContent = '✓ 已复制';
      setTimeout(() => { btn.textContent = old; }, 1200);
    }
  };

  return (
    <div className="msg assistant">
      <div className="assistant-card">
        <div className="assistant-head">
          <div className="avatar" style={{ color: agentAccent(agent || null) }}><AgentIcon agent={agent || null} size={18} /></div>
          <div className="who">{agent?.name || 'AI 助手'}</div>
          <div className="head-spacer" />
          {!streaming && hasBody && (
            <div className="msg-actions">
              {onRegenerate && <button onClick={onRegenerate} title="重新生成">↻ 重新生成</button>}
              <button onClick={copy} title="复制回答">{copied ? '✓ 已复制' : '⧉ 复制'}</button>
            </div>
          )}
        </div>

        {msg.steps && msg.steps.length > 0 ? (
          <div className="steps">
            <div className="steps-head" onClick={() => setShowSteps((v) => !v)}>
              {showSteps ? '▾' : '▸'} 🛠 流水线 · {msg.steps.length} 步
              {streaming
                ? (() => {
                    const r = msg.steps!.find((s) => s.phase === 'running');
                    return r ? <span className="steps-now"> · 正在{stepLabel(r.name)}…</span> : '（整理中…）';
                  })()
                : ''}
            </div>
            {showSteps && (
              <div className="steps-body">
                {msg.steps.map((s, i) => (
                  <div key={i} className={`step step-${s.phase}`}>
                    <span className="step-ico">
                      {s.phase === 'running' ? '◌' : s.phase === 'error' ? '✕' : '✓'}
                    </span>
                    <span className="step-name">{stepLabel(s.name)}</span>
                    {s.summary && <span className="step-sum">{s.summary}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {msg.reasoning ? (
          <div className="reasoning">
            <div className="reasoning-head" onClick={() => setShowReasoning((v) => !v)}>
              {showReasoning ? '▾' : '▸'} 💭 思考过程{streaming ? '（生成中…）' : ''}
            </div>
            {showReasoning && <div className="reasoning-body">{msg.reasoning}</div>}
          </div>
        ) : null}

        {streaming && !hasBody && !(msg.steps && msg.steps.length) && !msg.reasoning && (
          <div className="thinking-now"><span className="step-ico">◌</span> 正在理解需求…</div>
        )}

        {(hasBody || streaming) && (
          <div className="content markdown" onClick={handleContentClick}>
            {parts.map((p, i) => {
              if (p.kind === 'md')
                return p.text.trim()
                  ? <div key={i} dangerouslySetInnerHTML={{ __html: renderMarkdown(p.text) }} />
                  : null;
              if (p.kind === 'options')
                return !p.synthesized || !streaming
                  ? <OptionsBlock key={i} data={p.data} disabled={streaming} onChoose={onChoose || (() => {})} />
                  : null;
              if (p.kind === 'style') return <StyleCard key={i} data={p.data} />;
              if (p.kind === 'shots') return <StoryboardCards key={i} data={p.data} />;
              if (p.kind === 'shotlist') return <ShotListCard key={i} data={p.data} />;
              return null;
            })}
            {streaming && <span className="type-cursor">▍</span>}
          </div>
        )}

        {msg.error && <div className="content" style={{ color: 'var(--danger)' }}>⚠ {msg.error}</div>}

        {!streaming && (msg.created_at || (msg.credits_cost != null && msg.credits_cost > 0)) && (
          <div className="meta">
            {msg.created_at && <span>{timeShort(msg.created_at)}</span>}
            {msg.credits_cost != null && msg.credits_cost > 0 && <span>· 本次消耗 {msg.credits_cost} 积分</span>}
          </div>
        )}
      </div>
    </div>
  );
}
