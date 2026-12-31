// The user's pick of two attempts (shared/compare.ts), from the window or passed on by the Dispatcher's pick_attempt.
import { workers } from './agents/workers';
import { t } from './i18n';
import { store } from './store';
import { canPick, pickMessage } from '../shared/compare';
import { isLocalRepo } from '../shared/localRepo';

/**
 * The picked attempt is told to open its PR (in a local-only repository: to ask for the merge), and the comparison is
 * closed for both. False when the task is no attempt that can be picked now.
 */
export async function pickAttempt(taskId: string): Promise<boolean> {
  const picked = store.task(taskId);
  if (!picked?.compare || picked.compare.picked || !canPick(picked) || !picked.workerId) return false;
  const local = isLocalRepo(picked.repo ? store.repo(picked.repo) : null);
  for (const x of store.data.tasks) if (x.compare?.group === picked.compare.group) x.compare.picked = picked.id;
  store.event(t(local ? 'ev.comparePickedLocal' : 'ev.comparePicked', { id: picked.workerId, title: picked.title }), { k: 'picked', task: picked.id, worker: picked.workerId, title: picked.title });
  store.changed();
  await workers.send(picked.workerId, 'user', pickMessage(local));
  return true;
}
