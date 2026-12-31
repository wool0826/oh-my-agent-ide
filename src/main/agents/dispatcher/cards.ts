// The Dispatcher's decision cards and notes to the user: post, withdraw, edit, close, notify_user, run_script,
// update_app, and the link between a turn's messages and its cards (split from dispatcher.ts, T-0588).

import { z } from 'zod';
import { store } from '../../store';
import { answerInChat, createDecision, editDecision, withdraw } from '../../decisions';
import { notifyPhone } from '../../remote/bridge';
import type { Skipped } from '../../../shared/tgAttach';
import { DEADLINE_MAX_MIN, DEADLINE_MIN_MIN, RECOMMENDED, deadlineClock, deadlineFrom, deadlineOption, defaultAnswer, type DeadlineAsk } from '../../../shared/decisionDeadline';
import { cardRefusal, closeRefusal, editedCard, findScript, keepNotes, noteKey, noteMessage, noteText, notifyVerdict, type CardEdit } from '../../../shared/boardAsks';
import { askCode, askDetail, askWords, sameAsk, type ChangeAsk } from '../../../shared/changeCard';
import { ideCardOf } from '../../ideSkills';
import { t } from '../../i18n';
import { oneLine } from '../../util';
import { type Decision } from '../../../shared/types';
import { refreshSelfUpdate, selfUpdate } from '../../update';
import { updateAppAsk } from '../../../shared/updateApp';
import { applyBlockers } from '../../../shared/update';
import { dispatcherReason } from '../../../shared/askWhy';
import { dispatcherBrief } from '../../../shared/brief';
import { rankOptions } from '../../../shared/recommend';
import { decisionRefs, toRef } from '../../../shared/decisionRefs';
import { makeParts, type PartAsk } from '../../../shared/decisionParts';
import { mockupTaskOf } from '../../../shared/mockupPick';
import { cardRequest, sameAs } from '../../../shared/requests';
import type { Dispatcher } from '../dispatcher';

/** request_decision's and update_decision's deadline (T-0513, shared/decisionDeadline.ts). */
export const deadlineFields = {
  deadline_minutes: z.number().optional().describe(`Settle the card by itself after this many minutes (${DEADLINE_MIN_MIN} to ${DEADLINE_MAX_MIN}) when the user has not answered: it takes default_option and you get a "[Decision answer]" marked "auto: deadline". Only with needs_user false; never for what only the user may decide.`),
  deadline_at: z.string().optional().describe('The same as an ISO 8601 date and time instead of minutes (one of the two).'),
  default_option: z.string().optional().describe(`What it settles with at the deadline: "${RECOMMENDED}" (the default) or an option exactly as written. A card with several questions settles with its recommendations only.`),
};

/** A card that cannot be posted as asked; the tool says why. */
export class CardError extends Error {}

/** What request_decision and update_decision say of the card's deadline. */
export function deadlineSaid(d: Decision): string {
  if (!d.deadline || d.deadline.hit || d.status !== 'pending') return '';
  const opt = deadlineOption(d);
  return ` With no answer by ${deadlineClock(d.deadline.at, Date.now())} (${d.deadline.at}) it settles with ${opt ? `"${opt}"` : 'its recommendations'}.`;
}

