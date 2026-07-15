import { useState } from 'react';
import type { FilmOptions } from '../types';

interface Props {
  data: FilmOptions;
  disabled?: boolean;
  onChoose: (message: string) => void;
}

export default function OptionsBlock({ data, disabled, onChoose }: Props) {
  const [openDesc, setOpenDesc] = useState<string | null>(null); // 当前展开描述框的选项 key
  const [descs, setDescs] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<string | null>(null);

  const dim = data.dimension ? `·${data.dimension}` : '';

  const choose = (key: string, label: string) => {
    if (disabled || chosen) return;
    const desc = (descs[key] || '').trim();
    let msg = `【选择${dim}】${key}. ${label}`;
    if (desc) msg += `\n补充描述：${desc}`;
    setChosen(key);
    onChoose(msg);
  };

  const chooseExit = (exit: string) => {
    if (disabled || chosen) return;
    setChosen('__exit__' + exit);
    onChoose(exit);
  };

  const locked = disabled || !!chosen;

  return (
    <div className="opts">
      <div className="opts-q">
        <span className="opts-tag">需要你拍板{dim}</span>
        {data.question}
      </div>

      <div className="opts-list">
        {data.options.map((o) => {
          const isChosen = chosen === o.key;
          return (
            <div key={o.key} className={`opt-card${o.recommended ? ' rec' : ''}${isChosen ? ' chosen' : ''}`}>
              <div className="opt-main">
                <button className="opt-btn" disabled={locked} onClick={() => choose(o.key, o.label)}>
                  <span className="opt-key">{o.key}</span>
                  <span className="opt-label">{o.label}</span>
                  {o.recommended && <span className="opt-rec">推荐</span>}
                </button>
                {data.allowDescribe !== false && !locked && (
                  <button
                    className={`opt-desc-toggle${openDesc === o.key ? ' open' : ''}`}
                    onClick={() => setOpenDesc(openDesc === o.key ? null : o.key)}
                  >
                    {openDesc === o.key ? '✕ 收起' : '✏️ 添加描述'}
                  </button>
                )}
              </div>
              {o.consequence && <div className="opt-conseq">{o.consequence}</div>}
              {openDesc === o.key && !locked && (
                <div className="opt-desc-box">
                  <textarea
                    rows={2}
                    placeholder="补充你的要求/调整，然后点上面的选项按钮提交"
                    value={descs[o.key] || ''}
                    onChange={(e) => setDescs({ ...descs, [o.key]: e.target.value })}
                  />
                  <button className="btn primary sm" disabled={locked} onClick={() => choose(o.key, o.label)}>
                    带描述选 {o.key}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {data.exits && data.exits.length > 0 && (
        <div className="opts-exits">
          {data.exits.map((ex) => (
            <button key={ex} className="exit-btn" disabled={locked} onClick={() => chooseExit(ex)}>
              {ex}
            </button>
          ))}
        </div>
      )}

      {chosen && <div className="opts-done">✓ 已选择，等待下一步…</div>}
    </div>
  );
}
