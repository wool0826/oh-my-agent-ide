// Loops (T-0686): work the user has repeated in rounds, such as "propose improvements, build the recommended ones,
// again". A loop is an automation set off by its own rounds: each step's text goes to the Dispatcher as an
// automation's message does, and the next step (or the next round) waits until every task of the round is over. This
// file says what a loop does next, what belongs to it and what the Dispatcher is told; main/loops.ts carries it out.

import { autoTitle } from './automations';
import { afterDependency, canRerun, saidByUser } from './queue';
import { localStamp, parseStartAt } from './schedule';
import { withWords } from './opinion';
import { slotHolders } from './slots';
import { isMerged, prSettled } from './taskStatus';
import type { ChatItem, Decision, Loop, LoopAuto, LoopLimits, LoopNote, LoopRound, LoopState, LoopView, LoopWhy, Task } from './types';

/** The most tasks one round makes. A rerun, a follow-up and what the user picked come on top. */
export const ROUND_TASKS = 6;
export const STEPS_MAX = 8;
/** A step's message that got no answer this many times in a row pauses the loop. */
export const TURN_TRIES = 3;

// ---- Limits -------------------------------------------------------------------------------------------------------

/** The limits as a tool or the start card gives them: `until` a local time ("HH:MM", "YYYY-MM-DD HH:MM") or an ISO one. */
export interface LimitInput { rounds?: number | null; until?: string | null; usd?: number | null }

/** The limits cleaned up, or what is wrong with one. null (or left out) is no limit of that kind. */
export function cleanLimits(x: LimitInput, now: number): LoopLimits | { error: string } {
  const out: LoopLimits = {};
  if (x.rounds != null) {
    if (!Number.isInteger(x.rounds) || x.rounds < 1) return { error: 'rounds must be a whole number of at least 1.' };
    out.rounds = x.rounds;
  }
  if (x.until != null) {
    const at = parseStartAt(x.until, now);
    if ('error' in at) return { error: `until: ${at.error}` };
    out.until = at.at;
  }
  if (x.usd != null) {
    if (!Number.isFinite(x.usd) || x.usd <= 0) return { error: 'usd must be more than 0.' };
    out.usd = x.usd;
  }
  return out;
}

export const hasLimit = (l: LoopLimits) => l.rounds != null || l.until != null || l.usd != null;

/** Does changing `was` to `next` let the loop go on longer: a limit taken off or made higher. Only the user may. */
export function raisesLimit(was: LoopLimits, next: LoopLimits): boolean {
  const more = (a?: number, b?: number) => a != null && (b == null || b > a);
  return more(was.rounds, next.rounds) || more(was.usd, next.usd)
    || more(was.until ? Date.parse(was.until) : undefined, next.until ? Date.parse(next.until) : undefined);
}

export function limitsText(l: LoopLimits): string {
  return [l.rounds != null ? `${l.rounds} round(s)` : '', l.until ? `until ${localStamp(l.until)}` : '', l.usd != null ? `$${l.usd}` : ''].filter(Boolean).join(', ');
}

/** The user's own messages, which user_said must quote: not what an automation or a bot sent. */
export const userTexts = (chat: readonly Pick<ChatItem, 'kind' | 'text' | 'by'>[]) => chat.filter((c) => c.kind === 'user' && !c.by).map((c) => c.text);

/** What the Dispatcher knows when a loop is started or a limit raised: whose turn it is and what the user wrote. */
export interface UserWord { auto: boolean; userSaid?: string; userTexts: string[] }

/** Why a loop may not start, or a limit be raised, without the user's word (away or not); null when it may. */
export function wordRefusal(w: UserWord, what: string): string | null {
  if (!w.auto || saidByUser(w.userSaid, w.userTexts)) return null;
  return `Not done: ${what} needs the user's word, and ${w.userSaid?.trim() ? 'user_said is not in any message of the user; quote their words exactly' : 'this turn was not started by the user'}. If they already said so, call again with their exact words in user_said; otherwise ask them.`;
}

