import type { StepAct } from './decisionParts';
import { holdActOf } from './mergeHold';
import type { Decision, DecisionPart } from './types';

/**
 * The user's own words on a decision card (T-0682): each question has a text field beside its options, and what is
 * written goes with the option picked or stands alone as the answer. Which words belong to which question, what an
 * option's press does while words are being written, and how both read to a person, the Dispatcher and a Worker. Pure.
 */

/** Words written in two places on one question, each on its own lines: the later ones never replace the earlier. */
export const addWords = (was: string | null | undefined, more: string): string => [was?.trim(), more.trim()].filter(Boolean).join('\n');

/** What stands in the option's place for a question answered in words only. */
export const NO_PICK = '(no option picked)';
/** How the user's own words are marked for the Dispatcher and a Worker, apart from the option. */
export const OWN = 'The user\'s own words: ';

/** The label when it is one of the options, else null. */
export const pickOn = (options: readonly { label: string }[], label: string | null | undefined): string | null => (label && options.some((o) => o.label === label) ? label : null);

type Said = Pick<DecisionPart, 'options' | 'answer' | 'say'>;
/** The option picked for a question. */
export const partPick = (p: Said): string | null => pickOn(p.options, p.answer);
/** The user's words on a question; a card from before T-0682 has a written answer in the pick's place. */
export const partWords = (p: Said): string => (p.say ?? (p.answer && !partPick(p) ? p.answer : '')).trim();
/** Picked, written on, or both. */
export const answered = (p: Said): boolean => !!partPick(p) || !!partWords(p);

/** An option and the words with it, as people read them: `A “after lunch”`; words alone as they are. */
export function withWords(pick: string | null | undefined, words: string | null | undefined): string {
  const w = (words ?? '').trim();
  return pick ? (w ? `${pick} “${w}”` : pick) : w;
}
/** A question's answer as people read it, '' with none. */
export const partSaid = (p: Said): string => withWords(partPick(p), partWords(p));

type Draft = Pick<Decision, 'options'> & Partial<Pick<Decision, 'parts' | 'pick' | 'say'>>;

/**
 * What is kept on a card before it is sent: `mark` the option picked on a card with one question (null takes it off),
 * `note` the words written on it, or on the summary of a card with several.
 */
export type DraftAct = { act: 'mark'; label: string | null } | { act: 'note'; text: string };

/** The card's fields after the act, or null when it is another act or names no option of the card. */
export function applyDraft(d: Draft, a: DraftAct | StepAct): Partial<Pick<Decision, 'pick' | 'say'>> | null {
  if (a.act === 'note') return { say: String(a.text ?? '') || undefined };
  if (a.act !== 'mark' || d.parts?.length) return null;
  if (a.label === null) return { pick: undefined };
  return pickOn(d.options, a.label) ? { pick: a.label } : null;
}

/**
 * What a press on an option does. With no words in the card's text field it answers at once, as a card with buttons only
 * would, also when the user was in the field and left it empty (T-0850). With words it only marks the option, or takes
 * the mark off, so they can still be finished and go with it; the second press of a double click does nothing then.
 */
export function optionPress(s: { words: string; picked: boolean; clicks?: number }): 'go' | 'mark' | 'unmark' | 'none' {
  if (!s.words.trim()) return 'go';
  if ((s.clicks ?? 0) > 1) return 'none';
  return s.picked ? 'unmark' : 'mark';
}

/** The line with the user's words, the lines after its first indented so it stays one block; '' without words. */
export const ownWords = (words: string | null | undefined): string => ((words ?? '').trim() ? `${OWN}${words!.trim().replace(/\s*\n\s*/g, '\n  ')}` : '');

/**
 * What the Dispatcher hears for an answer: `heard`, the option with what the app did about it, then the words written
 * beside it; or, when the words are the whole answer, that no option was picked and the words. Of a question with no
 * options the words are the answer as they are.
 */
export function toldAnswer(options: Decision['options'], ans: string, heard: string, words: string): string {
  const alone = options.length > 0 && !pickOn(options, ans);
  const own = ownWords(alone ? ans : words);
  return own ? `${alone ? heard.replace(ans, () => NO_PICK) : heard}\n${own}` : heard;
}

/** Cards with options that make the app itself act: run a script, update the app, start a loop or put a proposed change in place (the first one), settle a held merge or a full run that did not finish. */
type Acting = Pick<Decision, 'options'> & Partial<Pick<Decision, 'script' | 'appUpdate' | 'loopStart' | 'change' | 'mergeHold' | 'fullRun'>>;
/**
 * Whether the app holds back what the option would make it do: words came with it, and only the Dispatcher can tell
 * whether they change it ("Run", "but after lunch").
 */
export function heldByWords(d: Acting, ans: string, words: string): boolean {
  if (!words.trim()) return false;
  if (d.mergeHold) return !!holdActOf(d.mergeHold, ans, d.options.map((o) => o.label));
  if (d.fullRun) return d.options.some((o) => o.label === ans);
  return !!(d.script || d.appUpdate || d.loopStart || d.change) && ans === d.options[0]?.label;
}
/** What stands after the option the Dispatcher hears then. */
export const HELD_BACK = '(not done yet: the user wrote words with it, so the app did nothing; follow the words, and ask again if it should still be done)';

/** An answered card's answer for a Worker: the option as the Worker wrote it, then the user's words, which win over it. */
export function answerWithWords(option: string, words: string | null | undefined): string {
  const own = ownWords(words);
  return own ? `${option}\n${own}\n(Where these words change or limit the option, follow them.)` : option;
}
