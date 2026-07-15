import { useRef, useState } from 'react';
import { api } from '../api/client';
import { agentAccent } from '../lib/theme';
import AgentIcon from './AgentIcon';
import type { Agent, Attachment, ModelInfo, ModelParams } from '../types';

export interface PendingFile {
  id: number;
  name: string;
  size: number;
  note: string | null;
}

interface Props {
  params: ModelParams;
  setParams: (p: ModelParams) => void;
  models: ModelInfo[];
  currentAgent: Agent | null;
  sending: boolean;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop?: () => void;
  onToast: (msg: string) => void;
}

const MAX_FILES = 20;
const MAX_SIZE = 20 * 1024 * 1024;
const ALLOWED = ['.jpg','.jpeg','.png','.gif','.webp','.doc','.docx','.pdf','.xls','.xlsx','.csv','.txt','.md','.json','.zip','.rar','.7z'];

export default function Composer({ params, setParams, models, currentAgent, sending, onSend, onStop, onToast }: Props) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const currentModel = models.find((m) => m.id === params.model);
  const shortName = (n: string) => n.split('·')[0].replace('DeepSeek ', '').trim() || n;

  const handleFiles = async (list: FileList | null) => {
    if (!list || !list.length) return;
    const arr = Array.from(list);
    // 前端先校验（PRD 4.2），后端会再次校验
    if (files.length + arr.length > MAX_FILES) return onToast('单次最多上传 20 个文件');
    for (const f of arr) {
      const ext = '.' + f.name.split('.').pop()?.toLowerCase();
      if (!ALLOWED.includes(ext)) return onToast(`不支持的文件类型：${ext}`);
      if (f.size > MAX_SIZE) return onToast('单个文件不能超过 20MB');
    }
    setUploading(true);
    try {
      const { files: uploaded } = await api.upload(arr);
      setFiles((prev) => [...prev, ...uploaded]);
      const noted = uploaded.filter((u: any) => u.note);
      if (noted.length) noted.forEach((u: any) => onToast(`${u.name}：${u.note}`));
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeFile = async (id: number) => {
    try { await api.del(`/upload/${id}`); } catch { /* ignore */ }
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const submit = () => {
    if (!text.trim() || sending) return;
    onSend(text.trim(), files.map((f) => ({ id: f.id, name: f.name })));
    setText('');
    setFiles([]);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="composer">
      <div className="composer-inner">
        <div className="composer-toolbar">
          {/* 模型选择（输入框旁，点击上拉） */}
          <div className="model-select">
            <button className="model-select-btn" onClick={() => setModelOpen((o) => !o)} title="选择模型">
              🧠 {currentModel ? shortName(currentModel.name) : params.model || '模型'}
              <span className="caret">{modelOpen ? '▾' : '▴'}</span>
            </button>
            {modelOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setModelOpen(false)} />
                <div className="model-menu">
                  <div className="model-menu-title">选择模型</div>
                  {models.map((m) => (
                    <button
                      key={m.id}
                      className={`model-menu-item${params.model === m.id ? ' active' : ''}`}
                      onClick={() => { setParams({ ...params, model: m.id }); setModelOpen(false); }}
                    >
                      <span className="mm-name">{m.name}{params.model === m.id ? ' ✓' : ''}</span>
                      <span className="mm-price">命中 {m.priceInputCached} · 未命中 {m.priceInputUncached} · 输出 {m.priceOutput}（元/百万）</span>
                    </button>
                  ))}
                  {models.length === 0 && <div className="mm-price" style={{ padding: 8 }}>暂无可用模型</div>}
                </div>
              </>
            )}
          </div>

          {/* 思考模式开关（PRD 4.1 输入区独立按钮） */}
          <button
            className={`toggle${params.thinking ? ' on' : ''}`}
            onClick={() => setParams({ ...params, thinking: !params.thinking })}
            title="一键开关思考模式"
          >
            <span className="dot" /> 思考模式 {params.thinking ? '开' : '关'}
          </button>
          {params.thinking && (
            <select
              value={params.effort}
              onChange={(e) => setParams({ ...params, effort: e.target.value as 'high' | 'max' })}
              style={{ border: '1px solid var(--border)', borderRadius: 16, padding: '4px 8px', fontSize: 12 }}
            >
              <option value="high">强度 high</option>
              <option value="max">强度 max</option>
            </select>
          )}
          <span className="current-agent">
            当前：
            <b style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
              {currentAgent && <span style={{ color: agentAccent(currentAgent), display: 'inline-flex' }}><AgentIcon agent={currentAgent} size={14} /></span>}
              {currentAgent ? currentAgent.name : 'AI 助手'}
            </b>
          </span>
        </div>

        {files.length > 0 && (
          <div className="upload-pills">
            {files.map((f) => (
              <span className="pill" key={f.id}>
                📎 {f.name}
                <button style={{ border: 'none', background: 'none', cursor: 'pointer' }} onClick={() => removeFile(f.id)}>✕</button>
              </span>
            ))}
          </div>
        )}

        <div className="composer-box">
          <textarea
            rows={2}
            value={text}
            placeholder="输入消息，Enter 发送，Shift+Enter 换行"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="composer-actions">
            <input
              ref={fileRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => handleFiles(e.target.files)}
            />
            <button className="btn sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? '上传中…' : '📎 上传文件'}
            </button>
            <span className="spacer" />
            {sending && onStop ? (
              <button className="btn stop-btn" onClick={onStop}>■ 停止生成</button>
            ) : (
              <button className="btn primary" onClick={submit} disabled={sending || !text.trim()}>
                {sending ? '生成中…' : '发送'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
