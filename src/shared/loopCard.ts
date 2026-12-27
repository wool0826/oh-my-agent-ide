// A loop's card in the left sidebar, its button on the rail and its name on decision cards (T-0687): what each shows
// for the loop's state. The loop itself is in shared/loops.ts.

import { formatUsd } from './spend';
import type { Key } from './i18n';
import type { Decision, LoopView, Task } from './types';

/** A problem asks for the user; a pause the user (or the Dispatcher for them) made does not. */
export type LoopTone = 'run' | 'idle' | 'err' | 'done';

export function loopTone(l: Pick<LoopView, 'state' | 'why'>): LoopTone {
  if (l.state === 'ended') return 'done';
  if (l.state !== 'paused') return 'run';
  return l.why === 'failed' || l.why === 'error' ? 'err' : 'idle';
}

const live = (l: Pick<LoopView, 'state'>) => l.state !== 'ended';

/** The loops that have a card: the ones not over first, then those over and not put away, each in the order they started. */
export function shownLoops(loops: readonly LoopView[]): LoopView[] {
  const shown = loops.filter((l) => live(l) || !l.hidden);
  return [...shown.filter(live), ...shown.filter((l) => !live(l))];
}

/** The round out of the rounds it may have; nothing without such a limit, as the card names the round anyway. */
export const loopCount = (l: Pick<LoopView, 'round' | 'limits'>) => (l.limits.rounds != null ? `${l.round}/${l.limits.rounds}` : '');

/** Beside the round under way: its step in the user's words, or what became of the loop. */
export function loopPhase(l: Pick<LoopView, 'state' | 'why' | 'stopAfter' | 'steps' | 'step'>): { key: Key } | { text: string } {
  if (l.state === 'paused') return { key: loopTone(l) === 'err' ? 'loop.st.problem' : 'task.paused' };
  if (l.state === 'ending') return { key: 'loop.st.ending' };
  if (l.stopAfter) return { key: 'loop.stop.after' };
  return { text: l.steps[l.step] ?? '' };
}

/** Why it is over, when that was not simply its last round or the user. */
export const endedWhy = (l: Pick<LoopView, 'state' | 'why'>): Key | null => (l.state === 'ended' && l.why && l.why !== 'rounds' && l.why !== 'user' ? `loop.why.${l.why}` : null);

export type LoopAct = 'pause' | 'resume' | 'stop' | 'again' | 'hide';

/** The card's buttons. With its question open, going on is answered there; resume also takes back "stop after this round". */
export function loopActs(l: Pick<LoopView, 'state' | 'stopAfter' | 'ask'>): LoopAct[] {
  if (l.state === 'ended') return ['again', 'hide'];
  if (l.state === 'ending' || l.ask) return ['stop'];
  return [l.state === 'paused' || l.stopAfter ? 'resume' : 'pause', 'stop'];
}

/** What Stop offers: "after this round" only while a round goes on and it was not said yet. */
export const stopChoices = (l: Pick<LoopView, 'state' | 'stopAfter'>): ('after' | 'now')[] => (l.state === 'running' && !l.stopAfter ? ['after', 'now'] : ['now']);

/** The cards that wait for the user, the oldest first: its proposals, then its question. */
export const loopPicks = (l: Pick<LoopView, 'waiting' | 'ask'>): string[] => [...l.waiting.map((c) => c.id), ...(l.ask ? [l.ask] : [])];

/** Dollars in the card's foot: whole from ten up, and no empty cents below. */
export const loopMoney = (n: number) => (n >= 10 ? `$${Math.round(n).toLocaleString('en-US')}` : formatUsd(n).replace(/\.00$/, ''));

/** How much of the spend limit is used, in percent; null without that limit. */
export const loopBar = (l: Pick<LoopView, 'usd' | 'limits'>): number | null => (l.limits.usd ? Math.min(100, Math.max(0, Math.round((l.usd / l.limits.usd) * 100))) : null);

/** A round's tasks as the card lists them: one run again gives way to its second run, unless its PR still waits for a merge. */
export function roundTasks<T extends Pick<Task, 'id' | 'rerunOf' | 'status'>>(ids: readonly string[], task: (id: string) => T | null): T[] {
  const all = ids.map(task).filter((x): x is T => !!x);
  const again = new Set(all.map((x) => x.rerunOf).filter(Boolean));
  return all.filter((x) => x.status === 'pr_open' || !again.has(x.id));
}

/** The tasks a card draws itself, so Running, PRs in review and Errors leave them out: those of the rounds under way. */
export function cardTasks(loops: readonly LoopView[]): Set<string> {
  return new Set(loops.filter(live).flatMap((l) => l.rounds[l.rounds.length - 1]?.tasks ?? []));
}

/**
 * The rail's one button for every loop: in the colour of the one that needs the user most, with the round of the one
 * loop under way or the number of loops when there are more. One that is over counts only when no other is left.
 */
export function loopsRail(loops: readonly LoopView[]): { tone: LoopTone; n: number } {
  const shown = shownLoops(loops);
  const on = shown.filter(live);
  const tone = (['err', 'run', 'idle', 'done'] as const).find((k) => shown.some((l) => loopTone(l) === k)) ?? 'idle';
  return { tone, n: on.length === 1 ? on[0]!.round : on.length };
}

/** The loop a decision card came from, with its round: a card one of its turns posted, its question, or one of its tasks'. */
export function loopOfDecision(d: Pick<Decision, 'id'>, loops: readonly LoopView[], x: Pick<Task, 'loop'> | null | undefined): { title: string; round: number } | null {
  for (const l of loops) {
    const card = l.waiting.find((c) => c.id === d.id);
    if (card) return { title: l.title, round: card.round };
    if (l.ask === d.id) return { title: l.title, round: l.round };
  }
  const own = x?.loop && loops.find((l) => l.id === x.loop!.id);
  return own ? { title: own.title, round: x!.loop!.round } : null;
}
