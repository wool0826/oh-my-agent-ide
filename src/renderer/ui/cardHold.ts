// Keeps the chat's request cards where they are while the user is at them (T-0695): reading further up, typing, selecting
// text, or in a card. A card with news goes down once they are done. Where it belongs: shared/requestCards.ts.
import { following } from '../../shared/trayRoom';
import { cardId, type RequestLayout } from '../../shared/requestCards';
import { threadView } from './core';

/** How long after the last key a user still counts as typing. */
const TYPING_MS = 8_000;
/** How often a card that waits to go down looks whether it can. */
const LOOK_MS = 1_000;

/** The line each card was drawn under last, by its request. */
let placed = new Map<string, string>();
let typedAt = 0;
let timer = 0;

/** Every text field of the window counts. */
export function watchTyping() {
  document.addEventListener('input', () => { typedAt = Date.now(); }, true);
}

export const cardEl = (th: HTMLElement, key: string) => th.querySelector<HTMLElement>(`[data-msg="${CSS.escape(cardId(key))}"]`);

function selecting(th: HTMLElement): boolean {
  const s = getSelection();
  return !!s && !s.isCollapsed && !!s.anchorNode && th.contains(s.anchorNode);
}

/** Opened by a press (`data-pressed`), a scope open in it, or the keyboard in it. */
function inUse(el: HTMLElement | null): boolean {
  return !!el && (el.matches('[data-pressed]') || !!el.querySelector('.scope') || (document.hasFocus() && el.contains(document.activeElement)));
}

/** The cards that stay, with the line they stay under. `toEnd`: the thread goes to its end with this draw anyway. */
export function heldCards(th: HTMLElement, toEnd: boolean): Map<string, string> {
  // Out of sight nothing jumps.
  if (!th.clientHeight) return new Map();
  const all = (!toEnd && !following(threadView(th))) || Date.now() - typedAt < TYPING_MS || selecting(th);
  return new Map([...placed].filter(([key]) => all || inUse(cardEl(th, key))));
}

/** Remembers where the cards are drawn, and looks again when one waits to go down. `soon`: when a stopped merge counts, in ms. */
export function cardsPlaced(lay: RequestLayout, items: readonly { id: string }[], from: number, soon: number, look: () => void) {
  const shown = [...lay.cards.values()].filter((c) => c.at >= from);
  placed = new Map(shown.map((c) => [c.key, items[c.at].id]));
  clearTimeout(timer);
  const wait = shown.some((c) => c.at !== c.due) ? LOOK_MS : lay.soon ? soon : 0;
  if (wait) timer = window.setTimeout(look, wait);
}
