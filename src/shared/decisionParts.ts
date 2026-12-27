import type { CardKey } from './decisionView';
import { answered, NO_PICK, ownWords, partPick, partSaid, partWords, pickOn } from './opinion';
import { rankOptions, recommendedOf, stripMark } from './recommend';
import type { Decision, DecisionPart, DecisionRef } from './types';

/**
 * A card that asks several questions (T-0500, option C of T-0485): one question at a time, then a summary step that
 * sends every answer at once. Pure; main keeps the state on the decision (`parts`, `step`) so it outlives a restart
 * and the inbox and the phone read the same step.
 */

/** At most this many questions on one card; a short key ("L3") of at most KEY_MAX characters names each. */
export const PARTS_MAX = 6;
export const KEY_MAX = 8;
/** How an answer list names a question the user did not answer. */
export const NO_ANSWER = '(no answer)';

/** A question as request_decision gives it. */
export interface PartAsk { key?: string | null; question: string; options: string[]; recommended?: string | null }
/** A ref as request_decision gives it, with the key of the question it belongs to. */
export interface PartRef { ref: DecisionRef; question?: string | null }

/**
 * The questions as the card keeps them: options ranked (the recommended first, shared/recommend.ts), keys trimmed and
 * made unique ("Q2" when missing or taken). A ref goes to the question its key names, else to the first question
 * with its option; the rest stay on the card.
 */
export function makeParts(asks: readonly PartAsk[], given: readonly PartRef[] = []): { parts: DecisionPart[]; refs: DecisionRef[] } {
  const seen = new Set<string>();
  const parts = asks.slice(0, PARTS_MAX).map((a, i): DecisionPart => {
    let key = (a.key ?? '').replace(/\s+/g, ' ').trim().slice(0, KEY_MAX);
    if (!key || seen.has(key)) key = `Q${i + 1}`;
    seen.add(key);
    return { key, question: a.question.trim(), options: rankOptions(a.options.map((label) => ({ label })), a.recommended), answer: null };
  });
  const refs: DecisionRef[] = [];
  for (const { ref, question } of given) {
    const opt = ref.option ? stripMark(ref.option).label : '';
    const p = parts.find((x) => question?.trim() && x.key === question.trim()) ?? (opt ? parts.find((x) => x.options.some((o) => o.label === opt)) : undefined);
    if (!p) { refs.push(ref); continue; }
    (p.refs ??= []).push(opt && p.options.some((o) => o.label === opt) ? { ...ref, option: opt } : { ...ref, option: undefined });
  }
  return { parts, refs };
}

type Steps = Pick<Decision, 'parts' | 'step'>;

/** The step the card shows: a question's index, or parts.length for the summary. */
export function stepOf(d: Steps): number {
  const n = d.parts?.length ?? 0;
  return Math.min(n, Math.max(0, Math.trunc(Number(d.step) || 0)));
}

/** The key of the question the card shows, '' for its summary: what a message about the card remembers it asked (T-0682). */
export const stepKey = (d: Steps): string => d.parts?.[stepOf(d)]?.key ?? '';

/** Whether the card shows its summary, the step that sends. */
export const onSummary = (d: Steps) => !!d.parts?.length && stepOf(d) === d.parts.length;

/**
 * What the user does on a step: pick an option of question q (null takes the pick off), write on it in their own words
 * (T-0629, T-0682), go back, skip on, jump to a step, or take every recommendation left. `stay`: the pick or the words
 * are kept and the step stays, as while the user is still writing.
 */
export type StepAct = { act: 'pick'; q: number; label: string | null; stay?: boolean } | { act: 'say'; q: number; text: string; stay?: boolean } | { act: 'back' } | { act: 'next' } | { act: 'go'; step: number } | { act: 'rec' };

/**
 * The card after the act, or null when it means nothing on it (no parts, an unknown question or option).
 * A pick, and words, go on to the next question not answered after it, else to the summary; words that are empty on a
 * question with no pick go nowhere. A question with no recommendation stays unanswered by `rec`, and one answered in
 * words only gets no pick from it.
 */
