// The one-off calls of a small Claude Code helper (T-0642): the account, the session's options, the time limit, the
// account's usage, what it cost and the reading of its answer. What to ask, and what an answer means, is the caller's.

import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import { accounts } from './accounts';
import { helperPick } from './helperPick';
import { log } from './log';
import { paths } from './paths';
import { claudeExecutable } from './runtime';
import { store } from './store';
import { helperAnswer } from '../shared/helperAnswer';
import { hasSpend, spendOf } from '../shared/spend';
import { withLimit } from '../shared/timeLimit';

/** Claude Code's query; tests put a fake in its place. */
export type HelperAsk = typeof query;

export interface HelperCall {
  /** What the log calls it. */
  name: string;
  prompt: string;
  /** No answer after this long counts as none. */
  limitMs: number;
  /** The JSON schema of the answer. */
  schema?: object;
  /** Its own model, in place of the settings' Claude model. */
  model?: string;
  /** The only account that will do, by its id. */
  account?: string;
  /** Ends the call early. */
  signal?: AbortSignal;
  /** Session options in place of the usual ones. */
  options?: Partial<Options>;
  /** Changes to the account's environment. */
  env?: (env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  ask?: HelperAsk;
}

/** `account`: none can run it now. `late`: past its limit. `stopped`: its signal ended it. */
export type HelperEnd = { ok: true; text: string; answer: unknown } | { ok: false; why: 'account' | 'late' | 'stopped' | 'failed'; msg?: string };

/** Runs a helper and says how it ended; never throws. What it used counts as the Dispatcher's own spend. */
export async function helperRun(call: HelperCall): Promise<HelperEnd> {
  const { acc, model } = helperPick(call.model, call.account);
  if (!acc) return { ok: false, why: 'account' };
  const { ask = query, limitMs, signal } = call;
  const run = async (abort: AbortController): Promise<HelperEnd> => {
    const env = accounts.env(acc.id);
    const q = ask({
      prompt: call.prompt,
      options: {
        cwd: paths().home,
        tools: [],
        settingSources: [],
        maxTurns: 2,
        persistSession: false,
        effort: 'low',
        ...(call.schema ? { outputFormat: { type: 'json_schema', schema: call.schema as Record<string, unknown> } } : {}),
        ...call.options,
        model,
        env: call.env ? call.env(env) : env,
        abortController: abort,
        pathToClaudeCodeExecutable: claudeExecutable(),
      },
    });
    for await (const m of q) {
      if (m.type === 'rate_limit_event') accounts.applyEvent(acc.id, m.rate_limit_info as Parameters<typeof accounts.applyEvent>[1]);
      if (m.type !== 'result') continue;
      // A one-off session, so its totals are this call's.
      const spend = spendOf(m);
      if (hasSpend(spend)) store.dispatcherSpent(spend);
      return m.subtype === 'success' ? { ok: true, text: m.result, answer: helperAnswer(m) } : { ok: false, why: 'failed', msg: m.subtype };
    }
    return { ok: false, why: 'failed' };
  };
  let late = false;
  let end = await withLimit(limitMs, signal, run, () => { late = true; }).catch((e): HelperEnd => ({ ok: false, why: 'failed', msg: (e as Error).message }));
  // Stopped, its process may end with an error: that is not a failure of its own.
  if (!end?.ok && late) end = { ok: false, why: 'late', msg: `no answer in ${limitMs / 1000} s` };
  else if (!end || (!end.ok && signal?.aborted)) return { ok: false, why: 'stopped' };
  if (!end.ok) log.warn(`${call.name} failed`, end.msg ?? 'no result');
  return end;
}

/** A helper's answer in the shape of `schema`, for the caller to check. Null when none came, whatever the reason. */
export async function helperQuery(call: HelperCall & { schema: object }): Promise<unknown> {
  const end = await helperRun(call);
  return end.ok ? end.answer : null;
}
