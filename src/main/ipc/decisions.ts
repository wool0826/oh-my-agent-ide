import { handle } from './handle';
import { store } from '../store';
import { remember, revisePreference } from '../memory';
import { answer as answerDecision, onChatAnswer, sayDecision, stepDecision } from '../decisions';
import { partsAnswer, partsNote, type StepAct } from '../../shared/decisionParts';
import { HELD_BACK, heldByWords, toldAnswer, type DraftAct } from '../../shared/opinion';
import { dispatcher } from '../agents/dispatcher';
import { workers } from '../agents/workers';
import { dismissSuggestion, saveSuggestion, suggestFromCorrection, suggestFromDecision } from '../agents/memorySuggest';
import { ideCardNote } from '../ideSkills';
import { t } from '../i18n';
import { nowIso, oneLine } from '../util';
import { worthRemembering } from '../../shared/decisionMemory';
import { shownAnswer } from '../../shared/remoteDecision';
import { decisionName } from '../../shared/workerState';
import { mockupNote } from '../../shared/mockupPick';
import { pickNote } from '../../shared/loops';
import { cardRequest } from '../../shared/requests';
import { automations } from '../automations';
import { away } from '../away';
import { answerScriptCard } from '../scripts';
import { answerUpdateCard } from '../updateApp';
import { answerChangeCard } from '../changeCard';
import { answerHoldCard } from '../prmonitor';
import { answerFullRunCard } from '../fullRun';
import { answerStart, checkStart } from '../loopStart';
import { AWAY_CHOICES, AWAY_RULES, type AwayChoice } from '../../shared/awayMode';

/**
 * The user's answer to a decision, from the inbox, a Worker's composer, a notification button or the phone
 * (`via` 'telegram': the Dispatcher's turn about it answers there too). `inChat`: given in a chat message to the
 * Dispatcher, which hears it with that message, so no turn of its own starts. `say`: the user's words with the option
 * (T-0682).
 */
export function userAnswer(id: string, ans: string, via?: 'telegram', inChat = false, say = '') {
  const card = store.data.decisions.find((x) => x.id === id);
  if (card && !heldByWords(card, ans, say)) checkStart(card, ans);
  const d = answerDecision(id, ans, true, say);
  if (!d) return;
  const shown = shownAnswer(t, d, ans);
  const who = d.workerId ? `${d.workerId}: ` : '';
  sayDecision(`${who}${oneLine(decisionName(d), 80)} → ${shown}`, d, ans);
  // A loop's start card (T-0687): Start and Cancel are the app's to carry out, unless words came
  // with them; the Dispatcher hears of it with its next turn.
  if (d.loopStart && !say.trim() && answerStart(d, ans)) return;
  // run_script (T-0486): the run answer runs the script as shown; its [Shell run] result is the Dispatcher's next turn.
  // None of these cards acts when words came with the option (T-0682): the Dispatcher reads them first.
  const back = heldByWords(d, ans, say);
  const run = d.script && !back ? answerScriptCard(d, ans) : null;
  // update_app (T-0519): the yes starts the update; the Dispatcher hears whether it did.
  const update = d.appUpdate && !back ? answerUpdateCard(d, ans) : null;
  // A PR held because its screens could not be compared (T-0569): the first option puts it back to merge without them.
  const hold = d.mergeHold ? answerHoldCard(d, ans, back) : null;
  // The full run after build-only merges did not finish (T-0675).
  const full = d.fullRun ? answerFullRunCard(d, ans, back) : null;
  // A command to keep, a removal or a guarded setting the Dispatcher proposed (T-0881): in place now, as the card showed it.
  const change = d.change && !back ? answerChangeCard(d, ans) : null;
  const heard = change ? change : hold ? hold.heard : full ? full.heard : d.loopStart ? `${ans} (the loop "${d.loopStart.title}" on ${d.loopStart.repo} did not start; to ask with what they want changed, call start_loop again)` : back ? `${ans} ${HELD_BACK}` : update ? update.heard : run === 'changed' ? `${ans} (it did not run: the saved script was changed or removed after the card was posted; call run_script again to ask with the command as it is now)` : ans;
  // A mock-up's card (T-0520) tells the Dispatcher the mock-up task and the chosen option's link too.
  if (d.source === 'dispatcher' && !inChat && run !== 'run') dispatcher.decisionAnswered(d.title, toldAnswer(d.options, ans, heard, say), via === 'telegram', partsNote(d.parts, ans) !== null, [mockupNote(d, ans, store.data.tasks), pickNote(d.id, automations.loops()), ideCardNote(d)].filter(Boolean).join('\n'), cardRequest(d));
  update?.start();
  // Permissions, plans approved as they were and other bare yes-or-no answers stay out of memory (decisionMemory.ts).
  if (worthRemembering(d)) remember('decision', `${d.workerId ?? 'Dispatcher'}: ${oneLine(d.title, 160)} → ${shown}`);
  // A press on a proposed change says nothing to remember; words written with it may.
  if (!d.change || say.trim()) suggestFromDecision(d);
}

