// The turns of a Worker's conversation folded and opened by their heads (T-0258): what the user chose stays per Worker
// while the window is open. The rules are in shared/workerTimeline.ts; ui/workers.ts draws the turns.
const chosen = new Map<string, Map<string, boolean>>();

/** Whether the user opened (true) or folded (false) a turn, or left it as it comes. */
export const turnChosen = (wid: string, key: string) => chosen.get(wid)?.get(key);

function setOpen(sec: HTMLElement, open: boolean, keep = true) {
  const head = sec.querySelector<HTMLElement>(':scope > .turn-h');
  const body = sec.querySelector<HTMLElement>(':scope > .turn-b');
  if (!head || !body) return;
  head.setAttribute('aria-expanded', String(open));
  body.hidden = !open;
  const { wid, key } = sec.dataset;
  if (!keep || !wid || !key) return;
  const m = chosen.get(wid) ?? new Map<string, boolean>();
  m.set(key, open);
  chosen.set(wid, m);
}

/** A turn's head pressed: the turn folds or opens. */
export function toggleTurn(head: HTMLElement) {
  const sec = head.closest<HTMLElement>('.turn');
  if (sec) setOpen(sec, head.getAttribute('aria-expanded') !== 'true');
}

/** Something to be shown in a folded turn (a match found, a bookmark's line): its turn opens, not as the user's choice. */
export function openTurnOf(el: Element) {
  const sec = el.closest<HTMLElement>('.turn');
  if (sec?.querySelector(':scope > .turn-b')?.hasAttribute('hidden')) setOpen(sec, true, false);
}
