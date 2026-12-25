// A shell line read the way its shell splits it, for the always-ask rules (src/main/agents/permissions.ts) and for
// what "Allow for this task" covers (grants.ts). Pure: nothing is run and nothing is expanded.
//
// It finds every command in the line, also the ones inside `$(…)`, backticks, `( … )`, `{ … }`, a here-document fed
// to a shell, `bash -c '…'`, `cmd /c …`, `powershell -Command …`, `iex '…'` and `find -exec …`, and hands each one
// over without what was wrapped around it (`sudo`, `env`, `&`, `Start-Process`) and without git's global options, so
// `git -C repo push -f` and `& git.exe push -f` both read as git, push, -f.
//
// It also tells which files the line's redirects write, and marks every argument that holds a variable or a
// substitution: where such a path leads is not in the line, so a rule about paths asks (T-0603).
//
// What it cannot see: a command built at run time (`$c = 'push -f'; git $c`), an alias, a script file's contents.

export type Shell = 'bash' | 'powershell';

/** Monitor runs its `command` in the shell Bash uses (T-0603); one that watches a socket has none and reads as an empty line. */
const SHELL_TOOLS = new Map<string, Shell>([['Bash', 'bash'], ['PowerShell', 'powershell'], ['Monitor', 'bash']]);

/** The shell a tool runs its `command` in, or null when the tool is not a shell. */
export function shellOf(tool: string): Shell | null {
  return SHELL_TOOLS.get(tool) ?? null;
}

/** The call runs a command line: a shell tool's, but not Monitor watching a socket (`ws`). */
export function runsCommand(tool: string, input: unknown): boolean {
  return !!shellOf(tool) && (tool !== 'Monitor' || typeof (input as { command?: unknown } | null)?.command === 'string');
}

/** A file or folder as the line names it; `live` when a variable or a substitution is part of its name. */
export interface ShellPath { path: string; live: boolean }

export interface ShellCmd {
  /** The program, lower case, without its folder and `.exe`: `git`, `remove-item`. */
  prog: string;
  /** The program as written, without its folder and `.exe`. */
  name: string;
  /** Its arguments, quotes taken off. For git, the global options before the subcommand are left out. */
  args: string[];
  /** Where among `args` a variable or a substitution stands: what it names is not in the line. `$PWD/…` is not one. */
  live?: number[];
  /** Folders it works in or on that stand before its arguments: git's -C, --git-dir and --work-tree, env -C, Start-Process -WorkingDirectory. */
  dirs?: ShellPath[];
  /** git's global options, as written. */
  opts?: string[];
  /** It gets arguments the line does not show: from a pipe (`xargs`) or a search (`find -exec`). */
  fed?: true;
  /** The word those arguments stand in the place of (`{}`); without one they come after the last argument. */
  slot?: string;
}

export interface ShellLine {
  /** Every command the line runs, as far as it can be read. */
  cmds: ShellCmd[];
  /**
   * The line's one command, when that is all it is: nothing chained, piped, redirected or substituted, and no
   * wrapper that takes its command as text (`bash -c`, `sudo`, `iex`, `Start-Process`). Null otherwise.
   */
  single: ShellCmd | null;
  /** True when part of the line was left unread: it nests deeper than anything is written by hand. What it runs is then not known. */
  unread: boolean;
  /** True when something in the line runs more than its listed commands show: a wrapper (`sudo`, `xargs`, `Start-Process`), text read as a command, or git's `-c`/`--exec-path`. */
  opaque: boolean;
  /** Every file its redirects write (`>`, `>>`, `>|`, `&>`, `<>`, …), in the texts it runs too; the null device and the terminal are none. */
  writes: ShellPath[];
  /** Every file it reads through a redirect (`<`) or `xargs -a`: no command has it among its arguments. */
  reads: ShellPath[];
  /** The environment variables it sets for its commands, as `NAME=value`. */
  vars: string[];
  /** What it prints itself inside a substitution or into `xargs`: these become words of a variable or a command. */
  said: string[];
}

/** A command as it stands in the line: its words, the here-documents fed to it, and the command piped into it. */
interface Raw { words: string[]; docs: string[]; from: Raw | null }

/** What the whole reading shares: `nest` groups deep now, whether anything was given up on, whether the line moves `$PWD`, and what it writes, reads, sets and prints. */
interface Notes { nest: number; unread: boolean; pwd: boolean; writes: ShellPath[]; reads: ShellPath[]; vars: string[]; said: string[] }

/** A here-document announced on the line being read; its text begins on the next one. */
interface Doc { delim: string; tabs: boolean; quoted: boolean; into: Raw }

interface Scan { src: string; i: number; shell: Shell; out: Raw[]; ops: number; depth: number; lim: Notes; docs: Doc[] }

/** Texts read as command lines inside one another (`bash -c "bash -c …"`), and groups inside one another (`$(… $(…))`). */
const MAX_DEPTH = 8;
const MAX_NEST = 32;

/** Stands before each `$…` and `$(…)` the shell replaces, while a line is read; never in what is handed over. */
const LIVE = '\uE000';
const plain = (w: string) => w.replaceAll(LIVE, '');
const toPath = (w: string): ShellPath => ({ path: plain(w), live: w.includes(LIVE) });
/** What a redirect may name that is no file: the null device, the terminal, the command's own streams. */
const NO_FILE = /^(?:\/dev\/(?:null|stdin|stdout|stderr|tty|fd\/\d+)|\$null|nul)$/i;
/** The text may set PWD itself, so `$PWD` is not surely the folder the line runs in. */
const SETS_PWD = /(?:^|[^\w${])PWD\b|\$(?:\w+:)?PWD\s*[-+*/%]?=/i;
/** Commands whose output is the folder the line runs in; a Worker's is its worktree. */
const PRINTS_PWD = /^(?:pwd(?: -[LPW])?|git rev-parse --show-toplevel)$/;

const ESCAPES: Record<string, string> = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };

