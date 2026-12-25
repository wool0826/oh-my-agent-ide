// What is said and set off once a task's work was merged (T-0641): the same for a GitHub PR and for a local-only
// repository's branch, whoever merged it (the merge queue, or the user by hand). Whether a merge is news, and the words;
// main/taskMerged.ts carries it out.

import type { AutoEvent } from './automations';
import { evAbout, prNumber, type ChatEv } from './chatEvents';
import type { Key } from './i18n';
import type { RemoteNews } from './remoteNotice';
import type { Repo, Task } from './types';

/** How the work was merged: its PR, or its local-only branch as a commit, by the merge queue or by hand. */
export type MergedBy = { by: 'pr' } | { by: 'queue' | 'hand'; commit: string };

type Said = Pick<Task, 'id' | 'title' | 'workerId' | 'prUrl' | 'branch'>;
type Where = Pick<Repo, 'name' | 'defaultBranch'>;

/** One piece of news about settled work, for everyone who hears it. */
export interface SettledNews {
  /** The line in the chat and in the Workers' logs. */
  text: { key: Key; vars: Record<string, string> };
  ev: ChatEv;
  /** What the Dispatcher hears. */
  note: string;
  /** The title of the notice on the desktop; its body is the task's title. */
  notice: Key;
  /** The notice on the phone. */
  remote: RemoteNews;
}

const alsoBy = (tasks: readonly Said[]) => (tasks.length > 1 ? ` (also recorded by ${tasks.slice(1).map((x) => x.id).join(', ')})` : '');
const aboutPr = (x: Said, merged: boolean): RemoteNews => ({ type: 'pr', task: x.id, title: x.title, merged, prUrl: x.prUrl ?? null });

/** The news of a merge. `tasks`: the ones on the merged PR or branch; the first is the one it is told about. */
export function mergeNews(tasks: readonly Said[], how: MergedBy, repo: Where | null): SettledNews {
  const x = tasks[0];
  const base = { ev: { k: 'merged' as const, ...evAbout(x), pr: prNumber(x.prUrl) }, remote: aboutPr(x, true) };
  if (how.by === 'pr') {
    return { ...base, text: { key: 'ev.prMerged', vars: { title: x.title } }, note: `${x.id} "${x.title}" PR merged${alsoBy(tasks)}; branch cleaned up`, notice: 'noti.merged' };
  }
  const into = repo?.defaultBranch ?? '';
  const [did, who] = how.by === 'queue' ? ['squash-merged', 'by the merge queue'] : ['merged', 'by hand'];
  return {
    ...base,
    text: { key: 'ev.localMerged', vars: { title: x.title, base: into } },
    note: `${x.id} "${x.title}"${alsoBy(tasks)} was ${did} into ${into} of ${repo?.name ?? ''} ${who} (${how.commit.slice(0, 8)}).`,
    notice: 'noti.localMerged',
  };
}

/** The news of a PR closed without a merge. */
export function closedNews(tasks: readonly Said[]): SettledNews {
  const x = tasks[0];
  return {
    text: { key: 'ev.prClosed', vars: { title: x.title } },
    ev: { k: 'closed', ...evAbout(x), pr: prNumber(x.prUrl) },
    note: `${x.id} "${x.title}" PR closed without merging${alsoBy(tasks)}; branch cleaned up`,
    notice: 'noti.closed',
    remote: aboutPr(x, false),
  };
}

/** The event "on merge" automations wait for. The repository's name is the task's: it may be registered no more. */
export function mergeEvent(x: Said & Pick<Task, 'repo'>, how: MergedBy, repo: Where | null): AutoEvent {
  const at = { kind: 'merged' as const, repo: x.repo ?? '', branch: repo?.defaultBranch, title: x.title };
  return how.by === 'pr' ? { ...at, id: x.prUrl ?? '', url: x.prUrl ?? undefined } : { ...at, id: how.commit, head: x.branch ?? x.id };
}

/**
 * Whether a local merge found afterwards (one by hand, or the queue's own after a restart) is news: made since this app
 * tells of local merges at all (`from`, Data.mergeNewsFrom), so the ones made before that update stay quiet. git keeps
 * whole seconds, so the second it began in counts. A time that is not known is not news.
 */
export function madeSince(at: string | null | undefined, from: string | null | undefined): boolean {
  const start = Math.floor(Date.parse(from ?? '') / 1000);
  return Math.floor(Date.parse(at ?? '') / 1000) >= start;
}

/** Another task has this commit as its merge already (two tasks on one branch): that merge was told then. */
export function commitTold(tasks: readonly Pick<Task, 'id' | 'repo' | 'mergeCommit'>[], group: readonly Pick<Task, 'id' | 'repo'>[], commit: string): boolean {
  return tasks.some((x) => x.mergeCommit === commit && x.repo === group[0]?.repo && !group.some((g) => g.id === x.id));
}
