// Moving tasks in the sidebar's queue (11B): the row menu, Alt+arrows and P on a focused row, and dragging a row.
// The board's waiting column (14A) is the same line: its cards take the same keys and drag.
// What a move does is shared/queue.ts moveQueued; main applies it (queue:move) and the queue redraws from the state.
import { dropBefore, isHeld, moveQueued, type QueueMove } from '../../shared/queue';
import { queueOrder } from '../../shared/slots';
import type { Task } from '../../shared/types';
import { $, esc, isMac, S, sym, t, task, tryCall, toast } from './core';
import { MENU_SEP, mrow } from './popup';

/** The tasks waiting for a slot, in queue order: the line the rows can be moved in. */
function line(): Task[] {
  return S ? queueOrder(S.tasks, 'slot') : [];
}

/** Whether `move` would change anything for the task `id`. */
export function canMove(id: string, move: QueueMove): boolean {
  const x = task(id);
  return !!x && moveQueued(line(), id, move, x) !== null;
}

/** A focused row is drawn again after the move; the focus stays on it. */
let refocus: string | null = null;

export async function moveTask(id: string, move: QueueMove) {
  if (!canMove(id, move)) return;
  if (document.activeElement?.closest('#side .q-row')) refocus = id;
  const r = await tryCall<boolean>('queue:move', id, move);
  if (!r.ok) toast(r.error, true);
  // Refused (the line changed meanwhile): nothing is drawn again, so nothing takes the focus back later.
  if (!r.ok || !r.v) refocus = null;
}

/** The user's go for a held task, or every held one ('*') (T-0400). */
export async function startHeld(id: string) {
  const r = await tryCall<number>('queue:start', id);
  if (!r.ok) toast(r.error, true);
}

/** The held task's start button, icon only, for a queue row (`cls`: the row's button classes). */
export function startHeldButton(x: Task, cls: string) {
  const label = t('side.qStart');
  return `<button type="button" class="${cls}" data-action="queue-start" data-id="${esc(x.id)}" data-tip="${esc(label)}" aria-label="${esc(`${label}: ${x.title}`)}">${sym('s-play')}</button>`;
}

/** "Start now" for a task held near the usage limit (T-0579): it starts as soon as a slot is free. */
export async function startNow(id: string) {
  const r = await tryCall<boolean>('queue:startNow', id);
  if (!r.ok) toast(r.error, true);
}

/** Its button, icon only, for a queue row or card. */
export function startNowButton(x: Task, cls: string) {
  const label = t('side.qStartNow');
  return `<button type="button" class="${cls}" data-action="queue-start-now" data-id="${esc(x.id)}" data-tip="${esc(label)}" aria-label="${esc(`${label}: ${x.title}`)}">${sym('s-play')}</button>`;
}

/** After the sidebar is drawn: the row that had the focus before its move gets it back. */
export function afterQueueDrawn() {
  if (dragging) markDrag();
  if (!refocus) return;
  const el = document.querySelector<HTMLElement>(`#side .q-row[data-id="${CSS.escape(refocus)}"] .row-main`);
  if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); refocus = null; }
}

const keys = (...k: string[]) => (isMac ? k.join('') : k.join('+'));

/** The row menu: start next, to the top, pin, cancel. A move that would change nothing is shown off. */
export function queueMenuHtml(id: string) {
  const x = task(id);
  const item = (move: 'next' | 'top' | 'pin', icon: string, label: string, key = '') =>
    mrow({ label, icon, action: 'queue-move', attrs: ` data-id="${esc(id)}" data-v="${move}"`, key, disabled: !canMove(id, move), close: true });
  // A held task (T-0400) starts on the user's go: that comes first, in place of Start next.
  const first = x && isHeld(x)
    ? mrow({ label: t('side.qStart'), icon: 's-play', action: 'queue-start', attrs: ` data-id="${esc(id)}"`, close: true })
    : item('next', 's-play', t('side.qNext'));
  return first
    + item('top', 's-up', t('side.qTop'), isMac ? '⇧⌥↑' : keys('Alt', 'Shift', '↑'))
    + item('pin', 's-pin', t(x?.queuePinned ? 'side.qUnpin' : 'side.qPin'), 'P')
    + MENU_SEP + mrow({ label: t('cancel.task'), icon: 'e-cancel', action: 'task-cancel', attrs: ` data-id="${esc(id)}"`, danger: true, close: true });
}

/** Alt+Up/Down, Alt+Shift+Up and P on a focused queue row. Says whether the key was taken. */
export function queueKeys(e: KeyboardEvent): boolean {
  const row = (e.target as HTMLElement).closest<HTMLElement>('#side .q-row[data-id], #board-main .bcard[data-ctx="queue"][data-id]');
  if (!row || e.ctrlKey || e.metaKey) return false;
  const id = row.dataset.id!;
  let move: QueueMove | null = null;
  if (e.altKey && e.key === 'ArrowUp') move = e.shiftKey ? 'top' : 'up';
  else if (e.altKey && !e.shiftKey && e.key === 'ArrowDown') move = 'down';
  else if (!e.altKey && !e.shiftKey && e.code === 'KeyP') move = 'pin';
  if (!move) return false;
  e.preventDefault();
  e.stopPropagation();
  void moveTask(id, move);
  return true;
}

