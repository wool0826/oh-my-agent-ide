// A task id as a chip (T-0487, shared/taskRefs.ts): its card says the title, state, Worker and repository, and a press
// goes to the task. A status line gives the title after it too.
import { linkTaskIds, REF_TONE, refState, type RefState } from '../../shared/taskRefs';
import type { Key } from '../../shared/i18n';
import type { Task } from '../../shared/types';
import { esc, S, sym, t } from './core';
import { addTipCards } from './tip';

const STATE_KEY: Record<RefState, Key> = {
  running: 'task.running', queued: 'task.queued', blocked: 'task.blocked', held: 'st.held', review: 'task.pr_open',
  done: 'task.done', merged: 'task.merged', failed: 'task.failed', cancelled: 'task.cancelled',
};

/** The tasks by id, made again only when the state's task list is a new one (every message of a thread asks). */
let byId: { of: Task[]; map: Map<string, Task> } | null = null;
const known = (id: string): Task | null => {
  if (!S) return null;
  if (byId?.of !== S.tasks) byId = { of: S.tasks, map: new Map(S.tasks.map((x) => [x.id, x])) };
  return byId.map.get(id) ?? null;
};

export interface ChipOpts {
  /** The title after the chip, on one line cut with an ellipsis (a status line). */
  titled?: boolean;
  /** Inside a row that is a button itself: the chip is not a second control to tab to (its press still goes to the task). */
  inert?: boolean;
  /** Ids already titled nearby (a card's lines): those get no title again. The chips drawn are added to it. */
  seen?: Set<string>;
}

/** The chip for a task id, or null for an id the app does not know. */
export function refChip(id: string, o: ChipOpts = {}): string | null {
  const x = known(id);
  if (!x) return null;
  const st = refState(x);
  const keys = o.inert ? '' : ` role="button" tabindex="0" aria-label="${esc(`${x.id} ${x.title}`)}"`;
  const chip = `<span class="tref" data-tref data-st="${st}" data-action="task-ref" data-id="${esc(x.id)}" data-tip-card="tref:${esc(x.id)}"${x.workerId ? ` data-worker="${esc(x.workerId)}"` : ''}${keys}>${esc(x.id)}</span>`;
  const titled = o.titled && !o.seen?.has(x.id);
  o.seen?.add(x.id);
  // Chip and title are one piece: it wraps as one and its title is cut to the line's room. The space between them is
  // for the text read out and copied (the flex gap draws it).
  return titled ? `<span class="tref-w" data-tref>${chip} <span class="tref-t">${esc(x.title)}</span></span>` : chip;
}

/** Escaped text or HTML with each known task id in it as a chip. */
export function refsHtml(html: string, o: ChipOpts = {}): string {
  if (!S) return html;
  // One title per id in a line: "after T-0482 merges · or T-0482 done" names it once.
  const seen = o.seen ?? new Set<string>();
  return linkTaskIds(html, (id) => refChip(id, { ...o, seen }), !o.titled);
}

/** Plain text, escaped, with its task ids as chips and their titles: a status line. */
export const refLine = (text: string, o: ChipOpts = {}) => refsHtml(esc(text), { titled: true, ...o });

/**
 * A row's one status line that names a task or PR, `lead` before it (the repository). Short of room, the lead gives way
 * first, then the title; the id or number stays (T-0664). `text` is plain; the parts around the name shrink on their own.
 */
export function refRow(lead: string, text: string): string {
  const named = esc(text).replace(/PR #\d+/, '</span><span class="ref-pr">$&</span><span>');
  const parts = linkTaskIds(named, (id) => { const c = refChip(id, { titled: true, inert: true }); return c && `</span>${c}<span>`; });
  return `<span class="ref-row"><span class="ref-lead"><span>${esc(lead)}</span> · </span><span class="ref-text"><span>${parts}</span></span></span>`;
}

/** The chip's card: id, Worker, title, then the state and repository. */
export function refCardHtml(id: string): string {
  const x = known(id);
  if (!x) return '';
  const st = refState(x);
  const tone = REF_TONE[st];
  return `<div class="rc-h tref-h"><i class="rc-dot" data-st="${st}"></i><b>${esc(x.id)}</b>${x.workerId ? `<span>${esc(x.workerId)}</span>` : ''}</div>`
    + `<div class="rc-t">${esc(x.title)}</div>`
    + `<div class="rc-f"><span class="pill"${tone ? ` data-tone="${tone}"` : ''}>${esc(t(STATE_KEY[st]))}</span>`
    + `<span class="rc-chip">${sym('s-box')}<span>${esc(x.repo ?? t('general'))}</span></span></div>`;
}

addTipCards((key) => (key.startsWith('tref:') ? refCardHtml(key.slice(5)) : ''));
