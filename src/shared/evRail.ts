// Event lines on the Dispatcher chat's rail (T-0266, option C of item 4 in the T-0261 mock-up): every event is a line of
// its own, with what it did. The first line names the kind, the PR, the task and its title; the second, dimmed and
// dot-separated, the details: where a task started, which check failed and the attempt, how many review comments,
// what a merge changed. A start a merge set off hangs under the merge as its "then" line.
import type { ChatEv } from './chatEvents';

/** What these rules read of the task an event is about. */
export interface RailTask {
  id: string;
  title: string;
  repo: string | null;
  branch: string | null;
  workerId: string | null;
  status: string;
  afterTaskId?: string | null;
}

/** A piece of the second line: words to look up (`rail.*` keys), a value shown as it is, or a diff's counts. */
export type RailBit = { key: string; vars?: Record<string, string | number> } | { text: string } | { add: number; del: number };

/** The second line of an event on the rail, in order; empty parts are left out. */
export function railDetails(e: ChatEv, x: RailTask | null): RailBit[] {
  const who = e.worker ?? x?.workerId ?? '';
  const text = (v: string | null | undefined): RailBit[] => (v ? [{ text: v }] : []);
  switch (e.k) {
    case 'started': return [...text(who), ...text(x?.repo), ...text(x?.branch), ...(e.dep ? [{ key: 'rail.after', vars: { id: e.dep } }] : [])];
    case 'ci': return [...text(e.note), ...(e.max ? [{ key: 'rail.attempt', vars: { n: e.n ?? 0, max: e.max } }] : [])];
    case 'review': return [...(e.n ? [{ key: 'rail.comments', vars: { n: e.n } }] : []), ...(x?.status === 'running' && who ? [{ key: 'rail.fixing', vars: { id: who } }] : [])];
    case 'merged': return [...(e.add !== undefined && e.del !== undefined ? [{ add: e.add, del: e.del }] : []), ...(e.files ? [{ key: 'rail.files', vars: { n: e.files } }] : []), ...text(e.task), ...text(who)];
    default: return [...(e.k === 'closed' ? text(e.task) : []), ...text(who)];
  }
}

/** Whether the first line shows the task's id: a merge or a close names the PR there and moves the id down. */
export const railShowsId = (e: ChatEv) => !!e.task && e.k !== 'merged' && e.k !== 'closed';
