// The parts every view is made of: its header with the title, and what shows in place of an empty list.
import { esc, sym } from './core';
import type { MatchPart } from '../../shared/quickInput';

/** A view's header: its title, then `rest` (ready markup). */
export const viewHead = (title: string, rest = '', cls = '') => `<div class="vhead${cls && ` ${cls}`}"><b role="heading" aria-level="1">${esc(title)}</b>${rest}</div>`;

/** Nothing here: an icon with a title, then `rest` (ready markup: what to do about it). */
export const emptyView = (icon: string, title: string, rest = '') => `<div class="empty-view">${sym(icon)}<b>${esc(title)}</b>${rest}</div>`;

/** A found row's text, bold where it matches what was looked for (matchParts). */
export const markedHtml = (parts: MatchPart[]) => parts.map((p) => (p.hit ? `<b class="hl">${esc(p.text)}</b>` : esc(p.text))).join('');

/** Nothing here, said in one quiet line. */
export const emptyLine = (text: string) => `<div class="empty-view"><span>${esc(text)}</span></div>`;
