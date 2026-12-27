// A loop's start card (T-0687): what the loop would start with, as the user confirms it. The Dispatcher posts it with the
// steps and the limits the user named; the repository and the limits can be changed on it. Nothing starts without a
// limit, and only the user's own press on Start starts it (main/loopStart.ts).

import { autoTitle } from './automations';
import { cleanLimits, startBlock, type LoopOn, type StartBlock } from './loops';
import { localStamp, parseStartAt } from './schedule';
import { hourMinute } from './clockText';
import type { Key } from './i18n';
import type { LoopStart } from './types';

/** The most a field of the card goes to by its + button. */
export const ROUNDS_MAX = 999;
export const USD_MAX = 9999;

/** One change on the card, as typed: 0 rounds or dollars and an empty end time are no limit. */
export interface StartEdit { repo?: string; rounds?: number; usd?: number; until?: string }

export function editStart(s: LoopStart, e: StartEdit, now: number): LoopStart {
  const out: LoopStart = { ...s, limits: { ...s.limits } };
  if (e.repo) out.repo = e.repo;
  for (const k of ['rounds', 'usd'] as const) {
    if (e[k] === undefined) continue;
    const v = cleanLimits({ [k]: e[k] }, now);
    if ('error' in v) delete out.limits[k]; else out.limits[k] = v[k];
  }
  if (e.until !== undefined) {
    delete out.limits.until;
    delete out.bad;
    const text = e.until.trim();
    const at = text ? parseStartAt(text, now) : null;
    if (at && 'at' in at) out.limits.until = at.at;
    else if (at) out.bad = text;
  }
  return out;
}

export const newStart = (x: Omit<LoopStart, 'title' | 'bad' | 'rev'> & { title?: string }): LoopStart =>
  ({ title: x.title?.trim() || autoTitle(x.steps[0]!), repo: x.repo, steps: x.steps, limits: x.limits });

/** The open card called for again: its new steps and title, the limits given now over the ones it has. */
export function againStart(s: LoopStart, x: Omit<LoopStart, 'title' | 'bad' | 'rev'> & { title?: string }): LoopStart {
  const { bad, ...was } = s;
  return {
    ...was, steps: x.steps, title: x.title?.trim() || s.title, limits: { ...s.limits, ...x.limits }, rev: (s.rev ?? 0) + 1,
    ...(bad && !x.limits.until ? { bad } : {}),
  };
}

/** What keeps the card's loop from starting now; null when Start may be pressed. */
export function startCardBlock(s: LoopStart, loops: readonly LoopOn[], now: number): StartBlock | { why: 'time' } | null {
  const no = startBlock(s, loops, now);
  return s.bad && no?.why !== 'busy' ? { why: 'time' } : no;
}

type Say = (key: Key, vars?: Record<string, string | number>) => string;

export function blockText(t: Say, no: NonNullable<ReturnType<typeof startCardBlock>>): string {
  if (no.why === 'busy') return t('loop.no.busy', { repo: no.on.repo, title: no.on.title });
  return t(no.why === 'noSteps' ? 'loop.no.steps' : `loop.no.${no.why}`);
}

/** What stands in the end time's field: the time alone when it is the next such time, with its date otherwise. */
export function untilText(s: Pick<LoopStart, 'limits' | 'bad'>, now: number): string {
  if (s.bad) return s.bad;
  const { until } = s.limits;
  if (!until) return '';
  const ahead = Date.parse(until) - now;
  return ahead > 0 && ahead < 86_400_000 ? hourMinute(until) : localStamp(until);
}

/** The steps in lines, for the notification and the phone, where the card itself is not drawn. */
export const stepLines = (steps: readonly string[]) => steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
