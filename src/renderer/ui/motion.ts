/**
 * Motion helpers for the renderer (T-0398): JS timings read the CSS tokens of tokens.css, so a duration changes in one
 * place and reduced motion (durations 0) reaches scripted motion too.
 */
import { durationMs } from '../../shared/motion';

const root = () => getComputedStyle(document.documentElement);

/** A token duration in ms, as it is now: 0 while motion is reduced. */
export function ms(token: string) {
  return durationMs(root().getPropertyValue(token));
}

/** A token easing as a WAAPI `easing` string. */
export function ease(token = '--ease-standard') {
  return root().getPropertyValue(token).trim() || 'linear';
}

/** Reduced motion, from the system (durations are 0 then). */
export function still() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches || !ms('--dur-base');
}

/** The scroll behaviour for a programmatic scroll: smooth unless motion is reduced. */
export function scrollMotion(): ScrollBehavior {
  return still() ? 'auto' : 'smooth';
}

/**
 * Slides `el` from `dx` px to where it is now, on the compositor (translate only): for an element whose position just
 * changed in one step, so the layout around it changes once instead of on every frame.
 */
export function slideFrom(el: Element, dx: number, token = '--dur-slow') {
  const d = ms(token);
  if (!d || Math.abs(dx) < 1 || document.hidden) return;
  el.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: d, easing: ease() });
}

/**
 * Closes `el` up to nothing (its height and block padding, one element) and fades it, with token timing; resolves when
 * it is done. A timer, not the animation's `finished`: that never settles while the window is hidden.
 */
export function fold(el: HTMLElement, token = '--dur-base'): Promise<void> {
  const d = ms(token);
  if (!d || still() || document.hidden) return Promise.resolve();
  el.style.overflow = 'hidden';
  const cs = getComputedStyle(el);
  el.animate([
    { height: cs.height, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 },
  ], { duration: d, easing: ease(), fill: 'forwards' });
  return new Promise((r) => setTimeout(r, d));
}