/** `$'…'`: the characters its backslash escapes stand for. */
function ansi(text: string): string {
  return text.replace(/\\(?:x([0-9A-Fa-f]{1,2})|u([0-9A-Fa-f]{1,4})|U([0-9A-Fa-f]{1,8})|([0-7]{1,3})|([\s\S]))/g, (_, x, u, U, oct, c) => {
    const hex = x ?? u ?? U;
    if (hex !== undefined) { const v = parseInt(hex, 16); return v <= 0x10ffff ? String.fromCodePoint(v) : ''; }
    return oct !== undefined ? String.fromCharCode(parseInt(oct, 8) & 0xff) : ESCAPES[c] ?? c;
  });
}

/** The end word of a here-document at `i`, its quotes and backslashes taken off as bash does, and where it ends. Null for none. */
function docEnd(src: string, i: number): { delim: string; quoted: boolean; end: number } | null {
  const word = /(?:\$'(?:\\[\s\S]|[^'\\])*'|'[^']*'|\$?"(?:\\[\s\S]|[^"\\])*"|\\\r?\n|\\[\s\S]|[^\s;&|()<>'"\\])+/y;
  word.lastIndex = i;
  const m = word.exec(src);
  if (!m) return null;
  const delim = m[0].replace(/\$'((?:\\[\s\S]|[^'\\])*)'|'([^']*)'|\$?"((?:\\[\s\S]|[^"\\])*)"|\\(\r?\n)|\\([\s\S])/g, (_, escaped, single, double, fold, c) =>
    escaped !== undefined ? ansi(escaped) : single ?? (double !== undefined ? double.replace(/\\(?:\r?\n|([\\"$`]))/g, '$1') : fold ? '' : c));
  return { delim, quoted: /['"\\]/.test(m[0].replace(/\\\r?\n/g, '')), end: word.lastIndex };
}

/** Arithmetic longer than this is not looked for: nobody writes it, and each start of one would search the rest of the line. */
const MAX_SUM = 1000;

/**
 * Where `((` arithmetic whose text starts at `i` ends, or -1 when it is not surely arithmetic: two brackets may also
 * open a group in a group, whose text is commands. `loop`: the three parts of `for ((…; …; …))`.
 */
function arithmeticEnd(src: string, i: number, loop = false): number {
  let depth = 2;
  for (let j = i; j < src.length && j - i < MAX_SUM; j++) {
    if (src[j] === '(') depth++;
    else if (src[j] === ')' && --depth === 1) {
      if (src[j + 1] !== ')') return -1;
      let text = src.slice(i, j);
      for (let was = ''; was !== text;) { was = text; text = text.replace(/\$\([^()]*\)|`[^`]*`/g, '0'); }
      if (loop) text = text.replaceAll(';', ',');
      return /['";\\]/.test(text) || /[\w)}]\s+[\w$.~/]/.test(text) ? -1 : j;
    }
  }
  return -1;
}

/** Where bash's old `$[…]` arithmetic whose text starts at `i` ends, or -1 when it is not closed on its line. */
function bracketEnd(src: string, i: number): number {
  for (let j = i, depth = 1; j < src.length && j - i < MAX_SUM && src[j] !== '\n'; j++) {
    if (src[j] === '[') depth++;
    else if (src[j] === ']' && --depth === 0) return j;
  }
  return -1;
}

/**
 * Reads commands from `st.i` to the end, or to `close` (a `)` or `}` that ends the group being read). `doc`: the text
 * is a here-document's, where only its substitutions are commands.
 */
function scan(st: Scan, close: string, doc = false): void {
  const { src } = st;
  const ps = st.shell === 'powershell';
  let cur: Raw = { words: [], docs: [], from: null };
  let word: string | null = null;
  // What the next word is, when it is not an argument: a file read, one written, a stream or a file written (`>&`),
  // a stream read (`<&`), or a here-string's text.
  let next: 'arg' | 'in' | 'out' | 'dup' | 'stream' | 'doc' = 'arg';
  /** Inside bash's `[[ … ]]`, where `<`, `>`, `&&`, `||`, brackets and line breaks belong to the test. */
  let comparing = false;
  /** How many `case … in` are open here, and whether a pattern comes next, whose `)` closes no group. */
  let cases = 0, pattern = false;
  const add = (s: string) => { word = (word ?? '') + s; };
  const endWord = () => {
    if (word === null) return;
    // `$PWD` is a folder of its own only up to a slash: `$PWD.bak` is another one.
    const w = word.replace(/(?<!\uE000)\$PWD(?![/\\]|$)/g, `${LIVE}$PWD`);
    if (next === 'arg') {
      if (w === '[[') comparing ||= !ps && /(?:^|[\s;&|(){}])\[\[$/.test(src.slice(Math.max(0, st.i - 3), st.i)) && cur.words.every((x) => KEYWORDS.has(x)); else if (w === ']]') comparing = false;
      cur.words.push(w);
    }
    else if (next === 'doc') cur.docs.push(w);
    else if (NO_FILE.test(plain(w))) { /* the null device or a stream */ }
    else if (next === 'in') st.lim.reads.push(toPath(w));
    else if (next === 'out' || (next === 'dup' && !/^(?:\d+-?|-)$/.test(w))) st.lim.writes.push(toPath(w));
    next = 'arg';
    word = null;
    const n = cur.words.length;
    if (cases && n === 1 && w === 'esac') { cases--; pattern = false; }
    else if (!ps && !pattern && w === 'in' && cur.words[n - 3] === 'case' && cur.words.slice(0, n - 3).every((x) => KEYWORDS.has(x))) {
      cases++;
      pattern = true;
      st.out.push(cur);
      cur = { words: [], docs: [], from: null };
    }
  };
  const endCmd = (piped = false) => {
    endWord();
    next = 'arg';
    // `[[ a; b`: no test ends so.
    if (comparing) st.lim.unread = true;
    comparing = false;
    const last = cur;
    if (last.words.length || last.docs.length || st.docs.some((d) => d.into === last)) st.out.push(last);
    cur = { words: [], docs: [], from: piped ? last : null };
  };
  /** Commands inside a substitution or a group, read in place. `apart`: a substitution, whose here-documents are its own. */
  const group = (end: string, apart = false) => {
    st.ops++;
    // Deeper than this is not read, and the rest of the text with it.
    if (st.lim.nest >= MAX_NEST) { st.lim.unread = true; st.i = src.length; return; }
    st.lim.nest++;
    const open = st.docs;
    if (apart) st.docs = [];
    scan(st, end);
    // `$(cat <<A)`: whether the lines after it are the text of A or commands depends on the version of bash.
    if (apart) { if (st.docs.length) st.lim.unread = true; st.docs = [...open, ...st.docs]; }
    st.lim.nest--;
  };
  /** Commands in a text of their own: what stood between backticks, or a here-document's substitutions. */
  const inner = (text: string, isDoc = false) => {
    st.ops++;
    if (st.depth < MAX_DEPTH) scan({ src: text, i: 0, shell: st.shell, out: st.out, ops: 0, depth: st.depth + 1, lim: st.lim, docs: [] }, '', isDoc);
    else if (text.trim()) st.lim.unread = true;
  };
  /** A path could start here, and `$PWD` is where the line runs. */
  const atStart = () => !st.lim.pwd && (!word || /[=:]$/.test(word));
  /** What a substitution adds to the word; its commands were read from `at` on. */
  const result = (at: number) => {
    const run = st.out.slice(at);
    for (const r of run) st.lim.said.push(...prints(r));
    add(run.length === 1 && !run[0].docs.length && PRINTS_PWD.test(run[0].words.join(' ')) && atStart() ? '$PWD' : `${LIVE}$()`);
  };
  /** A backtick substitution, from the opening backtick at `st.i`. */
  const backticks = () => {
    let j = st.i + 1;
    while (j < src.length && src[j] !== '`') j += src[j] === '\\' ? 2 : 1;
    if (j >= src.length) st.lim.unread = true;
    const at = st.out.length;
    inner(src.slice(st.i + 1, j).replace(/\\([`\\$])/g, '$1'));
    st.i = j + 1;
    result(at);
  };
  /** Bash arithmetic up to `end`, closed by `close` characters: `<<` and `>` in it are operators, but a substitution in it still runs. */
  const arithmetic = (end: number, close = 2) => {
    const kept = word;
    while (st.i < end) {
      if (src[st.i] === '$' && src[st.i + 1] === '(') dollar(true);
      else if (src[st.i] === '`') backticks();
      else st.i++;
    }
    word = kept;
    st.i = end + close;
  };
  /** Bash's `${name}` and `${name:-word}`: the word may hold quotes and run commands of its own. */
  const param = (quoted: boolean) => {
    if (src.startsWith('${PWD}', st.i) && atStart()) { add('$PWD'); st.i += 6; return; }
    add(`${LIVE}\${`);
    st.i += 2;
    while (st.i < src.length) {
      const c = src[st.i];
      if (c === '}') { add(c); st.i++; return; }
      if (c === '\\') { add(src.slice(st.i, st.i + 2)); st.i += 2; }
      else if (c === '$') dollar(quoted);
      else if (c === '`') backticks();
      else if (c === '"') double();
      else if (c === "'" && !quoted) single();
      else { add(c); st.i++; }
    }
    st.lim.unread = true;
  };
  /** What a `$` at `st.i` starts: a variable, a substitution, arithmetic, a quoted text, or nothing but itself. */
  const dollar = (quoted: boolean) => {
    const n = src[st.i + 1];
    if (n === '(') {
      const end = !ps && src[st.i + 2] === '(' ? arithmeticEnd(src, st.i + 3) : -1;
      if (end >= 0) { st.ops++; st.i += 3; arithmetic(end); add('$()'); return; }
      const at = st.out.length;
      st.i += 2;
      group(')', true);
      result(at);
      return;
    }
    const sum = !ps && n === '[' ? bracketEnd(src, st.i + 2) : -1;
    if (sum >= 0) {
      st.ops++;
      st.i += 2;
      arithmetic(sum, 1);
      add('$()');
    } else if (n === '{') {
      if (!ps) { param(quoted); return; }
      const end = src.indexOf('}', st.i);
      add(LIVE + src.slice(st.i, end < 0 ? src.length : end + 1));
      st.i = end < 0 ? src.length : end + 1;
    } else if (!ps && !quoted && n === "'") {
      let j = st.i + 2;
      while (j < src.length && src[j] !== "'") j += src[j] === '\\' ? 2 : 1;
      if (j >= src.length) st.lim.unread = true;
      add(ansi(src.slice(st.i + 2, j)));
      st.i = j + 1;
    } else if (!ps && !quoted && n === '"') st.i++;
    else if ((ps ? /^\$PWD(?!\w)/i : /^\$PWD(?!\w)/).test(src.slice(st.i, st.i + 5)) && atStart()) { add('$PWD'); st.i += 4; }
    else {
      const set = ps ? /[\w?^$:]/.test(n ?? '') && !/^\$(?:true|false|null)(?!\w)/i.test(src.slice(st.i, st.i + 7)) : /[\w@*#?!$-]/.test(n ?? '');
      add(set ? `${LIVE}$` : '$');
      st.i++;
    }
  };
  /** Text the shell expands as it stands, up to `end`: a closing double quote, or '' for all of it. */
  const expanded = (end: '"' | '') => {
    while (st.i < src.length) {
      const c = src[st.i], n = src[st.i + 1];
      if (c === end) {
        if (ps && n === '"') { add('"'); st.i += 2; continue; }
        st.i++;
        return;
      }
      if (!ps && c === '\\') {
        if (n === '\n') st.i += 2;
        else if (n !== undefined && '"\\$`'.includes(n)) { add(n); st.i += 2; }
        else { add(c); st.i++; }
      } else if (ps && c === '`') { add(n ?? ''); st.i += 2; }
      else if (c === '$') dollar(true);
      else if (!ps && c === '`') backticks();
      else { add(c); st.i++; }
    }
    // A quote that never ends: the shell runs nothing of the line, or this reader lost its place in it.
    if (end) st.lim.unread = true;
  };
  const double = () => {
    st.i++;
    add('');
    expanded('"');
  };
  const single = () => {
    st.i++;
    add('');
    while (st.i < src.length) {
      const c = src[st.i];
      if (c === "'") {
        if (ps && src[st.i + 1] === "'") { add("'"); st.i += 2; continue; }
        st.i++;
        return;
      }
      add(c);
      st.i++;
    }
    st.lim.unread = true;
  };
  /** `<`, `>`, `>>`, `>|`, `2>&1`, `&>`, `<<EOF`, `<<<text`: nothing here is an argument. */
  const redirect = () => {
    st.ops++;
    // A descriptor or stream written against the operator belongs to it: 2>, 1>>, {fd}>, PowerShell's *>.
    if (word !== null && (ps ? /^(?:\d+|\*)$/ : /^(?:\d+|\{\w+\})$/).test(word)) word = null; else endWord();
    const c = src[st.i];
    let j = st.i;
    while (src[j] === c && j - st.i < (c === '>' ? 2 : 3)) j++;
    const op = src.slice(st.i, j);
    st.i = j;
    if (!ps && op === '<<') {
      const tabs = src[st.i] === '-';
      if (tabs) st.i++;
      for (let gap: RegExpExecArray | null; (gap = /^(?:[ \t]|\\\r?\n)/.exec(src.slice(st.i, st.i + 3)));) st.i += gap[0].length;
      const word = docEnd(src, st.i);
      if (word) { st.i = word.end; st.docs.push({ delim: word.delim, tabs, quoted: word.quoted, into: cur }); }
      return;
    }
    if (!ps && op === '<<<') next = 'doc';
    // `<(…)` and `>(…)`: a command's stream stands for a file.
    else if (!ps && src[st.i] === '(') next = 'arg';
    else if (src[st.i] === '&') { st.i++; next = c === '>' ? 'dup' : 'stream'; }
    else if (!ps && op === '<' && src[st.i] === '>') { st.i++; next = 'out'; }
    else {
      if (!ps && op === '>' && src[st.i] === '|') st.i++;
      next = c === '>' ? 'out' : 'in';
    }
  };
  /** The here-documents announced on the line that just ended: their text is not commands of this line. */
  const readDocs = () => {
    for (const d of st.docs.splice(0)) {
      const lines: string[] = [];
      const take = () => {
        const end = src.indexOf('\n', st.i);
        const line = src.slice(st.i, end < 0 ? src.length : end).replace(/\r$/, '');
        st.i = end < 0 ? src.length : end + 1;
        return line;
      };
      let ended = false;
      while (st.i < src.length && !ended) {
        let part = take(), line = part;
        // Without quotes around its end word, a backslash at the end of a line joins the next one to it.
        while (!d.quoted && st.i < src.length && /(?<!\\)(?:\\\\)*\\$/.test(part)) { part = take(); line = line.slice(0, -1) + part; }
        ended = (d.tabs ? line.replace(/^\t+/, '') : line) === d.delim;
        if (!ended) lines.push(line);
      }
      // Its end word was not found: the rest of the line went into it.
      if (!ended) st.lim.unread = true;
      const text = lines.join('\n');
      d.into.docs.push(text);
      // Without quotes around its end word, the shell runs what stands in `$(…)` and backticks in it.
      if (!d.quoted && /\$[({]|`/.test(text)) inner(text, true);
    }
  };
  /** No command has begun: only `if`, `!`, `while` stand before. */
  const starting = () => word === null && next === 'arg' && cur.words.every((w) => KEYWORDS.has(w));
  const toFile = () => next === 'out';

  if (doc) { expanded(''); return; }
  while (st.i < src.length) {
    const c = src[st.i], n = src[st.i + 1];
    if (comparing && word === ']]') endWord();
    if (comparing && '<>&|()'.includes(c)) { add(c); st.i++; continue; }
    if (comparing && c === '\n') { endWord(); st.i++; readDocs(); continue; }
    if (pattern && word === 'esac' && !cur.words.length && c === ')') endWord();
    if (pattern && '|()'.includes(c)) {
      endWord();
      if (c === ')') { cur = { words: [], docs: [], from: null }; pattern = false; }
      st.i++;
      continue;
    }
    if (close && c === close && (ps || c !== '}' || word === null)) { endCmd(); if (cases) st.lim.unread = true; st.i++; return; }
    switch (c) {
      case ' ': case '\t': case '\r': endWord(); st.i++; break;
      case '\n': endCmd(); st.ops++; st.i++; readDocs(); break;
      case ';':
        endCmd();
        st.ops++;
        // `;;`, `;&` and `;;&` end a branch of a `case`: a pattern or `esac` follows.
        if (cases && (n === ';' || n === '&')) { pattern = true; st.i += n === ';' && src[st.i + 2] === '&' ? 3 : 2; } else st.i += n === ';' ? 2 : 1;
        break;
      case '#':
        if (word === null) { const end = src.indexOf('\n', st.i); st.i = end < 0 ? src.length : end; } else { add(c); st.i++; }
        break;
      case '&':
        if (n === '&') { endCmd(); st.ops++; st.i += 2; }
        else if (!ps && n === '>') { st.i++; redirect(); }
        // PowerShell's call operator, at the start of a command.
        else if (ps && word === null && !cur.words.length) st.i++;
        else { endCmd(); st.ops++; st.i++; }
        break;
      case '|':
        st.ops++;
        if (n === '|') { endCmd(); st.i += 2; } else { st.i += !ps && n === '&' ? 2 : 1; endCmd(true); }
        break;
      case '(': {
        const loop = word === null && cur.words.length === 1 && cur.words[0] === 'for';
        const sum = !ps && n === '(' && (loop || starting()) ? arithmeticEnd(src, st.i + 2, loop) : -1;
        if (sum >= 0) { st.ops++; st.i += 2; arithmetic(sum); break; }
        if (ps && word === '@') word = null;
        endWord();
        st.i++;
        const at = st.out.length;
        const target = toFile();
        const first = starting();
        next = 'arg';
        group(')', !ps && /[<>]/.test(src[st.i - 2] ?? ''));
        if (!ps) break;
        // PowerShell: `> (Join-Path a b)` writes a file the line does not name.
        if (target) st.lim.writes.push({ path: '(…)', live: true });
        // `-ArgumentList @('push', '-f')` and `(Join-Path a b)` are arguments of the command they stand in; what they come to is not known.
        else if (cur.words.length) for (const r of st.out.slice(at)) cur.words.push(...(first ? r.words : r.words.map((w) => LIVE + w)));
        break;
      }
      case ')': endCmd(); st.ops++; st.i++; break;
      case '{':
        if (ps) { if (word === '@') word = null; endWord(); st.i++; group('}'); }
        else if (word === null && (n === undefined || /\s/.test(n))) { endCmd(); st.ops++; st.i++; }
        else { add(c); st.i++; }
        break;
      case '}':
        if (ps || (word === null && !cur.words.length)) { endCmd(); st.ops++; st.i++; } else { add(c); st.i++; }
        break;
      case '<':
        if (ps && n === '#') { const end = src.indexOf('#>', st.i + 2); st.i = end < 0 ? src.length : end + 2; break; }
        redirect();
        break;
      case '>': redirect(); break;
      case '`':
        if (!ps) backticks();
        else if (n === '\n') st.i += 2;
        else if (n === '\r' && src[st.i + 2] === '\n') st.i += 3;
        else { add(n ?? ''); st.i += 2; }
        break;
      case '\\':
        if (ps) { add(c); st.i++; }
        else if (n === '\n') st.i += 2;
        else if (n === '\r' && src[st.i + 2] === '\n') st.i += 3;
        else { add(n ?? ''); st.i += 2; }
        break;
      case "'": single(); break;
      case '"': double(); break;
      case '@': {
        // PowerShell's here-string: @' or @" at the end of a line, closed by '@ or "@ at the start of one.
        const m = ps && (n === "'" || n === '"') ? /^[ \t]*\r?\n/.exec(src.slice(st.i + 2)) : null;
        // `@name` hands a command the options a variable holds.
        if (!m) { add(ps && word === null && /[A-Za-z_]/.test(n ?? '') ? LIVE + c : c); st.i++; break; }
        const from = st.i + 2 + m[0].length;
        const end = src.indexOf(`\n${n}@`, from - 1);
        const body = src.slice(from, end < 0 ? src.length : end).replace(/\r$/, '');
        st.i = end < 0 ? src.length : end + 3;
        add(n === '"' && /\$[\w({]/.test(body) ? LIVE + body : body);
        if (n === '"' && body.includes('$(')) inner(body, true);
        break;
      }
      case '$': dollar(false); break;
      default: add(c); st.i++;
    }
  }
  endWord();
  // A group, a test or a `case` that never ends: as with a quote, the shell runs nothing of the line or the place in it is lost.
  if (close || cases || comparing) st.lim.unread = true;
  endCmd();
}

function scanAll(text: string, shell: Shell, depth: number, lim: Notes): { raws: Raw[]; ops: number } {
  const st: Scan = { src: text, i: 0, shell, out: [], ops: 0, depth, lim, docs: [] };
  // A stray closing bracket ends a group that was never opened; keep reading after it.
  while (st.i < st.src.length) scan(st, '');
  return { raws: st.out, ops: st.ops };
}

const base = (w: string) => (w.split(/[\\/]/).filter(Boolean).pop() ?? w).replace(/\.(exe|cmd|bat|com)$/i, '');

/** Words a shell puts before a command without changing which command runs. */
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', 'time']);
/** Wrappers that run the rest of their line as it stands, with the options of theirs that take a value. */
const PREFIX: Record<string, string[]> = {
  env: ['-u', '--unset', '-C', '--chdir', '-S', '--split-string'], command: [], builtin: [], nohup: [], winpty: [], setsid: [], chronic: [],
  exec: ['-a'], nice: ['-n', '--adjustment'], ionice: ['-c', '-n', '-p', '--class', '--classdata'],
  stdbuf: ['-i', '-o', '-e', '--input', '--output', '--error'], timeout: ['-k', '-s', '--kill-after', '--signal'],
};
/** The same, but they change who runs it or where its arguments come from, so the first word no longer says what a yes covers. */
const OPAQUE_PREFIX: Record<string, string[]> = {
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U', '-r', '-t', '--user', '--group', '--host', '--prompt', '--chdir', '--chroot', '--role', '--type'],
  doas: ['-u', '-C'],
  xargs: ['-I', '-J', '-R', '-S', '-n', '-P', '-L', '-d', '-s', '-E', '-a', '--max-args', '--max-procs', '--max-chars', '--delimiter', '--arg-file', '--process-slot-var'],
};
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
const POWERSHELLS = new Set(['powershell', 'pwsh']);
/** git's options before the subcommand that take a value as the next word. */
const GIT_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source']);
/** Global options that can make git run another program (an alias, a hook, a helper), so the command is more than its subcommand. */
export const GIT_RUNS = /^(?:-c|--config-env(?:=.*)?|--exec-path=.*)$/;
/** Shell commands that set variables from their arguments: `export GIT_DIR=…`, cmd's `set X=…`. */
const SETTERS = new Set(['export', 'declare', 'typeset', 'local', 'readonly', 'set', 'setx']);
const START_VALUE = ['workingdirectory', 'verb', 'windowstyle', 'credential', 'redirectstandardoutput', 'redirectstandarderror', 'redirectstandardinput'];
const START_SWITCH = ['wait', 'nonewwindow', 'passthru', 'usenewenvironment', 'loaduserprofile'];

/** `-EncodedCommand`'s text: base64 of UTF-16LE. */
function decoded(b64: string): string {
  try {
    const bin = atob(b64);
    let s = '';
    for (let i = 0; i + 1 < bin.length; i += 2) s += String.fromCharCode(bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8));
    return s;
  } catch { return ''; }
}

/** Where the first letter that takes a value stands in a word of one-letter options (`-nu` of `sudo -nu root`), or -1. */
const valueLetter = (w: string, valued: string[]) => (/^-[^-]/.test(w) ? [...w].findIndex((x, i) => i > 0 && valued.includes(`-${x}`)) : -1);

/** The words after a wrapper's own options. */
function afterOptions(words: string[], valued: string[]): string[] {
  let k = 1;
  while (k < words.length && words[k].startsWith('-') && words[k] !== '--') k += valued.includes(words[k]) || valueLetter(words[k], valued) === [...words[k]].length - 1 ? 2 : 1;
  if (words[k] === '--') k++;
  return words.slice(k);
}

/** The values given to some options among a command's words, and where: `-C dir`, `-Cdir`, `--chdir dir`, `--chdir=dir`. */
export function optionValues(words: string[], ...options: string[]): { at: number; value: string }[] {
  const out: { at: number; value: string }[] = [];
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (options.includes(w)) { if (++k < words.length) out.push({ at: k, value: words[k] }); continue; }
    const o = options.find((x) => (x.startsWith('--') ? w.startsWith(`${x}=`) : w.startsWith(x)));
    if (o) out.push({ at: k, value: w.slice(o.startsWith('--') ? o.length + 1 : o.length) });
  }
  return out;
}

/** Where the commands stand that a search runs for what it finds: find's `-exec … \;`, fd's `-x …`. `[from, to)` among its arguments. */
export function runsForEach(prog: string, args: string[]): [number, number][] {
  const opens = prog === 'find' ? /^-(?:exec|execdir|ok|okdir)$/ : prog === 'fd' || prog === 'fdfind' ? /^(?:-x|-X|--exec|--exec-batch)$/ : null;
  const out: [number, number][] = [];
  for (let k = 0; opens && k < args.length; k++) {
    if (!opens.test(args[k])) continue;
    const from = k + 1;
    for (k = from; k < args.length && args[k] !== ';' && !(args[k] === '+' && args[k - 1] === '{}');) k++;
    out.push([from, k]);
  }
  return out;
}

/** The command lines a git subcommand is given to run: `rebase --exec`, `submodule foreach`, `bisect run`. */
function gitRuns(args: string[]): string[] {
  if (args[0] === 'rebase') return optionValues(args, '-x', '--exec').map((v) => v.value);
  const k = args[0] === 'submodule' ? args.indexOf('foreach') : args[0] === 'bisect' && args[1] === 'run' ? 1 : -1;
  return k < 0 ? [] : [args.slice(args[k + 1] === '--recursive' ? k + 2 : k + 1).join(' ')];
}

/**
 * A line for `cmd /c`, written for the bash reader: a backslash is a letter and `^` the escape, `'` and `#` mean
 * nothing, and `%NAME%` is a variable. Its grammar is close enough to bash's for the rest: &, &&, ||, |, >.
 */
function cmdText(text: string): string {
  return text.replace(/\^([\s\S])|%[^%\s]+%|[\\'#]/g, (m, c) => (c !== undefined ? (/\w/.test(c) ? c : `\\${c}`) : m[0] === '%' ? LIVE + m : `\\${m}`));
}

/**
 * `Start-Process [-FilePath] file [-ArgumentList] a, b` and cmd's `start "" file a b`, as the command they start; the
 * files they send its output to and the folder it starts in go to `lim` and `dirs`.
 */
function started(given: string[], lim: Notes, dirs: ShellPath[]): string[] {
  const words = given.flatMap((w) => {
    const m = /^-([A-Za-z]{3,}):(.+)$/s.exec(w);
    return m && ['filepath', 'argumentlist', ...START_VALUE].some((v) => v.startsWith(m[1].toLowerCase())) ? [`-${m[1]}`, m[2]] : [w];
  });
  const rest: string[] = [];
  let file: string | null = null;
  let inArgs = false;
  for (let k = 1; k < words.length; k++) {
    const w = words[k];
    const p = /^-[A-Za-z]+$/.test(w) ? w.slice(1).toLowerCase() : '';
    // Once the arguments have begun, a short dash word is one of them (`-f`), not a parameter of Start-Process.
    const own = p && (!inArgs || p.length >= 3);
    if (own && 'filepath'.startsWith(p)) { file = words[++k] ?? null; continue; }
    if (own && ('argumentlist'.startsWith(p) || p === 'args')) { inArgs = true; continue; }
    const valued = own ? START_VALUE.find((v) => v.startsWith(p)) : undefined;
    if (valued) {
      const v = words[++k] ?? '';
      if (valued === 'workingdirectory') dirs.push(toPath(v));
      if (/^redirectstandard(?:output|error)$/.test(valued) && !NO_FILE.test(plain(v))) lim.writes.push(toPath(v));
      continue;
    }
    if (own && START_SWITCH.some((v) => v.startsWith(p))) continue;
    // cmd's own switches (/b, /wait) and its empty window title come before the program.
    if (file === null && !rest.length && /^\/d$/i.test(w)) { dirs.push(toPath(words[++k] ?? '')); continue; }
    if (file === null && !rest.length && (/^\/[A-Za-z]+$/.test(w) || w === '')) continue;
    rest.push(w);
    if (file !== null || rest.length > 1) inArgs = true;
  }
  if (file === null) file = rest.shift() ?? null;
  return file === null ? [] : [file, ...rest.flatMap((w) => w.split(/[,\s]+/)).filter(Boolean)];
}

/** What PowerShell is started to run: `-Command …`, `-EncodedCommand …`, or the rest of the line when neither is said. */
function powershellScript(args: string[]): string | null {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (!/^[-/][A-Za-z]+$/.test(a)) return args.slice(k).join(' ');
    const p = a.slice(1).toLowerCase();
    if ('command'.startsWith(p)) return args.slice(k + 1).join(' ');
    if (p === 'e' || p === 'ec' || (p.startsWith('en') && 'encodedcommand'.startsWith(p))) return decoded(args[k + 1] ?? '');
    if ('file'.startsWith(p)) return null;
    if (['executionpolicy', 'windowstyle', 'inputformat', 'outputformat', 'configurationname', 'workingdirectory', 'settingsfile', 'custompipename', 'psconsolefile', 'version', 'encodedarguments']
      .some((v) => v.startsWith(p)) || p === 'ep' || p === 'wd' || p === 'ea' || p === 'if' || p === 'of') k++;
  }
  return null;
}

interface Found { cmds: ShellCmd[]; opaque: boolean; lim: Notes }

/** The word `xargs` puts its input in the place of, by its own options (`-I N`, `-i`, `--replace=N`); '' when the input comes at the end. */
function xargsSlot(own: string[]): string {
  const named = optionValues(own, '-I', '-J', '--replace').at(-1)?.value;
  if (named) return named;
  const w = own.find((x) => x === '--replace' || x.startsWith('-i'));
  return w === undefined ? '' : w.startsWith('--') ? '{}' : w.slice(2) || '{}';
}

/** A wrapper's own options with the one-letter ones that take a value in words of their own: `-0I{}` is `-0 -I{}`. */
function apart(own: string[], valued: string[]): string[] {
  return own.flatMap((w) => {
    const at = [...w].findIndex((x, i) => i > 0 && (x === 'i' || valued.includes(`-${x}`)));
    return /^-[^-]/.test(w) && at > 1 ? [w.slice(0, at), `-${w.slice(at)}`] : [w];
  });
}

/** What `echo`, `printf` or a here-document given to `cat` prints, as far as the line says it. */
function prints(r: Raw): string[] {
  const words = r.words.map(plain);
  while (words.length && (KEYWORDS.has(words[0]) || /^\w+\+?=/.test(words[0]) || Object.hasOwn(PREFIX, words[0]))) words.shift();
  const prog = base(words[0] ?? '').toLowerCase();
  if (prog === 'cat' || prog === 'tee') return r.docs.map(plain);
  if (prog !== 'echo' && prog !== 'printf' && prog !== 'write-output') return [];
  const from = words.findIndex((w, i) => i > 0 && !/^-(?:[neE]+|-)$/.test(w));
  return from < 0 ? [] : [words.slice(from).join(' ')];
}

/**
 * A command as it stood in the line, turned into the command or commands that run. `slot`: it gets arguments the line
 * does not show, in the place of that word or, with '', after the last one.
 */
function resolve(raw: Raw, shell: Shell, depth: number, out: Found, slot: string | null = null): void {
  const ps = shell === 'powershell';
  const dirs: ShellPath[] = [];
  const cmd = (name: string, words: string[], opts: string[] = []): ShellCmd => {
    const live = words.flatMap((w, i) => (w.includes(LIVE) ? [i] : []));
    return {
      prog: name.toLowerCase(), name, args: words.map(plain), ...(live.length ? { live } : {}), ...(dirs.length ? { dirs } : {}),
      ...(opts.length ? { opts: opts.map(plain) } : {}), ...(slot !== null ? { fed: true as const } : {}), ...(slot ? { slot } : {}),
    };
  };
  /** A text that is itself a command line: read it and add what it runs. */
  const reread = (text: string, as: Shell) => {
    out.opaque = true;
    if (!text.trim()) return;
    if (depth >= MAX_DEPTH) { out.lim.unread = true; return; }
    for (const r of scanAll(text, as, depth + 1, out.lim).raws) resolve(r, as, depth + 1, out);
  };
  /** What a shell with no script of its own reads: its here-documents, and what is piped into it. */
  const fed = (as: Shell) => {
    for (const d of raw.docs) reread(plain(d), as);
    if (!raw.from) return;
    for (const d of raw.from.docs) reread(plain(d), as);
    for (const w of raw.from.words) if (/\s/.test(w)) reread(plain(w), as);
    reread(plain(raw.from.words.slice(1).join(' ')), as);
  };
  let words = ps ? raw.words.filter((w) => w !== '--%') : raw.words.slice();
  // `env` with no command after it (`env`, `env -0`, `env A=1`) prints the environment: it is the command then.
  let bareEnv: ShellCmd | null = null;
  for (let turn = 0; turn < 16; turn++) {
    // Leading words that are not the command: NAME=value, `$x = `, `if`, `then`, `!`, and PowerShell's `.` and `&`.
    for (;;) {
      const w = words[0];
      if (w === undefined) { if (bareEnv) out.cmds.push(bareEnv); return; }
      const assign = ps ? /^(?:\[[\w.[\]]+\])??\$([\w:{}.]+?)[-+*/%]?=(.*)$/s.exec(w) : null;
      const target = ps ? /^(?:\[[\w.[\]]+\])??\$([\w:{}.]+)$/.exec(w) : null;
      const env = /^\{?env:(\w+)\}?$/i.exec((assign ?? target)?.[1] ?? '')?.[1];
      if (/^[A-Za-z_]\w*\+?=/.test(w)) { out.lim.vars.push(plain(w)); words.shift(); }
      else if (KEYWORDS.has(w) || (ps && (w === '.' || w === '&'))) { words.shift(); if (w === 'time' && words[0] === '-p') words.shift(); }
      else if (target && /^[-+*/%]?=$/.test(words[1] ?? '')) { if (env) out.lim.vars.push(`${env}=${plain(words[2] ?? '')}`); words.splice(0, 2); }
      else if (assign) { if (env) out.lim.vars.push(`${env}=${plain(assign[2] || words[1] || '')}`); if (assign[2]) words[0] = assign[2]; else words.shift(); }
      else break;
    }
    const name = base(plain(words[0]));
    const prog = name.toLowerCase();
    const args = words.slice(1);
    if (Object.hasOwn(PREFIX, prog) || Object.hasOwn(OPAQUE_PREFIX, prog)) {
      if (Object.hasOwn(OPAQUE_PREFIX, prog)) out.opaque = true;
      if (prog === 'xargs') {
        const own = apart(args.slice(0, args.length - afterOptions(words, OPAQUE_PREFIX.xargs).length), OPAQUE_PREFIX.xargs);
        slot = plain(xargsSlot(own));
        out.lim.said.push(...raw.docs.map(plain), ...(raw.from ? prints(raw.from) : []));
        for (const f of optionValues(own, '-a', '--arg-file')) out.lim.reads.push(toPath(f.value));
      }
      bareEnv = prog === 'env' ? cmd(name, args) : null;
      words = afterOptions(words, Object.hasOwn(PREFIX, prog) ? PREFIX[prog] : OPAQUE_PREFIX[prog]);
      if (prog === 'env' || prog === 'sudo') {
        const own = apart(args.slice(0, args.length - words.length), Object.hasOwn(PREFIX, prog) ? PREFIX[prog] : OPAQUE_PREFIX[prog]);
        for (const d of optionValues(own, prog === 'env' ? '-C' : '-D', '--chdir')) dirs.push(toPath(d.value));
        const text = prog === 'env' ? optionValues(own, '-S', '--split-string').map((v) => v.value) : [];
        if (text.length) { reread(plain([...text, ...words].join(' ')), 'bash'); return; }
      }
      // `timeout 30 npm test`: the first word left is how long.
      if (prog === 'timeout') words.shift();
      continue;
    }
    if (prog === 'start-process' || prog === 'saps' || prog === 'start') { out.opaque = true; words = started(words, out.lim, dirs); continue; }
    if (prog === 'git') {
      let k = 0;
      for (; k < args.length && args[k].startsWith('-'); k += GIT_VALUE.has(args[k]) ? 2 : 1) if (GIT_RUNS.test(args[k])) out.opaque = true;
      const opts = args.slice(0, k);
      for (const d of optionValues(opts, '-C', '--git-dir', '--work-tree')) dirs.push(toPath(d.value));
      const c = cmd(name, args.slice(k), opts);
      out.cmds.push(c);
      for (const text of gitRuns(c.args)) reread(text, 'bash');
      return;
    }
    const c = cmd(name, args);
    out.cmds.push(c);
    if (SETTERS.has(prog)) out.lim.vars.push(...c.args.filter((a) => /^\w+=/.test(a)));
    for (const [from, to] of runsForEach(prog, c.args)) {
      out.opaque = true;
      if (depth >= MAX_DEPTH) out.lim.unread = true;
      else resolve({ words: args.slice(from, to), docs: [], from: null }, shell, depth + 1, out, prog === 'find' || args.slice(from, to).some((a) => a.includes('{}')) ? '{}' : '');
    }
    if (prog === 'eval') reread(c.args.join(' '), 'bash');
    else if (prog === 'iex' || prog === 'invoke-expression') {
      const text = c.args.filter((a) => !/^-c(o(m(m(a(n(d)?)?)?)?)?)?$/i.test(a)).join(' ');
      if (text) reread(text, 'powershell'); else fed('powershell');
    } else if (SHELLS.has(prog)) {
      // The script is the word after the first option cluster that has a c in it: -c, -lc, -ic.
      let script: string | null = null;
      let file = false;
      for (let k = 0; k < c.args.length && script === null && !file; k++) {
        const a = c.args[k];
        if (/^-[A-Za-z]*c[A-Za-z]*$/.test(a)) script = c.args[k + 1] ?? '';
        else if (a === '-o' || a === '-O' || a === '--rcfile' || a === '--init-file') k++;
        else if (!a.startsWith('-')) file = true;
      }
      if (script !== null) reread(script, 'bash'); else if (!file) fed('bash');
    } else if (POWERSHELLS.has(prog)) {
      const script = powershellScript(c.args);
      if (script !== null && script.trim() !== '-') reread(script, 'powershell'); else if (!c.args.some((a) => /^[-/]f(i(le?)?)?$/i.test(a))) fed('powershell');
    } else if (prog === 'cmd') {
      // /c or /k, and //c as Git Bash needs it written; the command may stand right against it.
      const k = c.args.findIndex((a) => /^\/\/?[ck]/i.test(a));
      if (k >= 0) reread(cmdText([c.args[k].replace(/^\/\/?[ck]/i, ''), ...c.args.slice(k + 1)].join(' ')), 'bash');
    } else if (prog === 'wsl') {
      let k = 0;
      while (k < c.args.length && c.args[k].startsWith('-')) k += ['-d', '--distribution', '-u', '--user', '--cd', '--shell-type'].includes(c.args[k]) ? 2 : 1;
      reread(c.args.slice(k).join(' '), 'bash');
    }
    return;
  }
  // More wrappers than were taken off: what they run was not reached.
  out.lim.unread = true;
}

/** The commands a line runs, read as `shell` reads it. */
export function readShell(command: string, shell: Shell): ShellLine {
  const text = plain(String(command ?? '')).trim();
  const lim: Notes = { nest: 0, unread: false, pwd: SETS_PWD.test(text), writes: [], reads: [], vars: [], said: [] };
  const found: Found = { cmds: [], opaque: false, lim };
  try {
    const { raws, ops } = scanAll(text, shell, 0, lim);
    for (const r of raws) resolve(r, shell, 0, found);
    const alone = ops === 0 && raws.length === 1 && !found.opaque && !lim.unread && found.cmds.length === 1;
    return { cmds: found.cmds, single: alone ? found.cmds[0] : null, unread: lim.unread, opaque: found.opaque, writes: lim.writes, reads: lim.reads, vars: lim.vars, said: lim.said };
  } catch {
    // A line this reader fails on is one it cannot vouch for.
    return { cmds: found.cmds, single: null, unread: true, opaque: true, writes: lim.writes, reads: lim.reads, vars: lim.vars, said: lim.said };
  }
}
