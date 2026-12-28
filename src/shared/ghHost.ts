// Which GitHub host gh talks to (T-0723). With GH_HOST set, gh looks only at a folder's remotes on that host, so a
// repository needs its own remote's host there, not the one in Settings. main/repos.ts ghEnv reads the settings.

// Which remotes are on a GitHub at all is told here too (T-0726): a company's host need not have "github" in its name.

import { hostOf, remoteHost, remoteParts, writtenHost } from './prOwner';
import type { Repo } from './types';

/**
 * Whether a repository's remote is on a GitHub: github.com, the host in Settings, one gh is signed in to, or one with
 * "github" in its name. Null when only gh can tell: an ssh alias, whose host is in ~/.ssh/config.
 */
export function onGitHub(repo: Pick<Repo, 'url' | 'local'>, settingsHost: string, signedIn: readonly string[] = []): boolean | null {
  const named = repo.local ? null : writtenHost(repo.url);
  if (!named) return false;
  if (/github/.test(named)) return true;
  // Not `owner/name`: a GitLab subgroup.
  if (!remoteParts(repo.url)) return false;
  const host = remoteHost(repo.url);
  return host ? [settingsHost.trim(), ...signedIn].some((h) => !!h && hostOf(h) === host) : null;
}

/**
 * Where a session's gh goes when a command names no host (T-0728): `named` for a repository written out (`-R o/r`,
 * `gh api repos/o/r/…`), `folder` for a PR by its number or branch, which gh looks up in the folder's remotes. Null: it
 * cannot be told, so nothing may be taken for the task's own by it.
 */
export interface GhHosts { named: string | null; folder: string | null }

/** Both are the session's GH_HOST. Without one (an ssh alias) gh finds the folder's host itself and `named` is its own default. */
export function sessionHosts(ghHost: string | null | undefined): GhHosts {
  const host = ghHost?.trim() ? hostOf(ghHost.trim()) : null;
  return { named: host, folder: host };
}

/** The hosts `gh auth status` lists: each on a line of its own, what it says of the accounts indented below. */
export function signedInHosts(out: string): string[] {
  return out.split(/\r?\n/).filter((l) => /^[a-z0-9][a-z0-9.-]*(?::\d+)?$/i.test(l)).map(hostOf);
}

/** gh found no GitHub behind any of a folder's remotes, as opposed to failing to ask it. */
export const noGitHubRemote = (stderr: string) => /point to a known GitHub host/i.test(stderr);

/**
 * `parent` with GH_HOST for work in `repo`: the host of its remote. When the remote does not say it (an ssh alias, a URL
 * this cannot read), GH_HOST is left out, one the app was started with too: gh then finds the host from the remote,
 * reading ~/.ssh/config itself. With no repository, or a local-only one, it is the host in Settings when one is set.
 */
export function ghHostEnv(parent: NodeJS.ProcessEnv, repo: Pick<Repo, 'url' | 'local'> | null | undefined, settingsHost: string): NodeJS.ProcessEnv {
  const env = { ...parent };
  const host = repo && !repo.local ? remoteHost(repo.url) : settingsHost.trim() || env.GH_HOST;
  if (host) env.GH_HOST = host;
  else delete env.GH_HOST;
  return env;
}
