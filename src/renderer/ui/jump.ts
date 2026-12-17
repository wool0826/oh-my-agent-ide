/**
 * The "jump to latest" button of a chat thread (T-0189, rules in shared/jump.ts). It lives at the end of the thread,
 * sticky to the bottom of what shows, so it stays above the composer and clear of the messages' layout; each draw puts
 * it back at the end.
 */
import { afterDraw, afterScroll, badge, type Unread } from '../../shared/jump';
import { following } from '../../shared/trayRoom';
import { t, threadView } from './core';
import { ms } from './sidebar';

const unread = new WeakMap<HTMLElement, Unread>();
const boxes = new WeakMap<HTMLElement, HTMLElement>();

/** Reduced motion, from the system or Settings (durations are 0 then): no smooth scroll. */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || !ms('--dur-base');

function boxOf(th: HTMLElement) {
  let box = boxes.get(th);
  if (box) return box;
  box = document.createElement('div');
  box.className = 'jump';
  // Kept at the thread's end by this module, not by the thread's draw (ui/patch.ts).
  box.dataset.own = '';
  box.hidden = true;
  box.innerHTML = '<button type="button" class="jump-btn"><svg class="sym" aria-hidden="true"><use href="#s-up"/></svg><b class="count" aria-hidden="true"></b></button>';
  box.querySelector('button')!.addEventListener('click', () => {
    th.scrollTo({ top: th.scrollHeight, behavior: still() ? 'auto' : 'smooth' });
    set(th, { ...(unread.get(th) ?? { who: '', n: 0 }), n: 0 });
  });
  th.addEventListener('scroll', () => { const u = unread.get(th); if (u) set(th, afterScroll(u, following(threadView(th)))); }, { passive: true });
  boxes.set(th, box);
  return box;
}

function set(th: HTMLElement, u: Unread) {
  const was = unread.get(th);
  unread.set(th, u);
  const box = boxOf(th);
  if (box.parentNode !== th || box !== th.lastChild) th.append(box);
  if (was && was.n === u.n && box.hidden === !u.n) return;
  box.hidden = !u.n;
  const btn = box.querySelector('button')!;
  const label = u.n ? `${t('jump.latest')} · ${t('jump.new', { n: u.n })}` : t('jump.latest');
  btn.setAttribute('aria-label', label);
  btn.dataset.tip = label;
  box.querySelector('.count')!.textContent = badge(u.n);
}

/** Whether the button has the keyboard before a draw takes it out of the thread (put back with `jumpAfterDraw`). */
export function jumpHasFocus(th: HTMLElement) {
  return !!boxes.get(th)?.contains(document.activeElement);
}

/**
 * After a draw of `th`: `added` items came in at the end of conversation `who`, and `follow` took the thread there.
 * `focused` (jumpHasFocus before the draw) gives the keyboard back to the button.
 */
export function jumpAfterDraw(th: HTMLElement, who: string, added: number, follow: boolean, focused = false) {
  set(th, afterDraw(unread.get(th), who, added, follow));
  const btn = boxOf(th).querySelector('button')!;
  if (focused && !boxOf(th).hidden && document.activeElement !== btn) btn.focus({ preventScroll: true });
}
