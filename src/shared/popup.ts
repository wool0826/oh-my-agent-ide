/**
 * The popups' shared rules and markup (design system, "Popups"): the rows of a menu, the key caps, the parts of a
 * dialog, a toast's lifetime, and what closes a popup that is not modal.
 */
import { tipKeys } from './tip';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A shortcut as key caps, one per key: "Ctrl+Shift+E" is three, "⇧⌥↑" is three. Nothing for no key. */
export function capsHtml(key: string): string {
  const keys = tipKeys(key);
  return keys.length ? `<kbd class="kc">${keys.map((k) => `<b>${esc(k)}</b>`).join('')}</kbd>` : '';
}

/**
 * One row of a menu. Its columns, in order: the icon, the label, a tag, a quiet second text, the shortcut, the tick.
 * `icon`, `tag` and `tick` are ready markup; `attrs` is ready attribute text that starts with a space.
 */
export interface MenuRow {
  label: string;
  icon?: string;
  action?: string;
  attrs?: string;
  tag?: string;
  sub?: string;
  key?: string;
  danger?: boolean;
  disabled?: boolean;
  role?: 'menuitem' | 'menuitemradio' | 'option';
  /** Set (true or false) on a row that can be the chosen one: it then keeps room for the tick. */
  checked?: boolean;
  tick?: string;
  /** The menu closes when the row is used. */
  close?: boolean;
}

export function menuRowHtml(o: MenuRow): string {
  const role = o.role ?? 'menuitem';
  const state = o.checked === undefined ? '' : role === 'option' ? ` aria-selected="${o.checked}"` : ` aria-checked="${o.checked}"`;
  return `<button type="button" class="menu-item${o.danger ? ' is-danger' : ''}" role="${role}"${state}${o.action ? ` data-action="${esc(o.action)}"` : ''}${o.attrs ?? ''}${o.disabled ? ' disabled' : ''}${o.close ? ' data-close' : ''}>`
    + `${o.icon ?? ''}<span>${esc(o.label)}</span>${o.tag ?? ''}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}${o.key ? capsHtml(o.key) : ''}${o.checked === undefined ? '' : o.tick ?? ''}</button>`;
}

/** The block above a menu's rows: a quiet label over its value (ready markup). */
export function menuHeadHtml(label: string, value: string): string {
  return `<div class="menu-hd"><small>${esc(label)}</small>${value}</div>`;
}

/**
 * A dialog's header: what leads (an icon tile or an avatar, ready markup), the title, a quiet figure beside it, then
 * at the far end the tools and the close button (ready markup). A dialog that asks (alertdialog) has no close button.
 */
export interface DlgHead { id: string; title: string; lead?: string; meta?: string; tools?: string; close?: string; mono?: boolean; cls?: string }

export function dlgHeadHtml(o: DlgHead): string {
  const end = o.tools || o.close ? `<span class="gap"></span>${o.tools ?? ''}${o.close ?? ''}` : '';
  return `<header class="pp-hd${o.cls ? ` ${esc(o.cls)}` : ''}">${o.lead ?? ''}<h2 id="${esc(o.id)}"${o.mono ? ' class="mono"' : ''}>${esc(o.title)}</h2>${o.meta ? `<small>${esc(o.meta)}</small>` : ''}${end}</header>`;
}

/** An event that may close a popup that is not modal (a menu, a list, a picker). */
export type PopEvent =
  | { type: 'pointerdown'; inside: boolean; onOwner: boolean }
  | { type: 'scroll'; inside: boolean; movesOwner: boolean }
  | { type: 'resize'; follows?: boolean };

/**
 * Whether the event closes the popup. A press on the owner is the owner's to answer (it toggles); a scroll counts
 * only when it moves the owner; a resize closes all but a popup that follows its owner. Escape is not here: the window's one Escape handler closes the top layer and gives
 * the focus back.
 */
export function popCloses(e: PopEvent): boolean {
  if (e.type === 'pointerdown') return !e.inside && !e.onOwner;
  if (e.type === 'scroll') return !e.inside && e.movesOwner;
  return !e.follows;
}

export const TOAST_MS = 3000;
export const TOAST_ACTION_MS = 6000;
/** How long a two-step button waits for its second press (C2): as long as an Undo toast offers its undo. */
export const SURE_MS = TOAST_ACTION_MS;

/** How long a toast stays: an error until it is closed (0), one with an action longer than a plain one. */
export function toastLife(err: boolean, action: boolean): number {
  return err ? 0 : action ? TOAST_ACTION_MS : TOAST_MS;
}

/** A box on the screen: its top edge and its left and right sides. */
export type Span = { top: number; left: number; right: number };

/**
 * Where the toasts stand (T-0396, audit L7): `gap` above the composer in sight, or above the decisions tray over it
 * when that is open, centred on the composer's column, and at most as wide as keeps them `gap` inside the window
 * (`width`: the stylesheet's own limit); null without a composer in sight (the stylesheet's place).
 */
export function toastSpot(win: { w: number; h: number }, composer: Span | null, tray: Span | null, gap: number, width: number): { bottom: number; left: number; width: number } | null {
  if (!composer) return null;
  const top = Math.min(composer.top, tray?.top ?? Infinity);
  const left = Math.round((composer.left + composer.right) / 2);
  return { bottom: Math.round(win.h - top + gap), left, width: Math.max(0, Math.min(width, 2 * (left - gap), 2 * (win.w - left - gap))) };
}
