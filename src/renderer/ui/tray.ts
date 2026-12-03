// The tray of decisions over a composer (T-0254): it grows up from the composer when a card comes and folds back
// down once the last one is answered. The phases are in shared/decisionTray.ts; the motion is the CSS of .dtray
// (grid rows 0fr -> 1fr), off under prefers-reduced-motion.
import { trayPhase, type TrayPhase } from '../../shared/decisionTray';

const phases = new WeakMap<HTMLElement, TrayPhase>();
const timers = new WeakMap<HTMLElement, number>();
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Folding ends here: the tray is emptied and leaves the layout. */
function close(el: HTMLElement) {
  if (phases.get(el) !== 'closing') return;
  phases.set(el, trayPhase('closing', 'end'));
  window.clearTimeout(timers.get(el));
  el.hidden = true;
  el.classList.remove('open');
  el.firstElementChild!.innerHTML = '';
}

/**
 * Shows the tray with what `draw` puts in its inner box, or folds it when `on` is false (the cards it had stay while
 * it folds). `el` is the .dtray; its first child holds the content.
 */
export function setTray(el: HTMLElement, on: boolean, draw: (box: HTMLElement) => void) {
  const was = phases.get(el) ?? 'closed';
  const now = trayPhase(was, on ? 'items' : 'empty');
  phases.set(el, now);
  if (now === 'open') {
    window.clearTimeout(timers.get(el));
    draw(el.firstElementChild as HTMLElement);
    el.removeAttribute('inert');
    if (was === 'open') return;
    el.hidden = false;
    // From its folded height: the layout takes it in at 0fr first, so the rows grow.
    void getComputedStyle(el).gridTemplateRows;
    el.classList.add('open');
    return;
  }
  if (now !== 'closing' || was === 'closing') return;
  el.setAttribute('inert', '');
  el.classList.remove('open');
  // Nothing moves when motion is off or the tray is not on screen: it closes at once.
  if (still() || !el.offsetParent) { close(el); return; }
  el.addEventListener('transitionend', function end(e) {
    // Its rows, not the margin that moves with them and may end a moment sooner.
    if (e.target !== el || e.propertyName !== 'grid-template-rows') return;
    el.removeEventListener('transitionend', end);
    close(el);
  });
  // A transition that never runs (the view hidden meanwhile) still ends the fold.
  timers.set(el, window.setTimeout(() => close(el), 1000));
}
