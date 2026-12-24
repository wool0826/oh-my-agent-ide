// One question to GitHub's API about the app's own repository (T-0571): the update check's releases and main.
// Asked without an account first, so nothing about the user is sent for a public repository. When GitHub refuses that
// (404 for a private repository, 403 or 429 when rate-limited), it is asked again through gh, signed in as the user
// already is for their PRs. The answer is found (the JSON) or failed with why (shared/checkResult.ts), never null.

import { log } from './log';
import { run } from './util';
import { ghEnv } from './repos';
import { failed, found, refused, unreachable, type Check, type CheckFailed } from '../shared/checkResult';
import { ghStatus, signedInHelps } from '../shared/update';

const API = 'https://api.github.com/';

async function anonymous(url: string): Promise<Check<unknown>> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'oh-my-agent-ide' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return refused('GitHub', res.status);
    return found(await res.json());
  } catch (e) {
    log.warn('github api', url, (e as Error).message);
    return unreachable('GitHub');
  }
}

/** The same path through gh (github.com, the user's signed-in account). Null when gh is missing or not signed in. */
async function signedIn(url: string): Promise<Check<unknown> | null> {
  const r = await run('gh', ['api', url.slice(API.length), '-H', 'Accept: application/vnd.github+json'], { env: { ...ghEnv(), GH_HOST: 'github.com' }, timeoutMs: 30_000 });
  if (r.missing) return null;
  if (r.code === 0) {
    try { return found(JSON.parse(r.stdout)); } catch { return failed('GitHub gave an answer that could not be read'); }
  }
  const status = ghStatus(r.stderr);
  // No status: gh is not installed, not signed in, or had no connection. The anonymous answer stands.
  return status === null ? null : refused('GitHub', status);
}

/** `url`: an https://api.github.com/ address. `note404`: what a 404 means for it, said with the failure. */
export async function askGitHub(url: string, note404 = ''): Promise<Check<unknown>> {
  if (!url.startsWith(API)) return failed('not a GitHub API address');
  const first = await anonymous(url);
  if (first.kind !== 'failed' || !signedInHelps(first.status)) return first;
  const second = await signedIn(url);
  const last: Check<unknown> = second ?? first;
  if (last.kind !== 'failed') return last;
  return last.status === 404 && note404 ? refused('GitHub', 404, note404) : (last as CheckFailed);
}
