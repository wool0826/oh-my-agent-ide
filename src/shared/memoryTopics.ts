// Memory in topics (T-0670). Rules are kept in two kinds of file: a scope's core file (preferences.md, repos/<repo>.md),
// which prompts hold, and its topic files (preferences/<topic>.md, repos/<repo>/<topic>.md), which an agent opens with
// recall when its work needs them. Prompts name the topic files in an index, made from the files each time and never
// stored, so it cannot differ from them. Which file an entry goes to, what an index line says and the limits are here.
import { entryShown, fileEntries } from './memoryEdit';

export type RuleScope = 'preference' | 'repo';
/** A memory file by its path below the memory folder, and its text. */
export interface MemText { rel: string; text: string }
/** `topic` null: the scope's core file. `repo` is the repository's name as its file has it; null for the preferences. */
export interface RuleFile { scope: RuleScope; repo: string | null; topic: string | null }

/** Topic files a scope has at most, the built-in ones counted in whether they are there yet or not. */
export const TOPICS_MAX = 8;
/** Characters of the index in a prompt. */
export const INDEX_MAX = 2000;
/** Characters of a topic's description, and what is left of it when the index is too long. */
export const ABOUT_MAX = 160;
const ABOUT_SHORT = 80;

/** A repository's name as its memory files have it; never one that is a folder of its own meaning (`.`, `..`, `.git`). */
export const repoSlug = (repo: string | null | undefined) => {
  const s = (repo || 'misc').replace(/[^\w.-]+/g, '-');
  return /^(?:\.+|\.git\.*)$/i.test(s) ? 'misc' : s;
};
/** Both name one repository's files: Windows and macOS keep them in one folder, whatever the case. */
export const sameRepo = (a: string | null | undefined, b: string | null | undefined) => repoSlug(a).toLowerCase() === repoSlug(b).toLowerCase();

export function coreFile(scope: RuleScope, repo?: string | null) {
  return scope === 'preference' ? 'preferences.md' : `repos/${repoSlug(repo)}.md`;
}

export function topicFile(scope: RuleScope, repo: string | null | undefined, topic: string) {
  return scope === 'preference' ? `preferences/${topic}.md` : `repos/${repoSlug(repo)}/${topic}.md`;
}

/** The preferences' or a repository's file at this path, or null for any other memory file. */
export function ruleFile(rel: string): RuleFile | null {
  if (rel === 'preferences.md') return { scope: 'preference', repo: null, topic: null };
  const p = /^preferences\/([^/]+)\.md$/.exec(rel);
  if (p) return { scope: 'preference', repo: null, topic: p[1] };
  const r = /^repos\/([^/]+?)(?:\/([^/]+))?\.md$/.exec(rel);
  return r ? { scope: 'repo', repo: r[1], topic: r[2] ?? null } : null;
}

export const isCore = (rel: string) => ruleFile(rel)?.topic === null;
/** A file the index names: not a core, a bot's own file or a record. */
export const isIndexed = (rel: string) => !isCore(rel) && !/^(?:bots|tasks|decisions)\//.test(rel);

interface Topic { about: string; words: RegExp }

/** The topics the app files entries under by itself; of two that fit an entry as well, the first takes it. */
const BUILT_IN: Record<RuleScope, Record<string, Topic>> = {
  preference: {
    reports: { about: 'Reports, research, artifacts and documents for the user. Read before making one.', words: /\breports?\b(?!\s+(?:it|them|back|to|that)\b)|\bresearch\b|\bartifacts?\b|\bdocuments?\b|보고서|문서|리포트/gi },
    ui: { about: 'Screens, UI text and mock-ups. Read before work on a screen or a mock-up.', words: /\bUI\b|\bmock-?ups?\b|\bscreens?\b|\bbuttons?\b|\bthemes?\b|\blayouts?\b|시안|화면|버튼/gi },
    testing: { about: 'Browser checks and tests. Read before testing or writing a test prompt.', words: /\bbrowsers?\b|\bheadless\b|\btests?\b|\be2e\b|테스트|브라우저/gi },
  },
  repo: {
    tests: { about: 'Unit, e2e and browser checks. Read before writing, running or fixing tests.', words: /\be2e\b|\btests?\b|\bvisual\b|\bflows?\b|\bharness\b|\bscratch\b|\bheadless\b|\blint\b|테스트/gi },
    ui: { about: 'Styles, icons, panels and mock-ups. Read before changing a screen.', words: /\bcss\b|\btokens?\b|\bicons?\b|\bpanels?\b|\bmock-?ups?\b|\bsvg\b|\bthemes?\b|화면|시안/gi },
    build: { about: 'Build, tools, git and releases. Read before changing them.', words: /\bbuilds?\b|\besbuild\b|\bpackage\.json\b|\bworktrees?\b|\bbranch(?:es)?\b|\breleases?\b|\binstall\b|\bdeploy\b|\bsed\b|\bCRLF\b|빌드|배포/gi },
  },
};
/** Where an entry goes that no topic's words fit: a Worker's lesson, and any other entry once the core is full. */
const REST: Record<RuleScope, Record<string, string>> = {
  preference: { general: 'Other preferences. Read before a choice the user may care about.' },
  repo: { code: 'How the code and its libraries behave. Read before changing code.', general: 'Other facts about the repository. Read when starting work in it.' },
};

