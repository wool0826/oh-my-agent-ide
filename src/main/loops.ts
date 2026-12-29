import { automations } from './automations';
import { workers } from './agents/workers';
import { createDecision, onDecisionSettled, withdraw } from './decisions';
import { t, whenText } from './i18n';
import { log } from './log';
import { unqueueMerge } from './prmonitor';
import { store } from './store';
import { nowIso, uid } from './util';
import { dispatcherReason } from '../shared/askWhy';
import { dispatcherBrief } from '../shared/brief';
import { TURN_TRIES, advance, briefing, cleanNotes, endLoop, hasLimit, keepAnswers, loopTasks, loopView, newLoop, nextMove, resumeLoop, roundOf, startError, taskOver, turnEnded, whyText, type LoopMove } from '../shared/loops';
import { dayKey } from '../shared/today';
import { addOnDay } from '../shared/todayLoops';
import { canPause, isPaused } from '../shared/pause';
import { isQueued } from '../shared/queue';
import { rankOptions } from '../shared/recommend';
import type { Key } from '../shared/i18n';
import type { Decision, LoopAuto, LoopLimits, LoopNote, LoopView, Task } from '../shared/types';

type By = 'user' | 'dispatcher';

/** What a loop needs of the Dispatcher and the task buttons (index.ts wires them, so nothing here imports them). */
interface Hooks {
  /** The Dispatcher would start a step's turn now, with nothing of the user's before it. */
  ready: () => boolean;
  /** A loop's step is with the Dispatcher: in its turn, or waiting for one. */
  pending: (id: string) => boolean;
  /** Runs a failed task again. */
  rerun: (id: string) => Promise<unknown>;
}

/** The changes of one moment are looked at together. */
const SETTLE_MS = 200;
/** Moves one look makes for a loop, far more than a round has: a wrong rule must not hold the app. */
const MOVES_MAX = 20;

/**
 * Loops (T-0686): carries out what shared/loops.ts says a loop does next. They are kept among the automations and
 * their steps go to the Dispatcher the way an automation's message does (automations.sendStep). Each look at a loop
 * works from the saved state alone, so a restart goes on where the round was.
 */
class Loops {
  private hooks: Hooks | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private passing = false;
  /** Failed tasks being run again right now. */
  private rerunning = new Set<string>();
  /** The first look after the start: a turn under way when the app closed is lost, not failed. */
  private first = true;

  start(hooks: Hooks) {
    this.hooks = hooks;
    automations.onTick = (now) => this.pass(now.getTime());
    store.on('changed', () => { if (this.live().length) this.soon(); });
    onDecisionSettled((d, answered) => { if (answered) this.answered(d); });
    this.soon();
  }

  private live = () => automations.loops().filter((a) => a.loop.state !== 'ended');

  views(): LoopView[] {
    return automations.loops().map((a) => loopView(a, store.data.tasks, store.data.decisions));
  }

  /** What the Dispatcher is told with a step's text. */
  note(a: LoopAuto): string {
    return briefing(a, automations.loops(), store.data.tasks, store.data.decisions);
  }

  get(id: string): LoopAuto {
    const a = automations.loops().find((x) => x.id === id);
    if (!a) throw new Error(`No loop ${id}. Check list_loops.`);
    return a;
  }

  // ---- The rounds ------------------------------------------------------------------------------------------------

  /** Look at the loops once the changes of this moment are made. */
  private soon() {
    this.timer ??= setTimeout(() => { this.timer = null; this.pass(); }, SETTLE_MS);
  }

  /** Every loop does what is next for it at `now`. */
  pass(now = Date.now()) {
    if (this.passing || !this.hooks) return;
    this.passing = true;
    let changed = false;
    try {
      for (const a of automations.loops()) {
        try { changed = this.look(a, now) || changed; } catch (e) { log.warn('loop', a.id, (e as Error).message); }
      }
    } finally { this.passing = false; this.first = false; }
    if (changed) store.changed();
  }

  private look(a: LoopAuto, now: number): boolean {
    const l = a.loop;
    let changed = keepAnswers(l, store.data.decisions);
    if (l.state === 'ended') return changed;
    if (l.turn === 'sent' && !this.hooks!.pending(a.id)) {
      // Its message is with no one: the app was closed, or the loop was paused before the message had its turn.
      turnEnded(l, this.first || l.state !== 'running' ? 'lost' : 'failed');
      changed = true;
    }
    if (!store.repo(l.repo)) { this.end(a, 'repo'); return true; }
    for (let i = 0; i < MOVES_MAX; i += 1) {
      const move = nextMove(a, store.data.tasks, now);
      if (move.do === 'wait' || !this.act(a, move)) return changed;
      changed = true;
      if (move.do === 'send') return changed;
    }
    return changed;
  }

