// Motion rules (T-0398): a duration token read as milliseconds, and the check that every CSS transition and animation
// takes its timing from the tokens in src/renderer/tokens.css (a --dur-* duration and a --ease-* easing, or `linear`
// for a spin or a shimmer), never a literal.

/** A CSS duration ("180ms", ".3s", "0ms", or nothing) in milliseconds; anything else is 0. */
export function durationMs(v: string): number {
  const s = v.trim();
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  return s.endsWith('ms') ? n : s.endsWith('s') ? n * 1000 : 0;
}

/** Splits a value at its top-level commas (not the ones inside var(), calc() or cubic-bezier()). */
function parts(v: string) {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const c of v) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const LITERAL_TIME = /(?<![\w-])\.?\d[\d.]*m?s\b/;
const LITERAL_EASE = /(?<![\w-])(?:ease|ease-in|ease-out|ease-in-out|cubic-bezier\()(?![\w-])/;

/**
 * The transition and animation parts in `css` that do not follow the motion tokens, as "line: part". A part with a
 * token duration needs a token easing (or `linear`/`steps()`); a literal duration or a literal easing is always a gap.
 * `0s` (an instant switch, as for `visibility`, even after a token delay) and `none` are fine. Comments are skipped.
 */
export function motionGaps(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const out: string[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/(?<![-\w])(transition|animation|transition-duration|animation-duration|transition-delay|animation-delay|transition-timing-function|animation-timing-function)\s*:\s*([^;}]+)/g)) {
      for (const p of parts(m[2]!)) {
        if (/^(none|inherit|initial|unset)$/.test(p)) continue;
        const bare = p.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, ' ').replace(/(?<![\w-])0m?s\b/g, ' ');
        const literal = LITERAL_TIME.test(bare) || LITERAL_EASE.test(bare);
        // An instant switch (0s, maybe after a token delay) has no easing to take.
        const timed = /var\(--dur-/.test(p) && !/(?<![\w-])0m?s\b/.test(p);
        const eased = /var\(--ease-|(?<![\w-])linear(?![\w-])|steps\(/.test(p);
        const shorthand = m[1] === 'transition' || m[1] === 'animation';
        if (literal || (shorthand && timed && !eased)) out.push(`${i + 1}: ${p}`);
      }
    }
  });
  return out;
}
