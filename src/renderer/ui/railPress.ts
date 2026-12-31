// A press on a button of the right sidebar's rail (T-0229, T-0256), and a double press on Files, which goes back to its
// list (T-0874). What a press does is in shared/insRail.ts (railPress).
import { HOLD_MS, TWICE_MS, type InsTab, railPress } from '../../shared/insRail';
import { renderChatInspector } from './chat';
import { $, swapIn, ui } from './core';
import { recheckFiles } from './files';
import { viewerBack, viewing } from './fileView';
import { togglePanel } from './sidebar';

let last: { v: InsTab; at: number } | null = null;
/** Ends the wait of a held close, without closing. */
let drop = () => {};

/** Puts the panel away unless a second press comes; one already on its way down (a mouse button, Space) is waited for. */
function hold(v: InsTab) {
  const file = viewing();
  const close = () => {
    drop();
    // Not over a file opened meanwhile.
    if (!ui.insMin && ui.insTab === v && viewing() === file) togglePanel('ins');
  };
  let timer = window.setTimeout(close, HOLD_MS);
  const down = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key !== 'Enter' && e.key !== ' ' : (e as PointerEvent).button !== 0) return;
    if (!(e.target as Element | null)?.closest?.(`#ins-tab-${v}`)) return;
    clearTimeout(timer);
    timer = window.setTimeout(close, TWICE_MS);
  };
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('keydown', down, true);
  drop = () => {
    clearTimeout(timer);
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('keydown', down, true);
    drop = () => {};
  };
}

function open(v: InsTab) {
  ui.insTab = v;
  if (v === 'files') recheckFiles();
  ui.memoDel = null;
  if (ui.insMin) togglePanel('ins');
  renderChatInspector();
  swapIn($('#chat-ins'));
}

/** `at`: the press's own time (its event's), so a slow draw after the first press does not part the two. */
export function pressRail(v: InsTab, at: number) {
  drop();
  const shown = ui.insMin ? null : ui.insTab;
  const does = railPress(v, shown, last?.v === v ? at - last.at : null);
  last = { v, at };
  if (does === 'hold') hold(v);
  else if (does === 'close') togglePanel('ins');
  else if (does === 'open') open(v);
  else {
    // The first press may have put the panel away already (a slow double press).
    if (shown !== v) open(v);
    viewerBack();
    document.querySelector('#chat-ins .ins-body')?.scrollTo({ top: 0, behavior: 'instant' });
  }
}
