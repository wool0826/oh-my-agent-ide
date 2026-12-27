// The hand-out card of the chat: the tasks one turn handed out, each with where it stands now and its scope folded in
// its row (T-0688). Which lines make a card and which are scopes: shared/handouts.ts, shared/handScope.ts.
import { handoutCounts, handoutFolded, handoutRuns, handoutSettled, handoutState, runTasks, type HandoutState } from '../../shared/handouts';
import { nearestShown } from '../../shared/chatRecords';
import { scopeLines, scopeParts } from '../../shared/handScope';
import type { Key } from '../../shared/i18n';
import { linkify } from '../../shared/linkify';
import { clockText } from '../../shared/clockText';
import { replyExcerpt } from '../../shared/reply';
import { stepView } from '../../shared/steps';
import { taskName } from '../../shared/taskLine';
import { refJump } from '../../shared/taskRefs';
import type { ChatItem, Task } from '../../shared/types';
import { isUsageHeld } from '../../shared/usageHold';
import { askLine, stepText } from '../../shared/workerState';
import { esc, ic, iconButton, locale, msgPiece, oneLine, pillTone, prNum, redrawPiece, S, sym, t, task, taskLabel, ui, worker } from './core';
import { skillTags } from './skills';
import { titleTip } from './taskLine';
import { refsHtml } from './taskRef';

/** The hand-out runs of the thread drawn last, by their first line. */
let runs = new Map<string, ChatItem[]>();

/** A state's pill (tone, words) and its glyph (colour, icon): the card's rows and the Worker buttons (ui/workerRef.ts). */
export const HAND_PILL: Record<HandoutState, [string, Key]> = { ask: ['ask', 'st.waitingMe'], run: ['accent', 'st.running'], asked: ['warning', 'st.awaitDispatcher'], paused: ['', 'task.paused'], failed: ['danger', 'st.failed'], queued: ['warning', 'st.queued'], done: ['success', 'task.done'], stopped: ['', 'task.stopped'] };
export const HAND_ICON: Record<HandoutState, [string, string]> = { ask: ['ask', 'ask'], run: ['run', 'run'], asked: ['wait', 'wait'], paused: ['pause', 'pause'], failed: ['err', 'err'], queued: ['wait', 'wait'], done: ['done', 'done'], stopped: ['idle', 'idle'] };

/** The runs among the items shown (`all` from `from` on). Returns the lines drawn inside a card, which the thread skips. */
export function layHandouts(all: ChatItem[], from: number): Set<string> {
  runs = handoutRuns(all.slice(from));
  const hidden = handoutFolded(runs);
  for (const id of scopeLines(all, S!.tasks).keys()) hidden.add(id);
  return hidden;
}

/** Each task of a run with where it stands now; tasks no longer in the state are left out. */
function handoutRows(run: ChatItem[]) {
  const pending = S!.decisions.filter((d) => d.status === 'pending');
  return runTasks(run).map((id) => task(id)).filter((x): x is Task => !!x).map((x) => {
    const d = pending.find((p) => p.taskId === x.id) ?? null;
    return { x, d, st: handoutState(x, !!d) };
  });
}

/** What the cards depend on, so they are drawn again when one of their tasks moves or one is opened. */
export function handoutKey(): string {
  const rows = [...runs.values()].map((run) => handoutRows(run).map(({ x, d, st }) => `${x.id}${st}${d?.id ?? ''}${stepView(x)?.done ?? ''}${st === 'queued' ? `${x.queueReason ?? ''}${x.usageHold ?? ''}` : ''}${scopeParts(x.scope).map((k) => x.scope![k]).join('\n')}`).join()).join('|');
  return `${rows}:${[...ui.handToggled].join()}:${[...ui.scopeOpen].join()}`;
}

/** Folding is kept by the run's first task, which stays the same when older pages load and the run starts earlier. */
const cardKey = (run: ChatItem[]) => runTasks(run)[0] ?? run[0].id;
const isOpen = (key: string, states: HandoutState[]) => handoutSettled(states) === ui.handToggled.has(key);

type Row = ReturnType<typeof handoutRows>[number];

