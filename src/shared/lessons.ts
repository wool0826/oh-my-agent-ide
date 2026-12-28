import { alreadyKnown, canSuggest } from './memorySuggest';
import { ciRetries, permKind, taskRounds } from './retro';
import { AT_WORK } from './taskStatus';
import type { AutoAnswer, MemorySuggestion, Task } from './types';

/**
 * The lesson card at a task's end (agents/memorySuggest.ts suggestLesson): a task that got stuck on the way may hold
 * one lesson about its repository. Only such tasks are judged, once each, and only a few cards a day are shown.
 * They reuse the "Remember this?" card and its one-card-per-task limit. A Worker can also propose one with its
 * suggest_memory tool (proposeRefusal), within the same limits.
 */

/** Lesson cards made in one local day, answered ones too. */
export const LESSONS_PER_DAY = 3;

/** How a task got stuck: CI sent back, worked on again after it ended, waited for the Dispatcher, a permission denied, an auto-answer corrected. */
export type StuckSignal = 'ci' | 'rounds' | 'dispatcher' | 'denied' | 'corrected';

type TaskPart = Pick<Task, 'workerId' | 'history' | 'permissions' | 'ciFixTotal' | 'ciFixAttempts' | 'createdAt' | 'startedAt'>;

/** Whether an auto-answer to the task's Worker came while this task was being worked on (its history), or since it started. */
function duringTask(x: TaskPart, at: string, now: number) {
  const t = Date.parse(at);
  const h = x.history ?? [];
  if (!h.length) return t >= Date.parse(x.startedAt ?? x.createdAt) && t <= now;
  return h.some((m, i) => AT_WORK.has(m.status) && t >= Date.parse(m.at) && t <= (i + 1 < h.length ? Date.parse(h[i + 1].at) : now));
}

/** The Dispatcher's answers to the task's Worker that the user corrected while the task was worked on. */
export function taskCorrections(x: TaskPart, answers: readonly AutoAnswer[], now = Date.now()): AutoAnswer[] {
  return answers.filter((a) => !!a.corrected && a.workerId === x.workerId && duringTask(x, a.createdAt, now));
}

/** What the user denied, plainly or with words; a no given while they were away is not theirs. */
const userDenials = (x: Pick<Task, 'permissions'>) => (x.permissions ?? []).filter((p) => !p.away && ['deny', 'note'].includes(permKind(p.answer)));

