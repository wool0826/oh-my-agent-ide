// Building main on this computer for an update (T-0491): the steps, when packages are installed again, the electron-builder
// arguments that stamp the version, and which built files the local update feed may hand out.

import { isNewer, parseVersion } from './update';

/** The build's steps, in order (UpdateView.step is 1-based in this list). */
export const BUILD_STEPS = ['fetch', 'install', 'package', 'check'] as const;
export type BuildStep = typeof BUILD_STEPS[number];

/** The longest a whole build may take before it is stopped. */
export const BUILD_MAX_MS = 40 * 60_000;

/** Run `npm ci` again: no packages yet, or what package-lock.json installs changed since the last install. */
export const needsInstall = (lockHash: string, installedHash: string | null, hasModules: boolean) => !hasModules || lockHash !== installedHash;

/** electron-builder arguments for a main build: its version and commit go into the packaged package.json. */
export const builderArgs = (version: string, sha: string) => [`-c.extraMetadata.version=${version}`, `-c.extraMetadata.omaCommit=${sha}`];

/** What electron-builder wrote in latest.yml: the version and the files it names. */
export interface Feed { version: string; files: string[] }

/** Reads latest.yml (version, path, files' url). Null when it has no version or no installer. */
export function feedFrom(yml: string): Feed | null {
  const version = /^version:\s*['"]?([^'"\s]+)/m.exec(yml)?.[1] ?? '';
  const files = new Set<string>();
  for (const m of yml.matchAll(/^\s*(?:-\s*url|path):\s*['"]?([^'"\r\n]+?)['"]?\s*$/gm)) files.add(m[1].trim());
  if (!parseVersion(version) || !files.size) return null;
  return { version, files: [...files] };
}

/** A build is usable when latest.yml names the version it was asked for and that version is newer than the running one. */
export function buildProblem(feed: Feed | null, want: string, running: string): string | null {
  if (!feed) return 'no latest.yml';
  if (feed.version !== want) return `latest.yml says ${feed.version}, not ${want}`;
  if (!isNewer(want, running)) return `${want} is not newer than ${running}`;
  return null;
}

/**
 * May the local feed hand out this file? Only latest.yml and the files it names (with their .blockmap), by a plain
 * file name: nothing else from the build folder, and no path out of it.
 */
export function served(name: string, feed: Feed): boolean {
  if (!name || name !== name.replace(/[\\/]/g, '') || name.startsWith('.')) return false;
  return name === 'latest.yml' || feed.files.some((f) => name === f || name === `${f}.blockmap`);
}

/** Installers kept for a rollback by hand: the newest `keep` by version; the rest are to be removed. */
export function extraInstallers(names: readonly string[], keep = 2): string[] {
  const ver = (n: string) => /-(\d+\.\d+\.\d+)\.exe$/.exec(n)?.[1] ?? '0.0.0';
  const sorted = names.filter((n) => n.endsWith('.exe')).sort((a, b) => (isNewer(ver(a), ver(b)) ? -1 : isNewer(ver(b), ver(a)) ? 1 : 0));
  return sorted.slice(keep);
}
