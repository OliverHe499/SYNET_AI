import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const projectsRouter = Router();

const textWeight = (value: unknown) => (typeof value === 'string' ? value.trim().length : 0);

const episodeWeight = (episodes: unknown) => {
  if (!Array.isArray(episodes)) return 0;
  return episodes.reduce((total, episode: any) => {
    const scriptLines = Array.isArray(episode?.scriptLines) ? episode.scriptLines : [];
    const shots = Array.isArray(episode?.shots) ? episode.shots : [];
    return total
      + 100
      + textWeight(episode?.title)
      + textWeight(episode?.scene)
      + scriptLines.reduce((sum: number, line: unknown) => sum + textWeight(line), 0)
      + shots.reduce((sum: number, shot: any) => {
        const lines = Array.isArray(shot?.[1]) ? shot[1] : [];
        return sum + textWeight(shot?.[0]) + lines.reduce((lineSum: number, line: unknown) => lineSum + textWeight(line), 0);
      }, 0);
  }, 0);
};

const preferText = (incoming: unknown, current: unknown) => (
  textWeight(current) > textWeight(incoming) ? current : incoming
);

const scriptArchiveControlledKeys = [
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

const directorCaptureCount = (project: any) => (
  Array.isArray(project?.cameras)
    ? project.cameras.reduce((total: number, camera: any) => total + (Array.isArray(camera?.captures) ? camera.captures.length : 0), 0)
    : 0
);

const preserveDirectorCaptures = (incomingCanvas: any, currentCanvas: any) => {
  if (!incomingCanvas || !currentCanvas) return incomingCanvas || currentCanvas;
  const incomingNodes = Array.isArray(incomingCanvas.nodes) ? [...incomingCanvas.nodes] : [];
  const currentNodes = Array.isArray(currentCanvas.nodes) ? currentCanvas.nodes : [];
  const protectedNodes = currentNodes.filter((node: any) => node?.result?.directorDeskCaptureKey);
  protectedNodes.forEach((node: any) => {
    if (!incomingNodes.some((item: any) => item?.id === node.id)) incomingNodes.push(node);
  });
  const currentDirectorProjects = new Map(currentNodes
    .filter((node: any) => node?.directorDeskProject)
    .map((node: any) => [node.id, node.directorDeskProject]));
  const nodes = incomingNodes.map((node: any) => {
    const currentProject = currentDirectorProjects.get(node?.id);
    return currentProject && directorCaptureCount(currentProject) > directorCaptureCount(node?.directorDeskProject)
      ? { ...node, directorDeskProject: currentProject }
      : node;
  });
  const protectedIds = new Set(protectedNodes.map((node: any) => node.id));
  const edges = Array.isArray(incomingCanvas.edges) ? [...incomingCanvas.edges] : [];
  (Array.isArray(currentCanvas.edges) ? currentCanvas.edges : []).forEach((edge: any) => {
    if ((protectedIds.has(edge?.from) || protectedIds.has(edge?.to)) && !edges.some((item: any) => item?.id === edge.id)) edges.push(edge);
  });
  return { ...incomingCanvas, nodes, edges };
};

const preserveDirectorCaptureListRefs = (incomingLists: any, currentLists: any, currentCanvas: any) => {
  if (!Array.isArray(incomingLists)) return Array.isArray(currentLists) ? currentLists : incomingLists;
  const protectedIds = new Set((Array.isArray(currentCanvas?.nodes) ? currentCanvas.nodes : [])
    .filter((node: any) => node?.result?.directorDeskCaptureKey)
    .map((node: any) => node.id));
  if (!protectedIds.size || !Array.isArray(currentLists)) return incomingLists;
  return incomingLists.map((list: any) => {
    const currentList = currentLists.find((item: any) => item?.id === list?.id);
    const protectedNodeIds = (Array.isArray(currentList?.nodeIds) ? currentList.nodeIds : []).filter((id: string) => protectedIds.has(id));
    return protectedNodeIds.length
      ? { ...list, nodeIds: Array.from(new Set([...(Array.isArray(list?.nodeIds) ? list.nodeIds : []), ...protectedNodeIds])) }
      : list;
  });
};

const mergeDraftMetadata = (incomingDraft: any = {}, currentDraft: any = {}) => {
  const next = { ...currentDraft, ...incomingDraft };
  const incomingArchiveRevision = Number(incomingDraft.scriptArchiveRevision || 0);
  const currentArchiveRevision = Number(currentDraft.scriptArchiveRevision || 0);
  if (incomingArchiveRevision !== currentArchiveRevision) {
    const archiveWinner = incomingArchiveRevision > currentArchiveRevision ? incomingDraft : currentDraft;
    scriptArchiveControlledKeys.forEach((key) => {
      next[key] = archiveWinner[key];
    });
  } else {
    if (episodeWeight(currentDraft.episodes) > episodeWeight(incomingDraft.episodes)) next.episodes = currentDraft.episodes;
    [
      'idea',
      'expertStatus',
      'referenceScriptText',
      'worldview',
      'outlinePreflight',
      'logicRules',
      'propsSetting',
      'characterSetting',
      'storyOutline',
    ].forEach((key) => {
      next[key] = preferText(incomingDraft[key], currentDraft[key]);
    });
  }
  ['storyboardVersions', 'assetLibrary'].forEach((key) => {
    if (Array.isArray(incomingDraft[key])) next[key] = incomingDraft[key];
    else if (Array.isArray(currentDraft[key])) next[key] = currentDraft[key];
  });
  if (incomingArchiveRevision === currentArchiveRevision) {
    ['storyHighlights', 'pendingRuleCards', 'contextBlocks', 'episodeProductionSettings'].forEach((key) => {
      if (Array.isArray(currentDraft[key]) && (!Array.isArray(incomingDraft[key]) || currentDraft[key].length > incomingDraft[key].length)) {
        next[key] = currentDraft[key];
      }
    });
  }
  if (incomingDraft.assetCanvas || currentDraft.assetCanvas) {
    next.assetCanvas = preserveDirectorCaptures(incomingDraft.assetCanvas, currentDraft.assetCanvas);
    next.assetCanvasLists = preserveDirectorCaptureListRefs(
      incomingDraft.assetCanvasLists,
      currentDraft.assetCanvasLists,
      currentDraft.assetCanvas,
    );
  }
  if (incomingDraft.episodeVideoWorkspace || currentDraft.episodeVideoWorkspace) {
    const incomingWorkspace = incomingDraft.episodeVideoWorkspace;
    const currentWorkspace = currentDraft.episodeVideoWorkspace;
    const incomingRevision = Number(incomingWorkspace?.revision || 0);
    const currentRevision = Number(currentWorkspace?.revision || 0);
    const incomingUpdatedAt = Date.parse(String(incomingWorkspace?.updatedAt || '')) || 0;
    const currentUpdatedAt = Date.parse(String(currentWorkspace?.updatedAt || '')) || 0;
    next.episodeVideoWorkspace = currentRevision > incomingRevision || (currentRevision === incomingRevision && currentUpdatedAt > incomingUpdatedAt)
      ? currentWorkspace
      : incomingWorkspace;
  }
  return next;
};

const mergeProjectMetadata = (incoming: any, currentRaw: string) => {
  let current: any = {};
  try { current = currentRaw ? JSON.parse(currentRaw) : {}; } catch { current = {}; }
  if (incoming?.source !== 'shulu-film' || current?.source !== 'shulu-film') return incoming || {};
  if (incoming?.code && current?.code && String(incoming.code) !== String(current.code)) return incoming;
  return {
    ...current,
    ...incoming,
    draft: mergeDraftMetadata(incoming?.draft || {}, current?.draft || {}),
  };
};

projectsRouter.get('/code/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: '缺少项目编码' });

  const projects = db
    .prepare('SELECT id, name, metadata, created_at, updated_at FROM projects ORDER BY updated_at DESC, id DESC')
    .all() as { id: number; name: string; metadata: string; created_at: string; updated_at: string | null }[];
  const project = projects.find((item) => {
    try {
      const metadata = JSON.parse(item.metadata || '{}');
      return metadata?.source === 'shulu-film' && String(metadata?.code || '').toUpperCase() === code;
    } catch {
      return false;
    }
  });

  if (!project) return res.status(404).json({ error: '项目不存在' });
  res.json({ project });
});

