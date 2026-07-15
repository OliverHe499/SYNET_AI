import type { Agent } from '../types';
import { agentAccent } from '../lib/theme';
import AgentIcon from './AgentIcon';

interface Props {
  agents: Agent[];
  selectedId: number | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: number | null) => void;
}

export default function AgentList({ agents, selectedId, collapsed, onToggleCollapse, onSelect }: Props) {
  const all = agents;

  if (collapsed) {
    return (
      <div className="col-agents collapsed">
        <div className="col-head">
          <button className="chev-btn" onClick={onToggleCollapse} title="展开 Agent 栏">»</button>
        </div>
        <div className="agent-rail">
          {all.map((a) => {
            const ac = agentAccent(a);
            return (
              <div
                key={a.id ?? 'default'}
                className={`agent-tile${selectedId === a.id ? ' active' : ''}`}
                title={a.name}
                style={{ background: `linear-gradient(135deg, ${ac}26, ${ac}0d)`, borderColor: `${ac}40`, color: ac, ['--ac' as any]: ac }}
                onClick={() => onSelect(a.id)}
              >
                <AgentIcon agent={a} size={19} />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="col-agents">
      <div className="col-head">
        <span>AGENT</span>
        <button className="chev-btn" onClick={onToggleCollapse} title="折叠">«</button>
      </div>
      <div className="agent-scroll">
        {all.map((a) => {
          const ac = agentAccent(a);
          return (
            <div
              key={a.id ?? 'default'}
              className={`agent-item${selectedId === a.id ? ' active' : ''}`}
              style={{ ['--ac' as any]: ac }}
              onClick={() => onSelect(a.id)}
            >
              <span className="agent-tile" style={{ background: `linear-gradient(135deg, ${ac}26, ${ac}0d)`, borderColor: `${ac}40`, color: ac }}><AgentIcon agent={a} size={19} /></span>
              <div className="agent-meta">
                <div className="name">{a.name}</div>
                <div className="desc">{a.description}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
