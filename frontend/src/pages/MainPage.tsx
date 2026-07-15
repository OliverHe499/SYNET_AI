import { useEffect, useRef, useState } from 'react';
import { api, streamChat } from '../api/client';
import { useAuth } from '../store/auth';
import { agentAccent } from '../lib/theme';
import type { Agent, Attachment, Message, ModelInfo, ModelParams, Project, Session, SessionArtifact } from '../types';

// 空状态的灵感示例（按 Agent 给可点即问的卡片）
function examplesFor(agent: Agent | null): string[] {
  const n = agent?.name || '';
  if (/影视|电影|分镜|film/i.test(n))
    return ['把这段剧本做成分镜', '给我 3 套悬疑短片的风格方案', '写一个 30 秒广告的四段式提示词', '帮我把一个创意拍成故事板'];
  if (/代码|程序|工程|code/i.test(n))
    return ['帮我审查这段代码的问题', '用 Python 写一个快速排序', '解释这段报错是什么意思', '把这段代码重构得更清晰'];
  if (/文案|润色|写作|copy|编辑/i.test(n))
    return ['把这段文字润色得更专业', '给我 5 个公众号标题', '把这段话改得更有感染力', '帮我写一段产品介绍'];
  return ['用一句话解释量子纠缠', '帮我列一份周末旅行清单', '给我 3 个高效学习的方法', '把一个复杂概念讲得通俗'];
}
import TopBar from '../components/TopBar';
import AgentList from '../components/AgentList';
import AgentIcon from '../components/AgentIcon';
import LineIcon from '../components/LineIcon';
import SidebarNav from '../components/SidebarNav';
import MessageBubble from '../components/MessageBubble';
import Composer from '../components/Composer';
import ArtifactPanel from '../components/ArtifactPanel';
import CreditsModal from '../components/CreditsModal';
import RechargeModal from '../components/RechargeModal';
import MoveSessionDialog from '../components/MoveSessionDialog';
import FeedbackWidget from '../components/FeedbackWidget';

