// The suggested reply buttons under a Dispatcher message (T-0871); which are open is in shared/suggestedReplies.ts.
import type { ChatItem } from '../../shared/types';
import { repliesOpen, replyWords } from '../../shared/suggestedReplies';
import { $, esc, t, toast, tryCall } from './core';

/** The row of buttons, or nothing. One that sends more than its label shows the whole text as its tooltip. */
export function suggestedHtml(c: ChatItem): string {
  if (!repliesOpen(c, Date.now())) return '';
  const btn = (r: NonNullable<ChatItem['replies']>[number], n: number) => `<button type="button" class="btn" data-action="suggested" data-id="${esc(c.id)}" data-n="${n}"${r.text ? ` data-tip="${esc(replyWords(r))}"` : ''}>${esc(r.label)}</button>`;
  return `<div class="sugs" role="group" aria-label="${esc(t('chat.suggested'))}">${c.replies!.map(btn).join('')}</div>`;
}

/**
 * A press sends that reply. The row waits meanwhile, so a second press sends nothing, and main takes one press only; the
 * focus goes to the message box, whose text is left alone. `redraw`: main says these are no longer open.
 */
export async function pressSuggested(el: HTMLElement, redraw: () => void) {
  const row = el.closest('.sugs');
  const all = [...row?.querySelectorAll<HTMLButtonElement>('button') ?? []];
  if (all.some((b) => b.disabled)) return;
  if (row?.contains(document.activeElement)) $('#chat-input').focus({ preventScroll: true });
  for (const b of all) b.disabled = true;
  const r = await tryCall<boolean>('chat:suggested', el.dataset.id, Number(el.dataset.n));
  if (r.ok && r.v) return;
  for (const b of all) b.disabled = false;
  if (!r.ok) toast(r.error, true);
  redraw();
}
