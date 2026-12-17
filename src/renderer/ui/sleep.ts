// "Sleep when done" in the window: the toolbar's moon toggle and, while it counts down, a toast with the time left and ✕.
import { countdownText } from '../../shared/autoSleep';
import { $, call, dropToastId, S, t, toast } from './core';
import { setTip } from './tip';

let ticker: number | null = null;

/** The countdown, a sticky toast of the shared kind (C17): its bar runs out with it, its ✕ turns sleep off. */
function countdown(): boolean {
  const until = S?.sleep?.until ?? null;
  if (until === null) { dropToastId('sleep-toast'); return false; }
  toast(t('sleep.countdown', { t: countdownText(until - Date.now()) }), false, undefined, 'sleep', { id: 'sleep-toast', until, close: { label: t('sleep.cancel'), run: () => void setSleep(false) } });
  return true;
}

/** Draws the toggle and the countdown from the state; the countdown's text moves on once a second. */
export function renderSleep() {
  const armed = !!S?.sleep?.armed;
  const b = $('#sleep-btn');
  const tip = armed ? t('sleep.on') : t('sleep.toggle');
  b.setAttribute('aria-pressed', String(armed));
  b.setAttribute('aria-label', t('sleep.toggle'));
  setTip(b, tip);
  const shown = countdown();
  if (shown && ticker === null) ticker = window.setInterval(() => { if (!countdown() && ticker !== null) { clearInterval(ticker); ticker = null; } }, 1000);
  if (!shown && ticker !== null) { clearInterval(ticker); ticker = null; }
}

/** The toggle, or the countdown's ✕ (which turns it off). */
export async function setSleep(on: boolean) {
  await call('sleep:set', on);
}
