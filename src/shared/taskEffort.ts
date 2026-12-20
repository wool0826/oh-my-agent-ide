// The effort a task runs at when create_task names none (T-0528): by the kind of work, so mechanical and trivial tasks
// do not all run at the Worker default. The Dispatcher's rule 7 and create_task's effort description are written from
// the same table, so both sides agree. The model is not changed by kind: Workers are reused only on the same model.

import { EFFORTS, type Effort } from './types';

export type Nature = 'trivial' | 'mechanical' | 'code' | 'research' | 'mockup' | 'design';

/** Each nature's effort; null = the user's Worker default (Settings). A default never goes above that. */
export const NATURE_EFFORT: Record<Nature, Effort | null> = {
  trivial: 'low', mechanical: 'medium', code: null, research: null, mockup: null, design: null,
};

// Words that keep a task at the default even when it also looks mechanical ("fix the flaky race in CI").
const KEEP = /\b((re)?design\w*|architect\w*|debug\w*|investigat\w*|races?|concurren\w*|deadlocks?|security|audit\w*|migrat\w*|refactor\w*|perf\w*|root cause|causes?|why|leaks?|crash\w*|hangs?|data loss|corrupt\w*|risks?|compar\w*|evaluat\w*)\b|설계|디버그|조사|보안|원인|비교/i;
const MOCKUP = /\bmock[- ]?ups?\b|\bprototypes?\b|\bwireframes?\b|시안|목업/i;
const MECHANICAL = new RegExp([
  /^revert\b/, /\b(merge )?conflicts?\b/, /\brebase\b/,
  /\bCI (fix\w*|fail\w*|red|errors?)\b/, /\bfix\w* (the )?CI\b/,
  /\b(failing|flaky|broken|red) (unit |e2e )?(tests?|checks?|builds?|e2e|lint|typecheck)\b/,
  /\bfix\w* (\S+ )?(unit |e2e )?(tests?|build|lint|typecheck)\b/,
  /\brenam\w*\b/, /\btypos?\b/, /\bwording\b/, /\bfollow-?ups?\b/, /\blint\b/,
  /\b(review|PR) comments?\b/, /충돌/, /오타/, /문구/, /이름 (변경|바꾸)/,
].map((r) => r.source).join('|'), 'i');
// A title that starts by making something is feature work, also when it names a mechanical word ("Add a rebase button").
const FEATURE = /^(add|support|show|let|allow|implement|build|create|make|introduce|display|new)\b/i;
// Only for tasks that change no repository (kind other): a lookup or a tiny file.
const TRIVIAL = /^(look ?up|count)\b|\blook ?up\b|\b(very simple|trivial|tiny|sample)\b|조회|간단/i;

export interface NatureInput {
  kind: 'code' | 'other';
  title: string;
  role?: string | null;
  planFirst?: boolean;
  /** The Dispatcher picked the design model (create_task model fable). */
  design?: boolean;
  /** A code task built from a mock-up. */
  fromMockup?: boolean;
}

/** What kind of work a task is, from what create_task knows about it. */
export function natureOf(t: NatureInput): Nature {
  const title = t.title.trim();
  if (t.design || t.planFirst) return 'design';
  if (KEEP.test(title)) return 'design';
  if (t.role || t.fromMockup) return 'code';
  if (t.kind === 'other' && MOCKUP.test(title)) return 'mockup';
  if (!FEATURE.test(title) && MECHANICAL.test(title)) return 'mechanical';
  if (t.kind === 'other' && TRIVIAL.test(title)) return 'trivial';
  return t.kind === 'other' ? 'research' : 'code';
}

const rank = (e: Effort) => EFFORTS.indexOf(e);

/** The nature's effort, never above `base` (the Worker default). */
export function natureEffort(n: Nature, base: Effort): Effort {
  const e = NATURE_EFFORT[n];
  return e && rank(e) < rank(base) ? e : base;
}

/**
 * The effort a new task keeps (Task.effort): what create_task named, else its nature's when that is below the Worker
 * default; null = the Worker default, also when the user fixed effort in Settings (`perTask` off).
 */
export function taskEffort(given: Effort | undefined, t: NatureInput, s: { effortPerTask: boolean; workerEffort: Effort }): { effort: Effort | null; nature: Nature | null } {
  if (!s.effortPerTask) return { effort: null, nature: null };
  if (given) return { effort: given, nature: null };
  const nature = natureOf(t);
  const e = natureEffort(nature, s.workerEffort);
  return { effort: e === s.workerEffort ? null : e, nature };
}

/** create_task's effort description. */
export const EFFORT_FIELD = 'Reasoning effort for this task. Left out, the app sets it by the kind of task: low for a trivial lookup or simple file (kind other), medium for mechanical work (resolving conflicts, rebases, CI or test fixes, renames, typos and wording, review comments, routine follow-ups, reverts), and the Worker default for ordinary code, research, reports, mock-ups, design and plan_first; the result says when it set one. Pass it when the title does not show the kind (medium or low for small mechanical work), and xhigh or max for hard debugging, tricky concurrency, or design.';

/** The Dispatcher's rule 7 while per-task effort is on. */
export const effortRule = (base: Effort) => `Effort on create_task: leave it out and the app sets it by the kind of task, from the title: low for a trivial lookup or simple file, medium for mechanical work (resolving conflicts, CI or test fixes, renames, typos and wording, review comments, routine follow-ups, reverts), and the default ${base} for ordinary code, research, reports, mock-ups and design; the result says when it set one. Give a title that names the work. Pass effort when you know better: medium for small or mechanical work the title does not show, low for trivial edits or lookups, xhigh or max only for design, hard debugging or tricky concurrency. Never lower design, hard debugging or work the user calls important.`;