projectsRouter.use(requireAuth);

// 项目树 + 独立会话
projectsRouter.get('/', (req, res) => {
  const uid = req.user!.id;
  const projectRows = db
    .prepare('SELECT id, name, metadata, created_at, updated_at FROM projects WHERE user_id = ? ORDER BY updated_at DESC, id DESC')
    .all(uid) as { id: number; name: string; metadata: string; created_at: string; updated_at: string | null }[];
  const seenShuluProjects = new Set<string>();
  const projects = projectRows.filter((project) => {
    try {
      const metadata = JSON.parse(project.metadata || '{}');
      if (metadata?.source !== 'shulu-film') return true;
      const identity = String(metadata?.localId || metadata?.code || '').trim();
      if (!identity) return true;
      if (seenShuluProjects.has(identity)) return false;
      seenShuluProjects.add(identity);
      return true;
    } catch {
      return true;
    }
  });
  const sessions = db
    .prepare(
      'SELECT id, project_id, title, agent_id, updated_at FROM sessions WHERE user_id = ? ORDER BY updated_at DESC'
    )
    .all(uid);
  res.json({ projects, sessions });
});

projectsRouter.post('/', (req, res) => {
  const name = (req.body?.name || '新项目').toString().slice(0, 100);
  const incomingMetadata = req.body?.metadata || {};
  if (incomingMetadata?.source === 'shulu-film') {
    const localId = String(incomingMetadata?.localId || '').trim();
    const code = String(incomingMetadata?.code || '').trim().toUpperCase();
    const existingProjects = db
      .prepare('SELECT id, name, metadata FROM projects WHERE user_id = ? ORDER BY updated_at DESC, id DESC')
      .all(req.user!.id) as { id: number; name: string; metadata: string }[];
    const existing = existingProjects.find((project) => {
      try {
        const metadata = JSON.parse(project.metadata || '{}');
        if (metadata?.source !== 'shulu-film') return false;
        return (!!localId && String(metadata?.localId || '') === localId)
          || (!!code && String(metadata?.code || '').toUpperCase() === code);
      } catch {
        return false;
      }
    });
    if (existing) {
      const metadata = JSON.stringify(mergeProjectMetadata(incomingMetadata, existing.metadata));
      db.prepare("UPDATE projects SET name = ?, metadata = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
        .run(name, metadata, existing.id, req.user!.id);
      return res.json({ project: { id: existing.id, name, metadata } });
    }
  }
  const metadata = JSON.stringify(incomingMetadata);
  const info = db
    .prepare("INSERT INTO projects (user_id, name, metadata, updated_at) VALUES (?, ?, ?, datetime('now'))")
    .run(req.user!.id, name, metadata);
  res.json({ project: { id: Number(info.lastInsertRowid), name, metadata } });
});

projectsRouter.patch('/:id', (req, res) => {
  const current = db
    .prepare('SELECT name, metadata FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as { name: string; metadata: string } | undefined;
  if (!current) return res.status(404).json({ error: '项目不存在' });
  const name = (req.body?.name ?? current.name).toString().slice(0, 100);
  const metadata = req.body?.metadata === undefined ? current.metadata : JSON.stringify(mergeProjectMetadata(req.body.metadata || {}, current.metadata));
  const r = db
    .prepare("UPDATE projects SET name = ?, metadata = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(name, metadata, req.params.id, req.user!.id);
  if (r.changes === 0) return res.status(404).json({ error: '项目不存在' });
  res.json({ ok: true, project: { id: Number(req.params.id), name, metadata } });
});

// 删除项目：级联删除其下会话与消息（DB 外键 ON DELETE CASCADE）
projectsRouter.delete('/:id', (req, res) => {
  const r = db
    .prepare('DELETE FROM projects WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);
  if (r.changes === 0) return res.status(404).json({ error: '项目不存在' });
  res.json({ ok: true });
});
