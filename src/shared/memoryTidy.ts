// A bot's memory tidy (T-0346): a shorter bots/<name>.md, proposed on Tidy or applied by the nightly switch. The model
// writes it (main/memoryTidy.ts); what it may give back, when the nightly one is due and what the tab shows are here.

import { fitNewest } from './memoryBudget';

/** What a bot keeps about its memory tidies (on the Bot). */
export interface BotMemoryState {
  /** Tidied by itself once a day when its file is over the budget. */
  nightly?: boolean;
  /** The last tidy applied, by Apply or the nightly one. */
  tidiedAt?: string;
  /** The last nightly try, applied or not: a failed one is not tried again the same day. */
  triedAt?: string;
}

/** A tidy aims at this share of the budget, so a few new entries do not take the file over it again at once. */
export const TIDY_SHARE = 0.7;
/** The nightly tidy runs at the first check from this local hour on, once a day (a computer off at night tidies in the morning). */
export const NIGHTLY_HOUR = 3;

/** Characters a tidy aims at for a file with this budget. */
export const tidyTarget = (budget: number) => Math.floor(budget * TIDY_SHARE);

/** "108%": the file's characters against its budget, for the tab's label; null without a budget. */
export function usedPct(chars: number, budget: number | null): string | null {
  return budget ? `${Math.round((chars / budget) * 100)}%` : null;
}

/** Why a proposed text is not taken: it says the same, lost every entry, is not shorter, is still over the budget or links somewhere new. */
export type TidyRefusal = 'same' | 'empty' | 'longer' | 'over' | 'link';

const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();
/** A file's own first lines: its heading, and under it the "> " line that says what a topic file holds (T-0670). */
const HEAD = /^# .*(?:\n+> .*)?/;
const hasEntry = (s: string) => /^(?:[-*]|\d+\.) /m.test(s);
const links = (s: string) => s.match(/\b[a-z][a-z0-9+.-]*:\/\/[^\s)>\]"'`]+/gi) ?? [];

/**
 * The model's text as the file would hold it: no code fence around it, the file's own heading first (a missing or
 * changed one is put back), ending in a newline. Refused when it says the same, keeps no entry of a file that had
 * some, is not shorter, is still over the budget, or has a link the file did not (the file it was given is the bot's
 * runs' untrusted text, and the nightly tidy applies it unread).
 */
export function cleanTidy(before: string, proposed: string, budget?: number | null): { text: string } | { refused: TidyRefusal } {
  const old = norm(before);
  let next = norm(proposed).replace(/^```[\w-]*\n([\s\S]*?)\n```$/, '$1').trim();
  const head = HEAD.exec(old)?.[0] ?? null;
  // Those lines, one blank line, then the rest: the model's own, if any, give way to the file's.
  const titled = (s: string) => {
    if (!head) return s;
    const body = s.replace(HEAD, '').replace(/^\s*> .*/, (l) => (head.includes('\n') ? '' : l)).trim();
    return body ? `${head}\n\n${body}` : head;
  };
  next = titled(next);
  if (next === titled(old)) return { refused: 'same' };
  if (hasEntry(old) && !hasEntry(next)) return { refused: 'empty' };
  if (next.length >= old.length) return { refused: 'longer' };
  if (budget && next.length + 1 > budget) return { refused: 'over' };
  const known = new Set(links(old));
  if (links(next).some((l) => !known.has(l))) return { refused: 'link' };
  return { text: `${next}\n` };
}

const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const sameDay = (iso: string | undefined, now: Date) => !!iso && day(new Date(iso)) === day(now);

/** The nightly tidy is due: switched on, the file over its budget, from NIGHTLY_HOUR local time, not tried or tidied today. */
export function tidyDue(m: BotMemoryState | undefined, chars: number, budget: number | null, now: Date): boolean {
  if (!m?.nightly || !budget || chars <= budget || now.getHours() < NIGHTLY_HOUR) return false;
  return !sameDay(m.tidiedAt, now) && !sameDay(m.triedAt, now);
}

/** With fake agents: the heading and the newest entries within the target, the "…" fitNewest marks a cut with left out. */
export function fakeTidy(text: string, budget: number): string {
  return fitNewest(text, tidyTarget(budget)).split('\n').filter((l) => l !== '…').join('\n');
}
