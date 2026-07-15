import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useMemo } from 'react';
import './directorDesk.css';
import { DirectorDeskShell } from './app/layout/DirectorDeskShell';
import { DirectorCanvas } from './editor/canvas/DirectorCanvas';
import { createDefaultDirectorProject, useDirectorStore } from './editor/store/directorStore';
import type { DirectorProject } from './editor/schema/directorProject';
import { DirectorDeskHostContext } from './editor/io/hostContext';
import type { DirectorDeskCanvasCapture } from './editor/io/hostBridge';

function isEditableShortcutTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export default function DirectorDeskEmbedded({
  scopeId,
  title,
  project,
  onProjectChange,
  onCapturesSend,
  onClose,
}: {
  scopeId: string;
  title: string;
  project?: DirectorProject;
  onProjectChange?: (project: DirectorProject) => void;
  onCapturesSend?: (captures: DirectorDeskCanvasCapture[]) => void;
  onClose: () => void;
}) {
  const viewMode = useDirectorStore((state) => state.viewMode);
  const setViewMode = useDirectorStore((state) => state.setViewMode);
  const onProjectChangeRef = useRef(onProjectChange);
  const hostContextValue = useMemo(() => ({ onCapturesSend }), [onCapturesSend]);

  useEffect(() => {
    onProjectChangeRef.current = onProjectChange;
  }, [onProjectChange]);

  useEffect(() => {
    const store = useDirectorStore.getState();
    store.replaceProject(project || createDefaultDirectorProject());
    store.setViewportPanelsCollapsed(false);
    onProjectChangeRef.current?.(useDirectorStore.getState().project);
  }, [scopeId]);

  useEffect(() => {
    let previousProjectJson = JSON.stringify(useDirectorStore.getState().project);
    let saveTimer: number | null = null;

    const unsubscribe = useDirectorStore.subscribe((state) => {
      const nextProjectJson = JSON.stringify(state.project);
      if (nextProjectJson === previousProjectJson) return;

      previousProjectJson = nextProjectJson;
      if (saveTimer != null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        onProjectChangeRef.current?.(JSON.parse(nextProjectJson) as DirectorProject);
      }, 250);
    });

    return () => {
      unsubscribe();
      if (saveTimer != null) window.clearTimeout(saveTimer);
    };
  }, [scopeId]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isEditableShortcutTarget(event.target)) return;
      if (!event.metaKey && !event.ctrlKey) return;

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        useDirectorStore.getState().copySelectedObjects();
        return;
      }

      if (key === 'v') {
        event.preventDefault();
        useDirectorStore.getState().pasteClipboardObjects();
        return;
      }

      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        useDirectorStore.getState().undo();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="director-desk-embed director-desk-theme-dark">
      <div className="app-shell">
        <header className="top-bar">
          <div className="top-bar-left">
            <h1 className="top-bar-title">{title || '3D导演台'}</h1>
          </div>
          <div className="top-bar-center">
            <div className="mode-toggle ui-segmented" role="group" aria-label="视角切换">
              <button
                className={`mode-toggle-button ui-segmented-item ${viewMode === 'director' ? 'ui-segmented-item-active' : ''}`}
                aria-pressed={viewMode === 'director'}
                type="button"
                onClick={() => setViewMode('director')}
              >
                Director
              </button>
              <button
                className={`mode-toggle-button ui-segmented-item ${viewMode === 'camera' ? 'ui-segmented-item-active' : ''}`}
                aria-pressed={viewMode === 'camera'}
                type="button"
                onClick={() => setViewMode('camera')}
              >
                Camera
              </button>
            </div>
          </div>
          <div className="top-bar-actions">
            <button className="top-bar-action-button" type="button" aria-label="Close" title="Close" onClick={onClose}>
              <X aria-hidden="true" size={16} strokeWidth={1.8} />
            </button>
          </div>
        </header>
        <DirectorDeskHostContext.Provider value={hostContextValue}>
          <DirectorDeskShell>
            <DirectorCanvas />
          </DirectorDeskShell>
        </DirectorDeskHostContext.Provider>
      </div>
    </div>
  );
}

