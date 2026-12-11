// The chat composer's "/" list (decision 275, T-0331): "/" at the start of a line lists the Dispatcher's commands and
// the skills (shared/skills.ts).

/** The commands the "/" list has. */
export const BUILTIN_COMMANDS = ['compact', 'new'] as const;
export type BuiltinCommand = (typeof BUILTIN_COMMANDS)[number];

/**
 * The "/" being typed at the caret: only at the start of a line, and only while what follows it has no space.
 * `start` is where the "/" is, `query` what follows it up to the caret.
 */
export function slashAt(value: string, caret: number): { start: number; query: string } | null {
  const start = value.lastIndexOf('\n', caret - 1) + 1;
  const m = /^\/([^\s/]*)$/.exec(value.slice(start, caret));
  return m ? { start, query: m[1] } : null;
}

/** The built-in commands whose name starts with the query. */
export function filterCommands(query: string): BuiltinCommand[] {
  const q = query.toLowerCase();
  return BUILTIN_COMMANDS.filter((c) => c.startsWith(q));
}

/** The composer's text once `text` is put in place of the "/" being typed (`at`), and where the caret goes. */
export function replaceSlash(value: string, at: { start: number; query: string }, text: string): { value: string; caret: number } {
  const end = at.start + 1 + at.query.length;
  const next = value.slice(0, at.start) + text + value.slice(end);
  return { value: next, caret: at.start + text.length };
}
