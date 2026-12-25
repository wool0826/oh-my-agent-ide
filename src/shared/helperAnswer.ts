// What a small helper model answered (T-0642): its structured output, or else the JSON object in its text.

/** The first "{" to the last "}" of the text, read as JSON; null when that is none. */
function jsonIn(s: unknown): unknown {
  const m = typeof s === 'string' ? s.match(/\{[\s\S]*\}/) : null;
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

/** The answer of a successful result message, or null. Its shape is for the caller to check. */
export function helperAnswer(m: { structured_output?: unknown; result?: unknown }): unknown {
  return m.structured_output ?? jsonIn(m.result);
}
