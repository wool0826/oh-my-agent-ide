// The parts every view is made of: its header with the title, and what shows in place of an empty list.
import { esc, sym } from './core';

/** A view's header: its title, then `rest` (ready markup). */
export const viewHead = (title: string, rest = '', cls = '') => `<div class="vhead${cls && ` ${cls}`}"><b role="heading" aria-level="1">${esc(title)}</b>${rest}</div>`;

/** Nothing here: an icon with a title, then `rest` (ready markup: what to do about it). */
export const emptyView = (icon: string, title: string, rest = '') => `<div class="empty-view">${sym(icon)}<b>${esc(title)}</b>${rest}</div>`;

/** Nothing here, said in one quiet line. */
export const emptyLine = (text: string) => `<div class="empty-view"><span>${esc(text)}</span></div>`;
