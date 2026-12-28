// One card per request in the chat (T-0695): which lines go into which card, and which line each card is drawn under. The
// card goes down to the newest line worth reading (a task finished, failed or needs the user), once per burst; a start
// or a step leaves it where it is. All of it comes from the chat and the tasks, so a restart draws the same card in the
// same place. Which request a task is of: shared/requests.ts. What its rows say: ui/handouts.ts.

import { BURST_MS, isDirectResult, type ChatEv, type EvKind } from './chatEvents';
import { HANDED, mends } from './chatRecords';
import { byUser, handoutRuns, isHandout, madeFrom } from './handouts';
import { scopeLines, type ScopeTask } from './handScope';
import { taskRequests, type RequestLine } from './requests';
import { isMerged } from './taskStatus';
import type { DecisionSaid, Task } from './types';

export interface CardLine extends RequestLine { ts: string; ev?: ChatEv }
export type CardTask = ScopeTask & Pick<Task, 'id' | 'createdAt' | 'prUrl' | 'prState'> & Partial<Pick<Task, 'request' | 'mockupOf' | 'rerunOf' | 'parentId' | 'mergeCommit' | 'toMerge' | 'history'>>;

export interface RequestCard {
  key: string;
  /** What the request is called; null when nothing names it. */
  name: string | null;
  /** Its tasks, in the order they were made. */
  tasks: string[];
  /** The line it is drawn under, and the one it belongs under: another while it is kept where it is. */
  at: number;
  due: number;
  /** When the news it stands at came. */
  ts: string;
  /** The answers drawn in it instead of as lines of their own. */
  picks: DecisionSaid[];
  /** The last thing said of a task that its state alone does not tell. */
  notes: Map<string, ChatEv>;
  /** The tasks whose Worker was handed something to mend, and what. */
  mending: Map<string, EvKind>;
}

export interface RequestLayout {
  /** The cards, by request, in the order they are drawn. */
  cards: Map<string, RequestCard>;
  /** The lines drawn in a card, with its request; null for one that is of no card yet and is not drawn either. */
  into: Map<string, string | null>;
  /** The hand-outs a card went down from, by line: a mark stays there. */
  marks: Map<string, string>;
  /** Lines in a card that are news, or hand something out: they are read out. */
  news: Set<string>;
  /** A merge just stopped and may be handed to its Worker in a moment: look again soon. */
  soon: boolean;
}

/** What a card tells in its rows. The waiting tasks cancelled along with one (`followers`) may be of another request: a line. */
const IN: ReadonlySet<EvKind> = new Set<EvKind>([
  'started', 'startFailed', 'depClosed', 'depEnded', 'cancelled', 'dropped', 'queueCleared', 'kept', 'failed', 'planMissing', 'picked', 'overBudget', 'merged', 'closed', 'queueLeft',
]);

/** Worth reading: the card goes down to it. */
const NEWS: ReadonlySet<EvKind> = new Set<EvKind>(['merged', 'closed', 'failed', 'startFailed', 'depClosed', 'queueLeft', 'planMissing', 'overBudget']);

/** What a row says besides its state (shared/requestRow.ts noteHolds). */
const NOTES: ReadonlySet<EvKind> = new Set<EvKind>(['kept', 'startFailed', 'depClosed', 'planMissing', 'overBudget']);

/** How long a merge that stopped may take to be handed to its Worker before it counts as news. */
export const HANDOVER_MS = 15_000;

/** The id a card has in the thread, as a message has its own. */
export const cardId = (key: string) => `req:${key}`;

/** One reason for a card to stand at a line. */
interface Opener { key: string; at: number; ts: string; kind: 'made' | 'news' | 'line' }

/** What each task's Worker has in hand to mend: the last record of the task says it was handed over (shared/chatRecords.ts). */
function mendingOf(held: readonly CardLine[]): Map<string, EvKind> {
  const last = new Map<string, EvKind>();
  for (const c of held) {
    if (c.kind === 'result' && c.ref) last.delete(c.ref);
    else if (c.ev?.task && (HANDED.has(c.ev.k) || IN.has(c.ev.k) || c.ev.k === 'amended')) last.set(c.ev.task, c.ev.k);
  }
  for (const [id, k] of last) if (!HANDED.has(k)) last.delete(id);
  return last;
}

