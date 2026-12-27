// A mock-up task, the decision card that picks one of its options, and the code task built from the pick (T-0520).
// The card is tied to the mock-up task (request_decision's mockup_task_id, or a ref the task's report named); its
// answer tells the Dispatcher the chosen option's links; create_task's mockup_task_id carries the pick, the topic, the
// area, the repository and the scope into the new task, and the two tasks point at each other.
import { partsNote } from './decisionParts';
import { linkKey, linkUrl } from './linkify';
import { partWords, withWords } from './opinion';
import { standing } from './revert';
import type { TaskScope } from './requestScope';
import type { Decision, DecisionRef, Task } from './types';

type Card = Pick<Decision, 'id' | 'source' | 'status' | 'options' | 'answer' | 'refs' | 'parts' | 'mockupTask' | 'answeredAt'> & Partial<Pick<Decision, 'say'>>;

const pathKey = (p: string) => p.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const refKey = (r: DecisionRef) => (r.url ? linkKey(r.url) : r.path ? pathKey(r.path) : '');

/** The keys of what a task's report named: its links (artifacts, pages) and its files. */
function taskKeys(x: Pick<Task, 'links' | 'files'>): Set<string> {
  return new Set([
    ...(x.links ?? []).map((l) => linkKey(linkUrl(l))),
    ...(x.files ?? []).map(pathKey),
  ]);
}

/**
 * The mock-up task a card is about: the id its asker gave when that task exists, else the newest task with no code
 * (kind other) whose report named one of the card's per-option refs (its own or its questions'). Null when neither.
 */