/** The signs that the task got stuck, in a fixed order. */
export function stuckSignals(x: TaskPart, answers: readonly AutoAnswer[], now = Date.now()): StuckSignal[] {
  const out: StuckSignal[] = [];
  if (ciRetries(x) >= 1) out.push('ci');
  if (taskRounds(x) >= 2) out.push('rounds');
  if ((x.history ?? []).some((m) => m.on === 'dispatcher')) out.push('dispatcher');
  if (userDenials(x).length) out.push('denied');
  if (taskCorrections(x, answers, now).length) out.push('corrected');
  return out;
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** Lesson cards made on the local day of `now`. */
export function lessonsToday(list: readonly MemorySuggestion[], now = Date.now()) {
  return list.filter((s) => s.lesson && sameDay(Date.parse(s.createdAt), now)).length;
}

export interface LessonCheck {
  task: Pick<Task, 'id' | 'repo' | 'lessonChecked'>;
  signals: readonly StuckSignal[];
  /** The memorySuggest setting. */
  on: boolean;
  list: readonly MemorySuggestion[];
  busy?: ReadonlySet<string>;
  now?: number;
}

/**
 * Whether a finished task is judged for a lesson: the setting is on, it has a repository and a sign it got stuck,
 * it was not judged before and has no card yet, and today's lesson cards are below the cap.
 */
export function lessonDue(c: LessonCheck) {
  return c.on && !!c.task.repo && !c.task.lessonChecked && c.signals.length > 0
    && canSuggest([...c.list], c.task.id, c.busy) && lessonsToday(c.list, c.now) < LESSONS_PER_DAY;
}

const cut = (s: string, n: number) => { const x = s.replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

/** What the judge reads: the task, its result and how it got stuck. */
export function lessonLines(
  x: Pick<Task, 'id' | 'title' | 'prompt' | 'repo' | 'workerId' | 'summary' | 'history' | 'permissions' | 'ciFixTotal' | 'ciFixAttempts' | 'prChecks'>,
  signals: readonly StuckSignal[],
  corrections: readonly AutoAnswer[],
): string[] {
  const out = [
    `Worker ${x.workerId ?? '?'} finished task ${x.id} "${x.title}" in the ${x.repo} repository.`,
    `The task: ${cut(x.prompt, 800)}`,
    `Its result: ${cut(x.summary ?? '', 600)}`,
    'How it got stuck on the way:',
  ];
  for (const s of signals) {
    if (s === 'ci') {
      const failed = x.prChecks?.failed?.length ? ` (failed checks: ${x.prChecks.failed.slice(0, 5).join(', ')})` : '';
      out.push(`- Failed CI was sent back to the Worker ${ciRetries(x)} time(s)${failed}.`);
    } else if (s === 'rounds') out.push(`- It went back to work ${taskRounds(x) - 1} time(s) after it had ended (review comments, CI, follow-ups).`);
    else if (s === 'dispatcher') out.push(`- It stopped and waited for the Dispatcher ${(x.history ?? []).filter((m) => m.on === 'dispatcher').length} time(s) (BLOCKED or a request).`);
    else if (s === 'denied') {
      for (const p of userDenials(x).slice(-3)) {
        out.push(`- The user denied: ${cut(p.code, 200)}${permKind(p.answer) === 'note' ? `, saying: ${cut(p.answer, 200)}` : ''}`);
      }
    } else {
      for (const a of corrections.slice(-3)) out.push(`- The Worker asked "${cut(a.question, 200)}"; the Dispatcher answered "${cut(a.answer, 120)}" and the user corrected it to "${cut(a.corrected!.answer, 200)}".`);
    }
  }
  return out;
}

/** The judge's question for a lesson; only a repository trait counts. */
export function lessonAsk(repo: string, lang: string): string[] {
  return [
    `Does this task reveal a lesson about the ${repo} repository worth reusing in later tasks, one that would have kept a Worker from getting stuck the same way (build, tests, CI, tooling, conventions, constraints)?`,
    'Set remember=false for one-off causes (a flaky run, a typo, a bug of this task only), for what the task itself was about, and for secrets or personal data.',
    'Set duplicate=true if the memory above already says it, even in other words.',
    'Set confidence="high" only if what happened clearly shows a lasting rule of the repository. When in doubt, use "medium" or "low".',
    'scope is "repo".',
    `text is one short sentence in ${lang} that stands on its own as a rule. reason is one sentence in ${lang} on how it helps later.`,
  ];
}

/** Why a Worker's suggest_memory call made no card. */
export type ProposeRefusal = 'off' | 'noTask' | 'noRepo' | 'taken' | 'cap' | 'short' | 'long' | 'specific' | 'duplicate';

/** A Worker's lesson, one line; shorter or longer ones are refused. */
export const LESSON_MIN = 12;
export const LESSON_MAX = 300;

/** Lines that name a task, a branch or a PR are about this work, not the repository. */
const SPECIFIC = /\bT-\d{3,}\b|\bW-\d{2,}\b|\bagent\/t-\d+|\b[Pp][Rr] ?#\d+/;

export interface ProposeCheck {
  /** The memorySuggest setting. */
  on: boolean;
  task: Pick<Task, 'id' | 'repo'> | null;
  /** The lesson, as one line. */
  text: string;
  list: readonly MemorySuggestion[];
  busy?: ReadonlySet<string>;
  /** What memory already says that looks related: IDE memory and the Claude Code memory. */
  known: readonly string[];
  now?: number;
}

/**
 * Whether a Worker's suggest_memory call becomes a card: the setting is on, the Worker has a task in a repository
 * with no card yet (the task-end lesson card counts), today's lesson cards are below the cap, the line is a
 * lasting rule of fitting length, and memory does not say it already. Returns why not, or null.
 */
export function proposeRefusal(c: ProposeCheck): ProposeRefusal | null {
  if (!c.on) return 'off';
  if (!c.task) return 'noTask';
  if (!c.task.repo) return 'noRepo';
  if (!canSuggest([...c.list], c.task.id, c.busy)) return 'taken';
  if (lessonsToday(c.list, c.now) >= LESSONS_PER_DAY) return 'cap';
  if (c.text.length < LESSON_MIN) return 'short';
  if (c.text.length > LESSON_MAX) return 'long';
  if (SPECIFIC.test(c.text)) return 'specific';
  if (alreadyKnown(c.text, [...c.known])) return 'duplicate';
  return null;
}

/** The tool's reply to the Worker. */
export function proposeReply(r: ProposeRefusal | null): string {
  switch (r) {
    case null: return 'Proposed: the user sees a "Remember this?" card and decides. Nothing is saved unless they agree. Do not propose again for this task.';
    case 'off': return 'Memory suggestions are turned off. Nothing was proposed.';
    case 'noTask': return 'Not proposed: you have no open task.';
    case 'noRepo': return 'Not proposed: only lessons about a repository are proposed, and your task has none.';
    case 'taken': return 'Not proposed: this task already has its one memory card. Do not propose again.';
    case 'cap': return `Not proposed: ${LESSONS_PER_DAY} lessons were already proposed today.`;
    case 'short': return 'Not proposed: write the lesson as one sentence that stands on its own as a rule.';
    case 'long': return `Not proposed: keep the lesson to one sentence under ${LESSON_MAX} characters.`;
    case 'specific': return 'Not proposed: it names a task, a Worker, a branch or a PR. Propose only a lasting rule of the repository, not progress on this work.';
    case 'duplicate': return 'Not proposed: memory already says this.';
  }
}
