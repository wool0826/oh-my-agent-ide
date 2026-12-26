// The parts every message field shares (the composers, Ask of a bot, the side question, the terminal's line).
import { sym } from './core';
import { setTip } from './tip';

/** A text field the user may be typing in. */
export const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';

/** The fields that grew, each with its limit and the width it was measured at (0: hidden). */
const grown = new Map<HTMLTextAreaElement, { max: number; width: number }>();

/** Its lines break elsewhere at another width, and one that was hidden is measured once it shows. */
const widths = new ResizeObserver((all) => {
  // In the next frame: a height changed in here would be a resize the observer could not report.
  requestAnimationFrame(() => {
    for (const { target } of all) {
      const el = target as HTMLTextAreaElement, g = grown.get(el);
      if (!g) continue;
      if (!el.isConnected) { grown.delete(el); widths.unobserve(el); } else if (el.clientWidth !== g.width) growField(el, g.max);
    }
  });
});

/** The field grows with its text up to `max` px; past that it scrolls. It stays fitted as its width or the text size changes. */
export function growField(el: HTMLTextAreaElement, max: number) {
  if (!grown.has(el)) widths.observe(el);
  grown.set(el, { max, width: el.clientWidth });
  // Not on screen: it has no height to measure, and a height of 0 would stay.
  if (!el.clientWidth) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(max, el.scrollHeight)}px`;
}

/** The text size or the font changed: every field that grew fits its text again (T-0644). */
export function refitFields() {
  for (const [el, { max }] of grown) growField(el, max);
}

/** What a send button does now: `stop` turns it into the stop button. Touched only when that changes. */
export function sendLook(btn: HTMLButtonElement, label: string, stop = false, icon = stop ? 's-stop' : 's-up') {
  if (btn.classList.contains('stop') === stop && btn.getAttribute('aria-label') === label) return;
  btn.classList.toggle('stop', stop);
  btn.innerHTML = sym(icon);
  btn.setAttribute('aria-label', label);
  setTip(btn, label);
}
