import fs from 'node:fs';
import { store } from './store';
import { t } from './i18n';
import { nowIso, uid } from './util';
import { decisionSaid } from '../shared/decisionLine';
import type { Decision, DecisionSaid } from '../shared/types';
import type { AwayAct } from '../shared/awayMode';
import { withPermission } from '../shared/retro';
import { applyStep, type StepAct } from '../shared/decisionParts';
import { applyDraft, pickOn, type DraftAct } from '../shared/opinion';

/** The chat's line of an answer: its sentence, as Telegram and the search read it, and the parts the window draws (T-0694). */
export function sayDecision(text: string, d: Decision, ans: string, by?: DecisionSaid['by']) {
  store.chat('decision', text).said = decisionSaid(t, d, ans, by);
}

type Waiter = (answer: string) => void;
const waiters = new Map<string, Waiter>();
let onNew: (d: Decision) => void = () => {};
let onLate: (d: Decision) => void = () => {};

export function onDecisionCreated(fn: (d: Decision) => void) { onNew = fn; }
/** An answer arrived for a decision whose waiter is gone (the app restarted). */
export function onLateAnswer(fn: (d: Decision) => void) { onLate = fn; }

const settled: ((d: Decision, answered: boolean) => void)[] = [];
/** A decision was answered (`answered`) or withdrawn: its buttons elsewhere, such as on the phone, come off. */
export function onDecisionSettled(fn: (d: Decision, answered: boolean) => void) { settled.push(fn); }
function tellSettled(d: Decision, answered: boolean) {
  for (const fn of settled) {
    try { fn(d, answered); } catch { /* one listener's failure does not stop the answer */ }
  }
}

let inChat: (id: string, ans: string) => void = (id, ans) => { answer(id, ans); };
/** How an answer given in the chat is recorded: as one from the inbox, without a Dispatcher turn of its own. */
export function onChatAnswer(fn: (id: string, ans: string) => void) { inChat = fn; }
/** The user answered a Dispatcher card in the chat (shared/chatAnswer.ts). */
export function answerInChat(id: string, ans: string) { inChat(id, ans); }

/**
 * Away mode (main/away.ts) sees each new decision first, with the tool call it is about when there is one. It returns
 * true when it settles the decision itself or tells about it later with `releaseDecision`; nothing is told now.
 */
type Gate = (d: Decision, act: AwayAct | null) => boolean;
let gate: Gate = () => false;
export function gateDecisions(fn: Gate) { gate = fn; }
/** A decision Away held back goes to the user after all: the notification, the sound, the phone. */
export function releaseDecision(d: Decision) { if (d.status === 'pending') onNew(d); }

export function createDecision(d: Omit<Decision, 'id' | 'status' | 'answer' | 'createdAt' | 'answeredAt'>, act: AwayAct | null = null): Decision {
  const dec: Decision = { ...d, id: uid(), status: 'pending', answer: null, createdAt: nowIso(), answeredAt: null };
  // A file ref is kept only when the file is there: "/src/main/index.ts" in a sentence is a repository path (T-0366).
  if (dec.refs) {
    dec.refs = dec.refs.filter((r) => !r.path || fs.existsSync(r.path));
    if (!dec.refs.length) delete dec.refs;
  }
  for (const p of dec.parts ?? []) {
    if (p.refs) p.refs = p.refs.filter((r) => !r.path || fs.existsSync(r.path));
    if (p.refs && !p.refs.length) delete p.refs;
  }
  store.data.decisions.push(dec);
  store.changed();
  if (!gate(dec, act)) onNew(dec);
  return dec;
}

/** Create a decision and wait for the answer. If the signal aborts, withdraw it; one aborted already asks nothing. */
export function ask(d: Omit<Decision, 'id' | 'status' | 'answer' | 'createdAt' | 'answeredAt'>, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(new Error('aborted'));
  return waitFor(createDecision(d).id, signal);
}

/**
 * Wait for the answer to a pending decision, such as one kept over a restart. If the signal aborts, withdraw it.
 * One settled already (Away answered it as it came in) gives its answer at once.
 */