/** What a loop is started with. */
export interface StartWith { repo: string; steps: string[]; limits: LoopLimits }
/** A loop as the start rules read it: a LoopView as it is, a LoopAuto as loopOn. */
export interface LoopOn { id: string; title: string; repo: string; state: LoopState }
export const loopOn = (a: LoopAuto): LoopOn => ({ id: a.id, title: a.title, repo: a.loop.repo, state: a.loop.state });

/** What keeps a loop from starting; null when it can. `on`: the loop its repository has already (`busy`). */
export type StartBlock = { why: 'noSteps' | 'steps' | 'limit' | 'past' } | { why: 'busy'; on: LoopOn };

/** `limits: false` leaves them out: the start card asks the user for them. */
export function startBlock(x: Omit<StartWith, 'limits'> & { limits: LoopLimits | false }, loops: readonly LoopOn[], now: number): StartBlock | null {
  if (!x.steps.length) return { why: 'noSteps' };
  if (x.steps.length > STEPS_MAX) return { why: 'steps' };
  const on = loops.find((l) => l.state !== 'ended' && l.repo === x.repo);
  if (on) return { why: 'busy', on };
  if (!x.limits) return null;
  if (!hasLimit(x.limits)) return { why: 'limit' };
  return x.limits.until && Date.parse(x.limits.until) <= now ? { why: 'past' } : null;
}

/** The same for the Dispatcher, in words; null when it can start. */
export function startError(x: Parameters<typeof startBlock>[0], loops: readonly LoopAuto[], now = Date.now()): string | null {
  const no = startBlock(x, loops.map(loopOn), now);
  switch (no?.why) {
    case undefined: return null;
    case 'noSteps': return 'Give the loop at least one step.';
    case 'steps': return `A loop has at most ${STEPS_MAX} steps.`;
    case 'limit': return 'A loop needs at least one limit from the user: rounds, until or usd. There is no default.';
    case 'past': return 'The end time is in the past.';
    case 'busy': return `${x.repo} already has a loop: ${no.on.id} "${no.on.title}" (${no.on.state}). One loop per repository: stop it first, or change its limits.`;
  }
}

export function newLoop(x: { id: string; repo: string; steps: string[]; title?: string; limits: LoopLimits; now: string }): LoopAuto {
  const prompt = x.steps.join('\n');
  return {
    id: x.id, title: x.title?.trim() || autoTitle(x.steps[0]!), prompt, trigger: { kind: 'round' }, enabled: true,
    lastRunAt: null, nextRunAt: null, createdAt: x.now,
    loop: {
      repo: x.repo, steps: x.steps, limits: x.limits, state: 'running', why: null, step: 0, turn: 'due', tries: 0,
      rounds: [{ n: 1, startedAt: x.now, endedAt: null }], cards: [],
    },
  };
}

// ---- The round ----------------------------------------------------------------------------------------------------

export const roundOf = (l: Loop): LoopRound => l.rounds[l.rounds.length - 1]!;
export const loopTasks = (id: string, tasks: readonly Task[]) => tasks.filter((x) => x.loop?.id === id);
const inRound = (id: string, n: number, tasks: readonly Task[]) => tasks.filter((x) => x.loop?.id === id && x.loop.round === n);

/**
 * A task its round no longer waits for: merged, delivered with nothing to merge, closed, cancelled or failed. The same
 * test starts what waits for a task (shared/queue.ts), so an open PR and a paused, held or scheduled task are waited for.
 */
export const taskOver = (x: Task) => afterDependency(x) !== 'wait';

/** Everything the loop cost: its tasks and the Dispatcher's turns for it. */
export function loopUsd(a: LoopAuto, tasks: readonly Task[]): number {
  return loopTasks(a.id, tasks).reduce((n, x) => n + (x.spend?.costUsd ?? 0), a.loop.turnUsd ?? 0);
}

/** A failure of the work, not the user's Stop and not one with something left to merge. */
const failed = (x: Task) => x.status === 'failed' && !x.stopped && taskOver(x) && !isMerged(x);

/** The round's failed tasks: those to run once more, and those that failed again (or cannot run again: `noRetry`). */
export function failures(round: readonly Task[], noRetry: readonly string[] = []): { retry: Task[]; twice: Task[] } {
  const again = new Set(round.map((x) => x.rerunOf).filter(Boolean));
  const last = round.filter((x) => failed(x) && !again.has(x.id));
  const first = (x: Task) => !round.some((o) => o.id === x.rerunOf) && canRerun(x) && !noRetry.includes(x.id);
  return { retry: last.filter(first), twice: last.filter((x) => !first(x)) };
}

