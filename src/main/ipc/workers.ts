import { handle, type IpcContext } from './handle';
import { log } from '../log';
import { checkLocalMerges } from '../localMerges';
import { cancelPublish, exportSource, publishExport, saveExport } from '../exportMd';
import { exportShots, publishTitle } from '../../shared/exportMd';
import { answerInWords } from './decisions';
import { store } from '../store';
import { workers } from '../agents/workers';
import { runs } from '../runs';
import { attachmentBlock, registerAttachments } from '../attachments';
import { checkPrsNow, queueMerge, unqueueMerge, runMergeQueue } from '../prmonitor';
import { t } from '../i18n';
import { canPick, pickMessage } from '../../shared/compare';
import { isLocalRepo } from '../../shared/localRepo';
import { answerTarget } from '../../shared/inbox';
import { addWords } from '../../shared/opinion';
import { cleanPreset } from '../../shared/preset';
import { skillsTaskLine } from '../../shared/skills';
import { listSkills, skillKnown, skillsWhere } from '../skills';
import { PAGE } from '../../shared/paging';
import { canRerun, parseQueueMove, parseRerunMode, rerunInput } from '../../shared/queue';
import { assignedEvent, createTask, linkRevert, revertTask } from '../agents/dispatcher/tasks';
import { unwaiveCi } from '../ciGate';
import { readNotes, summarizeDay } from '../today';

/**
 * Runs an ended task again as a new task (`again`: its Worker or any; `copy`: a new one), with `text` in place of its
 * request when given. Throws an error fit for the page. Also the Retry button on the phone (remote/wire.ts).
 */
export async function rerunTask(id: string, mode: unknown, text?: string | null, files?: string[], from = 'The user') {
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
  store.pushUpdate(`${from} ran ${x.id} again as ${task.id}${how === 'copy' ? ' on a new Worker' : ''}${body ? ', with an edited request' : ''}.`);
  return { id: task.id, worker: worker?.id ?? null, status: task.status };
}