export function applyStep(d: Steps, a: StepAct): { parts: DecisionPart[]; step: number } | null {
  const parts = d.parts;
  if (!parts?.length) return null;
  const n = parts.length;
  const at = stepOf(d);
  const put = (q: number, to: { answer?: string | null; say?: string }, stay = false) => {
    const was = parts[q];
    if (!was) return null;
    const { say = '', ...p } = { ...was, answer: partPick(was), say: was.say ?? partWords(was), ...to };
    const now: DecisionPart = say ? { ...p, say } : p;
    if (!stay && !answered(now)) return null;
    const next = parts.map((x, i) => (i === q ? now : x));
    if (stay) return { parts: next, step: at };
    const after = next.findIndex((x, i) => i > q && !answered(x));
    return { parts: next, step: after < 0 ? n : after };
  };
  switch (a.act) {
    case 'pick': return a.label === null || pickOn(parts[a.q]?.options ?? [], a.label) ? put(a.q, { answer: a.label }, a.stay) : null;
    // Kept as typed while writing, so the field gets its own text back.
    case 'say': return put(a.q, { say: a.stay ? String(a.text ?? '') : String(a.text ?? '').trim() }, a.stay);
    case 'back': return { parts, step: Math.max(0, at - 1) };
    case 'next': return { parts, step: Math.min(n, at + 1) };
    case 'go': return Number.isInteger(a.step) ? { parts, step: Math.min(n, Math.max(0, a.step)) } : null;
    case 'rec': return { parts: parts.map((x) => (answered(x) ? x : { ...x, answer: recommendedOf(x.options)?.label ?? null })), step: n };
  }
}

/** What a note written on the summary is headed with, after the questions' lines. */
const NOTE = '\nNote: ';
/** Words of several lines stay under their own question: the lines after the first are indented. */
const under = (s: string) => s.replace(/\s*\n\s*/g, '\n  ');

/**
 * One line per question: its key, its text and the option picked exactly as written, with the recommendation when the
 * user picked another; under it the user's own words, marked as theirs (T-0682); then the note written on the summary.
 */
export function partsAnswer(parts: readonly DecisionPart[], note = ''): string {
  return parts.map((p) => {
    const rec = recommendedOf(p.options)?.label;
    const pick = partPick(p);
    const own = ownWords(partWords(p)).replace(/\n/g, '\n  ');
    const other = answered(p) && rec && rec !== pick ? ` (recommended: ${rec})` : '';
    return `${p.key} ${p.question}: ${pick ?? (own ? NO_PICK : NO_ANSWER)}${other}${own ? `\n  ${own}` : ''}`;
  }).join('\n') + (note.trim() ? `${NOTE}${under(note.trim())}` : '');
}

/** The note in an answer that lists every question ('' with none), or null for an answer that is not such a list. */
export function partsNote(parts: readonly DecisionPart[] | null | undefined, ans: string): string | null {
  if (!parts?.length) return null;
  const list = partsAnswer(parts);
  if (ans === list) return '';
  return ans.startsWith(list + NOTE) ? ans.slice(list.length + NOTE.length) : null;
}

/**
 * The answer with the picks so far and every other question's recommendation (Away), or null when a question left
 * has none: it waits for the user.
 */
export function recommendedAnswer(parts: readonly DecisionPart[]): string | null {
  if (!parts.length || parts.some((p) => !answered(p) && !recommendedOf(p.options))) return null;
  return partsAnswer(parts.map((p) => (answered(p) ? p : { ...p, answer: recommendedOf(p.options)!.label })));
}

/** The answers in one line, as the chat log and the phone show them: "L3 B · L4 A “smaller” · L5 —". */
export function partsShown(parts: readonly DecisionPart[]): string {
  return parts.map((p) => `${p.key} ${partSaid(p).replace(/\s+/g, ' ') || '—'}`).join(' · ');
}

/** What a key does on a card with parts: a number picks on the question shown, Enter sends from the summary. */
export function partKey(d: Steps, k: CardKey): { action: 'dec-pick'; val: string } | { action: 'dec-send' } | null {
  if (!d.parts?.length) return null;
  if (onSummary(d)) return k.act === 'enter' ? { action: 'dec-send' } : null;
  const label = k.act === 'pick' ? d.parts[stepOf(d)]?.options[k.n - 1]?.label : undefined;
  return label ? { action: 'dec-pick', val: label } : null;
}
