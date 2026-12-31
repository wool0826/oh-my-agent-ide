// The passes the merge queue may use again (T-0880, rules in shared/checkReuse.ts), in data/check-passes.jsonl so that
// they outlive a restart. Kept only by the queue's own runs here; what a Worker ran by itself never comes in.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runLine } from './cmdLine';
import { log } from './log';
import { paths } from './paths';
import { readFold, writeLines } from './stateFiles';
import { askedMark, modulesPrint, passId, passedAt, withPass, withoutPasses, type CheckFacts, type KeptPass, type ModuleEntry } from '../shared/checkReuse';
import type { Repo } from '../shared/types';

type Git = (args: string[], cwd?: string) => Promise<{ code: number | null; stdout: string }>;

const file = () => path.join(paths().data, 'check-passes.jsonl');
const read = (): KeptPass[] => { try { return readFold<KeptPass>(file()).items; } catch { return []; } };
function write(list: readonly KeptPass[]) {
  try { writeLines(file(), list.map((p) => JSON.stringify(p))); } catch (e) { log.warn('check passes not saved', (e as Error).message); }
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** Forget a repository's kept passes, or all: its next merge runs every check, and a run going on now is not kept. */
export const forgetPasses = (repo: Repo | null) => write(withoutPasses(read(), repo?.path ?? null, Date.now()));

function entries(dir: string, scope = ''): ModuleEntry[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (!scope && e.name.startsWith('@') && !e.isSymbolicLink()) return entries(at, `${e.name}/`);
    return [{ name: `${scope}${e.name}`, link: e.isSymbolicLink(), mtime: fs.lstatSync(at).mtimeMs }];
  });
}

/** The packages installed in the main checkout, which the queue's worktrees are linked to; null when it cannot be told. */
function modules(repo: Repo): string | null {
  const dir = path.join(repo.path, 'node_modules');
  if (!fs.existsSync(dir)) return modulesPrint(null);
  let lock: string | null = null;
  try { lock = fs.readFileSync(path.join(dir, '.package-lock.json'), 'utf8'); } catch { /* not npm's */ }
  const print = modulesPrint({ lock, entries: entries(dir) });
  return print && hash(print);
}

/** What is around the content: the packages and the Node.js the commands get in `dir`. Null when one is not known. */
async function around(repo: Repo, dir: string, signal: AbortSignal): Promise<Pick<CheckFacts, 'modules' | 'node'> | null> {
  const m = modules(repo);
  if (!m) return null;
  const r = await runLine('node -p process.version+process.arch', dir, 30_000, { signal });
  const node = r.code === 0 ? r.out.trim() : '';
  return /^v\d+\.\d+\.\d+\w*$/.test(node) ? { modules: m, node } : null;
}

/**
 * Run a check, or take its pass from a run of the same content (`reused`: when that was). `dir`: the checkout with what
 * would merge committed or staged, before the check touches it; `base`: the ref it is measured from. A pass is kept
 * when `clean` says so, the packages and Node.js are the same after the run, and no new check was asked for meanwhile.
 * What cannot be read is run, not kept. `run` gets a name for all of it, under which a part that passed may be carried on
 * by the next try; '' when it is not known.
 */
export async function passOnce<T extends { state: string }>(
  repo: Repo, dir: string, a: Pick<CheckFacts, 'kind' | 'cmds' | 'files'> & { base: string }, git: Git, signal: AbortSignal,
  run: (name: string) => Promise<T>, clean: (r: T) => boolean = (r) => r.state === 'pass',
): Promise<T | { state: 'pass'; reused: string }> {
  const before = await facts(repo, dir, a, git, signal).catch((e) => { log.warn('check facts not read', repo.name, (e as Error).message); return null; });
  if (signal.aborted) return run('');
  const id = before && passId(before);
  const kept = read(), asked = askedMark(kept, repo.path);
  const at = id && passedAt(kept, id, Date.now());
  if (at) return { state: 'pass', reused: at };
  const r = await run(id ? hash(`${id} ${asked}`) : '');
  if (!id || signal.aborted || !clean(r)) return r;
  const after = await around(repo, dir, signal).catch(() => null);
  const now = read();
  if (after && passId({ ...before, ...after }) === id && askedMark(now, repo.path) === asked) write(withPass(now, { id, repo: repo.path, at: new Date().toISOString() }, Date.now()));
  return r;
}

async function facts(repo: Repo, dir: string, a: Pick<CheckFacts, 'kind' | 'cmds' | 'files'> & { base: string }, git: Git, signal: AbortSignal): Promise<CheckFacts | null> {
  const one = async (...args: string[]) => { const r = await git(args, dir); return r.code === 0 ? r.stdout.trim() : ''; };
  // The index is what would merge, staged (a squash) or just checked out.
  const baseTree = async () => { const from = await one('merge-base', a.base, 'HEAD'); return from && one('rev-parse', '--verify', '-q', `${from}^{tree}`); };
  const [tree, base, env] = await Promise.all([one('write-tree'), baseTree(), around(repo, dir, signal)]);
  if (!tree || !base || !env) return null;
  return { repo: repo.path, kind: a.kind, cmds: a.cmds, files: a.files, tree, base, ...env };
}
