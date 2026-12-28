// Which request a task belongs to (T-0695): the user's message with its later parts, one firing of an automation or a bot,
// or one round of a loop. The chat draws one card per request (shared/requestCards.ts). Main keeps it on the task and on
// the decision card; a task saved before that gets one from the chat around its hand-out.

import type { AutoRun } from './autoRuns';
import { withoutFakeScript } from './fakeScript';
import { byUser, isHandout, madeFrom, type HandoutItem } from './handouts';
import { words } from './requestScope';
import type { Decision, DecisionSaid, Task, TaskRequest } from './types';
import { decisionName } from './workerState';

export const NAME_MAX = 80;

/** The words a request is named by: the first line. */
export function requestName(text: string): string {
  const line = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  return line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
}

const named = (key: string, name: string): TaskRequest => (name ? { key, name } : { key });

const RUN = 'run:';
const TASK = 'task:';

/** A message of the user's by its own words, without the quote, chips and files sent with it. */
const messageName = (text: string) => requestName(withoutFakeScript(words(text)));

/** A message of the user's is a request of its own. */
export const messageRequest = (item: { id: string; text: string }): TaskRequest => named(item.id, messageName(item.text));

/** One firing of an automation or a bot. */
export const runRequest = (r: Pick<AutoRun, 'run' | 'title'>): TaskRequest => named(RUN + r.run, requestName(r.title));

/** What a task made from this one, or a reply to its report, belongs to. */
export const sameAs = (x: Pick<Task, 'id' | 'request'>): TaskRequest => x.request ?? { key: TASK + x.id };

/** What the answer to a decision card belongs to: the request the card was asked in, named by the card. */
export const cardRequest = (d: Pick<Decision, 'id' | 'source' | 'title' | 'code' | 'request'>): TaskRequest => named(d.request?.key ?? `card:${d.id}`, requestName(decisionName(d)));

/** What a message the user sends belongs to: the report or the message of theirs it replies to, else itself. */
export function replyRequest(item: { id: string; text: string }, to: string | null, task: (id: string) => Task | null | undefined, chat: readonly { id: string; kind: string; text: string; by?: unknown }[]): TaskRequest {
  if (!to) return messageRequest(item);
  const x = task(to);
  if (x) return sameAs(x);
  const root = chat.find((c) => c.id === to);
  return messageRequest(root?.kind === 'user' && !root.by ? root : item);
}

/** The one request all of these are of; null when they are of several, or none. */
export function oneRequest(all: readonly TaskRequest[]): TaskRequest | null {
  return all.length > 0 && all.every((r) => r.key === all[0].key) ? all[0] : null;
}

/**
 * A new task's request. A loop's round first, then the automation or bot whose turn makes it; then the task it goes on
 * from (a mock-up, a rerun), then the turn's request, then the task it waits for. One that fits none is on its own.
 */
export function requestFor(a: { id: string; loop?: Task['loop']; loopTitle?: string; turn?: TaskRequest | null; from?: readonly (Task | null | undefined)[]; after?: Task | null }): TaskRequest {
  if (a.loop) return named(`loop:${a.loop.id}:${a.loop.round}`, requestName(a.loopTitle ?? ''));
  if (a.turn?.key.startsWith(RUN)) return a.turn;
  const from = a.from?.find(Boolean);
  if (from) return sameAs(from);
  return a.turn ?? (a.after ? sameAs(a.after) : { key: TASK + a.id });
}

export type RequestLine = HandoutItem & { text: string; by?: unknown; said?: DecisionSaid };
type RequestTask = Pick<Task, 'id'> & Partial<Pick<Task, 'request' | 'mockupOf' | 'rerunOf' | 'parentId'>>;

/**
 * The requests of tasks saved before they were kept: the user's last message before the hand-out, over the answers
 * between. With no word of the user's loaded above it, the tasks handed out together, by their first line.
 */
function fromChat(items: readonly RequestLine[]): Map<string, TaskRequest> {
  const out = new Map<string, TaskRequest>();
  const answer = new Map([...madeFrom(items)].flatMap(([line, ids]) => ids.map((id): [string, string] => [id, line])));
  const q = new Map(items.flatMap((c) => (c.said ? [[c.id, c.said.q] as const] : [])));
  let cur: RequestLine | null = null;
  let run: string | null = null;
  for (const c of items) {
    if (byUser(c)) { if (c.kind === 'user' || !cur) cur = c; } else if (isHandout(c)) {
      run ??= c.id;
      if (!c.ref || out.has(c.ref)) continue;
      const asked = q.get(answer.get(c.ref) ?? '');
      out.set(c.ref, cur ? named(cur.by ? RUN + cur.id : cur.id, asked ? requestName(asked) : messageName(cur.said?.q ?? cur.text)) : { key: run });
    }
  }
  return out;
}

/**
 * Each task's request, with its key followed to the one it stands for. `items`: the chat the window holds. A task saved
 * before requests were kept, whose hand-out is not among them, is left out: nothing says what it belongs to.
 */
export function taskRequests<T extends RequestTask>(tasks: readonly T[], items: readonly RequestLine[]): Map<string, TaskRequest> {
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const old = tasks.some((x) => !x.request) ? fromChat(items) : new Map<string, TaskRequest>();
  const out = new Map<string, TaskRequest>();
  const of = (x: RequestTask, seen: ReadonlySet<string>): TaskRequest | null => {
    const known = out.get(x.id);
    if (known) return known;
    if (seen.has(x.id)) return null;
    const at = new Set(seen).add(x.id);
    const link = [x.mockupOf, x.rerunOf, x.parentId].map((id) => (id ? byId.get(id) : undefined)).find(Boolean);
    let r = x.request ?? (link ? of(link, at) : null) ?? old.get(x.id) ?? null;
    const to = r?.key.startsWith(TASK) ? byId.get(r.key.slice(TASK.length)) : undefined;
    const root = to && to.id !== x.id ? of(to, at) : null;
    if (r && root) r = named(root.key, r.name ?? root.name ?? '');
    if (r) out.set(x.id, r);
    return r;
  };
  for (const x of tasks) of(x, new Set());
  return out;
}
