// Which account a Worker's session runs on before it takes work, for the Claude session and the fake one alike
// (shared/accountPause.ts sessionAccountStep): keep it, wait, or move, with the account it moves to and why.

import { accounts } from '../accounts';
import { sessionAccountStep } from '../../shared/accountPause';
import type { Provider } from '../../shared/types';

/** Why a session changed account, for the Worker's log: switched off, past the usage warning, a usage limit, the task's own account. */
export type MoveWhy = 'off' | 'early' | 'limit' | 'pin';

export type AccountStep = { step: 'keep' | 'wait' } | { step: 'move'; to: string; why: MoveWhy };

/**
 * `id`: the account the session is on; `pin`: the account its task is pinned to (T-0334), which it only ever runs
 * on. Picks the account it moves to (which counts as assigned), so call it only when the session is about to take work.
 */
export function accountStep(s: { id: string | null; live: boolean; busy: boolean; model: string; provider: Provider; pin: string | null; begun: boolean }): AccountStep {
  const { id, model, provider, pin } = s;
  // Past the usage warning with "Switch accounts before the limit" on, the account counts as switched off (T-0180).
  const early = !pin && accounts.leaveEarly(id, provider);
  const off = accounts.isPausedId(id);
  const step = sessionAccountStep({
    free: accounts.isFree(id, model), live: s.live, busy: s.busy, off, early, otherFree: accounts.hasFree(provider, id, model), begun: s.begun,
    pinned: pin ? { here: pin === id, free: accounts.isFree(pin, model) } : null,
  });
  if (step !== 'move') return { step };
  if (pin) return { step: 'move', to: pin, why: 'pin' };
  const next = accounts.pick(id, provider, model);
  if (!next) return { step: 'wait' };
  return { step: 'move', to: next.id, why: off ? 'off' : early ? 'early' : 'limit' };
}
