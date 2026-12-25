import { fakeMode } from '../fake';
import { helperQuery, type HelperAsk } from '../helperQuery';
import { log } from '../log';
import { loadSettings } from '../settings';
import { withLimit } from '../../shared/timeLimit';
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
export async function correctSpoken(text: string, box: string, model?: HelperAsk, limitMs = CORRECT_MS): Promise<VoiceFix | null> {
  cancelCorrection(box);
  if (loadSettings().voiceCorrect === false || !worthCorrecting(text)) return null;
  const ac = new AbortController();
  running.set(box, ac);
  try {
    const src = termSources();
    const terms = voiceTerms(src);
    const fixed = fakeMode()
      ? await withLimit(limitMs, ac.signal, (abort) => fakeVoice.fix(text, abort.signal))
      : await ask(correctPrompt(text, terms, src.chat.slice(0, CORRECT_RECENT)), ac.signal, model, limitMs);
    if (ac.signal.aborted || fixed === null) return null;
    return acceptFix(text, fixed, terms);
  } catch (e) {
    if (!ac.signal.aborted) log.warn('voice: correction', (e as Error).message);
    return null;
  } finally {
    if (running.get(box) === ac) running.delete(box);
  }
}

/** The user went on without it (✗, Esc, typing, sending): the pass stops. */
export function cancelCorrection(box: string) {
  running.get(box)?.abort();
  running.delete(box);
}

async function ask(prompt: string, signal: AbortSignal, model: HelperAsk | undefined, limitMs: number): Promise<string | null> {
  const out = await helperQuery({
    name: 'voice: correction', prompt, limitMs, signal, ask: model,
    model: VOICE_FIX_MODEL,
    // Its own instructions only: with the agent's, a dictated "fix the bug and open a PR" reads as a task.
    options: { systemPrompt: CORRECT_SYSTEM },
    schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } },
  }) as { text?: unknown } | null;
  return typeof out?.text === 'string' ? out.text : null;
}
