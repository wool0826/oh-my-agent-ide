// A passed check of the merge queue stands for a later run of the same content (T-0880): what "the same" means, how long
// a pass is kept and how many. Only a run of the queue itself that passed is ever kept. main/checkReuse.ts reads the
// facts and keeps the file; main/mergeTests.ts and main/visualCheck.ts ask it before they run.

import type { RunMode } from './mergeQueue';

/** Everything a check's result hangs on that the app can read. */
export interface CheckFacts {
  /** The repository's folder: its node_modules is the one the run is linked to. */
  repo: string;
  /** The tests and build (and which of them: a run that leaves some out never stands for a full one), or the screens. */
  kind: RunMode | 'screens';
  cmds: readonly string[];
  /** What would merge, as git names its content, and the base it is measured from, which says which e2e files run. */
  tree: string;
  base: string;
  /** The installed packages (modulesPrint), and the Node.js that runs the commands. */
  modules: string;
  node: string;
  /** The files the change is said to touch, where the check reads them (the screens it means to change). */
  files?: readonly string[];
}

/** One kept pass, a line of the file. */
export interface KeptPass { id: string; repo: string; at: string }

/** A pass is trusted this long: what the app cannot read (another compiler, the system's fonts) may have changed since. */
export const PASS_MS = 3 * 24 * 3600_000;
export const MAX_PASSES = 200;

/** Changed when the app runs the checks in another way: every pass kept before is then another run's. */
const VERSION = 1;

/** Two runs with the same id find the same. */
export const passId = (f: CheckFacts): string =>
  JSON.stringify([VERSION, f.kind, f.repo, f.tree, f.base, f.modules, f.node, f.cmds, [...(f.files ?? [])].sort()]);

const fresh = (p: KeptPass, now: number) => { const age = now - Date.parse(p.at); return age >= 0 && age < PASS_MS; };

/** When the same content passed, or null. */
export const passedAt = (kept: readonly KeptPass[], id: string, now: number): string | null => kept.find((p) => p.id === id && fresh(p, now))?.at ?? null;

/** The passes with one more, without the ones too old and beyond the newest MAX_PASSES. */
export const withPass = (kept: readonly KeptPass[], p: KeptPass, now: number): KeptPass[] =>
  [...kept.filter((x) => x.id !== p.id && fresh(x, now)), p].slice(-MAX_PASSES);

/** The line that says when the user asked for new checks, of a repository or ('') of all: no pass has such an id. */
const ASKED = 'asked';

/** The passes without a repository's (its folder), or none at all, with the time a new check was asked for. */
export const withoutPasses = (kept: readonly KeptPass[], repo: string | null, now: number): KeptPass[] => {
  const id = `${ASKED}:${repo ?? ''}`;
  return [...(repo === null ? [] : kept.filter((p) => p.repo !== repo && p.id !== id)), { id, repo: repo ?? '', at: new Date(now).toISOString() }];
};

/**
 * What names the last time new checks were asked for, for the repository or for all. A run that began under another one
 * is not kept, and the e2e files that passed under another one are run again.
 */
export const askedMark = (kept: readonly KeptPass[], repo: string): string =>
  ['', repo].map((r) => kept.find((p) => p.id === `${ASKED}:${r}`)?.at ?? '').join(' ');

/** One entry of a node_modules folder: a package's own folder, or a link to somewhere else. */
export interface ModuleEntry { name: string; link: boolean; mtime: number }

/**
 * What the installed packages are, as text: npm's own record of the install (node_modules/.package-lock.json) and when
 * each package's folder last changed, which a package swapped by hand moves. 'none' without the folder. Null when it
 * cannot be told: another package manager's folder, or a package that is a link, whose files are elsewhere (a
 * workspace's sources in the main checkout). Dot entries are tools' caches.
 */
export function modulesPrint(m: { lock: string | null; entries: readonly ModuleEntry[] } | null): string | null {
  if (!m) return 'none';
  const pkgs = m.entries.filter((e) => !e.name.startsWith('.'));
  if (m.lock === null) return pkgs.length ? null : 'none';
  if (pkgs.some((e) => e.link)) return null;
  return JSON.stringify([m.lock, pkgs.map((e) => [e.name, e.mtime]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1))]);
}