/**
 * The user sent what they wrote on a card with one question (T-0682), from its field or its Worker's composer: it goes
 * with the option they marked, or is the answer by itself. False with neither.
 */
export function answerInWords(id: string, text: string): boolean {
  const d = store.data.decisions.find((x) => x.id === id && x.status === 'pending');
  const say = text.trim();
  if (!d || (!say && !d.pick)) return false;
  if (d.pick) userAnswer(id, d.pick, undefined, false, say);
  else userAnswer(id, say);
  return true;
}

/** Sends a card with several questions: every question's line, and the note written on its summary. */
export function sendParts(id: string, via?: 'telegram') {
  const d = store.data.decisions.find((x) => x.id === id);
  if (d?.parts?.length) userAnswer(id, partsAnswer(d.parts, d.say), via);
}

/** Decisions, the Dispatcher's answers the user corrects, and memory suggestions. */
export function registerDecisionIpc() {
  handle('decision:answer', (id: string, ans: string) => { away.userHere(); return userAnswer(id, ans); });
  handle('decision:words', (id: string, text: string) => { away.userHere(); return answerInWords(id, String(text ?? '')); });
  // A step of a card with several questions (T-0500), and a mark or words not sent yet on any card (T-0682), are kept.
  handle('decision:step', (id: string, act: StepAct | DraftAct) => { away.userHere(); return !!stepDecision(id, act); });
  handle('decision:send', (id: string) => { away.userHere(); sendParts(id); });
  onChatAnswer((id, ans) => userAnswer(id, ans, undefined, true));
  handle('auto:correct', (id: string, newAnswer: string, scope: 'once' | 'preference') => {
    const a = store.data.autoAnswers.find((x) => x.id === id);
    if (!a) throw new Error(t('err.noItem'));
    a.corrected = { answer: newAnswer, scope, at: nowIso() };
    store.event(t(scope === 'preference' ? 'ev.correctedPref' : 'ev.corrected', { q: oneLine(a.question, 60), a: newAnswer }), { k: 'corrected', worker: a.workerId, title: oneLine(a.question, 120) });
    if (scope === 'preference') revisePreference(a.basis, `${oneLine(a.question, 120)} → ${newAnswer}`);
    workers.send(a.workerId, 'user', `[Correction] For "${a.question}" the Dispatcher answered "${a.answer}" on the user's behalf, but the user corrected it to "${newAnswer}". Adjust anything you already did accordingly.`)
      .catch((e) => store.event(t('err.correction', { id: a.workerId, msg: (e as Error).message }), { k: 'correctFailed', worker: a.workerId, title: oneLine(a.question, 120) }, { kind: 'error' }));
    store.changed();
    suggestFromCorrection(a);
  });
  // Away mode (T-0316): on or off, how long it lasts, what each always-ask rule does meanwhile, and its digest read.
  handle('away:set', (on: boolean) => away.set(on === true));
  handle('away:hours', (hours: number) => away.setHours(Number(hours)));
  handle('away:rule', (rule: string, choice: AwayChoice) => {
    if ((AWAY_RULES as readonly string[]).includes(rule) && AWAY_CHOICES.includes(choice)) away.setRule(rule, choice);
  });
  handle('away:seen', () => away.seen());
  // The Dispatcher hears of it with its next message, not by a fresh session that sends the whole conversation again (T-0393).
  handle('suggest:save', (id: string, text?: string, replace?: boolean) => {
    const r = saveSuggestion(id, text, replace === true);
    if (r.saved) dispatcher.memorySaved(r.file, r.saved);
    return r.file;
  });
  handle('suggest:dismiss', (id: string) => dismissSuggestion(id));
}