const builtIn = (scope: RuleScope): Record<string, string> => ({
  ...Object.fromEntries(Object.entries(BUILT_IN[scope]).map(([k, v]) => [k, v.about])), ...REST[scope],
});
/** Topics of the agents' own a scope can have beside the built-in ones. */
export const customMax = (scope: RuleScope) => TOPICS_MAX - Object.keys(builtIn(scope)).length;

/** A preference that must hold on every turn, wherever it could be filed: what needs the user's word, merging, deleting. */
const ALWAYS_PREF = /\b(?:merge[sd]?|merging|approv\w*|permissions?|force.push|delet\w+)\b|머지|병합|승인|권한|삭제/i;
/** A lesson that forbids something no one can take back. */
const ALWAYS_LESSON = /\bnever (?:delete|remove|commit|push|merge|publish)\b|절대/i;

/** A Worker's lesson by its source ("T-0196 W-02 lesson"), of an entry or of one about to be saved. */
export const isLesson = (sourceOrEntry: string) => /\blesson\s*(?:\)_\s*)?$/.test(sourceOrEntry);

/** The built-in topic whose words the text uses most, or null when it uses none. */
export function topicByWords(scope: RuleScope, text: string): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [name, x] of Object.entries(BUILT_IN[scope])) {
    const n = text.match(x.words)?.length ?? 0;
    if (n > most) { best = name; most = n; }
  }
  return best;
}

/**
 * Where an entry goes when nobody said (a "Remember this?" card, a plain remember, the move of the old files): the
 * topic, or null for the core. A lesson goes to a topic, unless it forbids what cannot be undone; what was said of a
 * repository, and a preference no topic fits, go to the core while it has room.
 */
export function autoTopic(scope: RuleScope, text: string, lesson: boolean, room = true): string | null {
  const topic = topicByWords(scope, text);
  const core = scope === 'preference' ? !topic || ALWAYS_PREF.test(text) : !lesson || ALWAYS_LESSON.test(text);
  if (core && room) return null;
  return topic ?? (scope === 'repo' && lesson ? 'code' : 'general');
}

/** A topic's file name from what was asked for, '' when nothing is left of it. */
export const topicSlug = (raw: string) => raw.toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

export interface PlaceAsk {
  scope: RuleScope;
  text: string;
  source?: string;
  topic?: string;
  always?: boolean;
  about?: string;
  /** The scope's topics that have a file. */
  topics: string[];
  /** The core has room for the entry. */
  room: boolean;
}
/** `about`: the description a new topic file gets. */
export type Place = { topic: string | null; about?: string } | { refused: PlaceRefusal };
/** The core is full; the topic's name, description or place is missing. */
export type PlaceRefusal = 'full' | 'name' | 'about' | 'topics';

/** The file a new entry goes to, by what was asked for. */
export function placeEntry(a: PlaceAsk): Place {
  if (a.always) return a.room ? { topic: null } : { refused: 'full' };
  const known = builtIn(a.scope);
  if (a.topic?.trim()) {
    const topic = topicSlug(a.topic);
    if (!topic) return { refused: 'name' };
    if (a.topics.includes(topic)) return { topic };
    if (Object.hasOwn(known, topic)) return { topic, about: known[topic] };
    const about = oneLine(a.about ?? '').slice(0, ABOUT_MAX);
    if (!about) return { refused: 'about' };
    if (a.topics.filter((x) => !Object.hasOwn(known, x)).length >= customMax(a.scope)) return { refused: 'topics' };
    return { topic, about };
  }
  const topic = autoTopic(a.scope, a.text, isLesson(a.source ?? ''), a.room);
  return topic === null ? { topic } : { topic, about: known[topic] };
}

