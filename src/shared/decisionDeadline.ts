// Decision deadlines (T-0513): a Dispatcher card may say when it settles by itself and with which option. With no
// answer by then it is settled with that option (the recommended one unless another is named), marked "auto: deadline",
// and the Dispatcher hears it as a "[Decision answer]". Never on a card only the user may decide, nor on a run_script
// card. Main keeps the clock (main/decisionDeadlines.ts); the rules are here.

import { hourMinute } from './clockText';
import { applyStep, partsAnswer } from './decisionParts';
import { answered, ownWords } from './opinion';
import { recommendedOf } from './recommend';
import type { Decision, DecisionDeadline, DecisionPart } from './types';

/** The word default_option takes for the card's recommended option. */
export const RECOMMENDED = 'recommended';
/** The shortest and longest wait a deadline may give. */
export const DEADLINE_MIN_MIN = 1;
export const DEADLINE_MAX_MIN = 7 * 24 * 60;

/** The tool's deadline fields. */
export interface DeadlineAsk { deadline_minutes?: number; deadline_at?: string; default_option?: string }

type Card = Pick<Decision, 'options'> & Partial<Pick<Decision, 'parts' | 'userOnly' | 'script' | 'appUpdate' | 'loopStart' | 'change' | 'deadline' | 'say'>>;

/** Whether the tool call says anything about a deadline. */
export const asksDeadline = (a: DeadlineAsk) => a.deadline_minutes !== undefined || !!a.deadline_at?.trim() || !!a.default_option?.trim();

/**
 * The card's deadline after the call: unchanged (`keep`), the new one, or why it cannot have it. A new time replaces
 * the old one; a default_option alone changes the option of the deadline the card has. `card` is the card as it will
 * be (its options, its needs_user), so update_decision checks the option against the new options.
 */
export function deadlineFrom(a: DeadlineAsk, card: Card, now: number): { keep: true } | { deadline: DecisionDeadline } | { error: string } {
  if (!asksDeadline(a)) return { keep: true };
  if (card.script) return { error: 'A run_script card has no deadline: it runs on the user\'s approval only.' };
  if (card.appUpdate) return { error: 'An update_app card has no deadline: it starts on the user\'s approval only.' };
  if (card.loopStart) return { error: 'A loop\'s start card has no deadline: it starts on the user\'s own press only.' };
  if (card.change) return { error: 'A card that asks to save, remove or change something has no deadline: it is done on the user\'s own press only.' };
  if (card.userOnly !== false) return { error: 'A deadline needs needs_user false: a card only the user may decide waits for them.' };
  if (a.deadline_minutes !== undefined && a.deadline_at?.trim()) return { error: 'Give deadline_minutes or deadline_at, not both.' };
  let at: number | null = null;
  if (a.deadline_minutes !== undefined) {
    if (!Number.isFinite(a.deadline_minutes) || a.deadline_minutes < DEADLINE_MIN_MIN || a.deadline_minutes > DEADLINE_MAX_MIN) {
      return { error: `deadline_minutes is ${DEADLINE_MIN_MIN} to ${DEADLINE_MAX_MIN} (7 days).` };
    }
    at = now + Math.round(a.deadline_minutes * 60_000);
  } else if (a.deadline_at?.trim()) {
    const t = Date.parse(a.deadline_at.trim());
    if (!Number.isFinite(t)) return { error: 'deadline_at is not a date and time (ISO 8601, such as 2026-12-20T09:00:00+09:00).' };
    if (t < now + DEADLINE_MIN_MIN * 60_000) return { error: 'deadline_at is in the past or less than a minute away.' };
    if (t > now + DEADLINE_MAX_MIN * 60_000) return { error: 'deadline_at is more than 7 days away.' };
    at = t;
  }
  const prev = card.deadline && !card.deadline.hit ? card.deadline : null;
  if (at === null && !prev) return { error: 'default_option goes with deadline_minutes or deadline_at.' };
  const said = a.default_option?.trim();
  const option = said === undefined || said === '' ? (at === null ? prev!.option : null) : said.toLowerCase() === RECOMMENDED ? null : said;
  const deadline: DecisionDeadline = { at: new Date(at ?? Date.parse(prev!.at)).toISOString(), option };
  return defaultAnswer({ ...card, deadline }) ? { deadline } : { error: defaultMissing(card, option) };
}

