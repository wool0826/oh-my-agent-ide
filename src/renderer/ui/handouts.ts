// The chat's card of a request (T-0695): the tasks handed out for it, each with where it stands now, what got better and
// its scope folded in its row (T-0688). Which lines go into which card and where it is drawn: shared/requestCards.ts. Where
// a task stands: shared/requestRow.ts. When a card stays put: ui/cardHold.ts.
import type { HandoutState } from '../../shared/handouts';
import { drawnLines, nearestShown } from '../../shared/chatRecords';
import { evBadge } from '../../shared/chatEvents';
import { scopeLines, scopeParts } from '../../shared/handScope';
import type { Key } from '../../shared/i18n';
import { clockText } from '../../shared/clockText';
import { roundTasks } from '../../shared/loopCard';
import { leftKey, phaseKey } from '../../shared/mergeQueue';
import { replyExcerpt } from '../../shared/reply';
import { cardId, declined, HANDOVER_MS, requestCards, type RequestCard, type RequestLayout } from '../../shared/requestCards';
import { allSettled, barPart, inTrouble, noteHolds, rowState, saysBetter, type RowState } from '../../shared/requestRow';
import { stepView } from '../../shared/steps';
import { batchDone, taskBetter, taskName } from '../../shared/taskLine';
import { refJump } from '../../shared/taskRefs';
import { threadIndex } from '../../shared/thread';
import type { ChatItem, Decision, MergeQueueEntry, MergeQueueLeft, Task, Worker } from '../../shared/types';
import { isUsageHeld } from '../../shared/usageHold';
import { askLine, lastFailed, plainStatus, stepText } from '../../shared/workerState';
import { cardsPlaced, heldCards } from './cardHold';
import { esc, ic, iconButton, locale, msgPiece, oneLine, pillTone, redrawPiece, S, sym, t, task, taskLabel, ui, worker, workerTask } from './core';
import { skillTags } from './skills';
import { evTime, notDeployed, picksText } from './taskLine';

/** A state's pill (tone, words) and its glyph (colour, icon): the card's rows and the Worker buttons (ui/workerRef.ts). */
export const HAND_PILL: Record<HandoutState, [string, Key]> = { ask: ['ask', 'st.waitingMe'], run: ['accent', 'st.running'], asked: ['warning', 'st.awaitDispatcher'], paused: ['', 'task.paused'], failed: ['danger', 'st.failed'], queued: ['warning', 'st.queued'], done: ['success', 'task.done'], stopped: ['', 'task.stopped'] };
export const HAND_ICON: Record<HandoutState, [string, string]> = { ask: ['ask', 'ask'], run: ['run', 'run'], asked: ['wait', 'wait'], paused: ['pause', 'pause'], failed: ['err', 'err'], queued: ['wait', 'wait'], done: ['done', 'done'], stopped: ['idle', 'idle'] };

const ROW: Record<RowState, { pill: [string, Key]; icon: [string, string] }> = {
  ask: { pill: HAND_PILL.ask, icon: HAND_ICON.ask },
  asked: { pill: HAND_PILL.asked, icon: HAND_ICON.asked },
  paused: { pill: HAND_PILL.paused, icon: HAND_ICON.paused },
  queued: { pill: HAND_PILL.queued, icon: HAND_ICON.queued },
  after: { pill: ['warning', 'rq.after'], icon: HAND_ICON.queued },
  run: { pill: HAND_PILL.run, icon: HAND_ICON.run },
  mending: { pill: HAND_PILL.run, icon: HAND_ICON.run },
  stuck: { pill: ['danger', 'evs.pinned'], icon: HAND_ICON.failed },
  review: { pill: ['pr-open', 'st.prOpen'], icon: HAND_ICON.queued },
  toMerge: { pill: ['pr-open', 'rq.toMerge'], icon: HAND_ICON.queued },
  failed: { pill: ['danger', 'evs.pinned'], icon: HAND_ICON.failed },
  finished: { pill: ['success', 'tl.finished'], icon: HAND_ICON.done },
  undeployed: { pill: ['review', 'tl.undeployed'], icon: HAND_ICON.done },
  closed: { pill: ['', 'evb.closed'], icon: HAND_ICON.stopped },
  stopped: { pill: HAND_PILL.stopped, icon: HAND_ICON.stopped },
  cancelled: { pill: ['', 'task.cancelled'], icon: HAND_ICON.stopped },
};

/** The cards of the thread drawn last, the first line it shows, and the HTML each card was drawn with. */
let lay: RequestLayout = { cards: new Map(), into: new Map(), marks: new Map(), news: new Set(), soon: false };
let shownFrom = 0;
const drawnHtml = new Map<string, string>();

/** What the rows read besides their tasks, gathered once a draw. */
let asks = new Map<string, Decision>();
let merges = new Map<string, MergeQueueEntry>();

