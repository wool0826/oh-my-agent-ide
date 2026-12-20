// Skills for a task (T-0315): the user picks Agent Skills in the chat composer ("/" at a word's start, or the Skills
// button), they ride with the message to the Dispatcher as chips, and the Dispatcher's create_task carries them to the
// Worker, whose task message tells it to load them. A repository can name skills that go with every task on it.
// Main reads the skill folders (main/skills.ts); the rules for names, the list, merging and the lines the agents read
// are here.

/** Where a skill comes from: a registered repository's `.claude/skills`, or the user's own `~/.claude/skills`. */
export type SkillSource = 'repo' | 'personal';

export interface SkillInfo {
  name: string;
  description: string;
  source: SkillSource;
  /** The repository's name, for a repository's skill. */
  repo?: string;
  /** The skill's SKILL.md. */
  path: string;
}

/** Agent Skills names are at most 64 characters. */
export const SKILL_NAME_MAX = 64;
/** Skills one task carries at most; more is a list nobody reads. */
export const TASK_SKILLS_MAX = 12;

const NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

/** A skill's name as typed or sent ("/release-notes", " e2e-flow "): without its "/", or '' when it is not a name. */
export function cleanSkillName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim().replace(/^\/+/, '');
  return s.length <= SKILL_NAME_MAX && NAME.test(s) ? s : '';
}

/**
 * A SKILL.md's name and description from its front matter. The name falls back to the folder's when the front matter
 * has none or one that is not a name; '' when neither is.
 */
export function parseSkillMd(text: string, folder: string): { name: string; description: string } {
  const m = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const field = (k: string) => {
    const f = m ? new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(m[1]) : null;
    return f ? f[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim() : '';
  };
  const description = field('description').replace(/^[>|][-+]?$/, '');
  return { name: cleanSkillName(field('name')) || cleanSkillName(folder), description: description.replace(/\s+/g, ' ').slice(0, 300) };
}

/**
 * The "/" being typed at the caret at a word's start: at the start of the text or after a space or a line break, while
 * what follows it has no space or "/". `start` is where the "/" is, `query` what follows it up to the caret.
 */
export function skillSlashAt(value: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)\/([^\s/]*)$/.exec(value.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}

/** The composer's text without the "/word" being typed, and where the caret goes. */
export function dropSkillSlash(value: string, at: { start: number; query: string }): { value: string; caret: number } {
  return { value: value.slice(0, at.start) + value.slice(at.start + 1 + at.query.length), caret: at.start };
}

/** The group a skill is listed under: its repository's name, or 'personal'. */
export const skillGroup = (s: Pick<SkillInfo, 'source' | 'repo'>) => (s.source === 'repo' ? s.repo ?? '' : 'personal');

/**
 * The skills for a query, grouped as the list shows them: each repository's in the order `repos` names them, then the
 * personal ones. Within a group, those whose name starts with the query, then those whose name or description holds it.
 */
export function filterSkills(list: readonly SkillInfo[], query: string, repos: readonly string[] = []): SkillInfo[] {
  const q = query.toLowerCase().replace(/^\/+/, '');
  const order = (s: SkillInfo) => (s.source === 'personal' ? repos.length + 1 : Math.max(0, repos.indexOf(s.repo ?? '')));
  const score = (s: SkillInfo) => (!q || s.name.toLowerCase().startsWith(q) ? 0 : s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q) ? 1 : -1);
  return list
    .map((s, i) => ({ s, i, g: order(s), k: score(s) }))
    .filter((x) => x.k >= 0)
    .sort((a, b) => a.g - b.g || a.k - b.k || a.i - b.i)
    .map((x) => x.s);
}

/** The names once one is picked again: added at the end, or taken out when it was there. */
export function toggleSkill(list: readonly string[], name: string): string[] {
  return list.includes(name) ? list.filter((n) => n !== name) : [...list, name];
}

/** Names in their first order, each once, cleaned, at most `max`; `known` leaves out names no skill has. */
export function uniqueSkills(names: readonly unknown[], known: (name: string) => boolean = () => true, max = TASK_SKILLS_MAX): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const n = cleanSkillName(raw);
    if (n && !out.includes(n) && known(n)) out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