  /** Does one move; false when it cannot be done yet, or is under way. */
  private act(a: LoopAuto, move: LoopMove): boolean {
    const l = a.loop;
    switch (move.do) {
      case 'send':
        if (!this.hooks!.ready()) return false;
        l.turn = 'sent';
        automations.sendStep(a, l.steps[l.step]!, t('loop.at', { n: roundOf(l).n, step: l.step + 1, of: l.steps.length }));
        return true;
      case 'step': case 'round':
        advance(l, move.do, nowIso());
        return true;
      case 'retry':
        for (const id of move.ids) if (!this.rerunning.has(id)) void this.rerun(a, id);
        return false;
      case 'ending':
        l.state = 'ending';
        l.why = move.why;
        for (const x of loopTasks(a.id, store.data.tasks)) if (isQueued(x) && !x.startedAt) this.cancel(x);
        store.pushUpdate(`Loop ${a.id} "${a.title}" ends: ${whyText(move.why)}. Its running tasks finish; it starts nothing new.`);
        return true;
      case 'end':
        this.end(a, move.why);
        return true;
      case 'ask':
        this.ask(a, move.why, move.ids);
        return true;
      default:
        return false;
    }
  }

  private async rerun(a: LoopAuto, id: string) {
    this.rerunning.add(id);
    try { await this.hooks!.rerun(id); } catch (e) {
      // It cannot run again: as good as failed twice.
      log.warn('loop: rerun failed', id, (e as Error).message);
      (a.loop.noRetry ??= []).push(id);
    } finally {
      this.rerunning.delete(id);
      store.changed();
    }
  }

  private end(a: LoopAuto, why: Parameters<typeof endLoop>[1]) {
    const { n } = roundOf(a.loop);
    endLoop(a.loop, why, nowIso());
    this.dropAsk(a);
    const note = t(`loop.why.${why}` as Key);
    store.event(t('ev.loopEnded', { title: a.title, n, why: note }), { k: 'loopEnded', title: a.title, note });
    const open = loopTasks(a.id, store.data.tasks).filter((x) => !taskOver(x)).map((x) => x.id);
    store.pushUpdate(`Loop ${a.id} "${a.title}" on ${a.loop.repo} is over after ${n} round(s): ${whyText(why)}.${open.length ? (why === 'user' ? ` Cancelled or stopped with it: ${open.join(', ')}; their branches and PRs stay.` : ` Its tasks still open: ${open.join(', ')}.`) : ''} Do not start it again unless the user asks.`, true);
  }

  /** Pauses the loop and asks the user whether to go on. The card is theirs alone: Away does not answer it. */
  private ask(a: LoopAuto, why: 'failed' | 'error', ids: string[]) {
    const l = a.loop;
    const { n } = roundOf(l);
    l.state = 'paused';
    l.why = why;
    const go = t('loop.ask.go');
    const title = why === 'failed' ? t('loop.ask.failed', { title: a.title, n }) : t('loop.ask.error', { title: a.title, n: TURN_TRIES });
    const what = why === 'failed' ? t('loop.ask.failedWhat', { n }) : t('loop.ask.errorWhat');
    const card = createDecision({
      source: 'dispatcher', workerId: null, taskId: null, title,
      detail: ids.map((id) => store.task(id)).filter((x): x is Task => !!x).map((x) => `- ${x.id} ${x.title}`).join('\n'),
      code: null, questionKey: null, msgs: [], userOnly: true,
      options: rankOptions([{ label: go }, { label: t('loop.ask.stop') }], go),
      reason: dispatcherReason(t, what),
      brief: dispatcherBrief({ what, why: '', risk: '', outcome: '' }),
    });
    l.ask = card.id;
    const note = t(`loop.why.${why}` as Key);
    store.event(t('ev.loopPaused', { title: a.title, why: note }), { k: 'loopPaused', title: a.title, note });
    store.pushUpdate(`Loop ${a.id} "${a.title}" is paused after round ${n}: ${whyText(why)}${ids.length ? ` (${ids.join(', ')})` : ''}. The card "${title}" asks the user whether to go on; the app acts on the answer. Do not ask again.`);
  }

