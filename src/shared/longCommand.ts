// A message to a Worker in the middle of a shell command is read only when the command ends (T-0604). The app moves a
// long one to the background, so the message arrives at once, and says so to the Dispatcher.

/** A command that has run this long is moved for a message; a shorter one is given until then to end by itself. */
export const LONG_COMMAND_MS = 30_000;
/** How long the app waits for Claude Code to say whether a command moved. */
export const MOVE_ANSWER_MS = 5_000;
/** Claude Code reports a command as started about this long after it did. */
const START_REPORT_MS = 3_000;

/**
 * A shell command a message found running, and what becomes of the message: `moved`, the command went to the background
 * and the message does not wait for it; `soon`, it is read when the command ends or is moved at LONG_COMMAND_MS; `stays`, the
 * command could not be moved, so it is read when the command ends. `ms`: how long it has run, null when it has not started.
 */
export interface CommandInWay { command: string; ms: number | null; way: 'moved' | 'soon' | 'stays' }

/** A tool call the Worker waits for that runs a shell command. Not Monitor: its command runs in the background from the start. */
export function waitsForShell(tool: string, input: unknown): boolean {
  return (tool === 'Bash' || tool === 'PowerShell') && !(input as { run_in_background?: boolean } | null)?.run_in_background;
}

/** When a command began: called at `calledAt` (it may have waited for approval or for another command), reported as started at `now`. */
export const startedAt = (calledAt: number, now: number) => Math.max(calledAt, now - START_REPORT_MS);

/** How long until a command that has run `ms` is moved for a waiting message; 0: now. */
export const moveIn = (ms: number) => Math.max(0, LONG_COMMAND_MS - ms);

/** "12 s", "3 min", "1 h 5 min". */
export function ranFor(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 60)} h`;
}

function shown(c: CommandInWay): string {
  const line = c.command.replace(/\s+/g, ' ').trim();
  return `"${line.length > 120 ? `${line.slice(0, 119)}…` : line}" (${c.ms === null ? 'not seen running yet' : `running for ${ranFor(c.ms)}`})`;
}
const names = (list: CommandInWay[]) => list.map(shown).join(' and ');

/** What the Dispatcher is told after a message went to `worker`; '' when no command was in its way. */
export function commandNote(worker: string, list: readonly CommandInWay[]): string {
  const of = (way: CommandInWay['way']) => list.filter((c) => c.way === way);
  const [moved, soon, stays] = [of('moved'), of('soon'), of('stays')];
  const out: string[] = [];
  if (moved.length) out.push(`The app moved ${names(moved)} to the background${soon.length + stays.length ? '' : `, so ${worker} reads the message without waiting for ${moved.length > 1 ? 'them' : 'it'}`}; ${moved.length > 1 ? 'they go on, and' : 'it goes on, and'} ${worker} hears when ${moved.length > 1 ? 'they end' : 'it ends'}.`);
  if (stays.length) out.push(`${worker} reads the message only when ${names([...stays, ...soon])} ends: the app could not move it to the background.`);
  else if (soon.length) out.push(`${worker} reads the message when ${names(soon)} ends, or once it has run for ${ranFor(LONG_COMMAND_MS)}: the app then moves it to the background.`);
  return out.join(' ');
}
