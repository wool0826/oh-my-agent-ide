// The merge queue's screen check (T-0427): before a PR whose changes can move the look merges, the repository's own
// visual e2e (`npm run e2e:visual`) runs locally on the PR merged over the base the merge before it left. A screen
// that differs and that the PR does not mean to change (it changed no baseline of it) stops the PR; anything else
// (no diff, only its own screens, the check could not run) lets it go on. The rules only; main/visualCheck.ts runs it.

import { isCss, screenOf } from './uiOverlap';

/** The npm script that compares the screens; a repository without it is not checked. */
export const VISUAL_SCRIPT = 'e2e:visual';
/** Where that script leaves `<screen>-<theme>-actual.png` for each screen that differs. */
export const VISUAL_OUT = 'test-results/visual';
/** Longest run of the check before it is given up (and the PR goes on). */
export const VISUAL_MAX_MS = 20 * 60_000;
/** `gh pr view --json files` lists at most this many files: a PR with more is not read for its intent. */
export const VISUAL_MAX_FILES = 100;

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

export interface VisualVerdict {
  /** pass: merge; diff: a screen outside the PR's intent differs, stop it; error: the check said nothing, merge. */
  state: 'pass' | 'diff' | 'error';
  /** The screens that differ. */
  screens: string[];
  /** Of those, the ones the PR does not mean to change. */
  outside: string[];
}

/**
 * What a run of the check says. It failed with no screen named: it broke before comparing (a build, a launch), which
 * says nothing of the look, so it does not stop the merge (an error). Screens only the PR changed differ: its own
 * look, as meant. `onBase` is what the base alone left, when it was run too: screens that differ there are left out.
 */
export function visualVerdict(code: number | null, actual: readonly string[], intent: readonly string[], onBase: readonly string[] = []): VisualVerdict {
  const screens = diffScreens(actual);
  if (code === 0) return { state: 'pass', screens: [], outside: [] };
  if (!screens.length) return { state: 'error', screens, outside: [] };
  // A screen that differs on the base alone too (this machine's fonts, a baseline main left behind) is not this PR's.
  const base = diffScreens(onBase);
  const outside = screens.filter((s) => !intent.includes(s) && !base.includes(s));
  return { state: outside.length ? 'diff' : 'pass', screens, outside };
}