/** What a loop does now. `ending`: a limit came; `end`: it is over; `ask`: it pauses and asks the user. */
export type LoopMove =
  | { do: 'wait' | 'send' | 'step' | 'round' }
  | { do: 'retry'; ids: string[] }
  | { do: 'ending' | 'end'; why: LoopWhy }
  | { do: 'ask'; why: 'failed' | 'error'; ids: string[] };

/** The limit that ends it at once, whatever is under way. The one on rounds counts when a round is over. */
function limitHit(a: LoopAuto, tasks: readonly Task[], now: number): LoopWhy | null {
  const { until, usd } = a.loop.limits;
  if (until && Date.parse(until) <= now) return 'until';
  return usd != null && loopUsd(a, tasks) >= usd ? 'usd' : null;
}

export function nextMove(a: LoopAuto, tasks: readonly Task[], now: number): LoopMove {
  const l = a.loop;
  if (l.state === 'ended' || l.state === 'paused') return { do: 'wait' };
  const mine = loopTasks(a.id, tasks);
  if (l.state === 'ending') return l.turn === 'sent' || mine.some((x) => !taskOver(x)) ? { do: 'wait' } : { do: 'end', why: l.why ?? 'user' };
  const hit = limitHit(a, tasks, now);
  if (hit) return { do: 'ending', why: hit };
  if (l.turn === 'due') return l.tries >= TURN_TRIES ? { do: 'ask', why: 'error', ids: [] } : { do: 'send' };
  if (l.turn === 'sent') return { do: 'wait' };

  const { n } = roundOf(l);
  const round = inRound(a.id, n, tasks);
  const asked = new Set(l.asked);
  const { retry, twice } = failures(round, l.noRetry);
  const again = retry.filter((x) => !asked.has(x.id));
  if (again.length) return { do: 'retry', ids: again.map((x) => x.id) };
  if (round.some((x) => !taskOver(x))) return { do: 'wait' };
  if (!l.nothing && l.step < l.steps.length - 1) return { do: 'step' };

  // The round is over.
  if (l.nothing) return { do: 'end', why: 'nothing' };
  if (l.stopAfter) return { do: 'end', why: 'user' };
  if (l.limits.rounds != null && n >= l.limits.rounds) return { do: 'end', why: 'rounds' };
  if (!round.length && !l.cards.some((c) => c.round === n)) return { do: 'end', why: 'nothing' };
  // Work that waits for the user's pick merged nothing: a loop does not run on by piling up cards.
  if (n > 1 && ![...round, ...inRound(a.id, n - 1, tasks)].some(isMerged)) return { do: 'end', why: 'noMerge' };
  const ids = twice.filter((x) => !asked.has(x.id)).map((x) => x.id);
  return ids.length ? { do: 'ask', why: 'failed', ids } : { do: 'round' };
}

/** The next step of the round, or the first of a new one: its message is due. */
export function advance(l: Loop, to: 'step' | 'round', now: string) {
  if (to === 'step') l.step += 1;
  else {
    roundOf(l).endedAt = now;
    l.rounds.push({ n: roundOf(l).n + 1, startedAt: now, endedAt: null });
    l.step = 0;
  }
  l.turn = 'due';
  l.tries = 0;
  delete l.again;
}

export function endLoop(l: Loop, why: LoopWhy, now: string) {
  l.state = 'ended';
  l.why = why;
  l.endedAt = now;
  roundOf(l).endedAt ??= now;
  delete l.paused;
}

/**
 * The step's turn ended. Answered: its tasks are waited for. Stopped by the user: the loop pauses rather than send it
 * again. Failed: it is due again, a few times. Lost, with the app closed meanwhile: due again. One of a loop that ends
 * is not sent again.
 */
export function turnEnded(l: Loop, how: 'ok' | 'stopped' | 'failed' | 'lost') {
  if (l.turn !== 'sent') return;
  if (how === 'ok' || l.state === 'ending' || l.state === 'ended') { l.turn = 'done'; l.tries = 0; return; }
  l.turn = 'due';
  l.again = true;
  if (how === 'failed') l.tries += 1;
  else if (how === 'stopped' && l.state === 'running') { l.state = 'paused'; l.why = 'user'; }
}

