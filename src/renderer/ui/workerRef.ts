// A Worker named in an answer of the Dispatcher's, as a button with the state of the task the answer was about
// (T-0688, shared/workerRefs.ts). The markup of a message holds no state, so a step does not make the message again:
// paintWorkerRefs writes the states on the buttons there are.
import { handoutState } from '../../shared/handouts';
import { clockText } from '../../shared/clockText';
import type { ChatItem, Task } from '../../shared/types';
import { answerContexts, answerTask, linkWorkerIds, refNote, type AnswerContext } from '../../shared/workerRefs';
import { esc, locale, S, t, worker } from './core';
import { HAND_ICON, HAND_PILL } from './handouts';

/** The context of each answer of the thread being drawn, and the tasks of each Worker. */
let contexts = new Map<string, AnswerContext>();
let tasksOf = new Map<string, Task[]>();

/** Before a draw of the thread: what its answers came with. */
export function layWorkerRefs(all: ChatItem[]): void {
  contexts = answerContexts(all);
  tasksOf = new Map();
  for (const x of S!.tasks) if (x.workerId) tasksOf.set(x.workerId, [...(tasksOf.get(x.workerId) ?? []), x]);
}

/** An answer's HTML with its Workers as buttons. A Worker the app does not know stays text; an archived one is known. */
export function workerRefsHtml(html: string, c: ChatItem): string {
  return linkWorkerIds(html, (id) => {
    if (!worker(id)) return null;
    const x = answerTask(c, contexts.get(c.id), tasksOf.get(id) ?? []);
    const of = x ? ` data-for="${esc(x)}" data-tip-card="tref:${esc(x)}"` : '';
    return `<span class="tref wref" data-tref data-action="open-worker" data-id="${id}" data-worker="${id}"${of} role="button" tabindex="0" aria-label="${id}"><span class="ic k-idle" aria-hidden="true"><svg><use href="#g-idle"/></svg></span>${id}</span>`;
  });
}

const put = (el: Element, name: string, v: string | null): boolean => {
  if (el.getAttribute(name) === v) return false;
  if (v === null) el.removeAttribute(name); else el.setAttribute(name, v);
  return true;
};

/** Writes each button's state, step or start time where it differs from what it shows. Returns whether any did. */
export function paintWorkerRefs(th: HTMLElement): boolean {
  const els = th.querySelectorAll<HTMLElement>('.wref');
  if (!els.length) return false;
  const byId = new Map(S!.tasks.map((x) => [x.id, x]));
  const asking = new Set(S!.decisions.filter((d) => d.status === 'pending').map((d) => d.taskId));
  let any = false;
  for (const el of els) {
    const x = byId.get(el.dataset.for ?? '');
    const id = el.dataset.id!;
    const st = x ? handoutState(x, asking.has(x.id)) : null;
    const [kind, glyph] = st ? HAND_ICON[st] : ['idle', 'idle'];
    const n = x && st ? refNote(st, x) : null;
    const note = !n ? null : 'step' in n ? n.step : clockText(n.at, { locale: locale() });
    const label = [id, st && t(HAND_PILL[st][1]), note, x?.title].filter(Boolean).join(' · ');
    const own = [put(el, 'data-st', kind), put(el, 'data-note', note), put(el, 'aria-label', label)];
    const icon = el.firstElementChild!;
    put(icon, 'class', `ic k-${kind}`);
    put(icon.querySelector('use')!, 'href', `#g-${glyph}`);
    any ||= own.some(Boolean);
  }
  return any;
}
