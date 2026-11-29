/* eslint-disable @typescript-eslint/no-explicit-any -- SDK result fields the SDK types leave out (structured_output, rate_limit_info). */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { accounts } from '../accounts';
import { fakeMode } from '../fake';
import { log } from '../log';
import { paths } from '../paths';
import { claudeExecutable } from '../runtime';
import { loadSettings } from '../settings';
import { store } from '../store';
import { hasSpend, spendOf } from '../../shared/spend';
import { CORRECT_MS, CORRECT_RECENT, CORRECT_SYSTEM, VOICE_FIX_MODEL, acceptFix, correctPrompt, worthCorrecting, type VoiceFix } from '../../shared/voiceCorrect';
import { voiceTerms } from '../../shared/voiceTerms';
import { fakeVoice } from './fake';
import { termSources } from './terms';

// One pass per composer: a new recording's text there, or the user's skip, ends the one before; the other's goes on.
const running = new Map<string, AbortController>();

/**
 * The names in a recording's text fixed by a quick Claude pass with the work's terms (shared/voiceCorrect.ts decides
 * what may change). Null when it is off, not worth it, has no account, takes longer than CORRECT_MS, or changes nothing.
 */
export async function correctSpoken(text: string, box: string): Promise<VoiceFix | null> {
  cancelCorrection(box);
  if (loadSettings().voiceCorrect === false || !worthCorrecting(text)) return null;
  const ac = new AbortController();
  running.set(box, ac);
  const timer = setTimeout(() => ac.abort(), CORRECT_MS);
  try {
    const src = termSources();
    const terms = voiceTerms(src);
    const fixed = fakeMode() ? await fakeVoice.fix(text, ac.signal) : await ask(correctPrompt(text, terms, src.chat.slice(0, CORRECT_RECENT)), ac);
    if (ac.signal.aborted || fixed === null) return null;
    return acceptFix(text, fixed, terms);
  } catch (e) {
    if (!ac.signal.aborted) log.warn('voice: correction', (e as Error).message);
    return null;
  } finally {
    clearTimeout(timer);
    if (running.get(box) === ac) running.delete(box);
  }
}

/** The user went on without it (✗, Esc, typing, sending): the pass stops. */
export function cancelCorrection(box: string) {
  running.get(box)?.abort();
  running.delete(box);
}

async function ask(prompt: string, ac: AbortController): Promise<string | null> {
  const acc = accounts.pick();
  if (!acc) return null;
  const q = query({
    prompt,
    options: {
      model: VOICE_FIX_MODEL,
      // Its own instructions only: with the agent's, a dictated "fix the bug and open a PR" reads as a task.
      systemPrompt: CORRECT_SYSTEM,
      cwd: paths().home,
      env: accounts.env(acc.id),
      tools: [],
      settingSources: [],
      maxTurns: 2,
      persistSession: false,
      effort: 'low',
      abortController: ac,
      pathToClaudeCodeExecutable: claudeExecutable(),
      outputFormat: {
        type: 'json_schema',
        schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } },
      },
    },
  });
  for await (const m of q) {
    if (m.type === 'rate_limit_event') accounts.applyEvent(acc.id, m.rate_limit_info as any);
    if (m.type === 'result') {
      const spend = spendOf(m);
      if (hasSpend(spend)) store.dispatcherSpent(spend);
      if (m.subtype !== 'success') {
        log.warn('voice: correction ended with', m.subtype);
        return null;
      }
      const out = (m as any).structured_output as { text?: unknown } | undefined;
      return typeof out?.text === 'string' ? out.text : null;
    }
  }
  return null;
}
