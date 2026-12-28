// The chat's lines about a task's course and the user's answers (T-0694): a merge with what starts after it, a start, an
// answered decision. The words are the rules' (shared/taskLine.ts, shared/decisionLine.ts); chat.ts only places the lines.
import { TONE_COLOR, type EvIcon, type EvRow, type EvTone } from '../../shared/chatEvents';
import { hourMinute } from '../../shared/clockText';
import { cut, saidGroups } from '../../shared/decisionLine';
import { madeFrom } from '../../shared/handouts';
import type { Key } from '../../shared/i18n';
import { batchDone, batches, nextOf, otherTitle, taskBetter, taskName, undeployed } from '../../shared/taskLine';
import { refJump } from '../../shared/taskRefs';
import type { ChatItem, DecisionSaid, Task } from '../../shared/types';
import { esc, hhmm, pillTone, S, sym, t, task } from './core';

/** An event row's icon, named for screen readers and on hover. */
export const evIcon = (icon: EvIcon, tone: EvTone, label: string) => `<span class="evi" role="img" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym(`e-${icon}`, TONE_COLOR[tone])}</span>`;

/** A line's time as 24-hour HH:MM (the day is in its tooltip and in the thread's stamps). */
export const evTime = (ts: string) => `<time datetime="${esc(ts)}" data-tip="${esc(hhmm(ts))}">${hourMinute(ts)}</time>`;

/** What hangs under a line: started or made by it. */
const thenIcon = () => `<span class="evi" role="img" aria-label="${esc(t('evs.then'))}">${sym('e-then', 'c-idle')}</span>`;

/** A task's title as the tooltip of its name, when the name is another. */
export const titleTip = (x: Task | null | undefined) => { const other = x ? otherTitle(x) : null; return other ? ` data-tip="${esc(other)}"` : ''; };

/** What an event line calls its task; a line that names something else (a message, an earlier title) keeps that. */
export const evName = (c: ChatItem, x: Task | null | undefined): string | undefined => (x && (!c.ev?.title || c.ev.title === x.title) ? taskName(x) : c.ev?.title);

/** Merged, but not where it is used yet, as far as the app knows. */
export const notDeployed = (x: Task) => undeployed(x, { scripts: S!.scripts, afterMerge: S!.afterMerge, appBehind: S!.appBehind });

/** Of the thread drawn last: the tasks handed out with each task, and those made from each answer. */
let batch = new Map<string, string[]>();
let made = new Map<string, string[]>();

/** `whole`: `all` holds the chat from its start. */
export function layTaskLines(all: ChatItem[], whole: boolean) {
  batch = batches(all, whole);
  made = madeFrom(all);
}

/** What the lines' words come from besides the lines: when it changes, the thread draws them again. */
export function taskLineKey(items: readonly ChatItem[]): string {
  return items.map((c) => {
    if (c.kind === 'decision') return madeHtml(c);
    const x = c.sub === 'handout' ? null : task(c.ev?.task ?? c.ref);
    if (!x) return '';
    const k = c.ev?.k;
    return `${taskName(x)}${k === 'merged' || k === 'started' ? taskBetter(x) ?? '' : ''}${k === 'merged' ? `${notDeployed(x)}${nextHtml(c, [])}` : ''}`;
  }).join('|');
}

const fullName = (x: Task) => `${x.id} ${x.title}`;

/** A task's name, which opens its Worker or its place in the queue. */
function nameBtn(cls: string, name: string, x: Task | null | undefined, tip: string): string {
  const to = x ? refJump(x) : null;
  const attrs = `class="${cls}" data-tip="${esc(tip)}"`;
  return to ? `<button type="button" ${attrs} data-action="open-${to.to}" data-id="${esc(to.id)}">${esc(name)}</button>` : `<span ${attrs}>${esc(name)}</span>`;
}

/** Under a merge: the task that starts now, or still waits to, and how many of those handed out together are done. */
function nextHtml(c: ChatItem, then: readonly ChatItem[]): string {
  const id = c.ev?.task;
  if (!id) return '';
  const done = batchDone(batch.get(id), task, c.ts);
  const count = done ? esc(t('tl.batch', done)) : '';
  const rows = [
    ...then.filter((s) => s.ev?.k === 'started').map((s) => { const x = task(s.ev!.task); return { x, name: evName(s, x) ?? s.text, key: 'tl.next' as Key, ev: ' data-ev="started"' }; }),
    ...nextOf(id, S!.tasks).map((x) => ({ x, name: taskName(x), key: 'tl.waits' as Key, ev: '' })),
  ];
  if (!rows.length) return count && `<div class="tl-next" role="listitem">${thenIcon()}<span>${count}</span></div>`;
  return rows.map((r, i) => {
    const name = nameBtn('tl-n', r.name, r.x, r.x ? fullName(r.x) : r.name);
    // The sentence is escaped first, and the name put in its place after.
    const words = esc(t(r.key, { name: '\n' })).replace('\n', () => name);
    return `<div class="tl-next" role="listitem"${r.ev}>${thenIcon()}<span>${words}${count && i === rows.length - 1 ? ` · ${count}` : ''}</span></div>`;
  }).join('');
}

