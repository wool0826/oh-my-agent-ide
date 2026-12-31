// Running an ended task again: the window's button, a loop, the phone's Retry and the Dispatcher's rerun_task.
import { store } from './store';
import { t } from './i18n';
import { attachmentBlock, registerAttachments } from './attachments';
import { assignedEvent, createTask, linkRevert } from './agents/dispatcher/tasks';
import { canRerun, parseRerunMode, rerunInput } from '../shared/queue';

/**
 * Runs an ended task again as a new task (`again`: its Worker or any; `copy`: a new one), with `text` in place of its
 * request when given. Throws an error fit for the page. Also the Retry button on the phone (remote/wire.ts). `from` null:
 * the Dispatcher did it itself and needs no news of it.
 */
export async function rerunTask(id: string, mode: unknown, text?: string | null, files?: string[], from: string | null = 'The user') {
  const x = store.task(String(id));
  const how = parseRerunMode(mode);
  if (!x) throw new Error(t('err.noTask', { id: String(id) }));
  if (!how || !canRerun(x)) throw new Error(t('err.rerun', { id: x.id }));
  if (x.kind === 'code' && x.repo && !store.repo(x.repo)) throw new Error(t('err.noRepo', { name: x.repo }));
  const body = typeof text === 'string' && text.trim() ? text + attachmentBlock(registerAttachments(files ?? [])) : null;
  const model = x.model ?? (x.workerId ? store.worker(x.workerId)?.model : null) ?? null;
  // A rerun of a revert (T-0493) is the revert now: before its Worker gets the task message, which reads the link.
  const orig = x.revertOf ? store.task(x.revertOf) : null;
  const { task, worker } = await createTask(rerunInput(x, how, model, body), (y) => { if (orig) linkRevert(y, orig); });
  store.handout(assignedEvent(task, worker, false), task.id);
  if (from) store.pushUpdate(`${from} ran ${x.id} again as ${task.id}${how === 'copy' ? ' on a new Worker' : ''}${body ? ', with an edited request' : ''}.`);
  return { id: task.id, worker: worker?.id ?? null, status: task.status };
}
