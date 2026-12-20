// The effort a task runs at when create_task names none (T-0528): by the kind of work, so mechanical and trivial tasks
// do not all run at the Worker default. The Dispatcher's rule 7 and create_task's effort description are written from
// the same table, so both sides agree. The model is not changed by kind: Workers are reused only on the same model.

import { EFFORTS, type Effort } from './types';

export type Nature = 'trivial' | 'mechanical' | 'code' | 'research' | 'mockup' | 'design';

/** Each nature's effort; null = the user's Worker default (Settings). A default never goes above that. */
export const NATURE_EFFORT: Record<Nature, Effort | null> = {
  trivial: 'low', mechanical: 'medium', code: null, research: null, mockup: null, design: null,
};

// Words that keep a task at the default even when it also looks mechanical ("Rename the racy queue lock").
const KEEP = /\b((re)?design\w*|architect\w*|debug\w*|investigat\w*|races?|concurren\w*|deadlocks?|security|audit\w*|migrat\w*|refactor\w*|perf\w*|root cause|causes?|why|leaks?|crash\w*|hangs?|data loss|corrupt\w*|risks?|compar\w*|evaluat\w*)\b|설계|디버그|조사|보안|원인|비교/i;
const MOCKUP = /\bmock[- ]?ups?\b|\bprototypes?\b|\bwireframes?\b|시안|목업/i;
// Only what is clearly mechanical, named by how the title starts (T-0540): resolving conflicts, a rebase, a revert of
// a task or PR, a rename, typos, wording, lint errors, review comments. A bug, a CI or test failure, a flaky test or a
// follow-up can be real work, so it keeps the default; in doubt the default wins.
// A revert of a task or PR (revert_task's `Revert T-…: <its title>`), whatever the title it reverts names.
const REVERT = /^revert (T-\d+|#\d+|PR\b|commits?\b|the (PR|commit|merge)\b)/i;
const MECHANICAL = new RegExp([
  /^(resolve|fix) (the |a |all )?(merge |rebase )?conflicts?( on\b| in\b|:|$)/, /^rebase\b/, /^rename\b/,
  /^(fix|correct) (an? |the |some )?typos?( in\b|:|$)/,
  /^(fix|update|change|reword|polish|tweak) (the )?(\S+ ){0,3}wording\b/, /^reword\b/,
  /^fix (the )?lint( errors?| warnings?)?( in\b|:|$)/,
  /^(address|apply|fix|handle|resolve) (the )?(review|PR) comments?\b/,
  // A Korean title names its verb last: the mechanical work must end it ("머지 큐 충돌 해결 로직 개선" is not).
  /(충돌 (해결|해소)|오타 수정|문구 (수정|다듬기|변경|바꾸기)|이름 (변경|바꾸기)|리베이스|리뷰 (코멘트|댓글) (반영|처리))( 포함)?\)?$/,
].map((r) => r.source).join('|'), 'i');
// A Korean title that also makes something is feature work ("충돌 감지 기능 추가").
const FEATURE = /기능|추가|지원|구현|만들|만드|표시|도입|감지|보여|룰|규칙/;
// Only for tasks that change no repository (kind other): a lookup, a count or a simple file. An adjective alone
// ("간단한 보고서") is not enough.
const TRIVIAL = /^(look ?up|count)\b|^(make|write|create) (a |an )?(very )?(simple|tiny|sample|trivial) (\S+ ){0,2}file\b|^(?!.*(전체|모든)).*조회(하기)?$|간단한 (\S+ ){0,2}파일/i;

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
  if (REVERT.test(title) || (!FEATURE.test(title) && MECHANICAL.test(title))) return 'mechanical';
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
export const EFFORT_FIELD = 'Reasoning effort for this task. Left out, the app sets it by the kind of task: low for a trivial lookup or simple file (kind other), medium for clearly mechanical work (resolving conflicts, rebases, renames, typos and wording, lint errors, review comments, reverts of a task or PR), and the Worker default for ordinary code, bug, CI and test fixes, research, reports, mock-ups, design and plan_first; the result says when it set one. Pass it when the title does not show the kind (medium or low for small mechanical work), and xhigh or max for hard debugging, tricky concurrency, or design.';

/** The Dispatcher's rule 7 while per-task effort is on. */
export const effortRule = (base: Effort) => `Effort on create_task: leave it out and the app sets it by the kind of task, from the title: low for a trivial lookup or simple file, medium for clearly mechanical work (resolving conflicts, rebases, renames, typos and wording, lint errors, review comments, reverts of a task or PR), and the default ${base} for ordinary code, bug, CI and test fixes, research, reports, mock-ups and design; the result says when it set one. Give a title that names the work. Pass effort when you know better: medium for small or mechanical work the title does not show, low for trivial edits or lookups, xhigh or max only for design, hard debugging or tricky concurrency. Never lower design, hard debugging or work the user calls important.`;