/** A task's line: its name with what got better (or is to) under it, a pill and the time. */
function lineHtml(c: ChatItem, icon: string, pill: string, fresh: boolean): string {
  const x = task(c.ev!.task);
  const better = x ? taskBetter(x) : null;
  const name = nameBtn('evt', evName(c, x) ?? c.text, x, x ? fullName(x) : c.text);
  return `<div class="evrow tl${fresh ? ' fresh' : ''}" role="listitem" data-ev="${esc(c.ev!.k)}">${icon}<span class="tl-body">${name}${better ? `<small>${esc(better)}</small>` : ''}</span>${pill}${evTime(c.ts)}</div>`;
}

/** A merge and what starts after it, as one line. */
export function mergedHtml(r: EvRow<ChatItem>, fresh: boolean): string {
  const x = task(r.c.ev!.task);
  const wait = !!x && notDeployed(x);
  const pill = `<span class="pill"${pillTone(wait ? 'warning' : 'review')}>${t(wait ? 'tl.undeployed' : 'tl.finished')}</span>`;
  const head = lineHtml(r.c, evIcon('merged', 'review', t('evk.merged')), pill, fresh);
  const next = nextHtml(r.c, r.then);
  return next ? `<div class="evpair" role="group">${head}${next}</div>` : head;
}

/** A task that started with no merge above it. */
export const startedHtml = (c: ChatItem, icon: string, pill: string, fresh: boolean): string => lineHtml(c, icon, pill, fresh);

const MADE_MAX = 4;
const GROUPS_MAX = 4;

/** The tasks an answer led to (shared/handouts.ts madeFrom). */
function madeHtml(c: ChatItem): string {
  const list = (made.get(c.id) ?? []).map((id) => task(id)).filter((x): x is Task => !!x);
  if (!list.length) return '';
  const rest = list.slice(MADE_MAX);
  return `<span class="tl-made">${thenIcon()}${list.slice(0, MADE_MAX).map((x) => nameBtn('tl-n', taskName(x), x, fullName(x))).join('')}${rest.length ? `<span data-tip="${esc(rest.map(taskName).join('\n'))}">+${rest.length}</span>` : ''}</span>`;
}

type SaidGroup = ReturnType<typeof saidGroups>[number];
const alone = (groups: SaidGroup[]) => groups.length === 1 && !groups[0].names.some(Boolean);
const groupPick = (g: SaidGroup) => g.pick || t('tl.none');
const groupText = (g: SaidGroup) => `${g.names.join(' · ')} → ${groupPick(g)}`;

/** The picks of an answer: the one alone, or each with the questions it answers. */
function picksHtml(s: DecisionSaid): string {
  const groups = saidGroups(s.a);
  if (alone(groups)) return groups[0].pick ? `<small>${esc(groups[0].pick)}</small>` : '';
  const rest = groups.slice(GROUPS_MAX);
  return groups.slice(0, GROUPS_MAX).map((g) => `<small>${esc(g.names.join(' · '))} → <b>${esc(groupPick(g))}</b></small>`).join('')
    + (rest.length ? `<small data-tip="${esc(rest.map(groupText).join('\n'))}">+${rest.length}</small>` : '');
}

/** An answer in plain words, for a tooltip: the question, and the picks under it. */
export function picksText(s: DecisionSaid): string {
  const groups = saidGroups(s.a);
  return [cut(s.q, 160), ...(alone(groups) ? [groups[0].pick] : groups.map(groupText))].filter(Boolean).join('\n');
}

/** An answered decision: the question, the picks in words and the tasks made from it. Saved before T-0694: its sentence. */
export function answeredHtml(c: ChatItem): string {
  const s = c.said;
  if (!s) return `<span class="event mine">${sym('s-check', 'c-done')}<span><b>${t('chat.decided')}</b> ${esc(c.text)}${madeHtml(c)}</span></span>`;
  const by = s.by ? `<span class="pill">${t(s.by === 'away' ? 'awm.label' : 'dec.ddl.auto')}</span>` : '';
  return `<div class="evs"><div class="evrow tl said">${evIcon('check', 'success', t('chat.decided'))}<span class="tl-body"><b class="tl-q">${esc(s.q)}</b>${picksHtml(s)}${s.note ? `<small>${esc(s.note)}</small>` : ''}${madeHtml(c)}</span>${by}${evTime(c.ts)}</div></div>`;
}