export function mockupTaskOf(given: string | null | undefined, refs: readonly DecisionRef[], tasks: readonly Task[]): string | null {
  const id = given?.trim();
  if (id) return tasks.find((x) => x.id.toLowerCase() === id.toLowerCase())?.id ?? null;
  // Only an option's own ref: a link in the question or its context (a PR, a report) is not a mock-up.
  const keys = refs.filter((r) => r.option).map(refKey).filter(Boolean);
  if (!keys.length) return null;
  const hit = [...tasks].reverse().find((x) => { if (x.kind !== 'other') return false; const own = taskKeys(x); return keys.some((k) => own.has(k)); });
  return hit?.id ?? null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The option an answer chose: its label as written, or the one label the answer's words contain. Null otherwise. */
function chosen(labels: readonly string[], answer: string | null | undefined): string | null {
  const a = (answer ?? '').trim();
  if (!a) return null;
  const exact = labels.find((l) => same(l, a));
  if (exact) return exact;
  const inside = labels.filter((l) => l.trim() && a.toLowerCase().includes(l.trim().toLowerCase()));
  return inside.length === 1 ? inside[0] : null;
}

/** What a card's answer picked: each chosen option's label and the refs given for it. */
export interface MockupPick { option: string; refs: DecisionRef[] }

export function pickOf(d: Card, answer?: string | null): MockupPick[] {
  if (d.parts?.length) {
    return d.parts.flatMap((p) => {
      // A pick is the label itself; a question answered in words (T-0629) picks nothing, whatever labels they contain.
      const o = p.options.find((x) => x.label === p.answer)?.label;
      return o ? [{ option: o, refs: (p.refs ?? []).filter((r) => same(r.option ?? '', o)) }] : [];
    });
  }
  const o = chosen(d.options.map((x) => x.label), answer ?? d.answer);
  return o ? [{ option: o, refs: (d.refs ?? []).filter((r) => same(r.option ?? '', o)) }] : [];
}

const refText = (r: DecisionRef) => {
  const at = r.url ?? r.path ?? '';
  return r.name && r.name !== at ? `${r.name} ${at}` : at;
};

/** The line after a "[Decision answer]" on a card tied to a mock-up task; '' for any other card. */
export function mockupNote(d: Card, answer: string | null | undefined, tasks: readonly Pick<Task, 'id' | 'title'>[]): string {
  if (d.source !== 'dispatcher' || !d.mockupTask) return '';
  const m = tasks.find((x) => x.id === d.mockupTask);
  if (!m) return '';
  const picks = pickOf(d, answer);
  const links = picks.flatMap((p) => p.refs.map(refText));
  const chose = picks.length ? ` Chosen: ${picks.map((p) => `"${p.option}"`).join(', ')}${links.length ? ` (${links.join('; ')})` : ''}.` : '';
  return `Mock-up task: ${m.id} "${m.title}".${chose} For the code task built from it, pass mockup_task_id: ${m.id} to create_task: the app adds the pick to its prompt and links the two tasks.`;
}

/** The newest answered card tied to a mock-up task, and its newest open one. */
export function cardsOf(mockup: string, cards: readonly Card[]): { answered: Card | null; open: Card | null } {
  const own = cards.filter((d) => d.source === 'dispatcher' && d.mockupTask === mockup);
  const answered = own.filter((d) => d.status === 'answered').sort((a, b) => (a.answeredAt ?? '').localeCompare(b.answeredAt ?? '')).pop() ?? null;
  const open = own.filter((d) => d.status === 'pending').pop() ?? null;
  return { answered, open };
}

/** create_task's fields that a mock-up fills when they are left out. */
export interface BuildAsk { prompt: string; repo?: string; topic?: string; area?: string; scope?: Partial<TaskScope> }

/**
 * create_task's fields for the code task built from mock-up task `m`: the prompt gets the mock-up and the pick
 * (unless it already names them), and the repository, topic, area and scope are the mock-up's when left out. An
 * error when the card tied to it is still open: the pick is not known yet.
 */
export function buildFrom<A extends BuildAsk>(a: A, m: Task, cards: readonly Card[]): A | { error: string } {
  const { answered, open } = cardsOf(m.id, cards);
  if (!answered && open) return { error: `The decision card ${open.id} on mock-up ${m.id} is not answered yet: wait for its "[Decision answer]", or leave out mockup_task_id.` };
  const picks = answered ? pickOf(answered) : [];
  const all = (m.links ?? []).map(linkUrl);
  const links = picks.length ? picks.flatMap((p) => p.refs.map((r) => r.url ?? r.path ?? '')).filter(Boolean) : all;
  // An answer that matched no option (free words, two labels) goes as it was, so the Worker does not pick one itself;
  // so do words written with the option, and a card's whole list when a question has words or a note went along (T-0629, T-0682).
  const worded = answered?.parts?.length ? answered.parts.some((p) => !!partWords(p)) || !!partsNote(answered.parts, answered.answer ?? '') : !!answered?.say;
  const said = answered && (!picks.length || worded) ? withWords(answered.answer, answered.say).replace(/\s+/g, ' ').trim() : '';
  const lines = [
    `Mock-up: ${m.id} "${m.title}"`,
    ...(picks.length ? [`Chosen option: ${picks.map((p) => p.option).join(', ')}`] : []),
    ...(said ? [`The user's answer: ${said}`] : []),
    ...(links.length ? [`${picks.length ? 'Build from' : 'Mock-up links'}: ${links.join(' ')}`] : []),
  ];
  const named = new RegExp(`(?<![\\w-])${m.id}(?![\\w-])`).test(a.prompt);
  const known = named && !said && links.every((l) => a.prompt.includes(l)) && picks.every((p) => a.prompt.includes(p.option));
  const scope = a.scope ?? (m.scope ? { target: m.scope.target, ...(picks.length ? { change: said || picks.map((p) => p.option).join(', ') } : {}), ...(m.scope.keep ? { keep: m.scope.keep } : {}) } : undefined);
  return {
    ...a,
    prompt: known ? a.prompt : `${a.prompt.trimEnd()}\n\n${lines.join('\n')}`,
    ...(a.repo || !m.repo ? {} : { repo: m.repo }),
    ...(a.topic || !m.topic ? {} : { topic: m.topic }),
    ...(a.area || !m.area ? {} : { area: m.area }),
    ...(scope ? { scope } : {}),
  };
}

/** The task built from mock-up `id` that still stands (not failed, cancelled or closed unmerged), the newest; null when none. */
export function builtFrom(id: string, tasks: readonly Task[]): Task | null {
  return [...tasks].reverse().find((x) => x.mockupOf === id && standing(x)) ?? null;
}
