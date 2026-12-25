// Which files and folders a command names (T-0603), for the rules that keep a call inside a worktree (awayMode.ts) or
// allow only reads (readOnly.ts, ollamaPermit.ts). Pure, and only for the programs brief.ts knows as a read or a
// write: any other is asked about whatever it names.
//
// A name that cannot be read for certain (a variable, another drive, too many braces) comes back `live`: the caller
// asks. A variable in a text (`echo "$x"`, `git commit -m "$msg"`, a search pattern) names no file and is left out.

import { optionValues, runsForEach, type Shell, type ShellCmd, type ShellLine, type ShellPath } from './shellWords';

const isFlag = (a: string) => /^-{1,2}[A-Za-z]/.test(a);
const isUrl = (a: string) => /^[a-z][\w+.-]*:\/\//i.test(a);

// ---- one word ----

/** Folders of a worktree a wildcard may stand for although it does not name them. */
const DOT_FOLDERS = ['..', '.git', '.claude', '.husky', '.githooks', '.vscode', '.github'];
/** More names than this in one word are not worked out. */
const MAX_NAMES = 64;

/** `{a,b}/c` as bash writes it out: `a/c`, `b/c`. Null when there are too many. */
function braces(word: string): string[] | null {
  const out: string[] = [];
  const open = [word];
  while (open.length) {
    const w = open.shift()!;
    const m = /\{([^{},]*,[^{}]*)\}/.exec(w);
    if (!m) { out.push(w); continue; }
    for (const part of m[1].split(',')) open.push(w.slice(0, m.index) + part + w.slice(m.index + m[0].length));
    if (open.length + out.length > MAX_NAMES) return null;
  }
  return out;
}

/** The path as written, and with each part that is a wildcard starting with a dot (`.*`, `.h*`) as the folders it may match. */
function dotGlobs(path: string): string[] {
  const parts = path.split(/[\\/]/);
  const out = [path];
  parts.forEach((part, i) => {
    if (!/^\.[^\\/]*[*?[]/.test(part)) return;
    let re: RegExp;
    try { re = new RegExp(`^${part.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^')}$`, 'i'); } catch { re = /^/; }
    for (const d of DOT_FOLDERS) if (re.test(d)) out.push([...parts.slice(0, i), d, ...parts.slice(i + 1)].join('/'));
  });
  return out;
}

/** The files a word of a command names, as `shell` reads it; a relative one is taken from where the line runs. */
export function pathsOf(word: ShellPath, shell: Shell): ShellPath[] {
  if (word.live) return [word];
  const words = shell === 'powershell' ? word.path.split(',').map((w) => w.trim()).filter(Boolean) : braces(word.path);
  if (!words) return [{ path: word.path, live: true }];
  return words.flatMap((w): ShellPath[] => {
    let p = w.replace(/^\$PWD(?=[\\/]|$)/i, '.');
    if (shell === 'powershell') {
      // `Microsoft.PowerShell.Core\FileSystem::C:\x` names C:\x; `Temp:\x` and `HKCU:\x` are on drives of its own.
      p = p.replace(/^(?:[\w.]+\\)?FileSystem::/i, '');
      if (/^[\w.\\-]{2,}:/.test(p) && !isUrl(p)) return [{ path: p, live: true }];
    }
    // `C:x` is a file in whatever folder that drive stands in.
    if (/^[A-Za-z]:[^\\/]/.test(p)) return [{ path: p, live: true }];
    return dotGlobs(p).map((path) => ({ path, live: false }));
  });
}

// ---- a sed script ----

/** Where a part of a sed command that starts at `i` ends: at `delim`, not one behind a backslash. -1 when it does not. */
function sedPart(s: string, i: number, delim: string): number {
  for (; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === delim) return i; }
  return -1;
}

/**
 * The script only edits the text it is given: no `w`, `r` or `e`, which write or read other files or run a command.
 * One that cannot be read is not known to.
 */