const ID0 = cardId('');
const cardOf = (c: ChatItem) => (c.id.startsWith(ID0) ? lay.cards.get(c.id.slice(ID0.length)) : undefined);
const cardTitle = (card: RequestCard) => card.name ?? taskName(task(card.tasks[0])!);

/**
 * Lays the cards out: which lines are drawn in one, and where each is drawn. `held`: the chat with the records left out of
 * it. `toEnd`: the thread goes to its end with this draw. `look` draws the thread again when a card that waits may go down.
 */
export function layCards(th: HTMLElement, all: ChatItem[], held: ChatItem[], from: number, toEnd: boolean, look: () => void) {
  // One kept above the page shown would be out of sight: it goes where it belongs.
  const keep = heldCards(th, toEnd);
  if (keep.size && from) {
    const shown = new Set(all.slice(from).map((c) => c.id));
    for (const [key, line] of keep) if (!shown.has(line)) keep.delete(key);
  }
  lay = requestCards(all, held, S!.tasks, Date.now(), keep);
  shownFrom = from;
  asks = new Map(S!.decisions.filter((d) => d.status === 'pending' && d.taskId).map((d) => [d.taskId!, d]));
  merges = new Map(S!.mergeQueue.map((e) => [e.taskId, e]));
  cardsPlaced(lay, all, from, HANDOVER_MS, look);
}

/** Whether a line is drawn in a card, not as a line of its own. */
export const inCard = (c: ChatItem): boolean => lay.into.has(c.id);

/** What of `items` is news to count and to read out: lines of their own, and those a card came down for or was made by. */
export const newsOf = (items: ChatItem[]): ChatItem[] => items.filter((c) => !lay.into.has(c.id) || lay.news.has(c.id));

/** How many places in the thread `items` are new in: a card once, however many of its lines there are. */
export const placesOf = (items: ChatItem[]): number => new Set(newsOf(items).map((c) => lay.into.get(c.id) ?? c.id)).size;

/** Where the cards and the marks are: when it changes, the thread is drawn again. */
export function layoutKey(all: ChatItem[]): string {
  return `${[...lay.cards.values()].filter((c) => c.at >= shownFrom).map((c) => `${c.key}@${all[c.at].id}${cardTitle(c)}`).join()}:${[...lay.marks.keys()].join()}:${lay.into.size}`;
}

/**
 * The lines the thread draws from `from` on, each card under its line. `i`: the line's place in `all`. Replies right under
 * what they answer stay together: a card at such a message comes after them.
 */
export function withCards(all: ChatItem[], from: number): { c: ChatItem; i: number }[] {
  const { rootOf } = threadIndex(all);
  const drawn = (i: number) => !lay.into.has(all[i].id);
  const below = (at: number): number => {
    let v = at;
    while (v >= from && !drawn(v)) v--;
    if (v < from) return at;
    const root = rootOf[v] >= 0 ? rootOf[v] : v;
    let end = at;
    for (let i = at + 1; i < all.length && (!drawn(i) || rootOf[i] === root); i++) if (drawn(i)) end = i;
    return end;
  };
  const under = new Map<number, RequestCard[]>();
  for (const card of lay.cards.values()) {
    if (card.at < from) continue;
    const at = below(card.at);
    under.set(at, [...(under.get(at) ?? []), card]);
  }
  return all.slice(from).flatMap((c, k) => {
    const i = from + k;
    return [
      ...(!lay.into.has(c.id) || lay.marks.has(c.id) ? [{ c, i }] : []),
      ...(under.get(i) ?? []).map((card) => ({ c: { id: cardId(card.key), ts: card.ts, kind: 'event', sub: 'handout', text: '' } as ChatItem, i })),
    ];
  });
}

/** Goes on with the task a Worker failed at, where it still stands there. */
export function continueBtn(x: Task, w: Worker | null | undefined): string {
  if (!w || x.status !== 'failed' || x.stopped || workerTask(w)?.id !== x.id || !lastFailed(w, x)) return '';
  return iconButton('worker-continue', 's-play', t('wk.continueWho', { id: w.id }), { attrs: ` data-id="${esc(w.id)}"` });
}

interface Row { x: Task; s: RowState }

/** One run again gives way to its second run, as in a loop's round. */
const rowsOf = (card: RequestCard): Row[] => roundTasks(card.tasks, (id) => task(id) ?? null).map((x) => ({
  x,
  s: rowState(x, { asking: asks.has(x.id), notDeployed: notDeployed(x), entry: merges.get(x.id), mending: card.mending.has(x.id), before: task(x.afterTaskId), now: Date.now() }),
}));

const FIX: Partial<Record<string, Key>> = { conflict: 'rq.fixConflict', ci: 'rq.fixCi', review: 'rq.fixReview' };