/** request_decision: the card goes to the inbox, tied to this turn's messages (shared/chatAnswer.ts). */
export function postDecision(disp: Dispatcher, a: { question: string; options?: string[]; recommended?: string; questions?: PartAsk[]; context?: string; what?: string; why?: string; risk?: string; outcome?: string; needs_user?: boolean; refs?: { link: string; name?: string; option?: string; question?: string }[]; mockup_task_id?: string; ide_command?: string } & DeadlineAsk): Decision {
  // A card of the app's command (T-0877) is the user's own to answer, whatever needs_user says.
  const ideCommand = ideCardOf(a.ide_command);
  const userOnly = a.needs_user !== false || !!ideCommand;
  // The refs it gave, then the links its question and context name (T-0366).
  const given = (a.refs ?? []).flatMap((r) => { const ref = toRef(r.link, r.name, r.option?.trim()); return ref ? [{ ref, question: r.question }] : []; });
  // Several questions (T-0500): each keeps its own options and refs, answered one step at a time.
  const multi = a.questions && a.questions.length >= 2 ? makeParts(a.questions, given) : null;
  const parts = multi?.parts.map(({ refs: r, ...p }) => { const own = decisionRefs({ given: r, options: p.options, texts: [p.question] }); return own.length ? { ...p, refs: own } : p; });
  const options = parts ? [] : rankOptions((a.options ?? []).map((o) => ({ label: o })), a.recommended);
  const refs = decisionRefs({ given: multi ? multi.refs : given.map((g) => g.ref), options, texts: [a.question, a.context] });
  // A deadline (T-0513) is checked before the card is posted: Away may settle it the moment it is.
  const dl = deadlineFrom(a, { options, ...(parts ? { parts } : {}), userOnly }, Date.now());
  if ('error' in dl) throw new CardError(dl.error);
  // The mock-up task its options come from (T-0520): named, or the one whose report named one of its refs.
  const mockup = mockupTaskOf(a.mockup_task_id, [...refs, ...(parts ?? []).flatMap((p) => ('refs' in p ? p.refs : []))], store.data.tasks);
  if (a.mockup_task_id?.trim() && !mockup) throw new CardError(`No such task: ${a.mockup_task_id}.`);
  const from = mockup ? store.task(mockup) : null;
  const request = from ? sameAs(from) : disp.request.now;
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title: a.question, detail: a.context ?? '', code: null,
    options, questionKey: null, reason: dispatcherReason(t, a.why),
    brief: dispatcherBrief(a), msgs: [...disp.turnMsgs], userOnly,
    ...(refs.length ? { refs } : {}),
    ...(parts ? { parts, step: 0 } : {}),
    ...('deadline' in dl ? { deadline: dl.deadline } : {}),
    ...(mockup ? { mockupTask: mockup } : {}),
    ...(ideCommand ? { ideCommand } : {}),
    ...(request ? { request } : {}),
  });
  disp.linkTurn(null, card.id);
  return card;
}

/** withdraw_decision: one of its open cards no longer needs an answer. The reason it cannot, or null. */
export function withdrawCard(disp: Dispatcher, id: string, reason: string): string | null {
  const d = store.data.decisions.find((x) => x.id === id);
  const why = cardRefusal(d, id);
  if (why) return why;
  withdraw(id);
  store.event(t('ev.decWithdrawn', { q: oneLine(d!.title, 80), why: oneLine(reason, 160) }), { k: 'withdrawn', title: oneLine(d!.title, 120) });
  return null;
}

/** update_decision: one of its open cards is fixed in place. The reason it cannot, or null. */
export function editCard(disp: Dispatcher, a: CardEdit & DeadlineAsk & { decision_id: string; refs?: { link: string; name?: string; option?: string }[] }): string | null {
  const d = store.data.decisions.find((x) => x.id === a.decision_id);
  const why = cardRefusal(d, a.decision_id, true);
  if (why) return why;
  const next = editedCard(d!, a, rankOptions);
  if ('error' in next) return next.error;
  const given = a.refs?.flatMap((r) => toRef(r.link, r.name, r.option?.trim()) ?? []);
  const refs = given ? decisionRefs({ given, options: next.options, texts: [next.title, next.detail] }) : undefined;
  // The deadline (T-0513): a new one, a new default, or the one it has, still checked against the new options.
  const dl = deadlineFrom(a, { ...d!, options: next.options }, Date.now());
  if ('error' in dl) return dl.error;
  const deadline = 'deadline' in dl ? dl.deadline : d!.deadline;
  if (deadline && !deadline.hit && !defaultAnswer({ ...d!, options: next.options, deadline })) {
    return 'Its deadline settles with an option the new options lack: give default_option too.';
  }
  editDecision(d!.id, { ...next, ...(refs ? { refs } : {}), ...('deadline' in dl ? { deadline: dl.deadline } : {}) });
  return null;
}

/** notify_user: a note the user must see, in the chat and on the phone. */
export function notifyUser(disp: Dispatcher, text: string, links: string[], files: string[] = []): { phone: boolean; skipped: Skipped[] } | { error: string } {
  const now = Date.now();
  disp.notes = keepNotes(disp.notes, now);
  const v = notifyVerdict(disp.notes, text, now);
  if (!v.ok) return { error: v.why };
  disp.notes.push({ at: now, key: noteKey(text) });
  disp.said(`🔔 ${noteText(text, [...links, ...files])}`);
  // The files go after the note as photos and documents (T-0492); the note's text stays as it was.
  return notifyPhone(noteMessage(text, links), files);
}

