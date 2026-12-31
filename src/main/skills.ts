import fs from 'node:fs';
import path from 'node:path';
import { store } from './store';
import { claudeHome } from './claudeContext';
import { fakeMode } from './fake';
import { log } from './log';
import { findSkill, parseSkillMd, type SkillInfo } from '../shared/skills';

// The skills the composer's "/" lists and a task can carry (shared/skills.ts): each registered repository's
// `.claude/skills/<name>/SKILL.md` and the user's own `~/.claude/skills`. Read again on every call: a few small
// folders, and a skill added a moment ago shows at once. Plugin skills are not listed: Workers do not load the
// user's plugins (decision 357).

/** Bytes of a SKILL.md read for its front matter. */
const HEAD_BYTES = 4096;

function readHead(file: string): string {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

export function readDir(dir: string, from: Pick<SkillInfo, 'source' | 'repo'>): SkillInfo[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name).sort();
  } catch {
    return [];
  }
  const out: SkillInfo[] = [];
  for (const folder of names) {
    const file = path.join(dir, folder, 'SKILL.md');
    try {
      const { name, description } = parseSkillMd(readHead(file), folder);
      if (name && !out.some((s) => s.name === name)) out.push({ name, description, ...from, path: file });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log.warn('skills', `${file}: ${(e as Error).message}`);
    }
  }
  return out;
}

/**
 * The user's own skills folder. Under fake agents (e2e) only one CLAUDE_CONFIG_DIR names, so a test never lists what
 * is on the machine.
 */
export function personalDir(): string | null {
  if (fakeMode()) return process.env.CLAUDE_CONFIG_DIR?.trim() ? path.join(process.env.CLAUDE_CONFIG_DIR.trim(), 'skills') : null;
  return path.join(claudeHome(), 'skills');
}

/** One repository's own skills. */
export function repoSkills(name: string): SkillInfo[] {
  const r = store.repo(name);
  return r ? readDir(path.join(r.path, '.claude', 'skills'), { source: 'repo', repo: r.name }) : [];
}

/** Every skill: each repository's in their order, then the user's own. */
export function listSkills(): SkillInfo[] {
  const dir = personalDir();
  return [
    ...store.data.repos.flatMap((r) => repoSkills(r.name)),
    ...(dir ? readDir(dir, { source: 'personal' }) : []),
  ];
}

/** Whether some skill has this name. */
export function skillKnown(list: readonly SkillInfo[]) {
  return (name: string) => list.some((s) => s.name === name);
}

/**
 * A task's skills with the SKILL.md each is read from when the Worker does not have it by name: the user's own and
 * another repository's are not loaded in a Worker, and a repository's skill not committed yet is not in its worktree.
 */
export function skillsWhere(names: readonly string[], repo: string | null): { name: string; where: string | null }[] {
  const all = listSkills();
  return names.map((name) => ({ name, where: findSkill(all, name, repo)?.path ?? null }));
}