  /** The user answered: to go on, to stop, or something of their own, also beside one of these (T-0682), which the Dispatcher acts on (pickNote). */
  private answered(d: Decision) {
    const a = this.live().find((x) => x.loop.ask === d.id);
    if (!a || a.loop.state !== 'paused' || d.say) return;
    const done = d.answer === t('loop.ask.go') ? this.resume(a.id, 'dispatcher') : d.answer === t('loop.ask.stop') ? this.stop(a.id, 'now', 'dispatcher') : null;
    done?.catch((e) => log.warn('loop: answer', a.id, (e as Error).message));
  }

  /** The card that asked is moot: taken away if it still waits. An answered one stays known, for pickNote. */
  private dropAsk(a: LoopAuto) {
    if (a.loop.ask && withdraw(a.loop.ask)) delete a.loop.ask;
  }

  // ---- What the user and the Dispatcher do with a loop -------------------------------------------------------------

  begin(x: { repo: string; steps: string[]; title?: string; limits: LoopLimits }): LoopAuto {
    const repo = store.repo(x.repo);
    if (!repo) throw new Error(`No registered repository named "${x.repo}".`);
    const steps = x.steps.map((s) => s.trim()).filter(Boolean);
    const why = startError({ repo: repo.name, steps, limits: x.limits }, automations.loops());
    if (why) throw new Error(why);
    const a = newLoop({ id: uid(), repo: repo.name, steps, title: x.title, limits: x.limits, now: nowIso() });
    const note = limitsLine(a.loop.limits);
    // The card of the repository's last loop gives way to this one's.
    for (const old of automations.loops()) if (old.loop.repo === repo.name) old.loop.hidden = true;
    store.event(t('ev.loopStarted', { title: a.title, repo: repo.name, limits: note }), { k: 'loopStarted', title: a.title, note });
    automations.addLoop(a);
    return a;
  }

  /** Nothing of it goes on: no step, no task of it starts, and its running tasks are paused. */
  async pause(id: string, by: By): Promise<void> {
    const a = this.get(id);
    const l = a.loop;
    if (l.state !== 'running') throw new Error(`Loop ${id} is ${l.state}, not running.`);
    l.state = 'paused';
    l.why = 'user';
    await this.pauseTasks(a, by);
  }

  /** The rest of a pause of the user's or the Dispatcher's: says so, and pauses what runs. */
  private async pauseTasks(a: LoopAuto, by: By) {
    const run = loopTasks(a.id, store.data.tasks).filter((x) => canPause(x));
    a.loop.paused = run.map((x) => x.id);
    const note = t('loop.why.user');
    store.event(t('ev.loopPaused', { title: a.title, why: note }), { k: 'loopPaused', title: a.title, note });
    if (by === 'user') store.pushUpdate(`The user paused loop ${a.id} "${a.title}" and its running tasks. Start nothing for it until it is resumed.`);
    store.changed();
    await this.each(run, (x) => workers.pauseTask(x.id, 'dispatcher'));
    store.changed();
  }

  /** Goes on from where it was: the tasks its pause paused, then the round. On a loop told to stop after this round, it takes that back. */
  async resume(id: string, by: By): Promise<void> {
    const a = this.get(id);
    const l = a.loop;
    if (l.state === 'running' && l.stopAfter) { delete l.stopAfter; store.changed(); return; }
    if (l.state !== 'paused') throw new Error(`Loop ${id} is ${l.state}, not paused.`);
    const paused = new Set(l.paused);
    resumeLoop(l, store.data.tasks, id);
    this.dropAsk(a);
    store.event(t('ev.loopResumed', { title: a.title }), { k: 'loopResumed', title: a.title });
    if (by === 'user') store.pushUpdate(`The user resumed loop ${id} "${a.title}".`);
    store.changed();
    await this.each(loopTasks(id, store.data.tasks).filter((x) => paused.has(x.id) && isPaused(x)), (x) => workers.resumeTask(x.id, 'dispatcher'));
    workers.fillSlots();
    store.changed();
  }

