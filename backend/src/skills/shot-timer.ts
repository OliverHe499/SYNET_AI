import type { Skill } from './types.js';

// 计时模型（v4·单向·并行取最长）：本镜时长 = max(台词时长, 最长人物动作链, 运镜时长) + 仅串行停顿，向上取 0.5s
// 同时发生的项（主动作+辅助/微动作+同时运镜+同时台词）只计一次取最长，不相加；串行才相加。
const CAMERA_COST: Record<string, number> = {
  static: 0,
  固定: 0,
  pan: 1.5,
  tilt: 1.5,
  摇: 1.5,
  push: 2,
  pull: 2,
  推: 2,
  拉: 2,
  track: 2,
  移: 2,
  环绕: 2.5,
  跟随: 2,
  follow: 2,
};

/** 复用：算单镜时长（秒）+ 拆解说明。 */
export function computeDuration(args: {
  dialogue?: string;
  action_beats?: number;
  camera_move?: string;
  pauses_sec?: number;
  empty?: boolean; // 空镜/环境氛围/留白镜：无台词，画面需停留呼吸，给足时长
}): { seconds: number; breakdown: string } {
  const dialogue = String(args?.dialogue ?? '');
  const beats = Number(args?.action_beats ?? 0) || 0;
  const pauses = Number(args?.pauses_sec ?? 0) || 0;
  const cam = String(args?.camera_move ?? '').toLowerCase().trim();
  const cjk = (dialogue.match(/[一-鿿]/g) || []).length;
  const words = (dialogue.replace(/[一-鿿]/g, ' ').match(/[A-Za-z']+/g) || []).length;
  const dialogueTime = cjk / 4 + words / 2.5; // 台词总时长（多句先后相加）
  const actionTime = beats * 1.5; // 串行主动作每个约1.5s（辅助/微动作并行不另加）
  const cameraTime = CAMERA_COST[cam] ?? (cam ? 1.5 : 0);
  // 空镜留白：无台词的环境/氛围/入场镜需让画面停留——静止≥3s，带运镜按运镜+1.5s（让观众读完画面）
  const isEmpty = args?.empty === true || (!dialogue.trim() && beats <= 0);
  const emptyHold = isEmpty ? Math.max(3, cameraTime + 1.5) : 0;
  // 并行取最长 + 仅串行停顿，向上对齐 0.5s
  const parallelMax = Math.max(dialogueTime, actionTime, cameraTime, emptyHold);
  const total = parallelMax + pauses;
  const seconds = Math.max(1, Math.ceil(total * 2) / 2);
  return {
    seconds,
    breakdown:
      `max(台词${dialogueTime.toFixed(1)} / 动作${actionTime.toFixed(1)} / 运镜${cameraTime.toFixed(1)}` +
      (isEmpty ? ` / 空镜留白${emptyHold.toFixed(1)}` : '') +
      `) + 停顿${pauses.toFixed(1)} → ${seconds}s`,
  };
}

export const shotTimer: Skill = {
  name: 'shot_timer',
  kind: 'code',
  description:
    '计算单个分镜的真实时长（秒）。同时发生的事只计一次：本镜时长 = max(台词时长, 最长人物动作链, 运镜时长) + 仅串行停顿，向上取 0.5 秒。台词中文约4字/秒、英文约2.5词/秒；串行主动作每个约1.5s（辅助/微动作并行不另加）；运镜一段约1.5–2.5s。',
  parameters: {
    type: 'object',
    properties: {
      dialogue: { type: 'string', description: '本镜台词/旁白文本（可空）' },
      action_beats: { type: 'integer', description: '主要动作节拍数量（每拍约1秒），可空', default: 0 },
      camera_move: {
        type: 'string',
        description: '运镜方式：static/pan/tilt/push/pull/track/follow 或中文 固定/摇/推/拉/移/跟随',
      },
      pauses_sec: { type: 'number', description: '额外停顿/留白秒数（可空）', default: 0 },
    },
    required: [],
  },
  async run(args) {
    const { seconds, breakdown } = computeDuration(args || {});
    return {
      result: JSON.stringify({ duration_seconds: seconds, breakdown }),
      summary: `本镜约 ${seconds}s（${breakdown}）`,
    };
  },
};
