import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// backend/src/skills -> backend/skills-source/ai-video-prompt-studio/.claude/skills
const SKILLS_ROOT = path.resolve(__dirname, '../../skills-source/ai-video-prompt-studio/.claude/skills');

const cache = new Map<string, string>();

function read(rel: string): string {
  const full = path.join(SKILLS_ROOT, rel);
  if (cache.has(full)) return cache.get(full)!;
  try {
    const txt = fs.readFileSync(full, 'utf8');
    cache.set(full, txt);
    return txt;
  } catch {
    return '';
  }
}

/** 读某技能的 SKILL.md（如 'style-direction'、'storyboard-team'）。 */
export function loadSkillDoc(skill: string): string {
  return read(`${skill}/SKILL.md`);
}

/** 读参考文件，相对 .claude/skills 的路径（如 'storyboard-team/references/13-lighting.txt'）。 */
export function loadReference(relPath: string): string {
  return read(relPath);
}