function rowHtml({ x, d, st }: Row, card: string): string {
  const w = worker(x.workerId);
  const v = stepView(x);
  const detail = st === 'ask' && d ? oneLine(askLine(d), 100)
    : (st === 'run' || st === 'asked' || st === 'paused') && v && !v.allDone ? stepText(t, v)
    : st === 'failed' && v && !v.allDone ? stepText(t, v, true)
    // Held near the usage limit (T-0579): the reason with its time, as on the queue row, not a limit that was reached.
    : st === 'queued' && isUsageHeld(x) ? t('ql.near', { time: clockText(x.usageHold!, { locale: locale() }) })
    : st === 'queued' ? taskLabel(x)
    : st === 'done' && x.prUrl ? `PR #${prNum(x.prUrl)}` : '';
  const [cls, label] = st === 'queued' && x.status === 'blocked' ? ['warning', 'st.afterMerge' as Key] : st === 'done' && x.prUrl && x.prState === 'OPEN' ? ['pr-open', 'st.prOpen' as Key] : HAND_PILL[st];
  const sub = [x.workerId, w?.repo ?? x.repo ?? t('general'), detail].filter(Boolean).join(' · ');
  const body = `${ic(...HAND_ICON[st])}<span class="t"><b${titleTip(x)}>${esc(taskName(x))}</b><small>${esc(sub)}</small>${skillTags(x)}</span><span class="pill"${pillTone(cls)}>${t(label)}</span>`;
  // The task's Worker, or its place in the queue while it waits for one; with neither there is nothing to open.
  const to = w ? { to: 'worker', id: w.id } : refJump(x);
  const row = to ? `<button type="button" class="hrow" data-action="open-${to.to}" data-id="${esc(to.id)}">${body}</button>` : `<div class="hrow">${body}</div>`;
  const parts = scopeParts(x.scope);
  if (!parts.length) return row;
  const id = `${card}/${x.id}`;
  const open = ui.scopeOpen.has(id);
  const btn = iconButton('scope-fold', 's-chev', t('brief.scope'), { ghost: true, attrs: ` data-id="${esc(id)}" aria-expanded="${open}"` });
  const scope = open ? `<dl class="scope">${parts.map((k) => `<dt>${t(`scope.${k}`)}</dt><dd>${esc(x.scope![k])}</dd>`).join('')}</dl>` : '';
  return `<div class="hrow-w${open ? ' open' : ''}"><div class="hrow-l">${row}${btn}</div>${scope}</div>`;
}

/**
 * A run of hand-outs as one block: how many tasks and where they stand, then a row per task that opens its Worker.
 * It stays open while something is left to follow and folds to its heading once all are done; the heading toggles it.
 */
export function handoutHtml(c: ChatItem): string {
  const run = runs.get(c.id) ?? [c];
  const rows = handoutRows(run);
  if (!rows.length) return run.map((e) => `<span class="event">${sym('s-cpu', 'c-run')}<span>${refsHtml(linkify(esc(e.text)))}</span></span>`).join('');
  const states = rows.map((r) => r.st);
  const key = cardKey(run);
  const open = isOpen(key, states);
  const sum = handoutCounts(states).map(([s, n]) => t(`ho.${s}` as Key, { n })).join(' · ');
  const title = t(rows.length === 1 ? 'ho.titleOne' : 'ho.title', { n: rows.length });
  const head = `<button type="button" class="hand-h" data-action="hand-fold" data-id="${esc(key)}" aria-expanded="${open}">${sym('s-cpu', 'c-run')}<b>${title}</b><span>${esc(sum)}</span><svg class="chev" aria-hidden="true"><use href="#s-chev"/></svg></button>`;
  return `<div class="hand${open ? ' open' : ''}" role="group" aria-label="${esc(title)}">${head}${open ? `<div class="hand-rows">${rows.map((r) => rowHtml(r, key)).join('')}</div>` : ''}</div>`;
}

/** Draws the cards again whose tasks moved, and nothing else of the thread. Returns whether there was a card to draw. */
export function redrawHandouts(th: HTMLElement, all: ChatItem[]): boolean {
  if (!runs.size) return false;
  for (const c of all) if (runs.has(c.id)) redrawPiece(th, c.id, msgPiece(handoutHtml(c), c.id));
  return true;
}

/**
 * The line to look for when going to message `id`: the line itself, or, for one drawn inside a card, the card's first
 * line, with the card and the task's scope opened (a search hit, a bookmark, a quote). For a line the chat leaves out, the
 * nearest one it draws.
 */
export function lineAnchor(all: ChatItem[], hit: string): string {
  const id = nearestShown(all, hit);
  const line = scopeLines(all, S!.tasks).get(id);
  const at = line ? line.handout : id;
  const run = [...handoutRuns(all).values()].find((r) => r.some((c) => c.id === at));
  if (!run || run[0].id === id) return id;
  const key = cardKey(run);
  if (!isOpen(key, handoutRows(run).map((r) => r.st)) && !ui.handToggled.delete(key)) ui.handToggled.add(key);
  if (line) ui.scopeOpen.add(`${key}/${line.task}`);
  return run[0].id;
}

/** The scope line a reply quotes, the last with those words: it has no bubble to go to. */
export function quotedScope(all: ChatItem[], quote: string): string | null {
  const lines = scopeLines(all, S!.tasks);
  return all.filter((c) => lines.has(c.id) && replyExcerpt(c.text) === quote).pop()?.id ?? null;
}
