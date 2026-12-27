// The user's own words on a decision card (T-0682): what is typed in a card's field is kept with the decision in main,
// so it outlives a redraw, another view and a restart. It is never in the card's html: typing draws no card again.
import { optionPress, partPick, partWords } from '../../shared/opinion';
import type { Decision } from '../../shared/types';
import { S, tryCall, ui } from './core';

/** Words main does not have yet, by field: `id`, or `id:part` for a question of a card with several. */
const typed = new Map<string, string>();
/** Those of them not sent to main yet. */
const unsaved = new Set<string>();
const SAVE_MS = 400;
let timer = 0;

const keyOf = (id: string, q?: string | number) => (q === undefined ? id : `${id}:${q}`);
const decisionOf = (id: string) => S?.decisions.find((d) => d.id === id && d.status === 'pending');

/** A card whose options and words go together; what is written on a permission, a plan or a bot is its answer alone. */
const takesWords = (d: Pick<Decision, 'source'>) => d.source === 'question' || d.source === 'dispatcher';

/** What main holds for a field: a question's words, else the card's (its one question's, or its summary's note). */
function stored(key: string): string {
  const [id, q] = key.split(':');
  const d = decisionOf(id!);
  const p = q === undefined ? null : d?.parts?.[Number(q)];
  return (p ? p.say ?? partWords(p) : q === undefined ? d?.say : '') ?? '';
}

/** What the user has written on a card, or on question `q` of it, as it stands. */
export const wordsOn = (id: string, q?: string | number) => { const k = keyOf(id, q); return typed.get(k) ?? stored(k); };

/** The attributes that make a text field a card's: of question `part`, of the summary (null), or of the one question. */
export const wordsAttrs = (id: string, part?: number | null) => `data-opinion="${id}"${part === undefined ? '' : part === null ? ' data-note' : ` data-q="${part}"`}`;

/** Gives the typed words to main now: before anything that moves or sends a card, and as the window goes. */
export function saveWords() {
  window.clearTimeout(timer);
  timer = 0;
  for (const key of unsaved) {
    const [id, q] = key.split(':');
    const text = typed.get(key) ?? '';
    void tryCall('decision:step', id, q === undefined ? { act: 'note', text } : { act: 'say', q: Number(q), text, stay: true });
  }
  unsaved.clear();
}

/** The words went with an answer: nothing is kept for their field any more. */
export function wordsSent(id: string, q?: string | number) {
  typed.delete(keyOf(id, q));
  unsaved.delete(keyOf(id, q));
}

/** After a draw: each field under `root` shows its words, also those written in another copy of the card or on the phone. */
export function syncWords(root: ParentNode) {
  for (const key of typed.keys()) {
    if (!unsaved.has(key) && (stored(key) === typed.get(key) || !decisionOf(key.split(':')[0]!))) typed.delete(key);
  }
  root.querySelectorAll<HTMLTextAreaElement>('[data-opinion]').forEach((el) => {
    const text = wordsOn(el.dataset.opinion!, el.dataset.q);
    if (el.value !== text) el.value = text;
  });
}

document.addEventListener('input', (e) => {
  const el = e.target as HTMLTextAreaElement;
  if (!el.matches?.('[data-opinion]')) return;
  const id = el.dataset.opinion!;
  const key = keyOf(id, el.dataset.q);
  typed.set(key, el.value);
  unsaved.add(key);
  // A field that is there because it has words (a note, a card in its Worker's panel) stays while they are rewritten.
  if (el.dataset.note !== undefined || el.closest('#ws-tray')) ui.decOpen.add(`reply:${id}`);
  document.querySelectorAll<HTMLTextAreaElement>(`[data-opinion="${CSS.escape(id)}"]`).forEach((x) => { if (x !== el && x.dataset.q === el.dataset.q) x.value = el.value; });
  timer ||= window.setTimeout(saveWords, SAVE_MS);
});
window.addEventListener('pagehide', saveWords);

/* ---------- an option pressed while words are being written ---------- */

/** The option being pressed out of its card's field: the press itself takes the focus from there before the click. */
let fromField = '';
const optionOf = (el: HTMLElement) => `${el.dataset.id}:${el.dataset.q ?? ''}:${el.dataset.val}`;
document.addEventListener('pointerdown', (e) => {
  const opt = (e.target as HTMLElement).closest?.<HTMLElement>('[data-action="answer"], [data-action="dec-pick"]');
  const at = document.activeElement;
  fromField = opt && at?.matches('[data-opinion]') && at.closest('.dec') === opt.closest('.dec') ? optionOf(opt) : '';
}, true);
document.addEventListener('keydown', () => { fromField = ''; }, true);

/** What a press on an option's button does (shared/opinion.ts optionPress). */
export function pressOf(el: HTMLElement, e: Event) {
  const { id = '', q, val } = el.dataset;
  const d = decisionOf(id);
  if (!d || !takesWords(d)) return 'go';
  // In its Worker's panel the words are the composer's while it answers this card.
  const composer = ui.decShown?.id === id && el.closest('#ws-tray') ? document.querySelector<HTMLTextAreaElement>('#ws-input')?.value ?? '' : '';
  const picked = q === undefined ? d.pick : d.parts?.[Number(q)] && partPick(d.parts[Number(q)]!);
  return optionPress({ inUse: !!(wordsOn(id, q) + composer).trim() || fromField === optionOf(el), picked: picked === val, clicks: e instanceof MouseEvent ? e.detail : 0 });
}

/** Whether Enter on the card itself sends what is on it: words, or an option marked on its one question. */
export function sendsWords(d: Decision, q?: number): boolean {
  if (!takesWords(d)) return false;
  return !!wordsOn(d.id, q).trim() || (q === undefined && !!d.pick);
}

/** The focus goes to the field an option was marked for, its text kept as it is: the one in `el`'s card, else the one shown. */
export function focusWords(id: string, el: HTMLElement) {
  const own = `[data-opinion="${CSS.escape(id)}"]`;
  const near = el.closest('.dec')?.querySelector<HTMLElement>(own);
  const shown = [...document.querySelectorAll<HTMLElement>(`${own}, #ws-input`)].find((x) => x.checkVisibility() && (x.id !== 'ws-input' || ui.decShown?.id === id));
  (near ?? shown)?.focus({ preventScroll: !!near });
}