/** Goes on after a pause. The failures it asked about are settled by that; its message gets its tries again. */
export function resumeLoop(l: Loop, tasks: readonly Task[], id: string) {
  if (l.why === 'failed') l.asked = [...new Set([...(l.asked ?? []), ...failures(inRound(id, roundOf(l).n, tasks), l.noRetry).twice.map((x) => x.id)])];
  l.state = 'running';
  l.why = null;
  l.tries = 0;
  delete l.paused;
}

// ---- What belongs to a loop ---------------------------------------------------------------------------------------

/** Where a new task comes from: a loop's own turn, a loop named in the call, or a task of a loop it goes on from. */
export interface JoinAsk { turn?: string | null; named?: string | null; from?: readonly (Task | null | undefined)[]; /** It builds what the user picked on a card. */ picked?: boolean }

/**
 * The mark of a new task: the round under way, whichever round the work it goes on from was in. null: an ordinary
 * task, also when that loop is over. An error only for a loop's own turn, which may make no more.
 */
export function joinLoop(ask: JoinAsk, loops: readonly LoopAuto[], tasks: readonly Task[]): { loop: NonNullable<Task['loop']> } | { error: string } | null {
  const named = ask.named?.trim();
  const from = ask.from?.find((x) => x?.loop)?.loop;
  const id = ask.turn ?? (named || from?.id);
  if (!id) return null;
  const a = loops.find((x) => x.id === id);
  if (!a) return named ? { error: `No loop ${id}. Check list_loops.` } : null;
  const l = a.loop;
  if (l.state === 'ending' || l.state === 'ended') return ask.turn ? { error: `Loop ${id} is ${l.state} (${whyText(l.why)}): it starts nothing new. End the turn.` } : null;
  const { n } = roundOf(l);
  if (ask.turn && inRound(id, n, tasks).filter((x) => !x.rerunOf && !x.parentId && !x.loop!.pick).length >= ROUND_TASKS) {
    return { error: `Round ${n} of loop ${id} has its ${ROUND_TASKS} tasks. Leave the rest for a later round and report it with report_loop (skipped).` };
  }
  const pick = !ask.turn && (!!named || !!ask.picked || !!from?.pick);
  return { loop: { id, round: n, step: l.step, ...(pick ? { pick } : {}) } };
}

/** The link of an ordinary task to the loop, over by now, whose card the user picked it from (joinLoop gives null then); null: none. */
export function pickedLate(ask: JoinAsk, loops: readonly LoopAuto[]): NonNullable<Task['loopPick']> | null {
  const kept = ask.from?.find((x) => x?.loopPick)?.loopPick;
  const mockup = ask.picked ? ask.from?.find((x) => x?.loop)?.loop : null;
  const a = loops.find((x) => x.id === (ask.named?.trim() || mockup?.id || kept?.id));
  if (!a || (a.loop.state !== 'ending' && a.loop.state !== 'ended')) return null;
  return { id: a.id, round: [mockup, kept].find((m) => m?.id === a.id)?.round ?? roundOf(a.loop).n };
}

/** What gates a loop's tasks: its id and state (a LoopAuto as loopGate, or a LoopView as it is). */
export interface LoopGate { id: string; state: LoopState }
export const loopGate = (a: LoopAuto): LoopGate => ({ id: a.id, state: a.loop.state });

/**
 * Why a loop's task may not start though a slot may be free: its loop is paused, or, with two slots or more, the
 * loops' tasks already hold all but the one kept for the user's own work. `starting`: tasks being given a Worker,
 * which hold no slot yet. null: it starts as any task.
 */
