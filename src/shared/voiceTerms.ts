/*
 * Voice input's vocabulary (T-0202 part 3): the words of the user's work that Whisper should write the way the user
 * does (repository, file, branch and Worker names, identifiers from the chat), put into its prompt within its budget.
 */

/** Where the words come from, in the order they win a place when the budget runs out. */
export interface VoiceTermSources {
  /** Words the user added in Settings › Voice. */
  user: string[];
  repos: string[];
  /** Open Workers' and tasks' IDs (W-3, T-0202) and their branches. */
  work: string[];
  /** Files the open tasks change, newest task first. */
  files: string[];
  /** The last messages of the chat, newest first. */
  chat: string[];
}

/** The user's own words as Settings keeps them: trimmed, each once, at most 200 of up to 48 characters. */
export function cleanTerms(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of v) {
    const t = typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '';
    if (!t || t.length > 48 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= 200) break;
  }
  return out;
}

/** Whisper reads at most 224 prompt tokens (half its text context) and cuts the rest from the start; kept under it. */
export const PROMPT_TOKENS = 200;

/** What Settings › Voice shows: the work's own words that made it into the prompt, and the prompt's size. */
export interface VoiceTermsView { auto: string[]; tokens: number; budget: number }

/** A word that looks like code or a name: has a dot, an underscore, a dash or a capital inside, or is an ID. */
const CODEISH = /^(?:[A-Za-z][\w$]*[._/-][\w$./-]*[A-Za-z0-9]|[a-z]+[A-Z][\w$]*|[A-Z][a-z0-9]+[A-Z][\w$]*|[A-Z]{2,}[a-z]*|[TW]-\d+|#\d+)$/;

/** Ordinary words that look code-like: `follow-up`, `and/or`, `e.g`. */
const PLAIN = /^(?:[a-z]+[-/][a-z]+|(?:[A-Za-z]\.)+[A-Za-z]?)$/;
const COMMON = new Set(['OK', 'AM', 'PM', 'ID', 'OS']);

/** The code-like words of a text, in order, without trailing punctuation or quotes. */
export function identifiers(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,;:()[\]{}<>"'`]+/)) {
    const w = raw.replace(/^[^\w#]+|[^\w]+$/g, '');
    if (w.length >= 2 && w.length <= 48 && CODEISH.test(w) && !PLAIN.test(w) && !COMMON.has(w)) out.push(w);
  }
  return out;
}

/** A path's file name (`src/main/chat.ts` → `chat.ts`), which is what people say. */
export const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/**
 * Whisper's tokens for a string, over-counted on purpose so the prompt is never cut: a Hangul syllable two, another
 * non-ASCII character three, a digit or a punctuation mark one, Latin letters one per two.
 */
export function estTokens(s: string): number {
  let n = 0;
  let latin = 0;
  for (const ch of s) {
    if (/[A-Za-z]/.test(ch)) { latin++; continue; }
    n += Math.ceil(latin / 2);
    latin = 0;
    if (/\s/.test(ch)) continue;
    n += /[가-힣ㄱ-ㆎ]/.test(ch) ? 2 : ch.charCodeAt(0) > 127 ? 3 : 1;
  }
  return n + Math.ceil(latin / 2);
}

/** The words, each once (case kept from its first place), in the sources' order. */
export function voiceTerms(src: VoiceTermSources): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (w: string) => {
    const t = w.trim();
    const k = t.toLowerCase();
    if (!t || t.length > 48 || seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  src.user.forEach(add);
  src.repos.forEach(add);
  src.work.forEach(add);
  src.files.map(baseName).forEach(add);
  for (const m of src.chat) identifiers(m).forEach(add);
  return out;
}

/**
 * The prompt: as many words as fit the budget, taken in order, then the base sentence. Whisper cuts an over-long
 * prompt from its start and heeds the end most, so the words go in reverse (the first one next to the sentence).
 */
export function voicePrompt(base: string, terms: string[], budget = PROMPT_TOKENS): { prompt: string; used: number; total: number } {
  const chosen: string[] = [];
  let tokens = estTokens(base);
  for (const t of terms) {
    const add = estTokens(t) + 1;
    if (tokens + add > budget) break;
    chosen.push(t);
    tokens += add;
  }
  const prompt = chosen.length ? `${chosen.reverse().join(', ')}, ${base}` : base;
  return { prompt, used: chosen.length, total: terms.length };
}
