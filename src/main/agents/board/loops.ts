// The Dispatcher's board tools for loops: work repeated in rounds (T-0686). What a loop does is in shared/loops.ts.
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { loops } from '../../loops';
import { askStart } from '../../loopStart';
import { ROUND_TASKS, STEPS_MAX, cleanLimits, hasLimit, limitsText, raisesLimit, userTexts, whyText, wordRefusal } from '../../../shared/loops';
import { remoteRefusal } from '../../../shared/remoteChat';
import { langName } from '../../i18n';
import type { LoopLimits } from '../../../shared/types';
import { ok, fail } from './reply';
import type { Dispatcher } from '../dispatcher';

const limitFields = {
  rounds: z.number().int().optional().describe('Limit: how many rounds.'),
  until: z.string().optional().describe('Limit: the end time, local: "HH:MM" or "YYYY-MM-DD HH:MM".'),
  usd: z.number().optional().describe('Limit: spend in dollars (the API-equivalent estimate the app shows).'),
};
const userSaid = z.string().optional().describe('Only in a turn the user did not start: their exact words that ask for this.');
const id = z.string().describe('The loop\'s id (list_loops).');
const notes = z.array(z.object({ title: z.string(), why: z.string() })).optional();

/** Runs a tool's work; what it throws is the tool's error. */
const attempt = async (fn: () => string | Promise<string>) => {
  try { return ok(await fn()); } catch (e) { return fail((e as Error).message); }
};

export function loopsTools(d: Dispatcher) {
  const refusal = (said: string | undefined, what: string) =>
    wordRefusal({ auto: d.autoTurn() || d.runs.active, userSaid: said, userTexts: userTexts(store.data.chat) }, what);
  return [
    tool('start_loop', `Ask the user to start a loop: work on one repository that repeats in rounds. Each round sends you its steps one by one as a message, and the next step, then the next round, starts once every task of the round is over (at most ${ROUND_TASKS} a round). Only when the user asks for repeating work, never on your own, also while they are away. It posts a start card with the steps, the repository and the limits (rounds, until, usd); the loop starts only when the user presses Start on it, and not before it has a limit. Give the limits the user named and no others: what they did not name stays empty for them to set on the card, so do not ask for limits in the chat. Called again for the same repository while its card is open, it changes that card. One loop per repository.`, {
      repo: z.string().describe('The registered repository.'),
      steps: z.array(z.string()).min(1).max(STEPS_MAX).describe('What each step of a round asks for, in order, in the user\'s words and complete on its own. For "propose improvements, build the recommended ones, again": one step that proposes, one that builds.'),
      title: z.string().optional().describe(`Short name for the list, in ${langName()}.`),
      ...limitFields,
      user_said: userSaid,
    }, async (a) => {
      const no = remoteRefusal('start_loop', d.remoteTurn) ?? refusal(a.user_said, 'starting a loop');
      if (no) return fail(no);
      const limits = cleanLimits(a, Date.now());
      if ('error' in limits) return fail(limits.error);
      return attempt(() => {
        const { id, again, start } = askStart({ repo: a.repo, steps: a.steps, title: a.title, limits });
        return `Start card ${id} for "${start.title}" on ${start.repo} ${again ? 'changed' : 'posted'}. Limits: ${hasLimit(start.limits) ? limitsText(start.limits) : 'none yet, the user sets them on the card'}. Nothing runs until they press Start; you hear when it starts. Do not ask the same in the chat, and do not start on the steps yourself.`;
      });
    }),
    tool('list_loops', 'List the loops: state, round, step, tasks and spend of each round, limits, cards that wait for the user, and why one stopped.', {}, async () => {
      const list = loops.views().map((v) => ({ ...v, limits: limitsText(v.limits), usd: Number(v.usd.toFixed(2)), ...(v.why ? { why: whyText(v.why) } : {}) }));
      return ok(list.length ? JSON.stringify(list, null, 2) : 'No loops.');
    }),
    tool('pause_loop', 'Pause a loop and its running tasks. Nothing of it goes on until resume_loop.', { id }, async (a) => attempt(async () => {
      await loops.pause(a.id, 'dispatcher');
      return 'Paused, with its running tasks.';
    })),
    tool('resume_loop', 'Go on with a paused loop from where it was, with the tasks its pause paused. On one that is to stop after this round, takes that back. Only when the user says so.', { id, user_said: userSaid }, async (a) => {
      const no = refusal(a.user_said, 'going on with a loop');
      if (no) return fail(no);
      return attempt(async () => { await loops.resume(a.id, 'dispatcher'); return 'It goes on.'; });
    }),
    tool('stop_loop', 'Stop a loop. now: its open tasks are cancelled or stopped at once; their branches and PRs stay. after_round: the round under way finishes, and no new one starts.', {
      id, when: z.enum(['now', 'after_round']),
    }, async (a) => attempt(async () => {
      await loops.stop(a.id, a.when === 'now' ? 'now' : 'after', 'dispatcher');
      return a.when === 'now' ? 'Stopped. Its branches and PRs stay.' : 'It stops once this round is over.';
    })),
    tool('set_loop_limits', 'Change a loop\'s limits: the ones given are set, the others stay. At least one limit must stay. Making one higher or taking one off is only on the user\'s word, also while they are away.', {
      id, ...limitFields,
      remove: z.array(z.enum(['rounds', 'until', 'usd'])).optional().describe('Limits to take off.'),
      user_said: userSaid,
    }, async (a) => {
      const was = loops.views().find((x) => x.id === a.id);
      if (!was) return fail(`No loop ${a.id}. Check list_loops.`);
      const set = cleanLimits(a, Date.now());
      if ('error' in set) return fail(set.error);
      const next: LoopLimits = { ...was.limits, ...set };
      for (const k of a.remove ?? []) delete next[k];
      const no = remoteRefusal('set_loop_limits', d.remoteTurn) ?? (raisesLimit(was.limits, next) ? refusal(a.user_said, 'raising a limit') : null);
      if (no) return fail(no);
      return attempt(() => `Limits now: ${limitsText(loops.setLimits(a.id, next).loop.limits)}.`);
    }),
    tool('report_loop', 'In a loop\'s own turn: say what the next rounds must know besides the tasks and cards you made. nothing_left ends the loop when nothing worth doing is left.', {
      nothing_left: z.boolean().optional().describe('true: there is no proposal worth building and nothing to ask.'),
      rejected: notes.describe('Proposals judged not worth it, each with why.'),
      skipped: notes.describe('Proposals left for a later round, each with why.'),
    }, async (a) => {
      const loop = d.turnLoop();
      if (!loop) return fail('Only in a loop\'s own turn.');
      return attempt(() => { loops.report(loop, { nothing: a.nothing_left, rejected: a.rejected, skipped: a.skipped }); return 'Kept.'; });
    }),
  ];
}
