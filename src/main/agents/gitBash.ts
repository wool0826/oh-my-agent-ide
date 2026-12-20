// Whether Claude Code has Git Bash for its Bash tool on Windows (T-0531): only then may a Worker go without PowerShell.
import fs from 'node:fs';
import path from 'node:path';

let found: boolean | null = null;

/**
 * Where Claude Code looks: CLAUDE_CODE_GIT_BASH_PATH, else bin\bash.exe of the Git for Windows that has git.exe on
 * PATH (cmd\git.exe or bin\git.exe), else the default install. Read once per run; always true off Windows.
 */
export function gitBashFound(env: NodeJS.ProcessEnv = process.env): boolean {
  if (process.platform !== 'win32') return true;
  if (found !== null) return found;
  const candidates = [env.CLAUDE_CODE_GIT_BASH_PATH ?? ''];
  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!dir || !fs.existsSync(path.join(dir, 'git.exe'))) continue;
    candidates.push(path.join(dir, '..', 'bin', 'bash.exe'), path.join(dir, '..', '..', 'bin', 'bash.exe'));
  }
  candidates.push(path.join(env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'));
  found = candidates.some((c) => !!c && fs.existsSync(c));
  return found;
}