export function loopWait(x: Task, loops: readonly LoopGate[], tasks: readonly Task[], max: number, starting: ReadonlySet<string> = new Set()): 'paused' | 'slot' | null {
  const state = (t: Task) => (t.loop ? loops.find((l) => l.id === t.loop!.id)?.state : undefined);
  const own = state(x);
  if (!own || own === 'ended') return null;
  if (own === 'paused') return 'paused';
  if (max < 2) return null;
  const others = tasks.filter((t) => { const s = state(t); return t.id !== x.id && !!s && s !== 'ended'; });
  const held = slotHolders([...others]);
  if (x.workerId && held.has(x.workerId)) return null;
  return held.size + others.filter((t) => starting.has(t.id) && !held.has(t.workerId ?? t.id)).length >= max - 1 ? 'slot' : null;
}

// ---- What is read -------------------------------------------------------------------------------------------------

type Cards = readonly Pick<Decision, 'id' | 'status' | 'answer' | 'say'>[];

/** Keep each card's answer, with the words the user wrote beside it (T-0682): the decision itself is deleted a day after it. True when one came. */
export function keepAnswers(l: Loop, decisions: Cards): boolean {
  let changed = false;
  for (const c of l.cards) {
    const d = c.answer == null ? decisions.find((x) => x.id === c.id && x.status === 'answered') : null;
    if (d) { c.answer = withWords(d.answer, d.say); changed = true; }
  }
  return changed;
}

const waitingCards = (l: Loop, decisions: Cards) => l.cards.filter((c) => c.answer == null && decisions.some((d) => d.id === c.id && d.status === 'pending'));

export function loopView(a: LoopAuto, tasks: readonly Task[], decisions: Cards): LoopView {
  const l = a.loop;
  const { n } = roundOf(l);
  const busy = loopTasks(a.id, tasks).some((x) => !taskOver(x));
  return {
    id: a.id, title: a.title, repo: l.repo, steps: l.steps, limits: l.limits, state: l.state, why: l.why, stopAfter: !!l.stopAfter,
    round: n, step: l.step, doing: l.state === 'ended' ? null : l.turn === 'sent' ? 'turn' : busy ? 'tasks' : null,
    usd: loopUsd(a, tasks), createdAt: a.createdAt, endedAt: l.endedAt ?? null,
    rounds: l.rounds.map((r) => {
      const own = inRound(a.id, r.n, tasks);
      return { ...r, tasks: own.map((x) => x.id), usd: own.reduce((s, x) => s + (x.spend?.costUsd ?? 0), 0) };
    }),
    waiting: waitingCards(l, decisions),
    ask: l.ask && decisions.some((d) => d.id === l.ask && d.status === 'pending') ? l.ask : null,
    hidden: !!l.hidden,
  };
}

const WHY: Record<LoopWhy, string> = {
  rounds: 'its rounds are done', until: 'its end time came', usd: 'its spend reached the limit', nothing: 'nothing worth doing was left',
  noMerge: 'two rounds in a row merged nothing', user: 'the user said so', failed: 'a task failed twice', error: 'its message did not get through',
  repo: 'its repository is no longer registered',
};
export const whyText = (w: LoopWhy | null) => (w ? WHY[w] : 'no reason given');

const line = (s: string | null | undefined, max: number) => {
  const x = (s ?? '').replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x;
};

/** The most rows of one list in the briefing; the oldest go. */
export const BRIEF_ROWS = 40;

/** What became of a loop's task, for the next round. */
function outcome(x: Task): 'built' | 'delivered' | 'failed' | 'dropped' | 'open' {
  if (isMerged(x)) return 'built';
  if (!taskOver(x)) return 'open';
  if (x.status === 'failed' && !x.stopped) return 'failed';
  return x.status === 'cancelled' || x.status === 'failed' || prSettled(x) ? 'dropped' : 'delivered';
}

/**
 * What the Dispatcher is told with a step's text: where the loop is, what this round made so far, and what became of
 * everything before, the repository's earlier loops included, so nothing is proposed twice.
 */
