/**
 * Row lists that are one Tab stop (T-0398, UI audit C8): the left sidebar, the Bots view and the Memory list move
 * among their rows with ↑/↓, Home and End, as the right sidebar and the board do (shared/insPanes.ts listStep: they stop
 * at the ends). Tab comes back to the row last focused, else the selected one, else the first. Arrows only move the
 * focus here: a row opens with Enter or a click, since opening one leaves the view.
 */
import { imeKey } from '../../shared/ime';
import { listStep } from '../../shared/insPanes';

const ROOTS = ['#side', '#bots-main', '#mem-list'];
const ROW = ':is(.row, .li, .hit)[role="button"]';

/** The row last focused in each list, by what it does, so a redraw keeps its Tab stop. */
const last = new Map<string, string>();

const key = (el: HTMLElement) => `${el.dataset.action ?? ''}|${el.dataset.id ?? el.dataset.v ?? ''}`;
const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(ROW)].filter((x) => !!x.offsetParent || x === document.activeElement);
const rootOf = (el: Element) => ROOTS.map((q) => el.closest<HTMLElement>(q)).find(Boolean) ?? null;

/** Gives the list one Tab stop: the row focused or last focused, else the selected one, else the first. */
export function rove(root: HTMLElement) {
  const all = rows(root);
  if (!all.length) return;
  const k = last.get(root.id);
  const stop = all.find((x) => x === document.activeElement) ?? all.find((x) => key(x) === k)
    ?? all.find((x) => x.classList.contains('sel') || x.getAttribute('aria-current') === 'true') ?? all[0]!;
  for (const x of all) { const want = x === stop ? 0 : -1; if (x.tabIndex !== want) x.tabIndex = want; }
}

/** ↑/↓, Home and End on a row of one of these lists. True when the key was used. */
export function roveKey(e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || imeKey(e)) return false;
  const el = e.target as HTMLElement;
  if (!el.matches?.(ROW)) return false;
  const root = rootOf(el);
  if (!root) return false;
  const all = rows(root);
  const to = listStep(all.length, all.indexOf(el), e.key);
  if (to === null) return false;
  e.preventDefault();
  const next = all[to]!;
  for (const x of all) x.tabIndex = x === next ? 0 : -1;
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
  return true;
}

/** Keeps each list at one Tab stop through every redraw, and notes the row the focus goes to. */
export function bindRove() {
  for (const q of ROOTS) {
    const root = document.querySelector<HTMLElement>(q);
    if (!root) continue;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; rove(root); });
    }).observe(root, { childList: true, subtree: true });
    root.addEventListener('focusin', (e) => {
      const row = (e.target as HTMLElement).closest?.<HTMLElement>(ROW);
      if (row && root.contains(row)) { last.set(root.id, key(row)); rove(root); }
    });
    rove(root);
  }
}
