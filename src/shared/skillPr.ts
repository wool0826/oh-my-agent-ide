/**
 * Lessons to a repository skill (T-0200): approved lesson cards in `repos/<repo>.md` (source "T-xxxx W-xx lesson",
 * shared/lessons.ts) go, as the user picks them, into `.claude/skills/<name>/SKILL.md` through a Worker's PR, the way
 * the repository notes go into CLAUDE.md. A skill loads only when asked for (decision 88), so its description says
 * when to use it, and a rule for every task stays in CLAUDE.md.
 */

export interface Lesson {
  /** 1-based line in the notes file, which the dialog sends back to say which lessons were picked. */
  line: number;
  text: string;
  date: string;
  /** "T-0196 W-02 lesson". */
  source: string;
}

/** A line memory.ts remember() wrote for a saved lesson card: "- text _(2026-11-29, source: T-0196 W-02 lesson)_". */
const LESSON = /^- (.+?) _\((\d{4}-\d{2}-\d{2}), source: ([^)]*\blesson\b[^)]*)\)_\s*$/;

/** The saved lessons in a repository's notes, the oldest first: they come from several files (T-0670). */
export function repoLessons(md: string): Lesson[] {
  const out: Lesson[] = [];
  md.split(/\r?\n/).forEach((l, i) => {
    const m = LESSON.exec(l);
    if (m && m[1].trim()) out.push({ line: i + 1, text: m[1].trim(), date: m[2], source: m[3].trim() });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The lessons whose text was picked, once each, in the same order: a line that is gone or was changed is not there. */
export function pickLessons(lessons: readonly Lesson[], texts: readonly string[]): Lesson[] {
  const want = new Set(texts);
  return lessons.filter((l) => want.delete(l.text));
}

/** Agent Skills names: 1 to 64 of a-z, 0-9 and single hyphens, none at either end. */
export const SKILL_NAME_MAX = 64;
export const SKILL_DESC_MAX = 1024;

/** A skill name from what was typed: lower case, accents dropped, anything else a hyphen; '' when nothing is left. */
export function skillName(raw: string): string {
  const s = raw.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, SKILL_NAME_MAX).replace(/-+$/, '');
}

/** The name the dialog starts with: "<repo>-lessons". */
export function defaultSkillName(repo: string): string {
  return skillName(`${repo}-lessons`) || 'repo-lessons';
}

export const skillPath = (name: string) => `.claude/skills/${name}/SKILL.md`;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** What the skill is and when to use it, within SKILL_DESC_MAX: the lessons themselves name the steps it covers. */
export function skillDescription(repo: string, lessons: readonly Pick<Lesson, 'text'>[]): string {
  const use = `Lessons from past tasks in the ${repo} repository that got stuck. Use when working in ${repo} before you build, test, run CI or change tooling`;
  if (!lessons.length) return `${use}.`;
  let out = `${use}, or when one of these steps fails: `;
  for (const [i, l] of lessons.entries()) {
    const part = `${i ? '; ' : ''}${oneLine(l.text).replace(/\.$/, '')}`;
    if (out.length + part.length + 1 > SKILL_DESC_MAX) {
      // Never half of a surrogate pair.
      const cut = /[\uD800-\uDBFF]/.test(out[SKILL_DESC_MAX - 2] ?? '') ? SKILL_DESC_MAX - 2 : SKILL_DESC_MAX - 1;
      return `${out.slice(0, cut).trimEnd()}…`;
    }
    out += part;
  }
  return `${out}.`;
}

/** The task id in a lesson's source, for the line in the skill: "T-0196". */
const taskOf = (source: string) => /\bT-\d+\b/.exec(source)?.[0] ?? '';

/** A SKILL.md: front matter (name, description; JSON strings are valid YAML double-quoted scalars), then the body. */
export const skillFile = (name: string, description: string, body: string): string =>
  ['---', `name: ${name}`, `description: ${JSON.stringify(description)}`, '---', '', body.trim(), ''].join('\n');

/** The SKILL.md of a repository's lessons: a list, each with the task it came from. */
export function skillMd(name: string, repo: string, lessons: readonly Lesson[]): string {
  const items = lessons.map((l) => {
    const from = [taskOf(l.source), l.date].filter(Boolean).join(', ');
    return `- ${oneLine(l.text)}${from ? ` _(${from})_` : ''}`;
  });
  return skillFile(name, skillDescription(repo, lessons), [
    `# ${name}`,
    '',
    `Lessons learned in ${repo} when a task got stuck. Apply the ones that match the step at hand.`,
    '',
    ...items,
  ].join('\n'));
}

/** The Worker's task: add the file in the repository by PR, as the CLAUDE.md one does. */
export function skillPrPrompt(repo: string, name: string, md: string): string {
  const path = skillPath(name);
  return [
    `Open a PR in the ${repo} repository that adds the skill below as \`${path}\` (Agent Skills format: front matter \`name\` and \`description\`, then the body). The user picked these lessons from IDE memory.`,
    `- Keep \`name: ${name}\` equal to its directory name. The description must keep saying when to use the skill; you may tighten it (at most ${SKILL_DESC_MAX} characters).`,
    '- A skill loads only when it is asked for. A lesson that must hold on every task is an always-on rule: leave it out of the skill and list it in the PR body as one for CLAUDE.md instead.',
    `- If \`${path}\` already exists, add only the lessons it does not have yet. Leave out what CLAUDE.md already says. Change nothing else.`,
    '',
    md,
  ].join('\n');
}

/** The Worker's task for a skill the user saved from their repeated requests (T-0875): the file as they left it, by PR. */
export function madeSkillPrompt(repo: string, name: string, md: string): string {
  const path = skillPath(name);
  return [
    `Open a PR in the ${repo} repository that adds the skill below as \`${path}\` (Agent Skills format). The user read and edited this text: add it as it is and change nothing else.`,
    `- If \`${path}\` already exists, do not overwrite it: stop and say so.`,
    '',
    md,
  ].join('\n');
}
