// Is there a newer release than the one running? (decision 120)
// The app only finds out and links to the release page; downloading and installing stay with the user.

import { failed, mapCheck, type Check, type CheckFailed, type FailCause } from './checkResult';

/** The GitHub repository whose releases hold the installers. */
export const RELEASE_REPO = 'wool0826/oh-my-agent-ide';
export const RELEASE_API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;

export interface UpdateInfo {
  /** The newer version, without the tag's "v". */
  version: string;
  /** The release page. */
  url: string;
}

/** "v0.4.1" or "0.4.1" as numbers; null when it is not three plain numbers (a pre-release tag, a typo). */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * The update to offer from GitHub's "latest release" answer, or null: nothing newer, a draft or pre-release,
 * or an answer that is not a release (no releases yet, a rate limit).
 */
export function updateFrom(release: unknown, current: string): UpdateInfo | null {
  const r = (release ?? {}) as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown };
  if (typeof r.tag_name !== 'string' || typeof r.html_url !== 'string' || r.draft || r.prerelease) return null;
  if (!/^https:\/\/github\.com\//.test(r.html_url) || !isNewer(r.tag_name, current)) return null;
  return { version: r.tag_name.trim().replace(/^v/, ''), url: r.html_url };
}

/**
 * The release check's answer (T-0571): a newer release, none, or failed with why. GitHub's answer that failed (404
 * for a private repository asked without an account, 403 when rate-limited, no connection) stays failed; so does an
 * answer that is no release at all.
 */
export function releaseCheck(answer: Check<unknown>, current: string): Check<UpdateInfo> {
  if (answer.kind === 'found' && typeof (answer.value as { tag_name?: unknown } | null)?.tag_name !== 'string') return failed('GitHub gave an answer that is not a release');
  return mapCheck(answer, (release) => updateFrom(release, current));
}

/** A GitHub API path asked without an account that is worth asking again signed in (gh): not found (a private repository), not allowed, rate-limited. */
export const signedInHelps = (status: number | undefined) => status === 401 || status === 403 || status === 404 || status === 429;

/** The HTTP status in gh's error line ("gh: Not Found (HTTP 404)"), or null. */
export function ghStatus(stderr: string): number | null {
  const m = /\(HTTP (\d{3})\)/.exec(stderr);
  return m ? Number(m[1]) : null;
}

/** Why the last check failed, as the window shows it: the kind for its short label and the reason for its tooltip. */
export interface UpdateProblem { reason: string; cause: FailCause; status?: number }

export const problemOf = (f: CheckFailed): UpdateProblem => ({ reason: f.reason, cause: f.cause, ...(f.status === undefined ? {} : { status: f.status }) });

/**
 * The check failed and nothing else is on the row (T-0571): shown as failed, never as up to date. A version already
 * found, a build or a download stays on the row; the failure shows again once that is gone.
 */
export const checkFailed = (u: Pick<UpdateView, 'state' | 'problem'>): boolean => u.state === 'idle' && !!u.problem;

// In-app updates (decision 212): Windows downloads a release with electron-updater and installs it when the app quits,
// or at once when the user asks and nothing is working. macOS keeps the link until the app is signed.

/**
 * Where the in-app update is. `link`: this build only links to the release page (macOS, an unpackaged build).
 * From main (T-0491): `behind` main is newer than this build, `building` it is being built here, `buildFailed` that build
 * stopped (the installed version stays); a finished build then goes through `downloading` and `ready` like a release.
 */
export type UpdateState = 'idle' | 'checking' | 'downloading' | 'ready' | 'failed' | 'link' | 'behind' | 'building' | 'buildFailed';

/** What keeps a restart from happening now. */
export interface ApplyBlockers {
  /** Workers whose turn is not over (starting, running, or waiting for an answer). */
  workers: number;
  /** Tasks queued to start, including those waiting for a usage limit; not held or scheduled ones (T-0542). */
  queued: number;
  /** The Dispatcher is in the middle of a turn, or about to start one for Worker news (its short settle wait). */
  dispatcher: boolean;
  /** Commands the user's "!" lines and the after-merge scripts have going: the restart would cut them off (T-0606). */
  commands: number;
}

export const NO_BLOCKERS: ApplyBlockers = { workers: 0, queued: 0, dispatcher: false, commands: 0 };

/** The update as the window shows it. */
export interface UpdateView {
  state: UpdateState;
  /** The newer version, when one is known. */
  version: string | null;
  /** Its release page. */
  url: string | null;
  /** Download progress, 0–100. */
  percent: number;
  /** Set while an update is ready: what a restart would wait for. */
  blockers: ApplyBlockers | null;
  /** Where updates come from; null where this build cannot build main (only releases). */
  source?: UpdateSource | null;
  /** Commits main is past this build (`behind`); null when not known. */
  commits?: number | null;
  /** The build's step, 1-based of BUILD_STEPS (`building`), or the one that failed (`buildFailed`). */
  step?: number;
  /** The update installs by itself as soon as nothing is working (the user asked for it with Update). */
  armed?: boolean;
  /** Why the last check failed; null once a check answers (T-0571). */
  problem?: UpdateProblem | null;
}

