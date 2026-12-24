// The merge queue's screen check (T-0427): before a PR whose changes can move the look merges, the repository's own
// visual e2e (`npm run e2e:visual`) runs locally on the PR merged over the base the merge before it left. A screen
// that differs and that the PR does not mean to change (it changed no baseline of it) stops the PR; no diff, or only
// its own screens, lets it go on. A check that could not compare is run once more, and then holds the PR for the user
// (T-0569). The rules only; main/visualCheck.ts runs it.

import { isCss, screenOf } from './uiOverlap';

/** The npm script that compares the screens; a repository without it is not checked. */
export const VISUAL_SCRIPT = 'e2e:visual';
/** Where that script leaves `<screen>-<theme>-actual.png` for each screen that differs. */
export const VISUAL_OUT = 'test-results/visual';
/** Longest run of the check before it is given up: it then counts as one that could not compare. */
export const VISUAL_MAX_MS = 20 * 60_000;
/** `gh pr view --json files` lists at most this many files: a PR with more is not read for its intent. */
export const VISUAL_MAX_FILES = 100;
/** Runs of a check that ends without comparing, before the PR is held: the first, and one more (T-0569). */
export const VISUAL_TRIES = 2;

/**
 * Whether a checkout has the screen check's script, from its package.json: `text` null when there is no such file (a
 * repository without npm is not checked). One that cannot be read or parsed is not "no script": the check could not
 * be made (T-0569).
 */
export function visualScript(text: string | null): 'yes' | 'no' | 'unreadable' {
  if (text === null) return 'no';
  try {
    const pkg = JSON.parse(text) as { scripts?: Record<string, unknown> } | null;
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return 'unreadable';
    const s = pkg.scripts?.[VISUAL_SCRIPT];
    return typeof s === 'string' && s.trim() ? 'yes' : 'no';
  } catch { return 'unreadable'; }
}

/**
 * The folders under the checks' temp root a starting check clears (T-0569): each app process keeps its worktrees in
 * a folder named by its pid, so its own (one check at a time: none is in use) and those of processes that ended go,
 * and another live app's stay (an e2e run's app once cleared the folder of the user's app in the middle of its check).
 * A folder not named by a pid is a worktree of a version before this one: it goes once no check can still be in it.
 */
export function staleCheckDirs(entries: readonly { name: string; ageMs: number }[], own: number, alive: (pid: number) => boolean): string[] {
  return entries.filter((e) => (/^\d+$/.test(e.name) ? Number(e.name) === own || !alive(Number(e.name)) : e.ageMs > 2 * VISUAL_MAX_MS)).map((e) => e.name);
}

/**
 * Whether a PR's changes can move the look: a stylesheet, a visual baseline, an HTML page, or a file of the window's
 * code or its strings (`src/renderer/`, `src/shared/i18n/`).
 */
export function visualRelevant(files: readonly string[]): boolean {
  return files.some((f) => isCss(f) || screenOf(f) !== null || /\.html?$/i.test(f) || /(^|\/)src\/renderer\//.test(f) || /(^|\/)src\/shared\/i18n\//.test(f));
}

/** The screens a PR means to change: those whose baselines it changed. */
export function intentScreens(files: readonly string[]): string[] {
  return [...new Set(files.map(screenOf).filter((s): s is string => !!s))].sort();
}

/** The screens that differ, from the file names the check left (`chat-dark-actual.png` → `chat`). */
export function diffScreens(names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const m = /^(.+?)(?:-(?:dark|light))?-actual\.png$/i.exec(n.replace(/\\/g, '/').split('/').pop() ?? '');
    if (m) out.add(m[1]);
  }
  return [...out].sort();
}

/** The pictures a run found no baseline for, from the file names it left (`bots-light-new.png` → `bots-light`). */
export function newPictures(names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const m = /^(.+)-new\.png$/i.exec(n.replace(/\\/g, '/').split('/').pop() ?? '');
    if (m) out.add(m[1]);
  }
  return [...out].sort();
}

/**
 * The flows of a run that began and did not reach their last screen, from the marks the run left (`dark.started`
 * with no `dark.compared`): what they did not look at was not compared. A script that leaves no marks is not judged.
 */
export function unfinished(names: readonly string[]): string[] {
  const base = names.map((n) => n.replace(/\\/g, '/').split('/').pop() ?? '');
  return base.filter((n) => /\.started$/i.test(n)).map((n) => n.replace(/\.started$/i, '')).filter((f) => !base.includes(`${f}.compared`)).sort();
}

/** The baseline pictures a checkout tracks, by name, from its file list (`test/e2e/visual/bots-light.png` → `bots-light`). */
export function baselineNames(files: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const m = /(?:^|\/)visual\/([^/]+)\.png$/i.exec(f.replace(/\\/g, '/'));
    if (m) out.add(m[1]);
  }
  return [...out].sort();
}

export interface VisualVerdict {
  /** pass: merge; diff: a screen outside the PR's intent differs, stop it; error: the check could not compare, hold it. */
  state: 'pass' | 'diff' | 'error';
  /** The screens that differ. */
  screens: string[];
  /** Of those, the ones the PR does not mean to change. */
  outside: string[];
  /** Pictures with no baseline because the screen is new: told apart from a failure (T-0569). */
  fresh?: string[];
  /** Pictures whose baseline the repository tracks, yet the run did not find: the checkout was damaged, an error. */
  lost?: string[];
  /** The flows that stopped before their last screen (`dark`): the run compared only a part. */
  cut?: string[];
}

/**
 * What a run of the check says. It failed with no screen named: it broke before comparing (a build, a launch), which
 * says nothing of the look (an error). Screens only the PR changed differ: its own look, as meant. `onBase` is what
 * the base alone left, when it was run too: screens that differ there are left out. `baselines`: the pictures the
 * checkout tracks (baselineNames). A picture the run found no baseline for is a new screen when none is tracked, which
 * is no failure; one that is tracked was lost from the checkout, so nothing was compared with it (an error).
 */
export function visualVerdict(code: number | null, actual: readonly string[], intent: readonly string[], onBase: readonly string[] = [], baselines: readonly string[] = []): VisualVerdict {
  const screens = diffScreens(actual);
  if (code === 0) return { state: 'pass', screens: [], outside: [] };
  // A flow that stopped half-way: the screens after that were not compared, whatever the pictures it left say.
  const cut = unfinished(actual);
  if (cut.length) return { state: 'error', screens, outside: [], cut };
  const made = newPictures(actual);
  const lost = made.filter((n) => baselines.includes(n));
  const fresh = made.filter((n) => !baselines.includes(n));
  const extra = fresh.length ? { fresh } : {};
  if (lost.length) return { state: 'error', screens, outside: [], lost, ...extra };
  if (!screens.length) return fresh.length ? { state: 'pass', screens, outside: [], fresh } : { state: 'error', screens, outside: [] };
  // A screen that differs on the base alone too (this machine's fonts, a baseline main left behind) is not this PR's.
  const base = diffScreens(onBase);
  const outside = screens.filter((s) => !intent.includes(s) && !base.includes(s));
  return { state: outside.length ? 'diff' : 'pass', screens, outside, ...extra };
}

/** Why a run could not compare, in a few words (shown on the card and to the Dispatcher). */
export function errorDetail(v: Pick<VisualVerdict, 'lost' | 'cut'>, code: number | null): string {
  if (v.cut?.length) return `stopped before every screen was compared (${v.cut.join(', ')})`;
  if (v.lost?.length) return `baseline pictures missing from the checkout: ${v.lost.join(', ')}`;
  return code === null ? 'did not finish' : 'failed before comparing';
}
