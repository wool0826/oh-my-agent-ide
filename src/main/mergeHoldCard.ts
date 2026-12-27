// The merge queue's cards about a merge held for the user's word (rules in shared/mergeHold.ts). Only their own answer
// settles one (`userOnly`: it waits while they are away), and the merge stays out of the queue meanwhile. What an
// answer does is main/prmonitor.ts answerHoldCard. The card of a full run that did not finish is posted from here too
// (main/fullRun.ts).
import { createDecision } from './decisions';
import { t } from './i18n';
import { store } from './store';
import { dispatcherReason } from '../shared/askWhy';
import { dispatcherBrief } from '../shared/brief';
import { prNumber } from '../shared/chatEvents';
import { holdAsked } from '../shared/mergeHold';
import { canSkip } from '../shared/mergeRetry';
import type { Decision, MergeHold, MergeQueueEntry, Task, UnfinishedCheck } from '../shared/types';

/** A card only the user answers, about checks that say nothing of the work: `about` says what its answer is for. */
export function postHeld(about: Pick<Decision, 'mergeHold'> | Pick<Decision, 'fullRun'>, a: { title: string; where: string; why: string; options: string[]; what: string; risk: string }) {
  createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title: a.title,
    detail: [a.where, a.why].join('\n'), code: null, questionKey: null, msgs: [], userOnly: true,
    ...about,
    options: a.options.map((label) => ({ label })),
    reason: dispatcherReason(t, a.why),
    brief: dispatcherBrief({ what: a.what, why: a.why, risk: a.risk, outcome: '' }),
  });
}

/** A PR left because its screens could not be compared (T-0569), or its e2e files not run (T-0570): merge it anyway? */
export function askHold(task: Task, detail: string, kind?: 'e2e') {
  const hold: MergeHold = { taskId: task.id, prUrl: task.prUrl ?? '', ...(kind ? { kind } : {}) };
  if (!task.prUrl || holdAsked(store.data.decisions, hold)) return;
  const num = prNumber(task.prUrl) ?? '?';
  const e2e = kind === 'e2e';
  postHeld({ mergeHold: hold }, {
    title: t(e2e ? 'mq.holdE2e.q' : 'mq.hold.q', { num, title: task.title }),
    where: task.prUrl,
    why: t(e2e ? 'mq.holdE2e.why' : 'mq.hold.why', { detail: detail || t(e2e ? 'mq.left.e2eError' : 'mq.left.visualError') }),
    options: [t('mq.hold.merge'), t('mq.hold.keep')],
    what: t(e2e ? 'mq.holdE2e.what' : 'mq.hold.what', { num }),
    risk: t(e2e ? 'mq.holdE2e.risk' : 'mq.hold.risk'),
  });
}

/** What stopped, in the user's words. */
export function stuckWhy(u: UnfinishedCheck): string {
  const said = u.by === 'limit' ? t('mq.stuck.limit', { cmd: u.cmd ?? '', n: u.minutes ?? 0 }) : u.by === 'ended' ? t('mq.stuck.ended', { cmd: u.cmd ?? '' }) : t(u.by === 'ci' ? 'mq.stuck.ci' : 'mq.stuck.restart');
  return u.file ? `${said}\n${t('mq.stuck.file', { file: u.file })}` : said;
}

/** A merge left because its checks did not finish, twice (T-0674): try again, or hand it to its Worker? */
export function askStuck(task: Task, entry: MergeQueueEntry, stopped: UnfinishedCheck, base: string) {
  const local = !!entry.branch;
  const hold: MergeHold = { taskId: task.id, prUrl: entry.prUrl, kind: 'unfinished', ...(local ? { branch: entry.branch, repo: entry.repo } : {}), base, stopped };
  if (holdAsked(store.data.decisions, hold)) return;
  const name = `${local ? '' : `#${prNumber(entry.prUrl) ?? '?'} `}"${task.title}"`;
  postHeld({ mergeHold: hold }, {
    title: t('mq.stuck.q', { name }),
    where: entry.branch ?? entry.prUrl,
    why: stuckWhy(stopped),
    // In the order of holdActs (shared/mergeHold.ts).
    options: [t('mq.stuck.again'), t('mq.stuck.worker'), ...(canSkip(stopped, local) ? [t('mq.hold.merge')] : [])],
    what: t('mq.stuck.what', { name }),
    risk: t('mq.stuck.risk'),
  });
}