/** The release page of a version. */
export const releaseUrl = (version: string) => `https://github.com/${RELEASE_REPO}/releases/tag/v${version}`;

const BUSY_WORKER = new Set(['starting', 'running', 'waiting']);

/**
 * `dispatcherDue`: the Dispatcher waits the few seconds before its turn for Worker news (T-0538), so a restart then
 * would come before it handles the last result. News held by a usage limit does not count: it stays for later.
 */
export function applyBlockers(s: { workers: { status: string }[]; tasks: { status: string; held?: boolean }[]; dispatcherBusy: boolean; dispatcherDue?: boolean; commands?: number }): ApplyBlockers {
  return {
    workers: s.workers.filter((w) => BUSY_WORKER.has(w.status)).length,
    // A held or scheduled task may wait for days, and its time is kept across a restart.
    queued: s.tasks.filter((t) => t.status === 'queued' && !t.held).length,
    dispatcher: s.dispatcherBusy || s.dispatcherDue === true,
    commands: s.commands ?? 0,
  };
}

/** May the app restart into the downloaded update now? Only when one is ready and nothing is working or about to start. */
export function mayApply(state: UpdateState, b: ApplyBlockers): boolean {
  return state === 'ready' && b.workers === 0 && b.queued === 0 && !b.dispatcher && b.commands === 0;
}

/**
 * A local update feed for testing a packaged build (OMA_UPDATE_FEED), as a URL ending in "/".
 * Only this computer (127.0.0.1, ::1, localhost) is accepted: anything else is ignored.
 */
export function feedOverride(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null;
    return u.href.endsWith('/') ? u.href : `${u.href}/`;
  } catch {
    return null;
  }
}

// Updates from main (T-0491): an installed Windows build can build the latest main in a clone of its own and install it
// through the same path as a release (decision 212). Rules for the version, the check and the files it serves are here.

/** Where updates come from: published releases, or the latest main built on this computer. */
export type UpdateSource = 'release' | 'main';

export const cleanSource = (v: unknown): UpdateSource => (v === 'main' ? 'main' : 'release');

/**
 * The source in use (T-0519): the one the user picked in Settings, else main where the app's own repository is
 * registered (its developer, who merges there), else releases. A settings.json from before T-0519 holds the old
 * default 'release' with no pick, so it follows this rule too.
 */
export function sourceOf(s: { updateSource?: unknown; updateSourcePicked?: unknown }, ownRepo: boolean): UpdateSource {
  if (s.updateSourcePicked === true) return cleanSource(s.updateSource);
  return ownRepo ? 'main' : 'release';
}

/**
 * The source a settings save picks, or null: the window sends the source it shows with every save, so only one that
 * differs from the source in use is the user's choice.
 */
export function sourcePick(sent: unknown, inUse: UpdateSource): UpdateSource | null {
  if (sent === undefined) return null;
  const v = cleanSource(sent);
  return v === inUse ? null : v;
}

/** The repository a main build is cloned from. */
export const REPO_GIT = `https://github.com/${RELEASE_REPO}.git`;
/** Main's newest commit, for a build whose commit is not known. */
export const MAIN_API = `https://api.github.com/repos/${RELEASE_REPO}/commits/main`;

/** Asked by the installer (build/installer.nsh), through a second launch: quit as the user would, then the files are replaced. */
export const QUIT_ARG = '--quit-for-update';
export const quitRequested = (argv: readonly string[]) => argv.includes(QUIT_ARG);

/**
 * A main build's version: package.json's major and minor, with main's commit count as the patch (1.0.0 at commit 477 →
 * 1.0.477). The count only grows along main, so each build is newer than the last, than the release it follows, and
 * older than the next minor release. Null for a version that is not three plain numbers or a count below 1.
 */
export function mainVersion(pkg: string, count: number): string | null {
  const v = parseVersion(pkg);
  if (!v || !Number.isInteger(count) || count < 1) return null;
  return `${v[0]}.${v[1]}.${Math.max(count, v[2])}`;
}

const SHA = /^[0-9a-f]{40}$/;

/** The installed build's commit, as a main build writes it into package.json (`omaCommit`); null for any other build. */
export function installedCommit(pkg: unknown): string | null {
  const c = (pkg as { omaCommit?: unknown } | null)?.omaCommit;
  return typeof c === 'string' && SHA.test(c) ? c : null;
}