/** A Worker's conversation, its tasks, checkpoints and archive, and the merge queue. */
export function registerWorkerIpc(ctx: IpcContext) {
  // The Today view (T-0444): a day's saved summaries, and a pass for the topics that changed (all of them with `force`).
  handle('today:notes', (day: string) => {
    // The view opened on a day: local-only merges since the last look show (and rewrite their summaries) once read.
    checkLocalMerges().catch((e) => log.warn('local merges', (e as Error).message));
    return readNotes(String(day));
  });
  handle('today:summarize', (day: string, force?: boolean) => summarizeDay(String(day), force === true));
  // A page of a Worker's conversation: the latest, or the one before line `before` (decision 85).
  handle('worker:log', (id: string, opts?: { before?: number; limit?: number }) => store.readLog(id, opts?.before, Math.min(opts?.limit ?? PAGE.log, 1000)));
  // A bookmarked line's place in the log, to load the page it is on (decision 322).
  handle('worker:findLine', (id: string, line?: { ts?: unknown; hash?: unknown }) =>
    (typeof id === 'string' && /^[\w-]+$/.test(id) && typeof line?.ts === 'string' && typeof line.hash === 'string' ? store.findLogLine(id, { ts: line.ts, hash: line.hash }) : -1));
  // `forward`: the user asked for the Dispatcher to hear this message and the turn's end too (T-0219).
  handle('worker:send', (id: string, text: string, files?: string[], answerId?: string | null, forward?: boolean, preset?: unknown) => {
    // Skill chips (T-0550): those some folder has now, as a line after the text, read where the Worker has no such skill.
    const skills = (preset as { skills?: unknown } | null)?.skills;
    const picked = Array.isArray(skills) && skills.length ? cleanPreset(preset, skillKnown(listSkills()))?.skills ?? [] : [];
    const line = picked.length ? `\n\n${skillsTaskLine(skillsWhere(picked, store.worker(String(id))?.repo ?? null), 'message')}` : '';
    const body = text + line + attachmentBlock(registerAttachments(files ?? []));
    // It answers a decision only when the composer said so above the text (decision 93, M7); a permission never.
    const open = answerTarget(store.data.decisions, id, answerId);
    if (!open) return workers.send(id, 'user', body, forward === true);
    // What was written on its card elsewhere, which this panel shows too, goes with it (T-0682).
    answerInWords(open.id, addWords(open.say, body));
    return 'answered';
  });
  handle('worker:stop', (id: string) => workers.stop(id, 'user'));
  handle('task:cancel', (id: string) => workers.cancelTask(id, 'user'));
  handle('task:pause', async (id: string) => { await workers.pauseTask(id, 'user'); });
  handle('task:resume', (id: string) => workers.resumeTask(id, 'user'));
  handle('queue:clear', () => workers.clearQueue('user'));
  // The user's go for held tasks (T-0400): one, or all of them. Says how many were released.
  // "Start now" on a row held near the usage limit (T-0579).
  handle('queue:startNow', (id: unknown) => (typeof id === 'string' && id ? workers.startNow(id) : false));
  handle('queue:start', (id: unknown) => (typeof id === 'string' && id ? workers.startHeld(id === '*' ? 'all' : [id], 'user').length : 0));
  handle('queue:move', (id: string, move: unknown) => {
    const m = parseQueueMove(move);
    return m ? workers.moveInQueue(String(id), m) : false;
  });
  // Running a finished task again (4B): to the back of the queue, on its Worker ("again") or a new one ("copy"). The
  // text the composer edited, and its files, replace the request; without them it is the same request.
  // Reverting a merged task (T-0493): a revert task of its own, linked both ways; the Dispatcher hears of it.
  handle('task:revert', async (id: string, reason?: unknown) => ({ id: (await revertTask(String(id ?? ''), typeof reason === 'string' ? reason.slice(0, 500) : '', 'user')).task.id }));
  handle('task:rerun', (id: string, mode: unknown, text?: string | null, files?: string[]) => rerunTask(id, mode, text, files));
  handle('worker:diff', (id: string) => workers.diff(id));
  // Exporting a Worker's work (item 12A): the window writes the Markdown from this, then copies, saves or publishes it.
  handle('worker:export', (id: string) => exportSource(id));
  handle('worker:exportSave', (name: string, md: string) => saveExport(ctx.win(), name, md));
  // The images to upload are the ones the Worker's reports named, looked up here rather than taken from the window.
  // The title is the Markdown's heading, where secrets are already hidden.
  handle('worker:publish', async (id: string, md: string, shots?: boolean) => {
    const src = shots ? await exportSource(id) : null;
    return publishExport(String(md), publishTitle(String(md)), src ? exportShots(src) : []);
  });
  handle('worker:publishCancel', () => cancelPublish());
  handle('worker:checkpoints', (id: string) => workers.checkpoints(id));
  handle('worker:restore', (id: string, ref: string) => workers.restore(id, ref));
  handle('mq:add', (taskIds: string[]) => queueMerge(Array.isArray(taskIds) ? taskIds.map(String) : []));
  handle('mq:remove', (taskId: string) => unqueueMerge(String(taskId)));
  // The user counts CI again: today's waiver, or one task's (T-0424).
  handle('mq:unwaive', (scope: string, taskId?: string) => { unwaiveCi(scope === 'task' ? 'task' : 'today', taskId ? String(taskId) : undefined); void runMergeQueue(); });
  handle('pr:refresh', () => checkPrsNow());
  handle('task:revoke', (taskId: string, key: string) => workers.revokeGrant(taskId, key));
  // The user picked one of two attempts: it is told to open its PR (in a local-only repository: to ask for the merge),
  // and the comparison is closed for both.
  handle('compare:pick', (taskId: string) => {
    const picked = store.task(taskId);
    if (!picked?.compare || picked.compare.picked || !canPick(picked) || !picked.workerId) return;
    const local = isLocalRepo(picked.repo ? store.repo(picked.repo) : null);
    for (const x of store.data.tasks) if (x.compare?.group === picked.compare.group) x.compare.picked = picked.id;
    store.event(t(local ? 'ev.comparePickedLocal' : 'ev.comparePicked', { id: picked.workerId, title: picked.title }), { k: 'picked', task: picked.id, worker: picked.workerId ?? undefined, title: picked.title });
    store.changed();
    return workers.send(picked.workerId, 'user', pickMessage(local));
  });
  // Refused while the Worker works; its dev server stops only once it may go.
  handle('worker:archive', (id: string) => { workers.checkArchive(id); runs.stop(id); return workers.archive(id); });
  handle('worker:unarchive', async (id: string) => { const w = store.worker(id); if (w) await workers.unarchive(w); });
}
