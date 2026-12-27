// Going to something from anywhere in the window: the message field, a Worker, a result, a task, the next waiting
// decision, and the inbox when Away mode ends.
import { revealInPanel } from '../../shared/panelWidth';
import { decisionCard, markDecision, renderChatInspector, renderChatTray } from './chat';
import { cardReached } from './decisionLock';
import { $, S, t, toast, ui } from './core';
import { go } from './history';
import { setAwayOn } from './away';
import { scrollMotion } from './motion';
import { closeDrawer, togglePanel } from './sidebar';
import { syncViewerWidth } from './resize';
import { waitingStop } from './panes';
import { refJump } from '../../shared/taskRefs';
import { renderWorkerInspector } from './workers';
import { act } from './act';

/**
 * The message field of the view: the open Worker's in the Worker view, the Dispatcher's otherwise (the chat is shown
 * for it). An open drawer closes, so it does not cover the field.
 */
export function focusComposer() {
  closeDrawer(false);
  if (ui.view === 'worker' && ui.wOpen) { $('#ws-input').focus(); return; }
  if (ui.view !== 'chat') go({ view: 'chat' });
  $('#chat-input').focus();
}

export function openWorker(id: string) {
  if (!id) return;
  ui.qSel = null;
  go({ view: 'worker', wSel: id, wOpen: true });
}

/** Bring a card into view and flash it once. */
export function flashCard(card: HTMLElement | null) {
  card?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
  card?.classList.remove('flash'); void card?.offsetWidth; card?.classList.add('flash');
}

/** A decision's card, wherever it shows: selected, in view and with the focus, so its keys work at once. */
export function gotoDecision(id: string) {
  // In the view of the Worker that asks, its own panel shows the card.
  const here = ui.view === 'worker' && ui.wOpen && !!document.getElementById(`wdec-${id}`);
  if (!here) {
    // The card is in the tray over the Dispatcher's composer.
    go({ view: 'chat' });
    renderChatTray();
    markDecision(id);
    const card = decisionCard(id);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest' });
  }
  const at = document.getElementById(`${here ? 'wdec' : 'dec'}-${id}`);
  cardReached(at);
  flashCard(at);
}

/**
 * A task-end notification was clicked: its result card in the inbox, newest first. When the card is gone (cleared,
 * or on a later page), the task's Worker instead.
 */
export function gotoResult(taskId: string) {
  ui.insTab = 'inbox';
  if (ui.insMin) togglePanel('ins');
  go({ view: 'chat' });
  renderChatInspector();
  const card = document.querySelector<HTMLElement>(`#chat-ins .res[data-task="${CSS.escape(taskId)}"]`);
  if (card) return flashCard(card);
  const w = S?.tasks.find((x) => x.id === taskId)?.workerId;
  if (w) openWorker(w);
}

/** A task id's chip was pressed (T-0487): its Worker or its own waiting card, with the task's card flashed once. False: nowhere to go. */
export function jumpToTask(id: string): boolean {
  const x = S?.tasks.find((y) => y.id === id);
  const j = x ? refJump(x) : null;
  if (!j) return false;
  if (j.to === 'queued') { ui.qSel = id; go({ view: 'worker', wSel: null, wOpen: false }); } else openWorker(j.id);
  renderWorkerInspector();
  // A closed right sidebar sits just past the window's edge: scrolling to its card would slide the window (T-0560).
  if (revealInPanel(ui)) flashCard(document.querySelector<HTMLElement>(`#wk-ins .qcard[data-task="${CSS.escape(id)}"]`) ?? document.querySelector<HTMLElement>('#wk-ins .group.kv'));
  return true;
}

/** Away mode on or off by the user (T-0316). Turned off, the digest of what happened leads the inbox, which is shown. */
export async function switchAway(on: boolean, behind = false) {
  await setAwayOn(on);
  if (on) return;
  ui.insTab = 'inbox';
  // Behind Settings or a dialog the screen stays as it is; the inbox leads with the digest when it shows.
  if (behind) { syncViewerWidth(); return; }
  if (ui.insMin) togglePanel('ins');
  go({ view: 'chat' });
  renderChatInspector();
}

/**
 * Next (dir 1) or previous (dir -1) waiting decision: its card is selected and takes the focus, in the inbox (the
 * drawer opens when the window is narrow) or in the asking Worker's own panel. With nothing waiting, a toast says so.
 */
export function goWaiting(dir: 1 | -1) {
  const id = waitingStop(dir);
  if (!id) { toast(t('next.none'), false, undefined, 'done'); return; }
  ui.decSel = id;
  const row = document.createElement('i');
  row.dataset.action = 'goto-decision';
  row.dataset.id = id;
  void act(row, new Event('click'));
}