/** The index of the last line not after `ts`; -1 when all are. */
function lineAt(items: readonly CardLine[], ts: string): number {
  const t = Date.parse(ts);
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (Date.parse(items[mid].ts) <= t) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/**
 * The cards of the chat. `items`: the lines the chat draws; `held`: those with the records left out of it. `keep`: the
 * line a card stays under for now, by its request (someone is reading, typing or in the card).
 */
export function requestCards(items: CardLine[], held: readonly CardLine[], tasks: readonly CardTask[], now: number, keep: ReadonlyMap<string, string> = new Map()): RequestLayout {
  const requests = taskRequests(tasks, items);
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const keyOf = (id: string | null | undefined) => (id ? requests.get(id)?.key : undefined);
  const into = new Map<string, string | null>();
  const news = new Set<string>();
  const openers: Opener[] = [];
  const notes = new Map<string, ChatEv>();
  let soon = false;

  // A hand-out line that names no task ("Created W-04"), or one that is gone, goes with the others of its turn.
  const turnKey = new Map<string, string>();
  for (const run of handoutRuns(items).values()) {
    const key = run.map((c) => keyOf(c.ref)).find(Boolean);
    if (key) for (const c of run) turnKey.set(c.id, keyOf(c.ref) ?? key);
  }
  for (const [line, s] of scopeLines(items, tasks)) into.set(line, keyOf(s.task) ?? null);

  // How many words of the user, and how many lines still drawn, there are up to each line.
  const words: number[] = [];
  items.forEach((c, at) => {
    words.push((words[at - 1] ?? 0) + (byUser(c) ? 1 : 0));
    if (isHandout(c)) {
      const key = turnKey.get(c.id);
      if (!key) return;
      into.set(c.id, key);
      if (c.ref) { news.add(c.id); openers.push({ key, at, ts: c.ts, kind: 'made' }); }
      return;
    }
    if (c.kind === 'result') {
      const x = c.ref ? byId.get(c.ref) : undefined;
      const key = keyOf(c.ref);
      // With something to merge it is finished once that is merged.
      if (x && key && !isDirectResult(c) && !x.prUrl && !x.toMerge && !isMerged(x)) openers.push({ key, at, ts: c.ts, kind: 'news' });
      return;
    }
    const e = c.ev;
    const key = keyOf(e?.task);
    if (!e?.task || !key || !IN.has(e.k) || (c.kind !== 'event' && c.kind !== 'error')) return;
    into.set(c.id, key);
    if (NOTES.has(e.k)) notes.set(e.task, e);
    const early = e.k === 'queueLeft' && mends(e) && now - Date.parse(c.ts) < HANDOVER_MS;
    if (early) soon = true;
    const isNews = NEWS.has(e.k) && !early;
    if (isNews) news.add(c.id);
    openers.push({ key, at, ts: c.ts, kind: isNews ? 'news' : 'line' });
  });

  // It waits for the user: its decision has no line of its own, so the time it began to wait says where.
  const start = items.length ? Date.parse(items[0].ts) : Infinity;
  for (const x of tasks) {
    const key = keyOf(x.id);
    for (const h of (key && x.history) || []) {
      if (h.status === 'waiting' && !h.on && Date.parse(h.at) >= start) openers.push({ key: key!, at: lineAt(items, h.at), ts: h.at, kind: 'news' });
    }
  }
  openers.sort((a, b) => a.at - b.at || Date.parse(a.ts) - Date.parse(b.ts));

  const members = new Map<string, CardTask[]>();
  for (const x of tasks) { const key = keyOf(x.id); if (key) members.set(key, [...(members.get(key) ?? []), x]); }

  const stands = new Map<string, Opener>();
  const hands = new Map<string, number[]>();
  for (const o of openers) {
    const was = stands.get(o.key);
    // A word of the user between: what comes after it is said below it.
    const later = !!was && words[o.at] > words[was.at];
    const burst = was?.kind === 'news' && Date.parse(o.ts) - Date.parse(was.ts) <= BURST_MS;
    if (!was || (o.kind !== 'line' && later) || (o.kind === 'news' && !burst)) stands.set(o.key, o);
    if (o.kind !== 'made') continue;
    const of = hands.get(o.key) ?? [];
    if (!of.length || words[o.at] > words[of[of.length - 1]]) hands.set(o.key, [...of, o.at]);
  }

  // The user's answer that led to tasks of one card, and nothing more said with it, is in that card. One the app gave
  // for them (away, a deadline) keeps its line, which says so.
  const picks = new Map<string, DecisionSaid[]>();
  const made = madeFrom(items);
  for (const c of items) {
    const of = made.get(c.id);
    if (c.kind !== 'decision' || !c.said || c.said.by || c.said.worker || c.said.note || !of?.length) continue;
    const key = keyOf(of[0]);
    if (!key || !stands.has(key) || of.some((id) => keyOf(id) !== key)) continue;
    into.set(c.id, key);
    picks.set(key, [...(picks.get(key) ?? []), c.said]);
  }

  const mending = mendingOf(held);
  const index = new Map(items.map((c, i) => [c.id, i]));
  const seen: number[] = [];
  items.forEach((c, i) => seen.push((seen[i - 1] ?? 0) + (into.has(c.id) ? 0 : 1)));
  const cards = new Map<string, RequestCard>();
  const marks = new Map<string, string>();
  for (const [key, o] of [...stands].sort(([a, x], [b, y]) => x.at - y.at || (hands.get(a)?.[0] ?? x.at) - (hands.get(b)?.[0] ?? y.at))) {
    const own = (members.get(key) ?? []).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const at = index.get(keep.get(key) ?? '') ?? o.at;
    const name = own.map((x) => requests.get(x.id)?.name).find(Boolean) ?? null;
    cards.set(key, { key, name, tasks: own.map((x) => x.id), at, due: o.at, ts: at === o.at ? o.ts : items[at].ts, picks: picks.get(key) ?? [], notes, mending });
    // No mark right above the card itself.
    for (const h of hands.get(key) ?? []) if (h < at && seen[at] > seen[h]) marks.set(items[h].id, key);
  }
  return { cards, into, marks, news, soon };
}

const REFUSED = /^(안\s?(함|해|하)|하지\s?않|아니|제외|빼|no\b|skip\b|don['’]?t\b|do not\b|not\b|none\b)/i;

/** What the user said no to in the answers a card came from: the questions, in words. */
export function declined(picks: readonly DecisionSaid[]): string[] {
  return picks.filter((s) => s.a.length > 1).flatMap((s) => s.a.filter((x) => x.q && REFUSED.test(x.pick.trim())).map((x) => x.q));
}
