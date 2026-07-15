import { useState } from 'react';
import type { SessionArtifact } from '../types';

const TITLES: Record<string, string> = {
  style_lock: '🎨 风格定调表',
  asset_list: '🧩 资产清单',
  character_bible: '👤 人物圣经',
  continuity: '🔗 连续性账本',
  shot_table: '🎬 分镜表',
};
const ORDER = ['style_lock', 'character_bible', 'asset_list', 'shot_table', 'continuity'];

function ArtifactBody({ a }: { a: SessionArtifact }) {
  const d = a.data;
  if (a.kind === 'shot_table' && d && Array.isArray(d.shots)) {
    return (
      <div className="art-shots">
        {d.shots.map((s: any, i: number) => (
          <div className="art-shot" key={i}>
            <span className="art-shot-n">分镜{s.n ?? i + 1}</span>
            <span className="art-shot-dur">约{s.duration_seconds ?? '?'}s</span>
            <span className="art-shot-t">{s.title || ''}</span>
          </div>
        ))}
      </div>
    );
  }
  if (a.kind === 'asset_list' && d && (Array.isArray(d.subjects) || Array.isArray(d.scenes))) {
    return (
      <div className="art-assets">
        {(d.subjects || []).map((s: any, i: number) => (
          <div key={'s' + i}>
            <b>{s.ref}</b> {s.name}
            {s.dialogue ? ' · 有台词' : ''}
          </div>
        ))}
        {(d.scenes || []).map((s: any, i: number) => (
          <div key={'c' + i}>
            <b>{s.ref}</b> {s.name}
          </div>
        ))}
      </div>
    );
  }
  const text = typeof d === 'string' ? d : d?.text || JSON.stringify(d, null, 2);
  return <div className="art-text">{text}</div>;
}

export default function ArtifactPanel({
  artifacts,
  collapsed,
  onToggle,
}: {
  artifacts: SessionArtifact[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const sorted = [...artifacts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  if (collapsed) {
    return (
      <aside className="col-artifacts collapsed">
        <button className="chev-btn" onClick={onToggle} title="展开工件栏">
          «
        </button>
      </aside>
    );
  }

  return (
    <aside className="col-artifacts">
      <div className="art-head">
        <span>📂 工件 · {artifacts.length}</span>
        <button className="chev-btn" onClick={onToggle} title="折叠">
          »
        </button>
      </div>
      <div className="art-scroll">
        {artifacts.length === 0 && <div className="art-empty">流水线产出的风格表 / 分镜表会显示在这里。</div>}
        {sorted.map((a) => {
          const isOpen = open[a.kind] !== false; // 默认展开
          return (
            <div className="art-card" key={a.kind}>
              <div className="art-card-head" onClick={() => setOpen((o) => ({ ...o, [a.kind]: !isOpen }))}>
                {isOpen ? '▾' : '▸'} {TITLES[a.kind] || a.kind}
              </div>
              {isOpen && <ArtifactBody a={a} />}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
