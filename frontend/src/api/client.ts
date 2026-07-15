const TOKEN_KEY = 'agentweb_token';
let memoryToken: string | null = null;

export function getToken(): string | null {
  try {
    return window.localStorage?.getItem(TOKEN_KEY) || memoryToken;
  } catch {
    return memoryToken;
  }
}
export function setToken(t: string | null) {
  memoryToken = t;
  try {
    if (t) window.localStorage?.setItem(TOKEN_KEY, t);
    else window.localStorage?.removeItem(TOKEN_KEY);
  } catch {
    /* localStorage may be unavailable in embedded browser contexts. */
  }
}

async function request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body && !(options.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(options.headers as Record<string, string>),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number; data?: unknown };
    error.status = res.status;
    error.data = data;
    throw error;
  }
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data as T;
}

export const api = {
  get: <T = any>(p: string) => request<T>(p),
  post: <T = any>(p: string, body?: unknown, options: RequestInit = {}) =>
    request<T>(p, { ...options, method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T = any>(p: string, body?: unknown) =>
    request<T>(p, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  put: <T = any>(p: string, body?: unknown) =>
    request<T>(p, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  del: <T = any>(p: string) => request<T>(p, { method: 'DELETE' }),
  upload: <T = any>(files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    return request<T>('/upload', { method: 'POST', body: fd });
  },
};

export interface ChatEvent {
  type: 'reasoning' | 'content' | 'done' | 'error' | 'tool_call' | 'artifact_update';
  text?: string;
  error?: string;
  balance?: number;
  cost?: { yuan: number; credits: number };
  usage?: { inputCachedTokens: number; inputUncachedTokens: number; outputTokens: number };
  messageId?: number;
  userMessageId?: number;
  // Agent 编排事件
  name?: string;
  phase?: 'start' | 'done' | 'error';
  summary?: string;
  kind?: string;
}

/** 发起一次流式对话，逐事件回调。返回一个 abort 函数。 */
export function streamChat(
  payload: Record<string, unknown>,
  onEvent: (e: ChatEvent) => void
): () => void {
  const controller = new AbortController();
  (async () => {
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        onEvent({ type: 'error', error: data.error || `请求失败 (${res.status})` });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let sawTerminalEvent = false;
      const dispatchLine = (line: string) => {
        if (!line.startsWith('data:')) return;
        try {
          const event = JSON.parse(line.slice(5).trim()) as ChatEvent;
          if (event.type === 'done' || event.type === 'error') sawTerminalEvent = true;
          onEvent(event);
        } catch {
          /* ignore malformed */
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          dispatchLine(part.trim());
        }
      }
      if (buffer.trim()) dispatchLine(buffer.trim());
      if (!sawTerminalEvent && !controller.signal.aborted) {
        onEvent({ type: 'error', error: '连接已结束，但没有收到完成信号，请重试' });
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') onEvent({ type: 'error', error: e?.message || '网络错误' });
    }
  })();
  return () => controller.abort();
}

export interface CanvasRunEvent {
  type: 'progress' | 'result' | 'done' | 'error';
  nodeId?: string;
  phase?: string;
  message?: string;
  result?: any;
  error?: string;
}

export function streamApi(
  path: string,
  payload: Record<string, unknown>,
  onEvent: (e: CanvasRunEvent) => void
): () => void {
  const controller = new AbortController();
  (async () => {
    try {
      const res = await fetch(`/api${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        onEvent({ type: 'error', error: data.error || `请求失败 (${res.status})` });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;
          try {
            onEvent(JSON.parse(line.slice(5).trim()) as CanvasRunEvent);
          } catch {
            /* ignore malformed */
          }
        }
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') onEvent({ type: 'error', error: e?.message || '网络错误' });
    }
  })();
  return () => controller.abort();
}
