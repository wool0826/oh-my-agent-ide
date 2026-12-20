// The account and model a small Claude Code helper runs on: the settings' Claude model (the Dispatcher's, unless that
// is a ChatGPT model, then the Workers'), on an account that can run it (not held by that model's own weekly limit).

import { accounts } from './accounts';
import { claudeHelperModel } from './models';

export function helperPick(): { acc: ReturnType<typeof accounts.pick>; model: string } {
  const model = claudeHelperModel();
  return { acc: accounts.pick(null, 'claude', model), model };
}
