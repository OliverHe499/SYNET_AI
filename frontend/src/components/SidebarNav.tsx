import { useEffect, useState } from 'react';
import type { Project, Session } from '../types';

interface Props {
  projects: Project[];
  sessions: Session[];
  activeSessionId: number | null;
  selectedProjectId: number | null;
  onSelectProject: (id: number | null) => void;
  onSelectSession: (id: number) => void;
  onNewProject: () => void;
  onNewSession: (projectId: number | null) => void;
  onRenameProject: (p: Project) => void;
  onDeleteProject: (p: Project) => void;
  onRenameSession: (s: Session) => void;
  onDeleteSession: (s: Session) => void;
  onMoveSession: (s: Session) => void;
  onDropSession: (sessionId: number, projectId: number | null) => void;
  onBatchDelete: (ids: number[]) => void | Promise<void>;
  onBatchMove: (ids: number[]) => void | Promise<void>;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export default function SidebarNav(props: Props) {
  const { projects, sessions, activeSessionId } = props;
  const [folded, setFolded] = useState<Set<number>>(new Set());
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');

  const toggleFold = (id: number) => {
    setFolded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // 选中的会话所属项目自动展开，便于看到（含新建的会话）
  useEffect(() => {
    const s = sessions.find((x) => x.id === activeSessionId);
    if (s && s.project_id != null) setFolded((prev) => (prev.has(s.project_id!) ? new Set([...prev].filter((id) => id !== s.project_id)) : prev));
  }, [activeSessionId, sessions]);

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const exitSelect = () => { setSelectMode(false); setSelected(new Set()); };

  const standalone = sessions.filter((s) => s.project_id == null);

  const onDrop = (projectId: number | null) => {
    if (dragId != null) props.onDropSession(dragId, projectId);
    setDragId(null);
    setDropTarget(null);
  };

  const renderSession = (s: Session) => {
    const isSel = selected.has(s.id);
    return (
      <div
        key={s.id}
        className={`session-row${activeSessionId === s.id && !selectMode ? ' active' : ''}${dragId === s.id ? ' dragging' : ''}${isSel ? ' selected' : ''}`}
        draggable={!selectMode}
        onDragStart={(e) => {
          if (selectMode) return;
          setDragId(s.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(s.id));
        }}
        onDragEnd={() => { setDragId(null); setDropTarget(null); }}
        onClick={() => (selectMode ? toggleSelect(s.id) : props.onSelectSession(s.id))}
      >
        {selectMode ? (
          <span className="sel-box">{isSel ? '✓' : ''}</span>
        ) : (
          <span className="drag-handle" title="拖拽移动到项目">⠿</span>
        )}
        <span className="title">💬 {s.title}</span>
        {!selectMode && (
          <span className="row-actions">
            <button title="移动到项目" onClick={(e) => { e.stopPropagation(); props.onMoveSession(s); }}>⇄</button>
            <button title="重命名" onClick={(e) => { e.stopPropagation(); props.onRenameSession(s); }}>✎</button>
            <button title="删除" onClick={(e) => { e.stopPropagation(); props.onDeleteSession(s); }}>🗑</button>
          </span>
        )}
      </div>
    );
  };

  if (props.collapsed) {
    return (
      <div className="col-nav collapsed">
        <div className="nav-head" style={{ justifyContent: 'center' }}>
          <button className="chev-btn" onClick={props.onToggleCollapse} title="展开会话栏">»</button>
        </div>
        <div className="nav-rail">
          <button className="chev-btn" title="新会话" onClick={() => props.onNewSession(null)}>＋</button>
        </div>
      </div>
    );
  }

  return (
    <div className="col-nav">
      <div className="nav-head">
        <span className="label">项目 / 会话</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`chev-btn${selectMode ? ' on' : ''}`}
            onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
            title="批量操作"
            style={{ width: 'auto', padding: '0 8px', fontSize: 12 }}
          >批量</button>
          <button className="chev-btn" onClick={props.onToggleCollapse} title="折叠">«</button>
        </div>
      </div>

      {selectMode ? (
        <div className="batch-bar">
          <span className="batch-count">已选 {selected.size}</span>
          <button className="btn sm" onClick={() => setSelected(new Set(sessions.map((s) => s.id)))}>全选</button>
          <button className="btn sm" disabled={!selected.size} onClick={() => { props.onBatchMove([...selected]); exitSelect(); }}>移动</button>
          <button className="btn sm danger" disabled={!selected.size} onClick={async () => { await props.onBatchDelete([...selected]); exitSelect(); }}>删除</button>
          <button className="btn sm" onClick={exitSelect}>取消</button>
        </div>
      ) : (
        <div className="nav-actions">
          <button
            className="btn sm"
            title={props.selectedProjectId != null ? '在当前项目下新建会话' : '新建独立会话'}
            onClick={() => props.onNewSession(props.selectedProjectId)}
          >
            + 新会话
          </button>
          <button className="btn sm" onClick={props.onNewProject}>+ 新项目</button>
        </div>
      )}

      {!selectMode && (
        <div className="nav-search">
          <input
            value={search}
            placeholder="🔍 搜索会话…"
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && <button className="nav-search-clear" onClick={() => setSearch('')}>×</button>}
        </div>
      )}

      {search.trim() ? (
        <div className="nav-scroll">
          <div className="nav-section-label">搜索结果</div>
          {(() => {
            const kw = search.trim().toLowerCase();
            const hits = sessions.filter((s) => s.title.toLowerCase().includes(kw));
            return hits.length ? hits.map((s) => renderSession(s)) : (
              <div className="session-row empty">没有匹配的会话</div>
            );
          })()}
        </div>
      ) : (
      <div className="nav-scroll">
        {projects.map((p) => {
          const list = sessions.filter((s) => s.project_id === p.id);
          const isFolded = folded.has(p.id);
          const isDropping = dropTarget === `p:${p.id}`;
          return (
            <div
              className={`proj${isDropping ? ' drop-over' : ''}${props.selectedProjectId === p.id ? ' selected' : ''}`}
              key={p.id}
              onDragOver={(e) => { if (dragId != null) { e.preventDefault(); setDropTarget(`p:${p.id}`); } }}
              onDragLeave={(e) => { if (e.currentTarget === e.target) setDropTarget((t) => (t === `p:${p.id}` ? null : t)); }}
              onDrop={(e) => { e.preventDefault(); onDrop(p.id); }}
            >
              <div className="proj-head" onClick={() => { toggleFold(p.id); props.onSelectProject(p.id); }}>
                <span>{isFolded ? '▸' : '▾'}</span>
                <span style={{ flex: 1 }}>📁 {p.name}</span>
                <span className="row-actions">
                  <button title="项目下新建会话" onClick={(e) => { e.stopPropagation(); props.onNewSession(p.id); }}>+</button>
                  <button title="重命名" onClick={(e) => { e.stopPropagation(); props.onRenameProject(p); }}>✎</button>
                  <button title="删除项目" onClick={(e) => { e.stopPropagation(); props.onDeleteProject(p); }}>🗑</button>
                </span>
              </div>
              {isDropping && <div className="drop-hint">放到「{p.name}」</div>}
              {!isFolded &&
                (list.length ? (
                  list.map((s) => renderSession(s))
                ) : (
                  <div className="session-row empty">拖拽会话到此处</div>
                ))}
            </div>
          );
        })}

        <div
          className={`standalone-zone${dropTarget === 'standalone' ? ' drop-over' : ''}`}
          onDragOver={(e) => { if (dragId != null) { e.preventDefault(); setDropTarget('standalone'); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDropTarget((t) => (t === 'standalone' ? null : t)); }}
          onDrop={(e) => { e.preventDefault(); onDrop(null); }}
        >
          <div className="nav-section-label">独立会话{dropTarget === 'standalone' ? ' · 放此移出项目' : ''}</div>
          {standalone.length ? (
            standalone.map((s) => renderSession(s))
          ) : (
            <div className="session-row empty">暂无独立会话</div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
