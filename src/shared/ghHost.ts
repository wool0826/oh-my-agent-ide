// Which GitHub host gh talks to (T-0723). With GH_HOST set, gh looks only at a folder's remotes on that host, so a
// repository needs its own remote's host there, not the one in Settings. main/repos.ts ghEnv reads the settings.

import { remoteHost } from './prOwner';
import type { Repo } from './types';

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
