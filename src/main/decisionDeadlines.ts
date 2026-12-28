// Decision deadlines (T-0513, rules in shared/decisionDeadline.ts): a Dispatcher card with no answer by its deadline is
// settled with its default option, marked "auto: deadline", and the Dispatcher hears it as a "[Decision answer]" in a
// turn of its own. A deadline that passed while the app was closed settles at launch.

import { answer, sayDecision } from './decisions';
import { log } from './log';
import { store } from './store';
import { t } from './i18n';
import { oneLine } from './util';
import { deadlineNote, defaultAnswer, dueDeadlines, nextDeadline } from '../shared/decisionDeadline';
import { mockupNote } from '../shared/mockupPick';
import { shownAnswer } from '../shared/remoteDecision';
import { cardRequest } from '../shared/requests';
import { decisionName } from '../shared/workerState';
import type { Decision } from '../shared/types';

let timer: NodeJS.Timeout | null = null;
/** When the armed timer fires. */
let armedAt = Infinity;
let busy = false;
/** The longest wait between looks: a card posted or changed meanwhile is seen by then at the latest. */
const LOOK_MS = 30_000;

/** Settles the cards whose deadline came, then waits for the next one (at most LOOK_MS). */
export function checkDeadlines(now = Date.now()): void {
  if (busy) return;
  busy = true;
  try {
    for (const d of dueDeadlines(store.data.decisions, now)) {
      try { settleAtDeadline(d); } catch (e) {
        // Not tried again every second: the card waits for the user.
        log.warn('deadline', d.id, (e as Error).message);
        if (d.status === 'pending') { d.deadline = null; store.changed(); }
      }
    }
  } finally { busy = false; }
  if (timer) clearTimeout(timer);
  const next = nextDeadline(store.data.decisions);
  const wait = next === null ? LOOK_MS : Math.min(LOOK_MS, Math.max(1_000, next - Date.now()));
  armedAt = Date.now() + wait;
  timer = setTimeout(() => checkDeadlines(), wait);
  timer.unref();
}

/** Called once at start, after the state is loaded and the Dispatcher can hear news. */
export function startDeadlines(): void {
  checkDeadlines();
  // A card posted or changed with a deadline sooner than the armed look is caught on time.
  store.on('changed', () => {
    const next = nextDeadline(store.data.decisions);
    if (next !== null && next + 1_000 < armedAt) checkDeadlines();
  });
}

function settleAtDeadline(d: Decision): void {
  const got = defaultAnswer(d);
  // Its option is gone (changed under it): the deadline is dropped and the card waits for the user.
  if (!got) { d.deadline = null; store.changed(); return; }
  const unsent = got.parts ? {} : { pick: d.pick, say: d.say };
  d.deadline = { ...d.deadline!, hit: true };
  if (got.parts) { d.parts = got.parts; d.step = got.parts.length; }
  if (!answer(d.id, got.answer, false)) return;
  // As a user's answer reads there; that it was the deadline is in the line's own words.
  sayDecision(t('dec.ddl.settled', { q: oneLine(decisionName(d), 80), a: shownAnswer(t, { source: d.source, parts: d.parts }, got.answer) }), d, got.answer, 'deadline');
  const mockup = mockupNote(d, got.answer, store.data.tasks);
  store.pushUpdate(deadlineNote(d.title, got.answer, !!got.parts, unsent) + (mockup ? `\n${mockup}` : ''), true, undefined, cardRequest(d));
}