/** run_script: a card asks the user to run a saved script; it runs on their approval only (main/scripts.ts). */
export function askScript(disp: Dispatcher, a: { script_name: string; repo?: string; why?: string }): { id: string; again?: boolean } | { error: string } {
  const found = findScript(store.data.scripts ?? [], a.script_name, a.repo);
  if ('error' in found) return found;
  const s = found.script;
  const open = store.data.decisions.find((x) => x.status === 'pending' && x.script?.id === s.id && x.script.cmd === s.cmd);
  if (open) return { id: open.id, again: true };
  const title = t('shell.askRun', { name: s.name, where: s.repo || t('shell.home') });
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title, detail: '', code: s.cmd,
    options: [{ label: t('shell.askYes') }, { label: t('shell.askNo') }], questionKey: null, reason: dispatcherReason(t, a.why),
    brief: dispatcherBrief({ why: a.why }), msgs: [...disp.turnMsgs], userOnly: true,
    script: { id: s.id, name: s.name, repo: s.repo, cmd: s.cmd },
  });
  disp.linkTurn(null, card.id);
  return { id: card.id };
}

/** update_app (T-0519): a card asks the user to update the app to main; it starts on their own yes only (main/updateApp.ts). */
export async function askUpdate(disp: Dispatcher, a: { why?: string }): Promise<{ id: string; again?: boolean; wait?: boolean } | { error: string }> {
  const open = store.data.decisions.find((x) => x.status === 'pending' && x.appUpdate);
  if (open) return { id: open.id, again: true };
  await refreshSelfUpdate();
  // Main was read meanwhile: a second call in that time must not post a second card.
  const now = store.data.decisions.find((x) => x.status === 'pending' && x.appUpdate);
  if (now) return { id: now.id, again: true };
  const v = updateAppAsk(selfUpdate(), applyBlockers({ workers: store.data.workers, tasks: store.data.tasks, dispatcherBusy: disp.busy }));
  if ('error' in v) return v;
  const { wait, commits } = v.ask;
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title: commits ? t('app.update.askN', { n: commits }) : t('app.update.ask'), detail: '', code: null,
    options: [{ label: t(wait ? 'app.update.wait' : 'app.update.yes') }, { label: t('app.update.no') }], questionKey: null,
    reason: dispatcherReason(t, a.why), brief: dispatcherBrief({ why: a.why }), msgs: [...disp.turnMsgs], userOnly: true, appUpdate: v.ask,
  });
  disp.linkTurn(null, card.id);
  return { id: card.id, wait };
}

/**
 * A change that waits for the user's own press (T-0881): the card shows exactly what would be stored or removed, and
 * main/changeCard.ts puts it in place on its first option only.
 */
export function askChange(disp: Dispatcher, ask: ChangeAsk, why?: string): { id: string; again?: boolean } {
  const open = store.data.decisions.find((x) => x.status === 'pending' && x.change && sameAsk(x.change, ask));
  if (open) return { id: open.id, again: true };
  const w = askWords(t, ask);
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title: w.title, detail: askDetail(t, ask), code: askCode(t, ask),
    options: [{ label: w.yes }, { label: w.no }], questionKey: null,
    reason: dispatcherReason(t, why), brief: dispatcherBrief({ why }), msgs: [...disp.turnMsgs], userOnly: true, change: ask,
  });
  disp.linkTurn(null, card.id);
  return { id: card.id };
}

/** A message or a card of the turn in progress: each card of the turn keeps the ids of the turn's messages. */
export function linkTurn(disp: Dispatcher, msg: string | null, card: string | null) {
  if (msg) disp.turnMsgs.push(msg);
  if (card) disp.turnCards.push(card);
  if (!msg) return;
  for (const d of store.data.decisions) if (disp.turnCards.includes(d.id)) d.msgs = [...(d.msgs ?? []), msg];
}

/** Why nothing in this turn can be the user's answer to `what`: no message of theirs started it. Null when one did. */
export const noUserAnswer = (disp: Dispatcher, what: string) => (disp.auto || !disp.turnWords ? `Only a message from the user in this turn answers ${what}.` : null);

/** close_decision: the user's message in this turn answered one of the Dispatcher's open cards. The reason it cannot, or null. */
export function closeDecision(disp: Dispatcher, id: string, answer?: string): string | null {
  const d = store.data.decisions.find((x) => x.id === id);
  if (!d || d.source !== 'dispatcher') return `No decision card of yours is ${id}.`;
  if (d.status !== 'pending') return `${id} is already answered.`;
  const script = closeRefusal(d, id);
  if (script) return script;
  const no = noUserAnswer(disp, 'a card');
  if (no) return no;
  const ans = answer?.trim() || disp.turnWords;
  answerInChat(d.id, ans);
  // What the turn makes now comes from that answer.
  disp.request.now = cardRequest(d);
  return null;
}
