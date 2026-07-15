import Modal from './Modal';
import type { Project } from '../types';

interface Props {
  projects: Project[];
  count: number;
  onPick: (projectId: number | null) => void;
  onClose: () => void;
}

export default function MoveSessionDialog({ projects, count, onPick, onClose }: Props) {
  return (
    <Modal
      title={count > 1 ? `移动 ${count} 个对话到…` : '移动对话到…'}
      onClose={onClose}
      width={460}
      footer={<button className="btn" onClick={onClose}>取消</button>}
    >
      <div className="move-list">
        <button className="move-item" onClick={() => onPick(null)}>
          <span className="move-ico">📭</span>
          <span className="move-name">独立会话（移出项目）</span>
        </button>
        {projects.map((p) => (
          <button key={p.id} className="move-item" onClick={() => onPick(p.id)}>
            <span className="move-ico">📁</span>
            <span className="move-name">{p.name}</span>
          </button>
        ))}
        {projects.length === 0 && (
          <div className="move-empty">还没有项目，可先在左侧「+ 新项目」创建后再移动。</div>
        )}
      </div>
    </Modal>
  );
}