export function waitFor(id: string, signal?: AbortSignal): Promise<string> {
  const done = store.data.decisions.find((x) => x.id === id && x.status === 'answered');
  if (done) return Promise.resolve(done.answer ?? '');
  return new Promise((resolve, reject) => {
    const gone = () => {
      waiters.delete(id);
      withdraw(id);
      reject(new Error('aborted'));
    };
    if (signal?.aborted) return gone();
    waiters.set(id, resolve);
    signal?.addEventListener('abort', gone, { once: true });
  });
}

/**
 * A step on a card with several questions (T-0500), or a pick or words not sent yet on any (T-0682), kept on the
 * decision so the inbox and the phone show the same after a restart. The card, or null when it waits no more or the step means nothing on it.
 */
export function stepDecision(id: string, act: StepAct | DraftAct): Decision | null {
  const d = store.data.decisions.find((x) => x.id === id);
  if (!d || d.status !== 'pending') return null;
  const next = applyDraft(d, act) ?? applyStep(d, act as StepAct);
  if (!next) return null;
  Object.assign(d, next);
  store.changed();
  return d;
}

/**
 * `late`: with no one waiting (the app restarted), the answer is handed on; Away's answer as a decision comes in is not.
 * `say`: the user's words with the option (T-0682); what was only written and not sent does not stay as theirs.
 */
export function answer(id: string, ans: string, late = true, say = '') {
  const d = store.data.decisions.find((x) => x.id === id);
  if (!d || d.status !== 'pending') return null;
  // The user answered while the Dispatcher was still judging it for Away: the answer is theirs (its late judgment is dropped).
  if (d.away?.judging) d.away = null;
  d.status = 'answered';
  d.answer = ans;
  delete d.pick;
  if (say.trim()) d.say = say.trim(); else delete d.say;
  d.answeredAt = nowIso();
  // Answered decisions go after a day; the task keeps its permission decisions for the look back.
  const task = d.source === 'permission' && d.taskId ? store.task(d.taskId) : null;
  if (task) task.permissions = withPermission(task.permissions, { at: d.createdAt, answeredAt: d.answeredAt, code: d.code ?? d.title, answer: ans, ...(d.away ? { away: true } : {}) });
  store.changed();
  tellSettled(d, true);
  const w = waiters.get(id);
  waiters.delete(id);
  if (w) w(ans);
  else if (late) onLate(d);
  return d;
}

/** Takes a pending decision away: it leaves the inbox, and an answer to it is no longer taken. Returns it, or null. */
export function withdraw(id: string): Decision | null {
  const i = store.data.decisions.findIndex((x) => x.id === id && x.status === 'pending');
  if (i < 0) return null;
  const [d] = store.data.decisions.splice(i, 1);
  store.changed();
  tellSettled(d!, false);
  return d!;
}

const edited: ((d: Decision) => void)[] = [];
/** A pending decision's card changed (update_decision, T-0486): its message on the phone is drawn again. */
export function onDecisionEdited(fn: (d: Decision) => void) { edited.push(fn); }

/** Changes a pending decision's question, background, options or refs in place. Returns it, or null when it is not pending. */
export function editDecision(id: string, fields: Partial<Pick<Decision, 'title' | 'detail' | 'options' | 'refs' | 'deadline' | 'loopStart'>>): Decision | null {
  const d = store.data.decisions.find((x) => x.id === id && x.status === 'pending');
  if (!d) return null;
  Object.assign(d, fields);
  // The words written so far stay; a marked option that is gone does not (T-0682).
  if (d.pick && !pickOn(d.options, d.pick)) delete d.pick;
  if (fields.refs === null || (fields.refs && !fields.refs.length)) delete d.refs;
  store.changed();
  for (const fn of edited) {
    try { fn(d); } catch { /* the phone not drawn again does not undo the change */ }
  }
  return d;
}

/** Drop answered decisions after a day (the chat and memory keep the record). */
export function pruneDecisions() {
  const cutoff = Date.now() - 24 * 3600_000;
  const before = store.data.decisions.length;
  store.data.decisions = store.data.decisions.filter((d) => d.status === 'pending' || Date.parse(d.answeredAt ?? d.createdAt) > cutoff);
  if (store.data.decisions.length !== before) store.changed();
}