/** Why a merge stopped, where the queue's own words say that its Worker has it: a stuck one has nobody on it. */
const STUCK: Partial<Record<MergeQueueLeft, Key>> = { conflict: 'rq.whyConflict', tests: 'rq.whyTests', build: 'rq.whyBuild' };

/** The words under a task's name: what goes on or is wrong, then what got better. */
function rowSub({ x, s }: Row, card: RequestCard): string {
  const v = stepView(x);
  const steps = v && !v.allDone ? stepText(t, v, s === 'failed') : '';
  const entry = merges.get(x.id);
  const note = card.notes.get(x.id);
  const badge = noteHolds(note, s) ? evBadge(note!) : null;
  const why = s === 'ask' ? (asks.has(x.id) ? oneLine(askLine(asks.get(x.id)!), 100) : '')
    : s === 'run' || s === 'asked' || s === 'paused' ? steps
    : s === 'mending' ? t(FIX[card.mending.get(x.id)!]!)
    : s === 'failed' ? [steps || t('st.failed'), oneLine(plainStatus(x.summary), 100)].filter(Boolean).join(' · ')
    : s === 'stuck' ? t('rq.stuck', { why: t(STUCK[entry!.left!.why] ?? leftKey(entry!.left!.why)) })
    : s === 'review' || s === 'toMerge' ? (entry && !entry.left ? t(phaseKey(entry.phase)) : '')
    // Held near the usage limit (T-0579): the reason with its time, as on the queue row, not a limit that was reached.
    : s === 'queued' ? (isUsageHeld(x) ? t('ql.near', { time: clockText(x.usageHold!, { locale: locale() }) }) : x.status === 'queued' ? taskLabel(x) : t('st.afterMerge'))
    : '';
  return [why, badge ? t(badge.key as Key, badge.vars) : '', saysBetter(s) ? taskBetter(x) : ''].filter(Boolean).join(' · ');
}

const pill = (tone: string, words: string) => `<span class="pill"${pillTone(tone)}>${esc(words)}</span>`;

/** `end`: what follows the pill (the time of a card of one task); `more`: more words for the name's tooltip. */
function rowHtml(r: Row, card: RequestCard, end = '', more = ''): string {
  const { x, s } = r;
  const w = worker(x.workerId);
  const before = s === 'after' ? task(x.afterTaskId) : null;
  const sub = rowSub(r, card);
  const tip = [`${x.id} ${x.title}`, [x.workerId, w?.repo ?? x.repo ?? t('general')].filter(Boolean).join(' · '), more].filter(Boolean).join('\n');
  const body = `${ic(...ROW[s].icon)}<span class="t"><b data-tip="${esc(tip)}">${esc(taskName(x))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}${skillTags(x)}</span>${pill(ROW[s].pill[0], t(ROW[s].pill[1], before ? { name: taskName(before) } : {}))}${end}`;
  // The task's Worker, or its place in the queue while it waits for one; with neither there is nothing to open.
  const to = w ? { to: 'worker', id: w.id } : refJump(x);
  const row = to ? `<button type="button" class="hrow" data-action="open-${to.to}" data-id="${esc(to.id)}">${body}</button>` : `<div class="hrow">${body}</div>`;
  const parts = scopeParts(x.scope);
  const go = s === 'failed' ? continueBtn(x, w) : '';
  if (!parts.length && !go) return row;
  const id = `${card.key}/${x.id}`;
  const open = parts.length > 0 && ui.scopeOpen.has(id);
  const btn = parts.length ? iconButton('scope-fold', 's-chev', t('brief.scope'), { ghost: true, cls: 'sc', attrs: ` data-id="${esc(id)}" aria-expanded="${open}"` }) : '';
  const scope = open ? `<dl class="scope">${parts.map((k) => `<dt>${t(`scope.${k}`)}</dt><dd>${esc(x.scope![k])}</dd>`).join('')}</dl>` : '';
  return `<div class="hrow-w${open ? ' open' : ''}"><div class="hrow-l">${row}${go}${btn}</div>${scope}</div>`;
}

/** What a press on the heading toggles: a card folded while it runs is folded by itself once all is done, and opens anew. */
const foldKey = (key: string, settled: boolean) => (settled ? `${key}#done` : key);

/** The icon of a card's heading. */
const headIcon = (states: RowState[], settled: boolean) => (states.some(inTrouble) ? sym('s-alert', 'c-error') : !settled ? sym('s-cpu', 'c-run') : sym('s-check', states.some((s) => barPart(s) === 'done') ? 'c-done' : 'c-idle'));

