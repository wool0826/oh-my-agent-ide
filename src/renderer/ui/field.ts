// The parts every message field shares (the composers, Ask of a bot, the side question, the terminal's line).
import { sym } from './core';
import { setTip } from './tip';

/** The field grows with its text up to `max` px; past that it scrolls. */
export function growField(el: HTMLTextAreaElement, max: number) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(max, el.scrollHeight)}px`;
}

/** What a send button does now: `stop` turns it into the stop button. Touched only when that changes. */
export function sendLook(btn: HTMLButtonElement, label: string, stop = false, icon = stop ? 's-stop' : 's-up') {
  if (btn.classList.contains('stop') === stop && btn.getAttribute('aria-label') === label) return;
  btn.classList.toggle('stop', stop);
  btn.innerHTML = sym(icon);
  btn.setAttribute('aria-label', label);
  setTip(btn, label);
}
