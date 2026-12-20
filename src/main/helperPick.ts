// The account and model a small Claude Code helper runs on (T-0530): its lighter model on an account that can run it
// (not held by that model's own weekly limit), else the settings' Claude model on any account, as before.

import { accounts } from './accounts';
import { claudeHelperModel } from './models';
import { claudeTaskModel } from './settings';
import type { HelperJob } from '../shared/helperModel';

export function helperPick(job: HelperJob = 'light'): { acc: ReturnType<typeof accounts.pick>; model: string } {
  const model = claudeHelperModel(job);
  const acc = accounts.pick(null, 'claude', model);
  if (acc) return { acc, model };
  const task = claudeTaskModel();
  return { acc: accounts.pick(null, 'claude', task), model: task };
}
