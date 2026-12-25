// The account a small Claude Code helper runs on: one that can run its model now, so not switched off, not at its usage
// limit and not held by that model's own weekly limit. Without a model of its own it runs on the settings' Claude model
// (the Dispatcher's, unless that is a ChatGPT model, then the Workers').

import { accounts } from './accounts';
import { claudeHelperModel } from './models';

/** `only`: the one account that will do, by its id. */
export function helperPick(model = claudeHelperModel(), only?: string): { acc: ReturnType<typeof accounts.pick>; model: string } {
  if (only) return { acc: accounts.isFree(only, model) ? accounts.get(only) ?? null : null, model };
  return { acc: accounts.pick(null, 'claude', model), model };
}

/** Whether helperPick would find an account now, without assigning it. */
export function helperFree(model = claudeHelperModel()): boolean {
  return accounts.hasFree('claude', null, model);
}
