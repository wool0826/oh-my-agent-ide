// Which decision cards the window shows and since when, so that a card just shown takes no answer yet (T-0629). The rule
// is shared/decisionLock.ts; every answer goes through answerDropped() in actions/decisions.ts, whatever pressed it.
import { answerLocked, cardsSig, LOCK_MS, shownSince, type Shown } from '../../shared/decisionLock';

/** Where cards are answered: the two trays, Today's rows, and the picture viewer that answers for its card. */
const PLACES = '#chat-tray, #ws-tray, #today-main, #dlg';
const CARDS = '.dec, .shot-view:has([data-action="answer"])';

const places = new Map<HTMLElement, Shown>();

/** When the press going on began; null between presses. A held key repeats the press it began with. */
let pressAt: number | null = null;

/** The cards of a place that can be seen: not in a folded tray, a view put away, or under a dialog. */
function seen(place: HTMLElement) {
  const cards = [...place.querySelectorAll<HTMLElement>(CARDS)].filter((c) => c.checkVisibility());
  if (!cards.length) return cards;
  const over = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].filter((x) => x.checkVisibility());
  return over.length ? cards.filter((c) => over.some((x) => x.contains(c))) : cards;
}

function start(place: HTMLElement, s: Shown) {
  places.set(place, s);
  // For the e2e flows, which wait for it as a reader would.
  place.dataset.fresh = '';
  setTimeout(() => { if (places.get(place) === s || !places.has(place)) delete place.dataset.fresh; }, LOCK_MS);
}

/** Notes what every place shows now; what differs from the last look was shown now. */
function look() {
  const now = performance.now();
  for (const place of document.querySelectorAll<HTMLElement>(PLACES)) {
    const was = places.get(place);
    const sig = cardsSig(seen(place).map((c) => {
      const answer = c.querySelector<HTMLElement>('[data-action="answer"]');
      return { id: c.id || `${answer?.dataset.id}/${answer?.dataset.val}`, open: c.classList.contains('sel'), sends: !!c.querySelector('[data-action="dec-send"]') };
    }));
    const s = shownSince(was, sig, now);
    if (!s) places.delete(place);
    else if (s !== was) start(place, s);
  }
}

/** The app itself puts the focus on a card (Next, a notification): it counts as shown now, even if it was open. */
export function cardReached(card: Element | null) {
  look();
  const place = card?.closest<HTMLElement>(PLACES);
  const s = place && places.get(place);
  if (s) start(place, { ...s, at: performance.now() });
}

/** Whether this press on `el` would answer a card just shown. It is dropped then: nothing answers it later. */
export function answerDropped(el: Element, e: Event): boolean {
  look();
  const place = el.closest<HTMLElement>(PLACES);
  if (!place || !answerLocked(places.get(place), pressAt ?? performance.now())) return false;
  e.preventDefault();
  return true;
}

export function initDecisionLock() {
  const down = (e: Event) => { if (!(e as KeyboardEvent).repeat) pressAt = e.timeStamp; };
  // The click a press ends with comes right after it.
  const up = () => { setTimeout(() => { pressAt = null; }, 0); };
  for (const n of ['pointerdown', 'keydown']) document.addEventListener(n, down, true);
  for (const n of ['pointerup', 'pointercancel', 'keyup']) document.addEventListener(n, up, true);
  window.addEventListener('blur', up);
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  look();
}
