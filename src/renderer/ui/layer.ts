/**
 * The focus follows a layer (Settings, the palette, a dialog): where it was is remembered when the layer opens,
 * and it goes back there when the layer closes.
 */
import { focusSelector } from '../../shared/focusKey';
import { quietly } from './tip';

interface Back { el: HTMLElement; sel: string | null }

const backs = new Map<string, Back | null>();

/** The layer `name` is about to open. A second call while it is open (a redraw) changes nothing. */
export function layerOpen(name: string) {
  if (backs.has(name)) return;
  const el = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  backs.set(name, el ? { el, sel: focusSelector(el.tagName, el.dataset) } : null);
}

/** A layer is open (any of them). */
export const layersOpen = () => backs.size > 0;

const shown = (x: HTMLElement) => x.isConnected && !!x.getClientRects().length;

/**
 * The layer `name` is gone. The focus returns to where it was; after a redraw, to the control that took that
 * place; and when that is gone too, to the composer on screen rather than nowhere.
 */
export function layerClose(name: string, restore = true) {
  if (!backs.has(name)) return;
  const b = backs.get(name);
  backs.delete(name);
  if (!restore || !b) return;
  const again = b.sel ? [...document.querySelectorAll<HTMLElement>(b.sel)].find(shown) : null;
  const composer = [...document.querySelectorAll<HTMLElement>('#chat-input, #ws-input')].find(shown);
  (shown(b.el) ? b.el : again ?? composer)?.focus({ preventScroll: true });
}

/**
 * Moves the focus to the first of `sels` that is on screen and can take it: where the user goes on once the control that
 * had it is gone (a form closed, a row archived). False when none is there: the focus stays as it is.
 */
export function focusFirst(...sels: string[]): boolean {
  for (const sel of sels) {
    const el = [...document.querySelectorAll<HTMLElement>(sel)].find((x) => shown(x) && !x.matches(':disabled'));
    if (el) { el.focus({ preventScroll: true }); return true; }
  }
  return false;
}

/** The focus is nowhere: the control that had it is gone. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body;

/** The focus is in something that lies over `root`: a menu, a colour picker, a dialog. What is behind it is all in #win. */
export function focusOver(root: HTMLElement): boolean {
  const at = document.activeElement;
  return !focusLost() && at instanceof HTMLElement && shown(at) && !root.contains(at) && !document.getElementById('win')?.contains(at);
}

/** Moves the focus into a layer that has just been drawn, unless it is in there already. */
export function layerFocus(root: HTMLElement, first: HTMLElement | null | undefined) {
  if (root.contains(document.activeElement) && document.activeElement !== root) return;
  quietly(() => first?.focus({ preventScroll: true }));
}
