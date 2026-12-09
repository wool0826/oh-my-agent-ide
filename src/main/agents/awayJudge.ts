/* eslint-disable @typescript-eslint/no-explicit-any -- SDK result fields the SDK types leave out (structured_output, rate_limit_info). */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { fakeMode } from '../fake';
import { accounts } from '../accounts';
import { claudeHelperModel, loadSettings } from '../settings';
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
import type { AwayAct } from '../../shared/awayMode';
import { ALLOW, DENY, type Decision } from '../../shared/types';

/** The Dispatcher's call on a decision while the user is away: the answer and one line on why. */
export interface AwayJudgment { answer: string; reason: string }

/** With fake agents: a permission is allowed and a question takes its first option, each with a fixed reason. */
function fakeJudgment(d: Decision): AwayJudgment {
  if (d.source === 'permission') return { answer: ALLOW, reason: 'Fake judgment: the task needs it.' };
  return { answer: d.options[0]?.label ?? 'Go ahead as you think best.', reason: 'Fake judgment: the first option fits the task.' };
}

/**
 * The Dispatcher decides a permission (allow or deny) or answers a Worker's question for the user, who is away
 * (decision 357). A one-off session like the answer-for-you check, counted as the Dispatcher's own spend. Null when no
 * account can run it or it fails: the decision then waits for the user.
 */
export async function judgeDecision(d: Decision, act: AwayAct | null): Promise<AwayJudgment | null> {
  if (fakeMode()) return fakeJudgment(d);
  const acc = accounts.pick();
  if (!acc) return null;
  const task = d.taskId ? store.task(d.taskId) : null;
  const perm = d.source === 'permission';
  const rules = loadSettings().claudeRules ? userRules(undefined, 6000) : '';
  const prompt = [
    'You are the Dispatcher of a team of coding agents. The user is away and left you to settle what a Worker needs.',
    `Worker ${d.workerId ?? '?'}${task ? ` works on task ${task.id} "${task.title}"` : ''}.`,
    perm ? `It asks to run this: ${d.code ?? d.title}` : `It asks: ${d.title}`,
    perm && act?.rule ? `This action is under the user's always-ask rule "${t(act.rule as Key)}".` : '',
    perm && d.purpose ? `What it says it is for: ${d.purpose}` : '',
    !perm && d.options.length ? `Options: ${d.options.map((o) => `"${o.label}"${o.description ? ` (${o.description})` : ''}`).join(', ')}` : '',
    '',
    "The user's memory (preferences, repo notes, past decisions):",
    memoryDigest(4000) || '(empty)',
    rules ? `\nThe user's own rules for Claude:\n${rules}` : '',
    '',
    perm
      ? 'Set allow=true only when the action is plainly needed for this task, stays inside its scope, and the user would expect it. When in doubt, deny: the Worker then finds another way.'
      : "Answer as the user would, from the task, memory and the user's rules. With options, answer with an option's exact wording.",
    `reason is one short line, in ${langName()}, on why. The user reads it when they are back.`,
  ].filter(Boolean).join('\n');
  const schema = perm
    ? { type: 'object', additionalProperties: false, required: ['allow', 'reason'], properties: { allow: { type: 'boolean' }, reason: { type: 'string' } } }
    : { type: 'object', additionalProperties: false, required: ['answer', 'reason'], properties: { answer: { type: 'string' }, reason: { type: 'string' } } };
  try {
    const q = query({
      prompt,
      options: {
        model: claudeHelperModel(), cwd: paths().home, env: accounts.env(acc.id), tools: [], settingSources: [], maxTurns: 2,
        persistSession: false, effort: 'low', pathToClaudeCodeExecutable: claudeExecutable(), outputFormat: { type: 'json_schema', schema },
      },
    });
    for await (const m of q) {
      if (m.type === 'rate_limit_event') accounts.applyEvent(acc.id, m.rate_limit_info as any);
      if (m.type !== 'result') continue;
      const spend = spendOf(m);
      if (hasSpend(spend)) store.dispatcherSpent(spend);
      if (m.subtype !== 'success') return null;
      const out: any = (m as any).structured_output ?? safeJson(m.result);
      const reason = String(out?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
      if (perm && typeof out?.allow === 'boolean') return { answer: out.allow ? ALLOW : DENY, reason };
      if (!perm && typeof out?.answer === 'string' && out.answer.trim()) return { answer: out.answer.trim(), reason };
      return null;
    }
  } catch (e) {
    log.warn('away judge failed', (e as Error).message);
  }
  return null;
}
