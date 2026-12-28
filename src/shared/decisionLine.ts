// The line of an answered decision (T-0694): the question and the picks in words. A pick that is only a letter or a number
// ("B", "2") says nothing without its card, so it takes its option's description along.

import { partsNote } from './decisionParts';
import type { Key } from './i18n';
import { partPick, partWords, pickOn, withWords } from './opinion';
import { shownAnswer } from './remoteDecision';
import type { Decision, DecisionOption, DecisionRef, DecisionSaid } from './types';
import { askLine, decisionName } from './workerState';

type Say = (key: Key, vars?: Record<string, string | number>) => string;

export const cut = (s: string, n: number) => { const l = s.replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1).trimEnd()}…` : l; };

/** What is kept of the question: more than two lines of a wide chat hold, so only the window cuts it, where it ends (T-0722). */
const Q_MAX = 500;

const BARE =/^[([]?(?:[a-z]|\d{1,3})[)\].:]?$/i;

/** An option in words: its label, with what it stands for when the label is only a letter or a number. */
export function optionWords(options: readonly DecisionOption[], refs: readonly DecisionRef[] | null | undefined, label: string): string {
  if (!BARE.test(label.trim())) return label;
  const words = options.find((o) => o.label === label)?.description?.trim() || refs?.find((r) => r.option === label)?.name?.trim();
  return words ? `${label} · ${cut(words, 80)}` : label;
}

/** What the chat keeps of the answer `ans` to a card. `by`: the app answered for the user. */
export function decisionSaid(say: Say, d: Decision, ans: string, by?: DecisionSaid['by']): DecisionSaid {
  const note = partsNote(d.parts, ans);
  // The app's own options (allow, deny) are keys: the line has their words.
  const pick = pickOn(d.options, ans) && shownAnswer(say, { source: d.source }, ans);
  const a = note !== null
    ? d.parts!.map((p) => { const o = partPick(p); return { q: cut(p.question, 120), pick: cut(withWords(o && optionWords(p.options, p.refs, o), partWords(p)), 160) }; })
    : [{ q: '', pick: cut(pick ? withWords(optionWords(d.options, d.refs, pick), d.say) : shownAnswer(say, { source: d.source, say: d.say }, ans), 240) }];
  return {
    // Every plan card has the same title: its own first line says which one it was.
    q: cut(d.source === 'plan' ? askLine(d) : decisionName(d), Q_MAX),
    a,
    ...(note?.trim() ? { note: cut(note, 160) } : {}),
    ...(by ? { by } : {}),
    ...(d.workerId ? { worker: d.workerId } : {}),
    ...(d.taskId ? { task: d.taskId } : {}),
  };
}

/** The questions with the same answer together, in the order asked; those without one last, with '' for the pick. */
export function saidGroups(a: DecisionSaid['a']): { pick: string; names: string[] }[] {
  const out = new Map<string, string[]>();
  for (const x of a) out.set(x.pick, [...(out.get(x.pick) ?? []), x.q]);
  const all = [...out].map(([pick, names]) => ({ pick, names }));
  return [...all.filter((g) => g.pick), ...all.filter((g) => !g.pick)];
}
