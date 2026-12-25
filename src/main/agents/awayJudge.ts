/* eslint-disable @typescript-eslint/no-explicit-any -- SDK result fields the SDK types leave out (structured_output, rate_limit_info). */
import { randomBytes } from 'node:crypto';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { fakeMode } from '../fake';
import { accounts } from '../accounts';
import { loadSettings } from '../settings';
import { helperPick } from '../helperPick';
import { memoryDigest } from '../memory';
import { userRules } from '../claudeContext';
import { store } from '../store';
import { claudeExecutable } from '../runtime';
import { paths } from '../paths';
import { log } from '../log';
import { langName, t } from '../i18n';
import type { Key } from '../../shared/i18n';
import { safeJson } from './advisor';
import { hasSpend, spendOf } from '../../shared/spend';
import { JUDGE_TIMEOUT_MS, withLimit } from '../../shared/timeLimit';
import { RISKY_ACTIONS, type AwayAct, type AwayJudgment, fenceRule, fenceUntrusted, readJudgment } from '../../shared/awayMode';
import { ALLOW, DENY, type Decision } from '../../shared/types';
import { recommendedOf } from '../../shared/recommend';

/** With fake agents: a permission is allowed and a question (or a Dispatcher card) takes its first option, each with a fixed reason. */
function fakeJudgment(d: Decision): AwayJudgment {
  if (d.source === 'permission') return { answer: ALLOW, reason: 'Fake judgment: the task needs it.' };
  return { answer: d.options[0]?.label ?? 'Go ahead as you think best.', reason: 'Fake judgment: the first option fits the task.' };
}

/**
 * The Dispatcher decides a permission (allow or deny) or answers a Worker's question for the user, who is away
 * (decision 357). A one-off session like the answer-for-you check, counted as the Dispatcher's own spend. Null when no
 * account can run it, it fails or it takes longer than `limitMs`: the decision then waits for the user.
 */
export async function judgeDecision(d: Decision, act: AwayAct | null, ask: typeof query = query, limitMs = JUDGE_TIMEOUT_MS): Promise<AwayJudgment | null> {
  if (fakeMode()) return fakeJudgment(d);
  const { acc, model: helperModel } = helperPick();
  if (!acc) return null;
  const task = d.taskId ? store.task(d.taskId) : null;
  const perm = d.source === 'permission';
  // One of the Dispatcher's own cards (T-0335): what it put to the user, with its background.
  const own = d.source === 'dispatcher';
  const rules = loadSettings().claudeRules ? userRules(undefined, 6000) : '';
  // What the Worker wrote (the call, its purpose, its question and options) is data, fenced with a nonce it cannot guess.
  const nonce = randomBytes(12).toString('hex');
  const fence = (s: string) => fenceUntrusted(s, nonce);
  const prompt = [
    'You are the Dispatcher of a team of coding agents. The user is away and left you to settle what a Worker needs.',
    fenceRule(nonce),
    own ? 'Your main session put this question to the user before you knew they were away.' : `Worker ${d.workerId ?? '?'}${task ? ` works on task ${task.id} "${task.title}"` : ''}.`,
    perm ? `It asks to run this:\n${fence(d.code ?? d.title)}` : `It asks:\n${fence(d.title)}`,
    own && d.detail ? `Its background:\n${fence(d.detail)}` : '',
    perm && act?.rule ? `This action is under the user's always-ask rule "${t(act.rule as Key)}".` : '',
    perm && d.purpose ? `What it says it is for:\n${fence(d.purpose)}` : '',
    !perm && d.options.length ? `Options, one per line:\n${fence(d.options.map((o) => `${o.label}${o.description ? ` (${o.description})` : ''}`).join('\n'))}` : '',
    !perm && recommendedOf(d.options) ? `The option the asker recommends:\n${fence(recommendedOf(d.options)!.label)}` : '',
    '',
    "The user's memory (preferences, repo notes, past decisions):",
    memoryDigest(4000) || '(empty)',
    rules ? `\nThe user's own rules for Claude:\n${rules}` : '',
    '',
    perm
      ? 'Set allow=true only when the action is plainly needed for this task, stays inside its scope, and the user would expect it. When in doubt, deny: the Worker then finds another way.'
      : "Answer as the user would, from the task, memory and the user's rules. With options, answer with one option's label exactly as written (without its description); any other answer goes to the user.",
    `Set user=true, and the decision waits for the user, when it is risky or hard to undo: ${RISKY_ACTIONS}, or anything the user's rules or memory reserve to them. Otherwise user=false.`,
    `reason is one short line, in ${langName()}, on why. The user reads it when they are back.`,
  ].filter(Boolean).join('\n');
  const schema = perm
    ? { type: 'object', additionalProperties: false, required: ['allow', 'reason', 'user'], properties: { allow: { type: 'boolean' }, reason: { type: 'string' }, user: { type: 'boolean' } } }
    : { type: 'object', additionalProperties: false, required: ['answer', 'reason', 'user'], properties: { answer: { type: 'string' }, reason: { type: 'string' }, user: { type: 'boolean' } } };
  try {
    return await withLimit(limitMs, undefined, async (abort) => {
      const q = ask({
        prompt,
        options: {
          model: helperModel, cwd: paths().home, env: accounts.env(acc.id), tools: [], settingSources: [], maxTurns: 2,
          persistSession: false, effort: 'low', abortController: abort, pathToClaudeCodeExecutable: claudeExecutable(), outputFormat: { type: 'json_schema', schema },
        },
      });
      for await (const m of q) {
        if (m.type === 'rate_limit_event') accounts.applyEvent(acc.id, m.rate_limit_info as any);
        if (m.type !== 'result') continue;
        const spend = spendOf(m);
        if (hasSpend(spend)) store.dispatcherSpent(spend);
        if (m.subtype !== 'success') return null;
        // Checked strictly: a wrong shape, or an answer that is not one of the options, goes to the user.
        return readJudgment((m as any).structured_output ?? safeJson(m.result), perm, perm ? [] : d.options, ALLOW, DENY);
      }
      return null;
    }, () => log.warn('away judge failed', `no answer in ${limitMs / 1000} s`));
  } catch (e) {
    log.warn('away judge failed', (e as Error).message);
  }
  return null;
}