// Dragging: the rows may be drawn again while a row is dragged, so the drag keeps ids and finds the rows each time.
// The drop line is its own element over the page.

/** `board`: dragged on the board's waiting column, else in the sidebar's queue. */
interface Drag { id: string; x: number; y: number; on: boolean; before: string | null | undefined; ok: boolean; board: boolean }
let dragging: Drag | null = null;

const ROWS = { side: '#side .q-line .q-row[data-id]', board: '#board-main .q-board .bcard.q-card[data-id]' };

/** The rows of the line, top to bottom, where the drag is. */
function lineRows() {
  return [...document.querySelectorAll<HTMLElement>(dragging?.board ? ROWS.board : ROWS.side)];
}

function markDrag() {
  for (const r of document.querySelectorAll('#side .q-row.drag, #board-main .bcard.drag')) r.classList.remove('drag');
  document.querySelector('#board-main .bcol[data-col="wait"]')?.classList.toggle('drop', !!dragging?.on && dragging.board);
  if (!dragging?.on) return;
  const sel = dragging.board ? `#board-main .bcard[data-ctx="queue"][data-id="${CSS.escape(dragging.id)}"]` : `#side .q-row[data-id="${CSS.escape(dragging.id)}"]`;
  document.querySelector(sel)?.classList.add('drag');
}

function dropLine(): HTMLElement {
  let el = document.getElementById('q-drop');
  if (!el) {
    el = document.createElement('div');
    el.id = 'q-drop';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function onMove(e: PointerEvent) {
  const d = dragging;
  if (!d) return;
  if (!d.on) {
    if (Math.abs(e.clientY - d.y) < 4 && Math.abs(e.clientX - d.x) < 4) return;
    d.on = true;
    document.body.classList.add('q-dragging');
  }
  markDrag();
  const rows = lineRows();
  const box = rows.map((r) => ({ id: r.dataset.id!, el: r, rect: r.getBoundingClientRect() }));
  const before = dropBefore(box.map((b) => ({ id: b.id, top: b.rect.top, height: b.rect.height })), e.clientY);
  const x = task(d.id);
  const held = !box.some((b) => b.id === d.id);
  d.before = before;
  d.ok = !held && !!x && moveQueued(line(), d.id, { before }, x) !== null;
  const el = dropLine();
  const at = before === null ? box[box.length - 1] : box.find((b) => b.id === before);
  // A move to where the row already is shows nothing; one the queue refuses (a task held by a merge) shows red.
  if (!at || (!d.ok && !held)) { el.hidden = true; return; }
  const y = before === null ? at.rect.bottom : at.rect.top;
  el.hidden = false;
  el.classList.toggle('bad', held);
  el.style.left = `${at.rect.left + 8}px`;
  el.style.width = `${at.rect.width - 16}px`;
  el.style.top = `${y - 1}px`;
}

function endDrag(drop: boolean) {
  const d = dragging;
  dragging = null;
  document.removeEventListener('pointermove', onMove, true);
  document.removeEventListener('pointerup', onUp, true);
  document.removeEventListener('pointercancel', onCancel, true);
  document.removeEventListener('keydown', onKey, true);
  document.body.classList.remove('q-dragging');
  const el = document.getElementById('q-drop');
  if (el) el.hidden = true;
  markDrag();
  if (!d?.on) return;
  // The click that ends a drag does not open the row.
  document.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', swallow, true));
  if (drop && d.ok && d.before !== undefined) void moveTask(d.id, { before: d.before });
}
const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
const onUp = () => endDrag(true);
const onCancel = () => endDrag(false);
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endDrag(false); } };

/**
 * A row of the queue, or a card of the board's line, follows the pointer once it moves a few pixels with the button
 * down; Escape drops nothing.
 */
export function bindQueueDrag() {
  $('#side').addEventListener('pointerdown', (e) => startDrag(e, '.q-row[data-id]', '.row-acts', false));
  $('#board-main').addEventListener('pointerdown', (e) => startDrag(e, '.bcard.q-card[data-id]', '.bacts', true));
}

function startDrag(e: PointerEvent, rowSel: string, actsSel: string, board: boolean) {
  const row = (e.target as HTMLElement).closest<HTMLElement>(rowSel);
  if (!row || e.button !== 0 || (e.target as HTMLElement).closest(actsSel)) return;
  dragging = { id: row.dataset.id!, x: e.clientX, y: e.clientY, on: false, before: undefined, ok: false, board };
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onCancel, true);
  document.addEventListener('keydown', onKey, true);
}