export default function MainPage() {
  const { user, setCredits } = useAuth();
  // 默认关闭思考模式（默认不显示思考过程）
  const [params, setParams] = useState<ModelParams>({ thinking: false, effort: 'high', temperature: 1, model: '' });

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null); // 当前所在项目（新会话默认进这里）
  const [agentsCollapsed, setAgentsCollapsed] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [sending, setSending] = useState(false);
  const [streamingId, setStreamingId] = useState<number | null>(null);
  const [artifacts, setArtifacts] = useState<SessionArtifact[]>([]);
  const [artifactsOpen, setArtifactsOpen] = useState(true);

  const [showCredits, setShowCredits] = useState(false);
  const [showRecharge, setShowRecharge] = useState(false);
  const [moveIds, setMoveIds] = useState<number[] | null>(null);
  const [toast, setToast] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false); // 移动端侧栏抽屉

  const scrollRef = useRef<HTMLDivElement>(null);
  const tempId = useRef(-1);
  // 当我们为发送而新建会话时，跳过一次自动加载历史，避免清空正在流式输出的消息
  const skipLoadRef = useRef<number | null>(null);
  // 当前流式请求的中止函数（用于"停止生成"）
  const abortRef = useRef<null | (() => void)>(null);

  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3200);
  };

  // 初始加载
  useEffect(() => {
    api.get('/agents').then((r) => {
      setAgents(r.agents);
      // 默认选中第一个 Agent（已移除"默认对话"）
      setSelectedAgentId((cur) => (cur == null && r.agents.length ? r.agents[0].id : cur));
    });
    api.get('/models').then((r) => {
      setModels(r.models);
      setParams((p) => ({ ...p, model: p.model || r.default || r.models[0]?.id || '' }));
    });
    loadNav();
  }, []);

  const loadNav = async () => {
    const r = await api.get('/projects');
    setProjects(r.projects);
    setSessions(r.sessions);
  };

  const loadArtifacts = (sid: number) => {
    api
      .get(`/sessions/${sid}/artifacts`)
      .then((r) => setArtifacts(r.artifacts || []))
      .catch(() => {});
  };

  // 切换会话加载历史
  useEffect(() => {
    if (activeId == null) {
      setMessages([]);
      setArtifacts([]);
      return;
    }
    loadArtifacts(activeId);
    const s = sessions.find((x) => x.id === activeId);
    if (s) {
      setSelectedAgentId(s.agent_id);
      setSelectedProjectId(s.project_id ?? null); // 选中某会话 → 当前项目=它所属项目
    }
    // 刚为发送而新建的会话：消息由发送流程本地维护，跳过这次拉取
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null;
      return;
    }
    api.get(`/sessions/${activeId}/messages`).then((r) => setMessages(r.messages));
  }, [activeId]);

  // 仅当用户已在底部附近时才自动跟随到底部；用户向上翻看时不强制下拉
  const stickBottomRef = useRef(true);
  const onChatScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  useEffect(() => {
    if (!stickBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: streamingId ? 'auto' : 'smooth' });
  }, [messages, streamingId]);
  // 切换会话时回到底部
  useEffect(() => { stickBottomRef.current = true; }, [activeId]);

  // ---- 项目 / 会话操作 ----
  const newProject = async () => {
    const name = window.prompt('项目名称', '新项目');
    if (!name) return;
    await api.post('/projects', { name });
    loadNav();
  };
  const renameProject = async (p: Project) => {
    const name = window.prompt('重命名项目', p.name);
    if (!name) return;
    await api.patch(`/projects/${p.id}`, { name });
    loadNav();
  };
  const deleteProject = async (p: Project) => {
    if (!window.confirm(`删除项目「${p.name}」将连同其下所有会话一并删除，操作不可恢复。确认删除？`)) return;
    await api.del(`/projects/${p.id}`);
    if (sessions.find((s) => s.id === activeId)?.project_id === p.id) setActiveId(null);
    loadNav();
  };

  const newSession = async (projectId: number | null) => {
    try {
      const r = await api.post('/sessions', { projectId, agentId: selectedAgentId });
      await loadNav();
      setActiveId(r.session.id);
    } catch (e: any) {
      showToast(e.message);
    }
  };

  // 批量删除
  const batchDelete = async (ids: number[]) => {
    if (!ids.length) return;
    if (!window.confirm(`确定删除选中的 ${ids.length} 个对话？操作不可恢复。`)) return;
    await api.post('/sessions/batch/delete', { ids });
    if (activeId != null && ids.includes(activeId)) setActiveId(null);
    loadNav();
  };

  // 批量移动：打开同一个弹窗
  const batchMove = (ids: number[]) => { if (ids.length) setMoveIds(ids); };

  // 编辑历史用户消息并从该处重写（删除其后的全部记忆）
  const editResend = async (messageId: number, newText: string) => {
    if (activeId == null || !newText.trim() || sending) return;
    try {
      if (messageId > 0) await api.post(`/sessions/${activeId}/truncate`, { fromMessageId: messageId });
    } catch (e: any) {
      showToast(e.message);
      return;
    }
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === messageId);
      return idx === -1 ? prev : prev.slice(0, idx);
    });
    send(newText.trim(), []);
  };
  const renameSession = async (s: Session) => {
    const title = window.prompt('重命名会话', s.title);
    if (!title) return;
    await api.patch(`/sessions/${s.id}`, { title });
    loadNav();
  };
  const deleteSession = async (s: Session) => {
    if (!window.confirm(`删除会话「${s.title}」？`)) return;
    await api.del(`/sessions/${s.id}`);
    if (activeId === s.id) setActiveId(null);
    loadNav();
  };
  // 打开"移动到项目"弹窗（单个或批量都用它）
  const moveSession = (s: Session) => setMoveIds([s.id]);

  // 执行移动（弹窗选定项目后回调）
  const doMove = async (ids: number[], projectId: number | null) => {
    setMoveIds(null);
    if (!ids.length) return;
    try {
      await api.post('/sessions/batch/move', { ids, projectId });
      loadNav();
    } catch (e: any) {
      showToast(e.message);
    }
  };

  // 拖拽移动：直接把会话移入目标项目（projectId=null 表示移出为独立会话）
  const moveSessionTo = async (sessionId: number, projectId: number | null) => {
    const s = sessions.find((x) => x.id === sessionId);
    if (!s || s.project_id === projectId) return;
    setSessions((prev) =>
      prev.map((x) => (x.id === sessionId ? { ...x, project_id: projectId } : x))
    );
    try {
      await api.patch(`/sessions/${sessionId}`, { projectId });
    } finally {
      loadNav();
    }
  };

  // ---- 选择 Agent ----
  const selectAgent = async (id: number | null) => {
    setSelectedAgentId(id);
    if (activeId != null) {
      await api.patch(`/sessions/${activeId}`, { agentId: id });
      setSessions((prev) => prev.map((s) => (s.id === activeId ? { ...s, agent_id: id } : s)));
    }
  };

  // ---- 发送消息 ----
  const send = async (text: string, attachments: Attachment[]) => {
    stickBottomRef.current = true; // 自己发消息时回到底部
    setSending(true);
    let sid = activeId;
    try {
      if (sid == null) {
        const r = await api.post('/sessions', {
          agentId: selectedAgentId,
          title: text.slice(0, 20),
        });
        sid = r.session.id;
        skipLoadRef.current = sid;
        await loadNav();
        setActiveId(sid);
      }
    } catch (e: any) {
      showToast(e.message);
      setSending(false);
      return;
    }

    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    const userTempId = tempId.current--;
    const userMsg: Message = { id: userTempId, role: 'user', content: text, attachments, created_at: now };
    const aId = tempId.current--;
    const aiMsg: Message = {
      id: aId,
      role: 'assistant',
      content: '',
      reasoning: '',
      agent_id: selectedAgentId,
      pending: true,
      created_at: now,
    };
    setMessages((prev) => [...prev, userMsg, aiMsg]);
    setStreamingId(aId);

    abortRef.current = streamChat(
      {
        sessionId: sid,
        message: text,
        agentId: selectedAgentId,
        attachmentIds: attachments.map((a) => a.id),
        thinking: params.thinking,
        effort: params.effort,
        temperature: params.temperature,
        model: params.model,
      },
      (e) => {
        if (e.type === 'reasoning') {
          setMessages((prev) => prev.map((m) => (m.id === aId ? { ...m, reasoning: (m.reasoning || '') + e.text } : m)));
        } else if (e.type === 'content') {
          setMessages((prev) => prev.map((m) => (m.id === aId ? { ...m, content: m.content + e.text } : m)));
        } else if (e.type === 'tool_call') {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== aId) return m;
              const steps = [...(m.steps || [])];
              if (e.phase === 'start') steps.push({ name: e.name || '', phase: 'running' });
              else {
                for (let i = steps.length - 1; i >= 0; i--) {
                  if (steps[i].name === e.name && steps[i].phase === 'running') {
                    steps[i] = { ...steps[i], phase: e.phase === 'error' ? 'error' : 'done', summary: e.summary };
                    break;
                  }
                }
              }
              return { ...m, steps };
            })
          );
        } else if (e.type === 'artifact_update') {
          if (sid != null) loadArtifacts(sid);
        } else if (e.type === 'done') {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === aId)
                return { ...m, pending: false, credits_cost: e.cost?.credits, id: e.messageId ?? m.id };
              if (m.id === userTempId && e.userMessageId) return { ...m, id: e.userMessageId };
              return m;
            })
          );
          if (e.balance != null) setCredits(e.balance);
          setStreamingId(null);
          setSending(false);
          abortRef.current = null;
          loadNav();
        } else if (e.type === 'error') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === aId
                ? { ...m, pending: false, error: e.error, credits_cost: e.cost?.credits, id: e.messageId ?? m.id }
                : m
            )
          );
          if (e.balance != null) setCredits(e.balance); // 失败也扣已消耗的积分，余额实时更新
          setStreamingId(null);
          setSending(false);
          abortRef.current = null;
          loadNav();
          const costNote = e.cost?.credits ? `（已消耗 ${e.cost.credits} 积分）` : '';
          showToast((e.error || '生成失败') + costNote);
        }
      }
    );
  };

  // 停止生成：中止流式请求，保留已生成的部分
  const stop = () => {
    abortRef.current?.();
    abortRef.current = null;
    setMessages((prev) => prev.map((m) => (m.id === streamingId ? { ...m, pending: false } : m)));
    setStreamingId(null);
    setSending(false);
  };

  // 重新生成最后一条回复：等价于用同样内容重发最后一条用户消息
  const regenerate = () => {
    if (sending) return;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        if (messages[i].id > 0) editResend(messages[i].id, messages[i].content);
        return;
      }
    }
  };

  // 导出当前对话为 Markdown 文件
  const exportConversation = () => {
    if (!messages.length) return;
    const title = sessions.find((s) => s.id === activeId)?.title || '对话';
    let md = `# ${title}\n\n`;
    for (const m of messages) {
      const who = m.role === 'user' ? '🧑 我' : `🤖 ${agents.find((a) => a.id === m.agent_id)?.name || 'AI 助手'}`;
      md += `### ${who}${m.created_at ? `  \n<sub>${m.created_at}</sub>` : ''}\n\n${m.content}\n\n---\n\n`;
    }
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // 移动端：选中后自动收起抽屉
  const selectSessionMobile = (id: number) => { setActiveId(id); setDrawerOpen(false); };
  const selectAgentMobile = (id: number | null) => { selectAgent(id); setDrawerOpen(false); };

  const currentAgent = agents.find((a) => a.id === selectedAgentId) || null;
  const isFilm = /影视|电影|分镜|film/i.test(currentAgent?.name || '');
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div className="layout">
      <TopBar
        params={params}
        setParams={setParams}
        models={models}
        balance={user?.credits ?? 0}
        onOpenCredits={() => setShowCredits(true)}
        onOpenRecharge={() => setShowRecharge(true)}
      />
      <div className="body">
        {drawerOpen && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />}
        <div className={`side-drawer${drawerOpen ? ' open' : ''}`}>
          <AgentList
            agents={agents}
            selectedId={selectedAgentId}
            collapsed={agentsCollapsed}
            onToggleCollapse={() => setAgentsCollapsed((v) => !v)}
            onSelect={selectAgentMobile}
          />
          <SidebarNav
            projects={projects}
            sessions={sessions}
            activeSessionId={activeId}
            selectedProjectId={selectedProjectId}
            onSelectProject={setSelectedProjectId}
            onSelectSession={selectSessionMobile}
            onNewProject={newProject}
            onNewSession={newSession}
            onRenameProject={renameProject}
            onDeleteProject={deleteProject}
            onRenameSession={renameSession}
            onDeleteSession={deleteSession}
            onMoveSession={moveSession}
            onDropSession={moveSessionTo}
            collapsed={navCollapsed}
            onToggleCollapse={() => setNavCollapsed((v) => !v)}
            onBatchDelete={batchDelete}
            onBatchMove={batchMove}
          />
        </div>
        <div className={`col-main${isFilm ? ' cinema' : ''}`} style={{ ['--agent-accent' as any]: agentAccent(currentAgent) }}>
          <div className="chat-toolbar">
            <button className="mobile-menu-btn" onClick={() => setDrawerOpen(true)} title="会话列表">☰</button>
            <span className="chat-title">{sessions.find((s) => s.id === activeId)?.title || '新对话'}</span>
            <span style={{ flex: 1 }} />
            {messages.length > 0 && (
              <button className="btn sm" onClick={exportConversation} title="导出为 Markdown">⬇ 导出</button>
            )}
          </div>
          <div className="chat-scroll" ref={scrollRef} onScroll={onChatScroll}>
            <div className="chat-inner">
              {messages.length === 0 ? (
                <div className="empty-chat">
                  <div className="empty-avatar" style={{ color: agentAccent(currentAgent) }}><AgentIcon agent={currentAgent} size={32} strokeWidth={1.6} /></div>
                  <div className="empty-title">开始与 {currentAgent ? currentAgent.name : 'AI 助手'} 对话</div>
                  <div className="empty-sub">{currentAgent?.description || '选择左侧 Agent，或试试下面的灵感 ↓'}</div>
                  <div className="inspire-grid">
                    {examplesFor(currentAgent).map((ex) => (
                      <button key={ex} className="inspire-card" onClick={() => send(ex, [])}>
                        <span className="inspire-spark"><LineIcon name="bulb" size={16} /></span>
                        <span>{ex}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <MessageBubble
                    key={m.id}
                    msg={m}
                    agents={agents}
                    streaming={m.id === streamingId}
                    onChoose={(text) => send(text, [])}
                    onEditResend={editResend}
                    onRegenerate={!sending && m.id === lastAssistantId ? regenerate : undefined}
                    busy={sending}
                  />
                ))
              )}
            </div>
          </div>
          <Composer
            params={params}
            setParams={setParams}
            models={models}
            currentAgent={currentAgent}
            sending={sending}
            onSend={send}
            onStop={stop}
            onToast={showToast}
          />
        </div>

        {(isFilm || artifacts.length > 0) && (
          <ArtifactPanel
            artifacts={artifacts}
            collapsed={!artifactsOpen}
            onToggle={() => setArtifactsOpen((v) => !v)}
          />
        )}
      </div>

      {showCredits && <CreditsModal balance={user?.credits ?? 0} onClose={() => setShowCredits(false)} />}
      {showRecharge && <RechargeModal onClose={() => setShowRecharge(false)} />}
      {moveIds && (
        <MoveSessionDialog
          projects={projects}
          count={moveIds.length}
          onPick={(projectId) => doMove(moveIds, projectId)}
          onClose={() => setMoveIds(null)}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
      <FeedbackWidget />
    </div>
  );
}
