import { automations } from './automations';
import { refreshBehind } from './buildStatus';
import { t } from './i18n';
import { notifyInfo } from './notify';
import { tellRemote } from './remote/bridge';
import { flushNow, store } from './store';
import { workers } from './agents/workers';
import { appPr } from '../shared/buildStatus';
import { mergeEvent, mergeNews, type MergedBy, type SettledNews } from '../shared/taskMerged';
import { nowIso } from './util';
import type { Task } from '../shared/types';

/**
 * At the app's start, before anything looks for merges: from when a local merge found afterwards is news. Saved at once,
 * so a merge made before the next save does not fall behind a later start's time.
 */
export function startMergeNews() {
  if (store.data.mergeNewsFrom && !store.restoredFrom) return;
  store.data.mergeNewsFrom = nowIso();
  store.changed();
  flushNow();
}

/** Tell of settled work: the chat, the log of each Worker on it, the Dispatcher, the desktop and the phone. */
export function tellSettled(tasks: Task[], news: SettledNews) {
  const text = t(news.text.key, news.text.vars);
  store.event(text, news.ev);
  for (const id of new Set(tasks.map((x) => x.workerId))) if (id && store.worker(id)) store.log(id, 'event', text);
  store.pushUpdate(news.note);
  notifyInfo(t(news.notice), tasks[0].title, undefined, tasks[0].id);
  tellRemote(news.remote);
}

/**
 * What happens after a merge, for a GitHub PR and a local-only repository's branch alike (T-0641): the news, the "on
 * merge" automations, the tasks that waited for it, and the tasks changing the same UI. Call it right after the merge is
 * recorded on its tasks, in the same tick: the record is what keeps a merge from being told twice, and it goes to disk
 * together with the news, in one write. An app stopped before that write finds the merge again and tells then.
 *
 * `tasks`: the ones on the PR or branch, the first being the one it is told about. `settled`: the ones this merge
 * settled, when that is not the same list. `news: false`: told before, or made before the update that tells of local
 * merges; only the tasks waiting for it start.
 */
export function onTaskMerged(m: { tasks: Task[]; how: MergedBy; news: boolean; settled?: Task[] }) {
  const { tasks, how } = m;
  const settled = m.settled ?? tasks;
  const first = tasks[0];
  const repo = first.repo ? store.repo(first.repo) : null;
  if (m.news) {
    automations.onEvent(mergeEvent(first, how, repo));
    tellSettled(tasks, mergeNews(tasks, how, repo));
  }
  // Tasks waiting (after_task_id) on any of them start.
  for (const x of settled) if (how.by === 'pr') workers.onPrSettled(x, true); else workers.followUp(x);
  // Tasks changing the same UI rebase on it now (T-0427). Also for work recorded on a PR after its merge was told: the
  // tasks it overlaps with are others.
  if (m.news || how.by === 'pr') workers.uiMerged(settled);
  store.changed();
  if (m.news) flushNow();
  if (settled.some((x) => appPr(x.prUrl))) refreshBehind();
}
