// Answering a "!" run from its card (T-0870): how it is started so that it can ask, when it asks, which keys go to it,
// and what is never shown of what was typed.
import type { ShellSpawn } from './shell';

/** What the output's last line waits for: an answer, one that must not be read by others, or null. */
export type RunAsks = 'text' | 'secret';

/** A key of the card's input that goes to the run by itself, not with a line. */
export type RunKey = 'interrupt' | 'eof' | 'up' | 'down' | 'left' | 'right' | 'space';

/** The variable a Windows line is handed over in: a command line takes less, and cmd reads some characters as its own. */
export const LINE_ENV = 'OMA_RUN_LINE';
/** Windows takes 32,767 characters in one variable. */
export const LINE_ENV_MAX = 32_000;

/**
 * gh asks only while its output is a terminal too, and otherwise ends with "must provide --title". These commands of
 * its own get one, so their menus work; what gh lists ("gh pr list") stays on a pipe and looks as before.
 */
const ASKS_ON_SCREEN = /(^|[\n;&|({])\s*gh(\.exe)?\s+(auth\s+(login|logout|refresh|switch|setup-git)|(pr|issue|repo|release|gist|label|secret|variable|codespace|cs|ruleset|extension|project)\s+(create|new|merge|delete|edit|close|reopen|checkout|co|review|comment|fork|sync|rename|archive|transfer|set|develop|upload)|run\s+(rerun|cancel|delete)|workflow\s+run)\b/i;
export const asksOnScreen = (cmd: string): boolean => ASKS_ON_SCREEN.test(cmd);

/** Where a run's own output goes, apart from its terminal: pipes the PTY host reads. `out` is missing when it is on the terminal too. */
export interface RunPipes { out?: string; err: string; /** Windows: the exit code, as soon as the line is over. */ code?: string;
  /** Windows: what its cmd then waits on. node-pty can close a pseudo console only while its first process is there, and else leaves a console host behind for each run. */ hold?: string }

/**
 * How a line runs that can be answered: its input is a pseudo terminal and stays one for every program it starts, while
 * its output and errors go to pipes as they always did, so a command that never asks prints what it printed before.
 * Null when it cannot be handed over (a line too long for Windows).
 */
export function answerable(how: ShellSpawn, platform: string, pipes: RunPipes): { file: string; args: string[] | string; env: Record<string, string> } | null {
  if (platform !== 'win32') {
    // $1 and $2 are the pipes; the shell then takes this one's place.
    const to = pipes.out ? '>"$o" 2>"$e"' : '2>"$e"';
    return { file: '/bin/sh', args: ['-c', `o=$1; e=$2; shift 2; exec "$@" ${to}`, 'sh', pipes.out ?? '', pipes.err, how.file, ...how.args], env: {} };
  }
  const line = how.args[how.args.length - 1];
  // Its progress bars were never seen, and would be drawn on the terminal now.
  const text = `Remove-Item Env:${LINE_ENV}\n$ProgressPreference = 'SilentlyContinue'\n${line}`;
  if (text.length > LINE_ENV_MAX) return null;
  const run = `"${how.file}" -NoProfile -Command ". ([scriptblock]::Create($env:${LINE_ENV}))"${pipes.out ? ` 1>${pipes.out}` : ''} 2>${pipes.err}`;
  return { file: 'cmd.exe', args: `/d /v:on /s /c "${run}${pipes.code ? ` & >${pipes.code} echo !errorlevel!` : ''}${pipes.hold ? ` & <${pipes.hold} set /p ${LINE_ENV}=` : ''}"`, env: { [LINE_ENV]: text } };
}

const SECRET = /\b(pass(word|phrase|wd|code)?|secret|token|api[ -]?key|private key|credentials?|pin|otp|one-time|2fa|verification code)\b|비밀번호|비밀 번호|암호|패스워드|패스프레이즈|토큰|인증 ?(번호|코드|키)/i;
/** The end of a question: "Continue? [y/N] ", "Name: ", "(yes/no)", "> ". */
const PROMPT = /[?:>»›]\s*$|[)\]]\s+$|\?\s.*$/;
/** A question about a yes or no, whatever it is about ("Reset the password? [y/N]"). */
const YES_NO = /[([]\s*y(es)?\s*[/|]\s*n(o)?\b/i;
/** A line of a menu the arrow keys move in. */
const PICK = /^\s*(?:│\s*)?[❯›>●◉◼▸▶]\s+\S/m;

/**
 * Whether a run waits for an answer: the output ends in the middle of a line that reads as a question. `menu`: the
 * program has drawn over its output, so a menu among the last lines counts too. No system says that a program reads its
 * input, so this goes by the words; the card takes input all the same.
 */
export function runAsks(out: string, menu = false): RunAsks | null {
  const last = out.slice(out.lastIndexOf('\n') + 1);
  if (last.trim() && (PROMPT.test(last) || YES_NO.test(last))) return SECRET.test(last) && !YES_NO.test(last) ? 'secret' : 'text';
  return menu && PICK.test(out.split('\n').slice(-15).join('\n')) ? 'text' : null;
}

/** What the terminal gets for a key. End of input is Ctrl+D, and on Windows Ctrl+Z on a line of its own. */
export function runKeyBytes(key: RunKey, platform: string): string {
  switch (key) {
    case 'interrupt': return '\u0003';
    case 'eof': return platform === 'win32' ? '\u001a\r' : '\u0004';
    case 'up': return '\u001b[A';
    case 'down': return '\u001b[B';
    case 'right': return '\u001b[C';
    case 'left': return '\u001b[D';
    case 'space': return ' ';
  }
}
export const isRunKey = (v: unknown): v is RunKey => typeof v === 'string' && ['interrupt', 'eof', 'up', 'down', 'left', 'right', 'space'].includes(v);

const ARROWS: Record<string, RunKey> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/**
 * What a key in the card's input does: 'send' the line, a key for the run, or null to leave it to the field. Ctrl+C
 * copies while text is selected. Ctrl+D, Ctrl+Z and the arrows are the run's only while the field is empty; Space too
 * once an arrow has moved in a menu (`picking`), where it ticks a choice.
 */
export function runKeyOf(k: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }, at: { empty: boolean; selection: boolean; picking: boolean }): 'send' | RunKey | null {
  if (k.metaKey || k.altKey || k.shiftKey) return null;
  if (k.ctrlKey) {
    if (k.code === 'KeyC') return at.selection ? null : 'interrupt';
    return at.empty && (k.code === 'KeyD' || k.code === 'KeyZ') ? 'eof' : null;
  }
  if (k.key === 'Enter') return 'send';
  if (!at.empty) return null;
  if (k.key === ' ') return at.picking ? 'space' : null;
  return ARROWS[k.key] ?? null;
}

/** What stands for a secret in the output. */
export const HIDDEN = '••••';
/** A shorter secret is only taken out of its own echo: it could be part of any word. */
const SECRET_MIN = 4;

/** The output's end without the secrets typed into it, should a program print one. */
export function hideSecrets(tail: string, secrets: readonly string[]): string {
  let out = tail;
  for (const s of secrets) if (s.length >= SECRET_MIN) out = out.split(s).join(HIDDEN);
  return out;
}

/** The output while it still comes: an end that may be the first half of a secret waits for the rest. */
export function holdSecret(out: string, secrets: readonly string[]): string {
  for (const s of secrets) {
    if (s.length < SECRET_MIN) continue;
    for (let n = Math.min(s.length - 1, out.length); n >= 3; n--) if (out.endsWith(s.slice(0, n))) return out.slice(0, -n);
  }
  return out;
}

/**
 * Takes the terminal's echo of a secret out of what it shows: programs that hide what is typed by not printing it
 * (npm) leave the terminal's own echo on. `skip` is what is still to come of it.
 */
export function dropEcho(text: string, skip: string): { show: string; skip: string } {
  if (!skip) return { show: text, skip };
  const at = text.indexOf(skip);
  if (at >= 0) return { show: text.slice(0, at) + text.slice(at + skip.length), skip: '' };
  // The first part of it, with the rest in the next piece.
  for (let n = Math.min(skip.length - 1, text.length); n > 0; n--) if (text.endsWith(skip.slice(0, n))) return { show: text.slice(0, -n), skip: skip.slice(n) };
  // The line went on without it: the echo was off.
  return { show: text, skip: text.includes('\n') ? '' : skip };
}
