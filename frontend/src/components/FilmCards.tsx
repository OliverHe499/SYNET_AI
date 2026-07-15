import { useState } from 'react';
import type { FilmStyle, FilmShots, FilmShotlist } from '../types';
import { copyText } from '../lib/clipboard';

// ---- 风格定调表卡 ----
export function StyleCard({ data }: { data: FilmStyle }) {
  return (
    <div className="film-card style-card">
      <div className="film-card-head">🎨 {data.title || '风格定调表'}</div>
      <div className="style-dims">
        {data.dimensions.map((d, i) => (
          <div className="style-dim" key={i}>
            <span className="style-dim-key">{d.key}</span>
            <span className="style-dim-val">{d.value}</span>
            {d.note && <span className="style-dim-note">{d.note}</span>}
          </div>
        ))}
      </div>
      {data.palette && data.palette.length > 0 && (
        <div className="style-palette">
          <span className="style-sub">色板</span>
          {data.palette.map((c, i) => (
            <span className="swatch" key={i} style={{ background: c }} title={c} />
          ))}
        </div>
      )}
      {data.redlines && data.redlines.length > 0 && (
        <div className="style-redlines">
          <span className="style-sub">风格红线</span>
          <ul>{data.redlines.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// ---- 四段式分镜卡（横向时间轴）----
function CopyBtn({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="film-copy-btn" onClick={async () => { if (await copyText(text)) { setOk(true); setTimeout(() => setOk(false), 1300); } }}>
      {ok ? '✓ 已复制' : label}
    </button>
  );
}

export function StoryboardCards({ data }: { data: FilmShots }) {
  return (
    <div className="storyboard">
      {data.shots.map((shot, i) => {
        const fullPrompt = shot.prompt || (shot.segments || []).map((s) => `${s.time ? `[${s.time}] ` : ''}${s.label ? s.label + '：' : ''}${s.desc}${s.camera ? `（${s.camera}）` : ''}`).join('\n');
        return (
          <div className="film-card shot-card" key={i}>
            <div className="film-card-head">
              🎬 {shot.no || `镜 ${i + 1}`}{shot.title ? ` · ${shot.title}` : ''}
              <span className="shot-dur">{shot.duration || '15s'}</span>
            </div>
            {shot.segments && shot.segments.length > 0 && (
              <div className="seg-row">
                {shot.segments.map((s, j) => (
                  <div className="seg-cell" key={j}>
                    <div className="seg-time">{s.time || `第${j + 1}段`}</div>
                    {s.label && <div className="seg-label">{s.label}</div>}
                    <div className="seg-desc">{s.desc}</div>
                    {s.camera && <div className="seg-cam">🎥 {s.camera}</div>}
                  </div>
                ))}
              </div>
            )}
            <div className="shot-foot">
              <span className="shot-hint">可直接投喂 Runway / Pika / Kling</span>
              <CopyBtn text={fullPrompt} label="📋 复制提示词" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---- 镜头清单卡 ----
export function ShotListCard({ data }: { data: FilmShotlist }) {
  return (
    <div className="film-card shotlist-card">
      <div className="film-card-head">🎞️ 分镜表 · {data.shots.length} 个镜头</div>
      <div className="shotlist-rows">
        {data.shots.map((s, i) => (
          <div className="shotlist-row" key={i}>
            <span className="sl-no">{s.no || i + 1}</span>
            <div className="sl-main">
              <div className="sl-meta">
                {s.size && <span className="sl-tag">{s.size}</span>}
                {s.duration && <span className="sl-tag">{s.duration}</span>}
              </div>
              <div className="sl-content">{s.content}</div>
              {s.ref && <div className="sl-ref">参考：{s.ref}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
