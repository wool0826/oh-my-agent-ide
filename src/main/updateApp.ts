// update_app's card answered (T-0519, rules in shared/updateApp.ts): the user's own yes starts the update.

import { store } from './store';
import { selfUpdate, startSelfUpdate } from './update';
import { log } from './log';
import { applyBlockers } from '../shared/update';
import { updateAppAnswer, updateAppHeard } from '../shared/updateApp';
import type { Decision } from '../shared/types';

/** Starts the update on the card's yes; returns the answer as the Dispatcher hears it. */
export function answerUpdateCard(d: Decision, answer: string): string {
  if (!d.appUpdate) return answer;
  const workers = applyBlockers({ workers: store.data.workers, tasks: [], dispatcherBusy: false });
  let v = updateAppAnswer(d.appUpdate, answer, d.options[0]?.label ?? '', selfUpdate(), workers);
  if (v === 'start' && !startSelfUpdate()) v = 'gone';
  log.info('update_app', `${d.id}: ${v}`);
  return updateAppHeard(answer, v);
}