export function sedEditsOnly(s: string): boolean {
  let i = 0;
  const eol = () => { while (i < s.length && s[i] !== '\n') i += s[i] === '\\' ? 2 : 1; };
  while (i < s.length) {
    const c = s[i];
    if (/[\s;{}!,~+\d$]/.test(c)) { i++; continue; }
    if (c === '#') { eol(); continue; }
    if (c === '/' || c === '\\') {
      const at = c === '/' ? i : i + 1;
      const end = at < s.length ? sedPart(s, at + 1, s[at]) : -1;
      if (end < 0) return false;
      for (i = end + 1; /[IM]/.test(s[i] ?? '');) i++;
      continue;
    }
    if (c === 's' || c === 'y') {
      const delim = s[i + 1];
      const mid = delim === undefined ? -1 : sedPart(s, i + 2, delim);
      const end = mid < 0 ? -1 : sedPart(s, mid + 1, delim);
      if (end < 0) return false;
      i = end + 1;
      if (c === 's') while (/[gpimIM\d]/.test(s[i] ?? '')) i++;
      if (!/^\s*(?:$|[;}#\n])/.test(s.slice(i))) return false;
      continue;
    }
    if (/[aic]/.test(c)) { eol(); continue; }
    // A label ends at a blank with GNU's sed, which runs what follows it (`:x w f`); macOS's takes it all as the label.
    if (/[bt:]/.test(c)) { i += /^.[ \t]*[^\s;]*/.exec(s.slice(i))![0].length; continue; }
    if (!/[=dDgGhHlnNpPqQxz]/.test(c)) return false;
    i++;
  }
  return true;
}

const SED_PLAIN = /^(?:-[nErsuz]+|--(?:quiet|silent|in-place|regexp-extended|null-data|separate|unbuffered|posix|debug|sandbox|help|version)?)$/;

/** `sed`'s script words and the files it edits; `odd`: a script from a file, or copies kept in another folder. */
function sedParts(c: ShellCmd): { scripts: number[]; files: number[]; odd: boolean } {
  const scripts: number[] = [], files: number[] = [];
  let odd = false, given = false;
  for (let k = 0; k < c.args.length; k++) {
    const a = c.args[k];
    if (/^--expression=/.test(a)) { given = true; scripts.push(k); }
    else if (a === '--expression' || /^-[A-Za-hj-z]*e$/.test(a)) { given = true; scripts.push(++k); }
    else if (/^(?:-i|--in-place=)/.test(a)) {
      if (/[\\/*]/.test(a)) odd = true;
      // `sed -i '' …`: macOS takes the suffix as a word of its own.
      if (a === '-i' && c.args[k + 1] === '') k++;
    } else if (/^(?:-[A-Za-hj-z]*f|--file)/.test(a)) odd = true;
    else if (/^-./.test(a)) { if (!SED_PLAIN.test(a)) odd = true; }
    else files.push(k);
  }
  if (!given && files.length) scripts.push(files.shift()!);
  return { scripts, files, odd };
}

// ---- a search ----

/** The one-letter options of a search program that take a value, by program. */
const GREP_SHORT = 'efABCmdD', RG_SHORT = 'efABCmdgtTjMEr';
const SEARCHERS: Record<string, string> = { grep: GREP_SHORT, egrep: GREP_SHORT, fgrep: GREP_SHORT, rg: RG_SHORT };
/** Their long ones. One that is missing here only makes its value the pattern, and the pattern a file. */
const SEARCH_LONG = /^--(?:regexp|file|after-context|before-context|context|max-count|glob|iglob|type|type-not|threads|max-columns|max-depth|sort|sortr|include|exclude|exclude-dir|exclude-from|ignore-file|directories|devices|binary-files|label)$/;
/** Those whose value is a file it reads. */
const SEARCH_FILE = /^--(?:file|ignore-file|exclude-from)$/;

/**
 * Where a search's patterns, the files its options name and its other plain words are among its arguments: `grep -rn "PAT" src`, `rg -e A -e B f`. Without a
 * pattern of its own (`-e PAT`, `-f pats`, `rg --files`) the first plain word is the pattern; with one, it is a file.
 */
function searchParts(c: ShellCmd): { patterns: number[]; files: number[]; plain: number[] } {
  const git = c.prog === 'git';
  const short = git ? (c.args[0] === 'grep' ? GREP_SHORT : null) : Object.hasOwn(SEARCHERS, c.prog) ? SEARCHERS[c.prog] : null;
  if (!short) return { patterns: [], files: [], plain: [] };
  const args = c.args;
  const patterns: number[] = [], files: number[] = [], plain: number[] = [];
  let given = false;
  for (let k = git ? 1 : 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--') { for (k++; k < args.length; k++) plain.push(k); break; }
    if (!a.startsWith('-') || a === '-') { plain.push(k); continue; }
    if (a.startsWith('--')) {
      const [name, value] = a.split(/=(.*)/s);
      // grep takes a long option's first letters too.
      const pattern = /^--reg/.test(name);
      if (pattern || /^--files?$/.test(name)) given = true;
      if (value !== undefined) { if (SEARCH_FILE.test(name)) files.push(k); continue; }
      if (!pattern && !SEARCH_LONG.test(name)) continue;
      if (++k < args.length) { if (pattern) patterns.push(k); else if (SEARCH_FILE.test(name)) files.push(k); }
      continue;
    }
    // `-rnf pats`, `-A3`: the first letter that takes a value takes the rest of the word, or the next one.
    const at = [...a].findIndex((x, i) => i > 0 && short.includes(x));
    if (at < 0) continue;
    const glued = at < a.length - 1;
    if (!glued) k++;
    if (a[at] === 'e' || a[at] === 'f') given = true;
    if (k < args.length && a[at] === 'f') files.push(k);
    else if (k < args.length && a[at] === 'e' && !glued) patterns.push(k);
  }
  if (!given && plain.length) patterns.push(plain.shift()!);
  return { patterns: patterns.filter((i) => args[i]), files, plain };
}

/** Where a search's patterns are among its arguments. Its files are not among them, even one written the same as a pattern (`grep .env .env`). */
export function searchPatterns(c: ShellCmd): number[] {
  return searchParts(c).patterns;
}

/** The search runs a program of its own choosing on what it reads: `rg --pre ./x.sh`. */
export function searchRuns(c: ShellCmd): boolean {
  return c.prog === 'rg' && c.args.some((a) => /^--(?:pre|hostname-bin)(?:=|$)/.test(a));
}

// ---- which arguments are files ----

/** Programs whose arguments are only text, names of programs or numbers. */
const TEXT_ONLY = new Set(['echo', 'printf', 'write-output', 'write-host', 'sleep', 'start-sleep', 'which', 'where', 'get-command']);
/** Options whose value is a number, a pattern, a format or a date, on every system: `ls -T` takes one with GNU and none on macOS. */
const TEXT_VALUE: Record<string, string[]> = {
  head: ['-n', '-c', '--lines', '--bytes'], tail: ['-n', '-c', '--lines', '--bytes', '--sleep-interval', '--pid'],
  ls: ['--ignore', '--hide', '--sort', '--time', '--time-style', '--format'], tree: ['-L', '-I', '-P', '--filelimit', '--timefmt'],
  stat: ['--format', '--printf'], mkdir: ['-m', '--mode'], touch: ['-d', '-t', '--date'], cp: ['--suffix'], mv: ['--suffix'],
};
/** PowerShell parameters whose value is text, a pattern or a number, by how they start. */
const PS_TEXT = /^-(?:va|pat[^h]|filt|enc|itemt|ty|inc|exc|tot|tai|fir|las|hea|dep|att|del|inp|wid|conte|str|readc|ea$|errora|warninga)/i;
const PS_PATH = /^-(?:p|pa|pat|path|literalpath|lp|pspath|filepath|destination)$/i;
/** git options that name a file it reads or writes; every other word of a git command is a name in its own repository. */
const GIT_FILES = ['--output', '-O', '-F', '--file', '--template', '--pathspec-from-file', '--contents', '--ignore-revs-file', '--exclude-from'];
/** The files among a git command's words; `-F` is a search's fixed text and `-f` its patterns. */
const gitFiles = (c: ShellCmd) => (c.args[0] === 'grep' ? searchParts(c).files.map((at) => ({ at, value: flagPath(c.args[at]) ?? c.args[at] })) : optionValues(c.args, ...GIT_FILES));
/** find's tests that name a file. */
const FIND_FILES = /^-(?:newer\w*|anewer|cnewer|samefile|fprint0?|fprintf|fls|files0-from)$/;

/** The part of an option word that is a path: `--x=../y`, `-t../y`, PowerShell's `-Path:..\y`; null for none. */
function flagPath(a: string): string | null {
  const m = /^--?[\w-]+=(.*)$/s.exec(a) ?? /^-[A-Za-z]+:(.+)$/s.exec(a) ?? /^-[A-Za-z]+?(\.\.?(?:[\\/].*)?|[\\/~].*|[A-Za-z]:[\\/].*)$/s.exec(a);
  return m ? m[1] : null;
}

/** Where the arguments stand that may be files (options among them, for the path in one). */
function fileArgs(c: ShellCmd): number[] {
  const args = c.args;
  const all = args.map((_, i) => i);
  if (TEXT_ONLY.has(c.prog)) return [];
  if (c.prog === 'sed') return sedParts(c).files;
  if (c.prog === 'find') {
    const inside = new Set(runsForEach('find', args).flatMap(([from, to]) => all.slice(from, to)));
    const test = args.findIndex((a) => /^(?:-[a-z]{2,}|[()!])/.test(a));
    return all.filter((i) => !inside.has(i) && (test < 0 || i < test || FIND_FILES.test(args[i - 1] ?? '')));
  }
  if (Object.hasOwn(SEARCHERS, c.prog)) { const at = searchParts(c); return [...at.files, ...at.plain].sort((x, y) => x - y); }
  // PowerShell's own commands: a parameter's value by its name, the others by their place.
  if (c.prog.includes('-') || ['gc', 'gci', 'cpi', 'mi', 'ni', 'sls'].includes(c.prog)) {
    const named = args.some((a) => PS_PATH.test(a.replace(/:.*$/s, '')));
    const pattern = c.prog === 'sls' || c.prog === 'select-string';
    // Set-Content path value, Select-String pattern path.
    const textAt = c.prog === 'set-content' || c.prog === 'add-content' ? (n: number) => named || n > 0
      : pattern && !args.some((a) => /^-pat[^h]/i.test(a)) ? (n: number) => n === 0 : () => false;
    let n = 0;
    return all.filter((i) => {
      if (isFlag(args[i])) return !PS_TEXT.test(args[i]);
      const before = args[i - 1] ?? '';
      if (PS_TEXT.test(before) && !before.includes(':')) return false;
      if (PS_PATH.test(before)) return true;
      return !textAt(n++);
    });
  }
  const text = TEXT_VALUE[c.prog] ?? [];
  return all.filter((i) => !text.includes(args[i - 1] ?? '') && !text.some((o) => args[i].startsWith(o.startsWith('--') ? `${o}=` : o)));
}

/**
 * The files and folders a command names among its arguments, its options' values too. `live` where the line does not
 * say which: also a whole argument that is a variable, which may stand for an option.
 */
export function commandPaths(c: ShellCmd, shell: Shell): ShellPath[] {
  const live = (i: number) => !!c.live?.includes(i);
  if (c.prog === 'git') {
    const at = live(0) ? [{ path: c.args[0], live: true }] : [];
    if (c.args.includes('--no-index')) return [...at, ...c.args.flatMap((a, i) => (i && !isFlag(a) ? pathsOf({ path: a, live: live(i) }, shell) : []))];
    return [...at, ...gitFiles(c).filter((v) => v.value !== '-').flatMap((v) => pathsOf({ path: v.value, live: live(v.at) }, shell))];
  }
  return fileArgs(c).flatMap((i) => {
    const a = c.args[i];
    if (live(i)) return [{ path: a, live: true }];
    const path = isFlag(a) ? flagPath(a) : a;
    return !path || path === '-' || isUrl(path) ? [] : pathsOf({ path, live: false }, shell);
  });
}

/** A `sed` whose script may do more than edit the files it names: it writes or reads others, runs a command, or cannot be read. */
export function sedReaches(c: ShellCmd): boolean {
  if (c.prog !== 'sed') return false;
  const { scripts, odd } = sedParts(c);
  return odd || scripts.some((i) => c.live?.includes(i) || !sedEditsOnly((c.args[i] ?? '').replace(/^--expression=/, '')));
}

// ---- what the line sets ----

/** `GIT_*` and `GH_*` variables that change only names, dates, prompts and output. */
const QUIET_VARS = /^(?:GIT_(?:TERMINAL_PROMPT|OPTIONAL_LOCKS|MERGE_AUTOEDIT|(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE))|GH_(?:PROMPT_DISABLED|NO_UPDATE_NOTIFIER|SPINNER_DISABLED))$/i;
/** Variables that name a pager or an editor; set to nothing or to a program that only passes text on, they do no more. */
const SHOW_VARS = /^(?:(?:GIT|GH|MAN)_?PAGER|PAGER|(?:GIT|GH)_EDITOR|GIT_SEQUENCE_EDITOR|EDITOR|VISUAL)$/i;
const SHOWS_ONLY = /^(?:|:|true|cat)$/;
/** Variables that say which program runs, which file it loads first, or where the home folder is. */
const PROGRAM_VARS = /^(?:PATH|PATHEXT|HOME|USERPROFILE|XDG_CONFIG_HOME|LD_\w+|DYLD_\w+|LESS|LESSOPEN|LESSCLOSE|BASH_ENV|ENV|CDPATH|SHELLOPTS|BASHOPTS|PS4|COMSPEC|RIPGREP_CONFIG_PATH|GREP_OPTIONS|NODE_OPTIONS|(?:MAN)?PAGER|EDITOR|VISUAL)$/i;

/**
 * What a line's own variables turn its commands to: `repo` for another repository, host or git setup (`GIT_DIR=…`,
 * `GH_REPO=…`), `program` for another program (`PATH=…`, `PAGER=./x.sh`), null for neither.
 */
export function steers(line: Pick<ShellLine, 'vars'>): 'repo' | 'program' | null {
  let out: 'program' | null = null;
  for (const v of line.vars) {
    const [, name, value] = /^(\w+)\+?=(.*)$/s.exec(v) ?? ['', '', ''];
    if (QUIET_VARS.test(name) || (SHOW_VARS.test(name) && SHOWS_ONLY.test(value))) continue;
    if (/^(?:GIT|GH)_/i.test(name)) return 'repo';
    if (PROGRAM_VARS.test(name)) out = 'program';
  }
  return out;
}

/**
 * The word is an option whose name the line does not say: `--$X`, `--out$X`, `--{output=x,stat}`, `{--output=x,stat}`.
 * `valued`: the program's one-letter options that take a value, to tell `-$X` from `-t$X` too; without them a variable
 * after one dash counts as a number (`git log -$N`).
 */
export function unsaidOption(a: string, live: boolean, valued?: string): boolean {
  if (/^\{(?=[^{}\s]*\})(?=[^{}\s]*,)(?:[^{},\s]*,)*--?[A-Za-z][^{}\s]*\}/.test(a)) return true;
  if (!a.startsWith('-')) return false;
  // `-{…}`, `--ou{…}`, and `-i{X,…}` where no letter before the list takes a value; `-{2,}` and `-g*.{ts,tsx}` are texts.
  const list = /^-(?:(-[\w-]*)|([A-Za-z]*))\{(?=[^{}\s]*[A-Za-z])[^{},\s]*,[^{}\s]*\}/.exec(a);
  if (list && (!list[2] || (valued !== undefined && ![...list[2]].some((x) => valued.includes(x))))) return true;
  if (!live) return false;
  const name = a.split('=')[0];
  if (a.startsWith('--')) return /[$`%]/.test(name);
  if (valued === undefined) return false;
  const at = [...a].findIndex((x, i) => i > 0 && (/[$`%]/.test(x) || valued.includes(x)));
  return at > 0 && !valued.includes(a[at]);
}

/** An option stands in the text: `--output=x`, `HEAD --stat`. */
const OPTION_IN = /(?:^|\s)--?[A-Za-z]/;
/** What only prints its words: a variable there is no option. */
const TELLERS = new Set(['echo', 'printf', 'for', 'write-output', 'write-host']);

/** The word before a variable is an option whose value is a text (`git commit -m "$msg"`), so what the variable holds is no option. */
function textFollows(c: ShellCmd, before: string): boolean {
  if (/^--(?:message|body|title|grep|author|date)$/.test(before)) return true;
  if (c.prog === 'gh') return /^-[bt]$/.test(before);
  return c.prog === 'git' && /^(?:commit|tag|merge|notes|stash)$/.test(c.args[0] ?? '') && /^-[a-z]*m$/.test(before);
}

/**
 * The line hands a command an option it does not show as one: its name is not said, or the option stands in a variable,
 * in what a substitution prints or in a loop, and a command gets a variable: `O=--output=../x; git log $O`. One that
 * comes from a file (`git log $(cat f)`) is not seen.
 */
export function hidesOption(line: Pick<ShellLine, 'vars' | 'cmds' | 'said'>): boolean {
  const live = line.cmds.flatMap((c) => (TELLERS.has(c.prog) ? [] : (c.live ?? []).filter((i) => !textFollows(c, c.args[i - 1] ?? '')).map((i) => c.args[i])));
  // After `--` a word is no option, whatever it starts with.
  const upTo = (c: ShellCmd) => (c.args.includes('--') ? c.args.indexOf('--') : c.args.length);
  if (line.cmds.some((c) => !TELLERS.has(c.prog) && c.args.slice(0, upTo(c)).some((a, i) => unsaidOption(a, !!c.live?.includes(i))))) return true;
  if (!live.length && !line.cmds.some((c) => c.fed && !TELLERS.has(c.prog))) return false;
  return live.some((a) => OPTION_IN.test(/^\$\{\w+:?[-=+](.*)$/s.exec(a)?.[1] ?? '')) || line.vars.some((v) => OPTION_IN.test(v.slice(v.indexOf('=') + 1)))
    || line.said.some((s) => OPTION_IN.test(s))
    // `for O in --output=x`, `printf -v O -- --output=x`.
    || line.cmds.some((c) => (c.prog === 'for' || (c.prog === 'printf' && c.args[0] === '-v')) && c.args.slice(c.prog === 'for' ? 0 : 1).some((a) => OPTION_IN.test(a)));
}