/** Skills sent from the window or by the Dispatcher: a list of names, or nothing. */
export function cleanSkills(raw: unknown, known?: (name: string) => boolean): string[] {
  return Array.isArray(raw) ? uniqueSkills(raw, known) : [];
}

/**
 * The skills a task carries: what the user picked, then the repository's defaults, then what the Dispatcher added
 * by itself, each once. `suggested` is the Dispatcher's own additions, which the user did not pick.
 */
export function taskSkills(p: { picked?: readonly string[]; repoDefaults?: readonly string[]; dispatcher?: readonly string[] }, known?: (name: string) => boolean): { skills: string[]; suggested: string[] } {
  const mine = uniqueSkills([...(p.picked ?? []), ...(p.repoDefaults ?? [])], known);
  const skills = uniqueSkills([...mine, ...(p.dispatcher ?? [])], known);
  return { skills, suggested: skills.filter((n) => !mine.includes(n)) };
}

/**
 * The user's picks for a task: those of the message's chips (`now`), and those the Dispatcher passes on (`passed`)
 * that the user picked in an earlier message (`earlier`), so a task created a turn later is not shown as suggested.
 */
export function userPicks(now: readonly string[] | undefined, passed: readonly string[] | undefined, earlier: readonly string[]): string[] {
  return uniqueSkills([...(now ?? []), ...(passed ?? []).filter((n) => earlier.includes(n))]);
}

/** The skills the user picked so far once a message adds `picks`: each once, the newest last, at most `max`. */
export function rememberPicks(earlier: readonly string[], picks: readonly string[], max = 50): string[] {
  return [...earlier.filter((n) => !picks.includes(n)), ...picks].slice(-max);
}

/** The names a repository's default skills keep: only its own skills, each once. */
export function cleanRepoSkills(raw: unknown, own: readonly Pick<SkillInfo, 'name'>[]): string[] {
  return cleanSkills(raw, (n) => own.some((s) => s.name === n));
}

/** The skill a name means for a task on `repo`: that repository's, then the user's own, then another repository's. */
export function findSkill(list: readonly SkillInfo[], name: string, repo: string | null): SkillInfo | null {
  return list.find((s) => s.name === name && s.source === 'repo' && s.repo === repo)
    ?? list.find((s) => s.name === name && s.source === 'personal')
    ?? list.find((s) => s.name === name)
    ?? null;
}

/** The line the Dispatcher hears after a message the user sent with skill chips. */
export function skillsNote(skills: readonly string[]): string {
  return `[Skills the user picked: ${skills.map((n) => `/${n}`).join(', ')}. Pass them in create_task's skills for the tasks of this message; the app adds them too.]`;
}

/**
 * The task message's line that tells the Worker which skills to use; `message` for the skill chips of a message the user
 * wrote to the Worker (T-0550). `where`: the skill's SKILL.md, read when the
 * Worker does not have it by name (a Worker loads only its repository's committed skills); null when none was found.
 */
export function skillsTaskLine(skills: readonly { name: string; where: string | null }[], what: 'task' | 'message' = 'task'): string {
  if (!skills.length) return '';
  const names = skills.map((s) => `/${s.name}`).join(', ');
  const files = skills.filter((s) => s.where).map((s) => `${s.name}: ${s.where}`);
  return `Use these skills for this ${what}: ${names}. Load each with the Skill tool by its name and follow it.` +
    (files.length ? ` If one is not available by name, read its SKILL.md and follow it (${files.join('; ')}).` : '');
}

/** What list_repos says of a repository's skills, so the Dispatcher can suggest one that fits. */
export function repoSkillsLine(own: readonly Pick<SkillInfo, 'name'>[], defaults: readonly string[] = []): string {
  if (!own.length) return '';
  return ` Skills: ${own.map((s) => (defaults.includes(s.name) ? `${s.name} (always added)` : s.name)).join(', ')}.`;
}