/** A new topic file: its heading, and the description the index shows. In English, so two PCs make the same file. */
export function topicHead(scope: RuleScope, repo: string | null | undefined, topic: string, about = builtIn(scope)[topic] ?? ''): string {
  return `# ${scope === 'preference' ? 'Preferences' : repoSlug(repo)}: ${topic}\n${about ? `> ${about}\n` : ''}\n`;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** A file's heading and the "> " line under it, which says what the file holds and when to read it; null without them. */
export function headOf(text: string): { title: string | null; about: string | null } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const title = lines[0]?.startsWith('# ') ? lines[0].slice(2).trim() : null;
  const next = lines[title === null ? 0 : 1] ?? '';
  return { title, about: next.startsWith('> ') ? oneLine(next.slice(2)) || null : null };
}

/** What the index says of a file: its description, else its title and how its newest entry starts. */
function said(f: MemText): string {
  const h = headOf(f.text);
  if (h.about) return h.about;
  const last = fileEntries(f.text).at(-1);
  return [h.title, last && entryShown(last.text)].filter(Boolean).join(' · ') || f.rel;
}

const line = (f: MemText, max: number) => `- ${f.rel}: ${cut(said(f), max)}`;
/** A file as a list of files names it. */
export const fileLine = (f: MemText) => line(f, ABOUT_MAX);
const RECORDS = '- decisions/, tasks/: past decisions and finished tasks. Search them with recall query.';

/**
 * The index: a line for each file prompts do not hold (topic files, the notes, a file made by hand), in a fixed order
 * and with no counts or dates, so a new entry in a file that is there changes nothing. Bots' files are the bots' own.
 * Past `max` characters descriptions are cut, then each repository's topics go into one line, the longest first; what
 * still does not fit is one line that says how to list it.
 */
export function memoryIndex(files: MemText[], max = INDEX_MAX): string[] {
  const listed = files.filter((f) => isIndexed(f.rel) && fileEntries(f.text).length)
    .sort((a, b) => rank(a.rel) - rank(b.rel) || (a.rel < b.rel ? -1 : 1));
  const records = files.some((f) => /^(?:tasks|decisions)\//.test(f.rel)) ? [RECORDS] : [];
  const size = (ls: string[]) => ls.reduce((n, l) => n + l.length + 1, 0);
  const full = [...listed.map((f) => line(f, ABOUT_MAX)), ...records];
  if (size(full) <= max) return full;
  const folded = new Set<string>();
  const repoOf = (rel: string) => ruleFile(rel)?.repo ?? null;
  const draw = () => {
    const out: string[] = [];
    const done = new Set<string>();
    for (const f of listed) {
      const repo = repoOf(f.rel);
      if (repo === null || !folded.has(repo)) out.push(line(f, ABOUT_SHORT));
      else if (!done.has(repo)) {
        done.add(repo);
        out.push(`- repos/${repo}/: ${listed.filter((x) => repoOf(x.rel) === repo).map((x) => ruleFile(x.rel)!.topic).join(', ')} (.md). Read the ones the work touches.`);
      }
    }
    return [...out, ...records];
  };
  let out = draw();
  while (size(out) > max) {
    const sizes = new Map<string, number>();
    for (const f of listed) {
      const repo = repoOf(f.rel);
      if (repo !== null && !folded.has(repo)) sizes.set(repo, (sizes.get(repo) ?? 0) + line(f, ABOUT_SHORT).length);
    }
    const next = [...sizes].sort((a, b) => b[1] - a[1])[0];
    if (!next) break;
    folded.add(next[0]);
    out = draw();
  }
  const more = '- More files: list them with recall files ["/"].';
  let over = false;
  while (out.length && size(out) + (over ? more.length + 1 : 0) > max) { out.pop(); over = true; }
  return over ? [...out, more] : out;
}

/** Preferences first, then the repositories, then the rest. */
const rank = (rel: string) => { const r = ruleFile(rel); return r ? (r.scope === 'preference' ? 0 : 1) : 2; };
