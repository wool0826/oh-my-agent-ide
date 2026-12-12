// A bot run from outside the window (T-0347): the app's own program with --bot-run <name>, from a terminal, a
// scheduler or another program. A second launch hands it to the app already running (main/index.ts second-instance);
// a first launch runs it once the state is loaded. Pure: main/index.ts acts on it, ui/bots.ts shows the line to copy.

export const BOT_RUN_ARG = '--bot-run';

/** The bot a launch's arguments name with `--bot-run <name>` or `--bot-run=<name>`; null for none. */
export function botRunArg(argv: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === BOT_RUN_ARG) {
      const n = argv[i + 1]?.trim();
      return n && !n.startsWith('-') ? n : null;
    }
    if (a.startsWith(`${BOT_RUN_ARG}=`)) return a.slice(BOT_RUN_ARG.length + 1).trim() || null;
  }
  return null;
}

/** One word of a command line, quoted only when it has to be: PowerShell's on Windows, a POSIX shell's elsewhere. */
export function shellWord(w: string, win: boolean): string {
  // PowerShell reads an unquoted `a,b` as an array and a leading `@` as splatting: such words are quoted there.
  if (w && (win ? /^[\w%+=:./\\-]+$/ : /^[\w@%+=:,./-]+$/).test(w)) return w;
  return win ? `'${w.replace(/'/g, "''")}'` : `'${w.replace(/'/g, "'\\''")}'`;
}

/**
 * The line that runs bot `name` from a terminal: `launch` is the program and the arguments before its own (the app
 * folder when it is not packaged). Windows' default shell is PowerShell, which needs `&` before a quoted program.
 */
export function botRunCommand(launch: readonly string[], name: string, platform: string): string {
  const win = platform === 'win32';
  // A new bot with no name yet shows where its name goes.
  const n = name.trim();
  const words = [...[...launch, BOT_RUN_ARG].map((w) => shellWord(w, win)), n ? shellWord(n, win) : '<name>'];
  return win ? `& ${words.join(' ')}` : words.join(' ');
}