function defaultMissing(card: Card, option: string | null): string {
  if (card.parts?.length) return option !== null ? 'A card with several questions settles with its recommendations only: leave default_option out.' : 'Every question needs a recommended option to settle with at the deadline.';
  return option === null ? 'The card has no recommended option: set recommended or name default_option.' : `default_option must be one of the options: ${card.options.map((o) => o.label).join(', ')}.`;
}

/**
 * What the card is settled with at its deadline: the answer, and for a card with several questions its questions with
 * the recommendations filled in. Null when there is nothing to settle with (an option no longer on the card).
 */
export function defaultAnswer(d: Card): { answer: string; parts?: DecisionPart[] } | null {
  const dl = d.deadline;
  if (!dl) return null;
  if (d.parts?.length) {
    if (dl.option !== null) return null;
    const parts = applyStep({ parts: d.parts, step: d.parts.length }, { act: 'rec' })?.parts;
    // As Away does: only when every question not answered yet has a recommended option.
    return parts?.every(answered) ? { answer: partsAnswer(parts, d.say), parts } : null;
  }
  const label = dl.option === null ? recommendedOf(d.options)?.label : d.options.find((o) => o.label === dl.option)?.label;
  return label ? { answer: label } : null;
}

/** The pending cards whose deadline has come, oldest deadline first. */
export function dueDeadlines<T extends Pick<Decision, 'status'> & Partial<Pick<Decision, 'deadline'>>>(decisions: readonly T[], now: number): T[] {
  return decisions.filter((d) => d.status === 'pending' && d.deadline && !d.deadline.hit && Date.parse(d.deadline.at) <= now)
    .sort((a, b) => Date.parse(a.deadline!.at) - Date.parse(b.deadline!.at));
}

/** When the next pending deadline comes, or null with none. */
export function nextDeadline(decisions: readonly (Pick<Decision, 'status'> & Partial<Pick<Decision, 'deadline'>>)[]): number | null {
  const ts = decisions.filter((d) => d.status === 'pending' && d.deadline && !d.deadline.hit).map((d) => Date.parse(d.deadline!.at)).filter(Number.isFinite);
  return ts.length ? Math.min(...ts) : null;
}

/** The time left as a terse label's key and numbers: "12m", "1h 30m", "5h", "2d" (rounded up to the minute). */
export function deadlineLeft(at: string, now: number): { key: 'dec.ddl.m' | 'dec.ddl.hm' | 'dec.ddl.h' | 'dec.ddl.d'; n: number; m?: number } {
  const min = Math.max(0, Math.ceil((Date.parse(at) - now) / 60_000));
  if (min < 60) return { key: 'dec.ddl.m', n: min };
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 10) return m ? { key: 'dec.ddl.hm', n: h, m } : { key: 'dec.ddl.h', n: h };
  if (min < 48 * 60) return { key: 'dec.ddl.h', n: Math.round(min / 60) };
  return { key: 'dec.ddl.d', n: Math.round(min / 1440) };
}

/** The deadline as a clock time for a message that stays as sent: "14:30", or "12/20 14:30" on another day. */
export function deadlineClock(at: string, now: number): string {
  const d = new Date(at), today = new Date(now);
  const time = hourMinute(d);
  return d.toDateString() === today.toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

/** The option a card's deadline settles with, as shown: its label, or the recommended one's. */
export function deadlineOption(d: Card): string | null {
  if (!d.deadline) return null;
  if (d.parts?.length) return null;
  return d.deadline.option ?? recommendedOf(d.options)?.label ?? null;
}

/** What the Dispatcher hears when a card settled at its deadline; `unsent`: the option the user had marked and the words they had written on it but not sent (T-0682). */
export function deadlineNote(title: string, answer: string, several: boolean, unsent: { pick?: string | null; say?: string } = {}): string {
  const head = `[Decision answer] Question: ${title.replace(/\s+/g, ' ').trim()}`;
  const tail = several
    ? '(auto: deadline. No answer came by the card\'s deadline, so the questions the user had not answered took their recommended option; those are not the user\'s own answers.)'
    : '(auto: deadline. No answer came by the card\'s deadline, so it was settled with its default option; it is not the user\'s own answer.)';
  const draft = [unsent.pick ? `Option marked: ${unsent.pick}.` : '', ownWords(unsent.say)].filter(Boolean).join(' ');
  return (several ? `${head}\nAnswers:\n${answer}\n${tail}` : `${head}\nAnswer: ${answer} ${tail}`) + (draft ? `\nWritten on the card but not sent. ${draft}` : '');
}