export function briefing(a: LoopAuto, loops: readonly LoopAuto[], tasks: readonly Task[], decisions: Cards): string {
  const l = a.loop;
  const { n } = roundOf(l);
  const family = loops.filter((x) => x.loop.repo === l.repo);
  const all = family.flatMap((x) => loopTasks(x.id, tasks));
  const now = inRound(a.id, n, tasks);
  const past = all.filter((x) => !now.includes(x));
  const ref = (x: Task) => `${x.id} "${line(x.title, 80)}"`;
  const list = (name: string, rows: string[]) => (rows.length ? [`${name}:`, ...rows.slice(-BRIEF_ROWS).map((r) => `- ${r}`)] : []);
  const notes = (k: 'rejected' | 'skipped') => family.flatMap((x) => x.loop.rounds.flatMap((r) => (r[k] ?? []).map((p) => `${line(p.title, 80)}: ${line(p.why, 160)}`)));
  const of = (k: ReturnType<typeof outcome>) => past.filter((x) => outcome(x) === k).map(ref);
  const cards = family.flatMap((x) => x.loop.cards);
  const waiting = family.flatMap((x) => waitingCards(x.loop, decisions));
  return [
    `[Loop ${a.id}] Repository ${l.repo}, round ${n}${l.limits.rounds ? ` of ${l.limits.rounds}` : ''}, step ${l.step + 1} of ${l.steps.length}. Limits: ${limitsText(l.limits)}; spent $${loopUsd(a, tasks).toFixed(2)}. At most ${ROUND_TASKS} tasks a round. The rules for loops (24) apply.`,
    ...(l.again ? ['This step was sent before and its turn did not end. Go on from the tasks and cards listed under this round; do not make any of them again.'] : []),
    ...list('This round so far', [
      ...now.map((x) => `${ref(x)}, ${outcome(x)}${x.summary ? `: ${line(x.summary, 400)}` : ''}`),
      ...l.cards.filter((c) => c.round === n).map((c) => `Card ${c.id} "${line(c.title, 80)}"${c.answer != null ? `, answered: ${line(c.answer, 160)}` : ', waiting for the user'}`),
    ]),
    ...list('Built before', of('built')),
    ...list('Delivered before, nothing to merge', of('delivered')),
    ...list('Rejected before', notes('rejected')),
    ...list('Waiting for the user\'s pick: never propose again or answer', waiting.map((c) => `Card ${c.id} "${line(c.title, 80)}"`)),
    ...list('Picked by the user before', cards.filter((c) => c.answer != null).map((c) => `"${line(c.title, 80)}": ${line(c.answer, 160)}`)),
    ...list('Skipped before', notes('skipped')),
    ...list('Failed before', of('failed')),
    ...list('Cancelled or closed before', of('dropped')),
    ...list('Still under way from before', of('open')),
  ].join('\n');
}

/** A loop's card is the user's to answer: no deadline or default settles it, and Away does not. */
export function usersPick<T extends object>(a: T): T & { needs_user: true } {
  const own: Record<string, unknown> = { ...a, needs_user: true };
  for (const k of ['deadline_minutes', 'deadline_at', 'default_option']) delete own[k];
  return own as T & { needs_user: true };
}

/**
 * Said with the user's answer to a loop's card. A pick: which loop, and whether its work joins the round. The card that
 * asked whether to go on after a failure: what the app already did with the answer.
 */
export function pickNote(cardId: string, loops: readonly LoopAuto[]): string {
  const by = loops.find((x) => x.loop.ask === cardId);
  if (by) {
    const { state } = by.loop;
    if (state === 'paused') return `Loop ${by.id} "${by.title}" is still paused: the app did nothing on this answer, as it is in the user's own words. Do what it asks, then resume_loop or stop_loop.`;
    return `The app already ${state === 'running' ? 'went on with' : 'stopped'} loop ${by.id} "${by.title}" on this answer. Nothing to do.`;
  }
  const a = loops.find((x) => x.loop.cards.some((c) => c.id === cardId));
  if (!a) return '';
  return a.loop.state === 'running' || a.loop.state === 'paused'
    ? `This card is from loop ${a.id} "${a.title}", now in round ${roundOf(a.loop).n}: pass loop_id: ${a.id} to create_task, so what the user picked joins that round.`
    : `This card is from loop ${a.id} "${a.title}", which is over: what the user picked is an ordinary task. Pass loop_id: ${a.id} to create_task all the same: it only links the task to that loop in the Today view.`;
}

/** report_loop's rows, without empty ones. */
export function cleanNotes(rows: readonly LoopNote[] | undefined): LoopNote[] {
  return (rows ?? []).map((r) => ({ title: line(r.title, 120), why: line(r.why, 240) })).filter((r) => r.title);
}
