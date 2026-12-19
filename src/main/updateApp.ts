// update_app's card answered (T-0519, rules in shared/updateApp.ts): the user's own yes starts the update.

import { store } from './store';
import { selfUpdate, startSelfUpdate } from './update';
import { log } from './log';
import { applyBlockers } from '../shared/update';
import { updateAppAnswer, updateAppHeard } from '../shared/updateApp';
import type { Decision } from '../shared/types';

/**
 * The answer to the card as the Dispatcher hears it, and `start`, called after the Dispatcher was told (its turn about
 * the answer then holds the install back until it is over).
 */
export function answerUpdateCard(d: Decision, answer: string): { heard: string; start: () => void } {
  const v = d.appUpdate ? updateAppAnswer(d.appUpdate, answer, d.options[0]?.label ?? '', selfUpdate(), applyBlockers({ workers: store.data.workers, tasks: [], dispatcherBusy: false })) : 'declined';
  log.info('update_app', `${d.id}: ${v}`);
  return {
    heard: updateAppHeard(answer, v),
    start: () => { if (v === 'start' && !startSelfUpdate()) log.warn('update_app', `${d.id}: nothing to start`); },
  };
}
