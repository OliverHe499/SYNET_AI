import { db } from '../db.js';

export function getArtifact(sessionId: number, kind: string): any | null {
  const row = db
    .prepare('SELECT data FROM session_artifacts WHERE session_id = ? AND kind = ?')
    .get(sessionId, kind) as { data: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.data);
  } catch {
    return row.data;
  }
}

export function setArtifact(sessionId: number, kind: string, data: any): void {
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  db.prepare(
    `INSERT INTO session_artifacts (session_id, kind, data, version, updated_at)
     VALUES (?, ?, ?, 1, datetime('now'))
     ON CONFLICT(session_id, kind) DO UPDATE SET data = excluded.data, version = version + 1, updated_at = datetime('now')`
  ).run(sessionId, kind, payload);
}

/** 列出会话已有工件的 kind（用于给编排器注入"当前进度"摘要）。 */
export function artifactKinds(sessionId: number): string[] {
  const rows = db
    .prepare('SELECT kind FROM session_artifacts WHERE session_id = ? ORDER BY id')
    .all(sessionId) as { kind: string }[];
  return rows.map((r) => r.kind);
}
