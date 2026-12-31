// The sidebar's merge queue (T-0839; rules in shared/mergeSide.ts): the merge under way with its steps, the line behind
// it, the entries that left with their reason, and the last merges folded away. The only place that lists the queue.
import { otherTitle, nextOf, taskName } from '../../shared/taskLine';
import { leftKey, phaseKey, queueRows, type QueueRow } from '../../shared/mergeQueue';
import { mergeParts, mergeRail, mergeSteps, recentMerges } from '../../shared/mergeSide';
import { policyChip } from '../../shared/mergePolicy';
import type { MergeQueuePhase, Task } from '../../shared/types';
import { agoHtml, esc, ic, iconButton, prNum, S, sym, t, task, when } from './core';
import { titleTip } from './taskLine';

/** The last merges are folded open. */
let recentOpen = false;
export const foldRecent = () => { recentOpen = !recentOpen; };

const rowsNow = () => queueRows(S!.mergeQueue, S!.tasks);
const nameOf = (r: QueueRow) => { const x = task(r.taskId); return x ? taskName(x) : r.title; };
const repoOf = (name: string | null | undefined) => name ?? t('general');
/** A PR by its number, a local-only branch by its name (T-0522). */
const where = (r: QueueRow) => (r.num ? `PR #${r.num}` : r.branch ?? '');
/** The same beside the repository, without what every such name starts with: the row is narrow. */
const short = (r: QueueRow) => where(r).replace(/^PR |^agent\//, '');
const mergedIcon = `<span class="ic mq-ok" aria-hidden="true">${sym('e-merged')}</span>`;

const act = (action: string, r: QueueRow, label: string, icon: string) =>
  iconButton(action, icon, `${label}: ${nameOf(r)}`, { cls: 'row-act', attrs: ` data-id="${esc(r.taskId)}"` });
/** Put back is always there on one that left; taking out comes with the pointer or the focus, as on the other rows. */
const acts = (r: QueueRow) => `${r.again ? act('mq-again', r, t('mq.again'), 's-refresh') : ''}<span class="row-acts">${act('mq-remove', r, t(r.state === 'left' ? 'mq.clear' : 'mq.remove'), 's-x')}</span>`;

/** The tasks that start once this one is merged. */
const nextHtml = (id: string) => nextOf(id, S!.tasks).map((x) => `<span class="mq-then">${ic('wait')}<span>${esc(t('mq.next', { title: taskName(x) }))}</span></span>`).join('');

/** The merge's phases as the Stepper of a running Worker's row (inspector.css .stp), the current one with its time. */
function stepsHtml(r: QueueRow): string {
  const steps = mergeSteps(r), base = S!.repos.find((x) => x.name === r.repo)?.defaultBranch ?? 'main';
  const line = (s: (typeof steps)[number]) => `<span class="s ${s.seg}"${s.seg === 'cur' ? ' aria-current="step"' : ''}><i>${s.seg === 'done' ? sym('s-tick-xs') : ''}</i><em>${esc(t(s.key, { base }))}${s.seg === 'cur' ? ` · ${agoHtml(r.since)}` : s.reused ? ` · ${esc(t('mq.reused'))}` : ''}</em></span>`;
  return `<span class="stp run" style="--n:${steps.length}"><span class="stp-in">${steps.map(line).join('')}</span></span>`;
}

const openRow = (r: QueueRow, inner: string) => `<button type="button" class="row-main" data-action="open-worker" data-id="${esc(r.workerId ?? '')}">${inner}</button>`;

export function mergeSideHtml(sel: (wid: string | null) => string): string {
  const { head, line, left } = mergeParts(rowsNow());
  const tip = (r: QueueRow, more: string) => {
    const x = task(r.taskId);
    return ` data-tip="${esc([x && otherTitle(x), more].filter(Boolean).join('\n\n'))}"`;
  };
  const headHtml = head ? `<div class="rg mq-head"><div class="rg-h">${ic('repo', 'box')}<b>${esc(repoOf(head.repo))}</b><span class="n">${esc(where(head))}</span></div><div class="row split${sel(head.workerId)}" data-key="mq:${esc(head.taskId)}">${openRow(head, `${ic('run')}<span class="t"><b>${esc(nameOf(head))}</b>${stepsHtml(head)}</span>`)}${acts(head)}</div>${nextHtml(head.taskId)}</div>` : '';
  const lineRow = (r: QueueRow, i: number) => `<div class="row split q-row mq-row${i === 0 ? ' next' : ''}${sel(r.workerId)}" data-key="mq:${esc(r.taskId)}"${tip(r, [repoOf(r.repo), where(r)].filter(Boolean).join(' · '))}>${openRow(r, `<span class="q-pos" aria-hidden="true">${r.pos}</span><span class="t"><b>${esc(nameOf(r))}</b><small>${esc([repoOf(r.repo), short(r)].filter(Boolean).join(' · '))}</small>${nextHtml(r.taskId)}</span>${agoHtml(r.since, 'ago', 'time')}`)}${acts(r)}</div>`;
  const leftRow = (r: QueueRow) => {
    const why = r.why ? t(leftKey(r.why)) : '';
    return `<div class="row split q-row mq-row left${sel(r.workerId)}" data-key="mq:${esc(r.taskId)}"${tip(r, [[repoOf(r.repo), where(r)].filter(Boolean).join(' · '), t('mq.left', { why }), r.detail].filter(Boolean).join('\n'))}>${openRow(r, `${ic('err')}<span class="t"><b>${esc(nameOf(r))}</b><small class="warn">${esc(why)}</small></span>${r.leftAt ? `<time>${esc(when(r.leftAt))}</time>` : ''}`)}${acts(r)}</div>`;
  };
  const doneRow = (x: Task) => `<button type="button" class="row mq-done" data-action="open-worker" data-id="${esc(x.workerId ?? '')}"${titleTip(x)}>${mergedIcon}<span class="t"><b>${esc(taskName(x))}</b><small>${esc([repoOf(x.repo), x.prUrl ? `#${prNum(x.prUrl)}` : x.mergeCommit?.slice(0, 7)].filter(Boolean).join(' · '))}</small></span><time>${esc(when(x.mergedAt!))}</time></button>`;
  const done = recentMerges(S!.tasks);
  const fold = done.length ? `<button type="button" class="row mq-fold" data-action="mq-recent" aria-expanded="${recentOpen}">${mergedIcon}<span class="t"><b>${t('mq.recent')}</b></span><span class="badge">${done.length}</span>${sym('s-chev', `chev-v${recentOpen ? ' up' : ''}`)}</button>${recentOpen ? done.map(doneRow).join('') : ''}` : '';
  return `${waivers()}${headHtml}${line.length ? `<div class="q-line">${line.map(lineRow).join('')}</div>` : ''}${left.map(leftRow).join('')}${fold}`;
}

/** The merge policy's CI waivers in force (T-0424), each with a button to end it. */
function waivers(): string {
  const chips = (S!.mergePolicy ?? []).map((p) => {
    const c = policyChip(p, S!.tasks);
    const text = `${t('mq.policy')} · ${c.scope === 'today' ? t('mq.policyToday', { time: c.label }) : c.label}`;
    return `<span class="pill mq-pol" data-tone="warning"><span>${esc(text)}</span><button type="button" class="btn btn-icon btn-mark btn-ghost clear-x always" data-action="mq-unwaive" data-v="${c.scope}" data-id="${esc(c.taskId)}" data-tip="${esc(t('mq.policyClear'))}" aria-label="${esc(`${t('mq.policyClear')}: ${text}`)}"><svg><use href="#s-x"/></svg></button></span>`;
  }).join('');
  return chips && `<div class="mq-pols">${chips}</div>`;
}

/** The section's heading: its name and how many are in line, the one being merged with them. */
export function mergeTitle(): string {
  const n = rowsNow().filter((r) => r.pos !== null).length;
  return `${t('mq.title')}${n ? `<span class="q-slots-t">${n}</span>` : ''}`;
}

/** The rail's button: its glyph, its count and what it says. */
export function mergeRailView(): { glyph: string; n: number; badge: 'err' | 'plain' | null; label: string } {
  const rows = rowsNow(), r = mergeRail(rows), { head, line, left } = mergeParts(rows);
  const label = [`${t('mq.title')} ${line.length + (head ? 1 : 0)}`, head ? `${nameOf(head)} · ${t(phaseKey(head.state as MergeQueuePhase))}` : '', left.length ? t('mq.left', { why: left.length }) : ''].filter(Boolean).join(', ');
  return { glyph: `<span class="ic k-${r.kind}" aria-hidden="true">${sym('s-merge')}</span>`, n: r.n, badge: r.badge, label };
}
