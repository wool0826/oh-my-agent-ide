// Reverting a merged task from its card or result row (T-0493, shared/revert.ts): one icon button, a confirm dialog with
// an optional reason, and the links between a task and its revert. Main makes the revert task (task:revert).
import { canRevert, standing } from '../../shared/revert';
import type { Task } from '../../shared/types';
import { $, esc, iconButton, S, sym, t, task, toast, tryCall, ui } from './core';
import { refChip } from './taskRef';

const repoOf = (x: Task) => S?.repos.find((r) => r.name === x.repo) ?? null;

/** The revert button for a merged task with no revert under way; '' for others. */
/** Reverts asked for and not answered yet: their button stays away meanwhile (finding the commit can take a while). */
const asking = new Set<string>();

export function revertActs(x: Task | null): string {
  if (!x || !S || asking.has(x.id) || !canRevert(x, repoOf(x), S.tasks)) return '';
  return iconButton('task-revert', 's-undo', t('rev.revert'), { attrs: ` data-id="${esc(x.id)}"` });
}

/** The link to the task this one reverts, or to the task that reverts it, as a chip. `inert` inside a row that is a button. */
export function revertLinks(x: Task | null, inert = false): string {
  if (!x) return '';
  const link = (key: 'rev.of' | 'rev.by', id: string | null | undefined) => {
    const chip = id ? refChip(id, { inert }) : null;
    return chip ? `<span class="rev-l">${sym('s-undo')}${esc(t(key))} ${chip}</span>` : '';
  };
  // A revert that failed, was cancelled or closed no longer stands: the task can be reverted again.
  const by = x.revertedBy ? task(x.revertedBy) : null;
  return link('rev.of', x.revertOf) + link('rev.by', by && standing(by) ? by.id : null);
}

/** Asks before reverting, in the page: the task, and a reason for the revert task and its PR. The caller draws the dialog. */
export function askRevert(id: string) {
  const x = task(id);
  if (!x) return;
  ui.confirmAsk = {
    title: t('rev.ask', { id: x.id }),
    body: `<p>${esc(x.title)}</p><input class="inp" id="rev-why" type="text" maxlength="500" placeholder="${esc(t('rev.reason'))}" aria-label="${esc(t('rev.reason'))}">`,
    ok: t('rev.revert'), action: 'revert', id: x.id,
  };
}

/** The reason typed in the dialog, read before the dialog goes. */
export const revertReason = () => ($('#rev-why') as HTMLInputElement | null)?.value.trim() ?? '';

export async function startRevert(id: string, reason: string) {
  asking.add(id);
  toast(t('rev.asking', { id }), false, undefined, 'run');
  const r = await tryCall<{ id: string }>('task:revert', id, reason).finally(() => asking.delete(id));
  if (r.ok) toast(t('rev.started', { id: r.v.id, of: id }));
  else toast(t('rev.failed', { msg: r.error }), true);
}