function cardHtml(card: RequestCard): string {
  const rows = rowsOf(card);
  const states = rows.map((r) => r.s);
  const title = cardTitle(card);
  const said = card.picks.map(picksText).join('\n');
  const names = declined(card.picks);
  const no = names.length ? `<p class="rq-no">${esc(t('rq.declined', { names: names.join(', ') }))}</p>` : '';
  const time = evTime(card.ts);
  const box = (cls: string, inner: string, attrs = '') => `<div class="hand${cls}"${attrs} role="group" aria-label="${esc(title)}">${inner}</div>`;
  if (rows.length === 1) return box(' one', rowHtml(rows[0], card, time, [card.name, said].filter(Boolean).join('\n')) + no);
  const settled = allSettled(states);
  const pressed = ui.handToggled.has(foldKey(card.key, settled));
  const open = settled === pressed;
  const count = batchDone(rows.map((r) => r.x.id), task, new Date().toISOString());
  const better = open ? '' : rows.filter((r) => barPart(r.s) === 'done').map((r) => taskBetter(r.x) ?? taskName(r.x)).join(' · ');
  const pills = open ? '' : (states.some(inTrouble) ? pill('danger', t('evs.pinned')) : '') + (states.includes('ask') ? pill('ask', t('st.waitingMe')) : '') + (states.includes('undeployed') ? pill('review', t('tl.undeployed')) : '');
  const bar = settled ? '' : `<span class="rq-bar" aria-hidden="true">${states.map(barPart).filter(Boolean).map((p) => `<i data-s="${p}"></i>`).join('')}</span>`;
  const head = `<button type="button" class="hand-h" data-action="hand-fold" data-id="${esc(foldKey(card.key, settled))}" aria-expanded="${open}">${headIcon(states, settled)}<span class="rq-t"><b data-tip="${esc([title, said].filter(Boolean).join('\n'))}">${esc(title)}</b>${better ? `<small>${esc(better)}</small>` : ''}</span>${bar}${count ? `<span class="rq-n">${esc(t('rq.count', count))}</span>` : ''}${pills}${time}<svg class="chev" aria-hidden="true"><use href="#s-chev"/></svg></button>`;
  return box(open ? ' open' : '', `${head}${open ? `<div class="hand-rows">${rows.map((r) => rowHtml(r, card)).join('')}</div>${no}` : ''}`, settled && open ? ' data-pressed' : '');
}

/** A card, or the mark where it went down from; null for a line of neither. */
export function requestHtml(c: ChatItem): string | null {
  const card = cardOf(c);
  if (card) {
    const html = cardHtml(card);
    drawnHtml.set(card.key, html);
    return html;
  }
  const from = lay.cards.get(lay.marks.get(c.id) ?? '');
  return from ? `<button type="button" class="rq-mark" data-action="hand-go" data-id="${esc(from.key)}" data-tip="${esc(t('rq.go'))}"><span>${esc(cardTitle(from))}</span>${evTime(c.ts)}<svg class="chev" aria-hidden="true"><use href="#s-chev"/></svg></button>` : null;
}

/** Draws the cards again whose tasks moved, and nothing else of the thread. Returns whether there was one. */
export function paintCards(th: HTMLElement): boolean {
  let any = false;
  for (const card of lay.cards.values()) {
    if (card.at < shownFrom) continue;
    const html = cardHtml(card);
    if (html === drawnHtml.get(card.key)) continue;
    drawnHtml.set(card.key, html);
    redrawPiece(th, cardId(card.key), msgPiece(html, cardId(card.key)));
    any = true;
  }
  return any;
}

/**
 * Where to go for message `id`: the thread's first line to show (`from`) and the element to look for (`msg`). For a line
 * drawn in a card, that is the card, opened with the task's scope (a search hit, a bookmark, a quote); for one the chat
 * leaves out, the nearest it draws.
 */
export function lineAnchor(held: ChatItem[], hit: string, th: HTMLElement): { from: string; msg: string } {
  const all = drawnLines(held);
  const id = nearestShown(held, hit);
  const at = requestCards(all, held, S!.tasks, Date.now(), heldCards(th, false));
  const card = at.cards.get(at.into.get(id) ?? '');
  if (!card) return { from: id, msg: id };
  const rows = rowsOf(card);
  const settled = allSettled(rows.map((r) => r.s));
  const fold = foldKey(card.key, settled);
  // A running card is open unless it was folded, a finished one only when it was opened.
  if (settled) ui.handToggled.add(fold); else ui.handToggled.delete(fold);
  const line = scopeLines(all, S!.tasks).get(id);
  if (line) ui.scopeOpen.add(`${card.key}/${line.task}`);
  return { from: all[card.at].id, msg: cardId(card.key) };
}

/** The scope line a reply quotes, the last with those words: it has no bubble to go to. */
export function quotedScope(all: ChatItem[], quote: string): string | null {
  const lines = scopeLines(all, S!.tasks);
  return all.filter((c) => lines.has(c.id) && replyExcerpt(c.text) === quote).pop()?.id ?? null;
}
