import { loadSettings } from '../settings';
import { store } from '../store';
import type { TaskStatus } from '../../shared/types';
import { VOICE_PROMPT } from '../../shared/voiceModel';
import { PROMPT_TOKENS, estTokens, voicePrompt, voiceTerms, type VoiceTermSources, type VoiceTermsView } from '../../shared/voiceTerms';

const OPEN: ReadonlySet<TaskStatus> = new Set(['blocked', 'queued', 'running', 'waiting', 'paused', 'pr_open']);
const CHAT_KINDS = new Set(['user', 'dispatcher', 'result']);

/** The words of the work now: the user's, the repositories, open tasks and Workers, their files, the last messages. */
export function termSources(): VoiceTermSources {
  const d = store.data;
  const tasks = d.tasks.filter((t) => OPEN.has(t.status)).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const workers = d.workers.filter((w) => w.status !== 'archived').sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));
  return {
    user: loadSettings().voiceTerms,
    repos: d.repos.map((r) => r.name ?? ''),
    work: [...tasks.flatMap((t) => [t.id, t.branch ?? '']), ...workers.map((w) => w.id)].filter(Boolean),
    files: tasks.flatMap((t) => t.changedFiles ?? []),
    chat: d.chat.filter((c) => CHAT_KINDS.has(c.kind)).slice(-30).reverse().map((c) => (c.text ?? '').slice(0, 2000)),
  };
}

let last: { at: number; prompt: string } | null = null;

/** Whisper's prompt for the next pass: worked out again at most every 5 s (a pass runs every second). */
export function voicePromptNow(): string {
  if (last && Date.now() - last.at < 5000) return last.prompt;
  let prompt = VOICE_PROMPT;
  try {
    prompt = voicePrompt(VOICE_PROMPT, voiceTerms(termSources())).prompt;
  } catch {
    // A store not loaded yet, or an odd record: the base sentence alone still helps.
  }
  last = { at: Date.now(), prompt };
  return prompt;
}

/** The prompt as it is now, for Settings › Voice: the automatic words in it (the user's own are listed there apart). */
export function termsView(): VoiceTermsView {
  const src = termSources();
  const all = voiceTerms(src);
  const p = voicePrompt(VOICE_PROMPT, all);
  const mine = new Set(src.user.map((w) => w.toLowerCase()));
  return { auto: all.slice(0, p.used).filter((w) => !mine.has(w.toLowerCase())), tokens: estTokens(p.prompt), budget: PROMPT_TOKENS };
}

/** A new recording works the prompt out again: the work may have changed since the last one. */
export function forgetPrompt(): void {
  last = null;
}