  /** `after`: this round finishes first. `now`: its open tasks are cancelled or stopped; branches and PRs stay. */
  async stop(id: string, when: 'now' | 'after', by: By): Promise<void> {
    const a = this.get(id);
    const l = a.loop;
    if (l.state === 'ended') throw new Error(`Loop ${id} is already over (${whyText(l.why)}).`);
    if (by === 'user') store.pushUpdate(`The user stopped loop ${id} "${a.title}"${when === 'after' ? ' after this round' : ''}.`);
    // One that asked after its round has no round left to finish.
    if (when === 'after' && !(l.state === 'paused' && l.why !== 'user')) {
      if (l.state !== 'ending') l.stopAfter = true;
      store.changed();
      return;
    }
    const open = loopTasks(id, store.data.tasks).filter((x) => !taskOver(x));
    // Over first, so nothing its tasks' ends set off starts more of it.
    this.end(a, 'user');
    for (const x of open) if (store.data.mergeQueue?.some((e) => e.taskId === x.id && !e.left)) unqueueMerge(x.id);
    for (const x of open) if (isQueued(x)) this.cancel(x);
    await this.each(open.filter((x) => !isQueued(x) && x.status !== 'cancelled'), async (x) => {
      const w = x.workerId ? store.worker(x.workerId) : null;
      if (isPaused(x)) await workers.stopPaused(x.id, 'dispatcher');
      else if (w && workers.currentTask(w)?.id === x.id && x.status !== 'done') await workers.stop(w.id, 'dispatcher');
    });
    store.changed();
  }

  /** One that is over: its card leaves the sidebar. The loop itself stays, for what the next one is told. */
  hide(id: string) {
    const { loop: l } = this.get(id);
    if (l.state !== 'ended') return;
    l.hidden = true;
    store.changed();
  }

  /** New limits in place of the old ones. One that was ending on a limit goes on when the new ones let it. */
  setLimits(id: string, limits: LoopLimits): LoopAuto {
    const a = this.get(id);
    const l = a.loop;
    if (l.state === 'ended') throw new Error(`Loop ${id} is over (${whyText(l.why)}). Start a new one.`);
    if (!hasLimit(limits)) throw new Error('A loop needs at least one limit.');
    l.limits = limits;
    if (l.state === 'ending' && l.why !== 'user') { l.state = 'running'; l.why = null; }
    store.changed();
    return a;
  }

  /** What the round's turn says besides its tasks and cards. */
  report(id: string, x: { nothing?: boolean; rejected?: LoopNote[]; skipped?: LoopNote[] }) {
    const { loop: l } = this.get(id);
    const r = roundOf(l);
    if (x.nothing) l.nothing = true;
    for (const k of ['rejected', 'skipped'] as const) {
      const rows = cleanNotes(x[k]);
      if (rows.length) r[k] = [...(r[k] ?? []), ...rows];
    }
    store.changed();
  }

  /** A card of the loop's was posted: a pick it waits for without holding the round. */
  noteCard(id: string, card: Decision) {
    const l = this.get(id).loop;
    l.cards.push({ id: card.id, round: roundOf(l).n, title: card.title });
    store.changed();
  }

  /** The turn of its step ended. */
  turnEnded(id: string, how: 'ok' | 'stopped' | 'failed') {
    const a = automations.loops().find((x) => x.id === id);
    if (!a) return;
    const was = a.loop.state;
    turnEnded(a.loop, how);
    if (was === 'running' && a.loop.state === 'paused') void this.pauseTasks(a, 'user');
    store.changed();
  }

  /** The Dispatcher's own turns for a loop count toward its spend. */
  spent(id: string | null, usd: number | null | undefined) {
    const l = id ? automations.loops().find((x) => x.id === id)?.loop : null;
    if (!l || !usd) return;
    l.turnUsd = (l.turnUsd ?? 0) + usd;
    const r = roundOf(l);
    r.turnUsd = addOnDay(r.turnUsd, dayKey(new Date()), usd);
  }

  private cancel(x: Task) {
    // Its followers go with it, so the next of the loop's may be cancelled already.
    if (!isQueued(x)) return;
    try {
      workers.cancelTask(x.id, 'dispatcher').catch((e) => log.warn('loop: cancel', x.id, (e as Error).message));
    } catch (e) { log.warn('loop: cancel', x.id, (e as Error).message); }
  }

  private async each(tasks: Task[], fn: (x: Task) => Promise<unknown>) {
    await Promise.all(tasks.map(async (x) => {
      try { await fn(x); } catch (e) { log.warn('loop: task', x.id, (e as Error).message); }
    }));
  }
}

/** The limits for the user, in their language. The model reads limitsText. */
export function limitsLine(l: LoopLimits): string {
  return [
    l.rounds != null ? t('loop.limit.rounds', { n: l.rounds }) : '',
    l.until ? t('loop.limit.until', { t: whenText(Date.parse(l.until)) }) : '',
    l.usd != null ? `$${l.usd}` : '',
  ].filter(Boolean).join(' · ');
}

export const loops = new Loops();
