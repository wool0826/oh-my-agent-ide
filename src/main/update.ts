// New versions (decisions 120 and 212).
// Windows, installed: electron-updater finds a release, downloads its installer in the background and checks it against
// the sha512 in the release's latest.yml. It installs when the app quits, or at once when the user asks and nothing is
// working. Elsewhere (macOS until the app is signed, a build run from source) the app finds the release and links to it.
// With the source set to main (T-0491), an installed Windows build compares its commit with main instead, builds main on
// Update (main/selfBuild.ts) and installs that build the same way, from a feed on this computer.

import { app } from 'electron';
import { createRequire } from 'node:module';
import type { AppUpdater } from 'electron-updater';
import { loadSettings } from './settings';
import { log } from './log';
import { fakeMode } from './fake';
import { buildMain, serveBuild, stopBuild } from './selfBuild';
import { store } from './store';
import { isAppRepo, updateCheckOf } from '../shared/buildStatus';
import { askGitHub } from './githubApi';
import { failed, retryMinutes, type Check, type CheckFailed } from '../shared/checkResult';
import { readMain, thisBuild } from './buildStatus';
import {
  RELEASE_API, RELEASE_REPO, sourceOf, feedOverride, mayApply, problemOf, releaseCheck, releaseUrl,
  type ApplyBlockers, type UpdateInfo, type UpdateProblem, type UpdateSource, type UpdateState, type UpdateView,
} from '../shared/update';
import { BUILD_STEPS } from '../shared/selfBuild';
import type { SelfUpdate } from '../shared/updateApp';

interface Hooks {
  /** Something the window shows changed. */
  changed: () => void;
  /** A newer version was found (`ready`: downloaded and checked) — said once per version and kind. */
  found: (version: string, ready: boolean) => void;
  /** What an install now would wait for (an armed update installs once there is nothing). */
  blockers?: () => ApplyBlockers;
}

let hooks: Hooks = { changed: () => {}, found: () => {} };
let timer: NodeJS.Timeout | null = null;
let state: UpdateState = 'idle';
let version: string | null = null;
let url: string | null = null;
let percent = 0;
let told = '';
let updater: AppUpdater | null = null;
/** No install on this quit (the session is ending, or a restart happened while work was going on). */
let held = false;
/** Main's commits past this build (`behind`). */
let commits: number | null = null;
/** Why the last check failed (null: it answered, or none ran yet). The window shows it (T-0571). */
let problem: UpdateProblem | null = null;
/** Checks that failed in a row, and the sooner look they set (shared/checkResult.ts retryMinutes). */
let failures = 0;
let retry: NodeJS.Timeout | null = null;
/** Fake mode's checks so far (OMA_FAKE_CHECK_FAILS). */
let fakeChecks = 0;
/** The main build's step (`building`, `buildFailed`). */
let step = 0;
/** Update was pressed: the ready update installs as soon as nothing is working. */
let armed = false;
/** The updater reads a main build from this computer, not the GitHub releases. */
let localFeed = false;
/** Fake mode's version installed by an update (for the e2e flows). */
let appliedFake: string | null = null;

/** A test of the main rows (OMA_FAKE_MAIN=<commits>[:fail], fake mode only): main is that far ahead; a build finishes or fails at once. */
const fakeMain = () => {
  const m = fakeMode() ? /^(\d+)(:fail)?$/.exec(process.env.OMA_FAKE_MAIN ?? '') : null;
  return m ? { commits: Number(m[1]), fail: !!m[2] } : null;
};

/** A test of a failed check (OMA_FAKE_CHECK_FAILS=<n>, fake mode only): the first n checks fail, the next find nothing newer. */
const fakeFails = () => {
  const m = fakeMode() ? /^(\d+)$/.exec(process.env.OMA_FAKE_CHECK_FAILS ?? '') : null;
  return m ? Number(m[1]) : null;
};

/** This build can build main and install it: an installed Windows build (or fake mode's test of it). */
const canBuild = () => !!fakeMain() || (!fakeMode() && app.isPackaged && process.platform === 'win32');
/** The app's own repository is registered here (with a remote): its developer's app, which follows main by default. */
const ownRepo = () => store.data.repos.some((r) => !r.local && isAppRepo(r.url));
const source = () => sourceOf(loadSettings(), ownRepo());
/** Where updates come from now: the user's pick, or the default (shared/update.ts sourceOf, T-0519). */
export const sourceInUse = source;
const fromMain = () => canBuild() && source() === 'main';

/** Downloads and installs in the app: an installed Windows build, or any packaged build pointed at a local test feed. */
const inApp = () => !fakeMode() && app.isPackaged && (process.platform === 'win32' || !!feedOverride(process.env.OMA_UPDATE_FEED));

function set(next: { state?: UpdateState; version?: string | null; url?: string | null; percent?: number; commits?: number | null; step?: number }) {
  if (next.state !== undefined) state = next.state;
  if (next.version !== undefined) version = next.version;
  if (next.url !== undefined) url = next.url;
  if (next.percent !== undefined) percent = next.percent;
  if (next.commits !== undefined) commits = next.commits;
  if (next.step !== undefined) step = next.step;
  if (state !== 'ready' && state !== 'downloading' && state !== 'building') armed = false;
  const key = `${version}:${state}`;
  if (version && (state === 'ready' || state === 'link') && told !== key) {
    told = key;
    hooks.found(version, state === 'ready');
  }
  hooks.changed();
  if (state === 'ready') installIfArmed();
}

/** The update for the window, with what a restart would wait for while one is ready. Null with the setting off. */
export function updateView(blockers: ApplyBlockers): UpdateView | null {
  if (!loadSettings().updateCheck) return null;
  return {
    state, version, url, percent, blockers: state === 'ready' ? blockers : null,
    source: canBuild() ? source() : null, commits, step, armed, problem,
  };
}

/** The version, if one is ready and checked. */
export const readyVersion = () => (state === 'ready' ? version : null);

function getUpdater(): AppUpdater {
  if (updater) return updater;
  // Loaded only here, so fake mode, macOS and the tests never load it. A CommonJS package: required, not imported.
  const { autoUpdater } = createRequire(import.meta.url)('electron-updater') as typeof import('electron-updater');
  const u = autoUpdater;
  u.logger = { info: (m: unknown) => log.info('updater', m), warn: (m: unknown) => log.warn('updater', m), error: (m: unknown) => log.warn('updater', m), debug: () => {} };
  u.autoDownload = true;
  u.autoInstallOnAppQuit = !held;
  u.allowPrerelease = false;
  u.allowDowngrade = false;
  // Releases carry the full installer; never fetch a web installer's payload from a URL in the feed.
  u.disableWebInstaller = true;
  const feed = feedOverride(process.env.OMA_UPDATE_FEED);
  if (feed) {
    log.info('updater feed', feed);
    u.setFeedURL({ provider: 'generic', url: feed });
  }
  // A main build is checked while the row already says downloading (and Update is armed): it stays so.
  u.on('checking-for-update', () => { if (state !== 'ready' && state !== 'downloading') set({ state: 'checking' }); });
  // A main build has no release page.
  const page = (v: string) => (localFeed ? null : releaseUrl(v));
  u.on('update-available', (i) => set({ state: 'downloading', version: i.version, url: page(i.version), percent: 0 }));
  u.on('update-not-available', () => set({ state: 'idle', version: null, url: null, percent: 0 }));
  u.on('download-progress', (p) => { if (Math.floor(p.percent) !== percent) set({ percent: Math.floor(p.percent) }); });
  // Fired only after the file's sha512 (and, for a signed build, its publisher) matched.
  u.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, url: page(i.version), percent: 100 }));
  u.on('error', (e) => {
    log.warn('updater', (e as Error)?.message ?? String(e));
    // A download that broke off or did not match its sha512: nothing is installed. The next check starts it again.
    if (state === 'downloading') set({ state: 'failed', percent: 0 });
  });
  updater = u;
  return u;
}

/**
 * The repository's latest release: newer, none, or the check failed (T-0571). Asked without an account, then through
 * gh where GitHub refuses that (main/githubApi.ts): a private repository answers 404 to anyone not signed in.
 */
const checkLink = async (): Promise<Check<UpdateInfo>> =>
  releaseCheck(await askGitHub(RELEASE_API, 'the repository is private, or it has no release'), app.getVersion());

/** A check failed: its reason goes to the window, and the next look comes sooner than the timer's. */
function checkFailed(f: CheckFailed) {
  problem = problemOf(f);
  log.warn('update check', f.reason);
  failures++;
  const mins = fakeMode() ? null : retryMinutes(failures);
  if (retry) clearTimeout(retry);
  retry = mins === null ? null : setTimeout(() => { retry = null; void checkUpdate(); }, mins * 60_000);
  retry?.unref();
}

/** A check answered: nothing of an earlier failure stays. */
function checkAnswered() {
  problem = null;
  failures = 0;
  if (retry) clearTimeout(retry);
  retry = null;
}

/** The row's state now: read after an await, where the compiler still assumes the value from before it. */
const stateNow = (): UpdateState => state;

/** The check ended with nothing for the row: "checking" goes, and what changed (a failure, or one cleared) is drawn. */
const settle = () => set(state === 'checking' ? { state: 'idle' } : {});

/**
 * How far main is past this build, from the reading app_build_status shows (main/buildStatus.ts readMain, T-0566).
 * A check that failed keeps what was known and its reason (`problem`): it is never taken for "nothing newer".
 */
async function checkMain() {
  const fake = fakeMain();
  if (fake) { set({ state: 'behind', version: 'abc1234', commits: fake.commits }); return; }
  const commit = thisBuild().commit;
  const c = updateCheckOf(await readMain(commit), !!commit);
  // While main was read (the fetch takes a moment) a build started, or the source moved to releases: that row stays.
  if (!fromMain() || state === 'building' || state === 'downloading' || state === 'ready' || state === 'buildFailed') return;
  if (c.kind === 'failed') {
    checkFailed(c);
    settle();
    return;
  }
  checkAnswered();
  if (c.kind === 'none') set({ state: 'idle', version: null, url: null, commits: null });
  else set({ state: 'behind', version: c.value.sha.slice(0, 7) || null, url: null, commits: c.value.commits });
}

/** The check under way, and the source it asks: the timer, a retry and Check again share it and never overlap. */
let running: { source: UpdateSource; done: Promise<void> } | null = null;

/** Looks for a newer version now. Does nothing in fake mode or with the setting off. */
export function checkUpdate(): Promise<void> {
  // A check of the other source (it changed meanwhile) is not this one: its answer is dropped where it lands.
  const src = source();
  if (running?.source === src) return running.done;
  const mine = { source: src, done: runCheck().finally(() => { if (running === mine) running = null; }) };
  running = mine;
  return mine.done;
}

async function runCheck() {
  if ((fakeMode() && !fakeMain() && fakeFails() === null) || !loadSettings().updateCheck) return;
  if (state === 'ready' || state === 'downloading' || state === 'building') return;
  // Fake mode never asks GitHub: its releases have nothing newer, or the check fails as the test says.
  if (fakeMode() && !fromMain()) {
    if (fakeChecks++ < (fakeFails() ?? 0)) checkFailed(failed('GitHub said 404 (the repository is private, or it has no release)', 'http', 404));
    else checkAnswered();
    settle();
    return;
  }
  if (fromMain()) {
    // A failed build stays on the row until Update is pressed again.
    if (state !== 'buildFailed') await checkMain();
    return;
  }
  // A release found earlier that could not be downloaded here (or only links): the updater's "checking" takes its
  // place on the row, and a check that fails now puts it back.
  const known = state === 'failed' || state === 'link' ? { state, version, url } : null;
  if (inApp()) {
    try {
      releaseFeed();
      const r = await getUpdater().checkForUpdates();
      // A failed download is reported through the 'error' event; its promise must not reject unhandled.
      r?.downloadPromise?.catch(() => {});
      // The source moved to main while the feed was read: main's own check and its failure stay.
      if (fromMain()) return;
      checkAnswered();
      settle();
      return;
    } catch (e) {
      // A release without latest.yml (those before 0.7.0), or the feed is down: link to the release instead.
      log.warn('update download', (e as Error).message);
    }
  }
  const next = await checkLink();
  // While GitHub was asked a build started, or the source moved to main: that row stays.
  if (fromMain() || ['building', 'downloading', 'ready'].includes(stateNow())) return;
  if (next.kind === 'failed') {
    checkFailed(next);
    // What was known stays on the row (decision T-0571, item 2); the failure shows once it is gone.
    if (known && stateNow() === 'checking') set(known); else settle();
    return;
  }
  checkAnswered();
  // Known but not downloadable here: the link stays, as "failed" where downloading was expected.
  if (next.kind === 'found') set({ state: inApp() ? 'failed' : 'link', version: next.value.version, url: next.value.url });
  else set({ state: 'idle', version: null, url: null });
}

/**
 * Check again (the window's button beside a failed check): the row says checking, then what the check answers.
 * False when a version, a build or a download is on the row, which a check would not change.
 */
export async function recheckUpdate(): Promise<boolean> {
  if (state !== 'idle' || !loadSettings().updateCheck) return false;
  // The user's press starts the sooner looks afresh: presses while offline do not use them up.
  failures = 0;
  set({ state: 'checking' });
  await checkUpdate();
  // A check that did nothing (fake mode) or left through an early return: never stuck on "checking".
  if (stateNow() === 'checking') set({ state: 'idle' });
  return true;
}

export function startUpdateCheck(h: Hooks) {
  hooks = h;
  // A test of the window's update rows (OMA_FAKE_UPDATE=<version>, fake mode only): that version is ready. No network.
  const fake = fakeMode() ? process.env.OMA_FAKE_UPDATE : undefined;
  if (fake) { set({ state: 'ready', version: fake, url: releaseUrl(fake), percent: 100 }); return; }
  if (fakeMain() || fakeFails() !== null) void checkUpdate();
  if (timer || fakeMode()) return;
  setTimeout(() => void checkUpdate(), 20_000).unref();
  timer = setInterval(() => void checkUpdate(), 6 * 3600_000);
  timer.unref();
}

/** Back to the GitHub releases after a main build was read from this computer (or the test feed, when one is set). */
function releaseFeed() {
  if (!localFeed || !updater) return;
  localFeed = false;
  const feed = feedOverride(process.env.OMA_UPDATE_FEED);
  updater.setFeedURL(feed ? { provider: 'generic', url: feed } : { provider: 'github', owner: RELEASE_REPO.split('/')[0], repo: RELEASE_REPO.split('/')[1] });
}

/**
 * Update from main (the window's Update button): builds main here, then the updater downloads it from this computer
 * (sha512 checked) and it installs as soon as nothing is working. False when there is nothing to build or a build runs.
 */
export function buildUpdate(): boolean {
  if (!fromMain() || !['behind', 'buildFailed', 'failed'].includes(state)) return false;
  set({ state: 'building', step: 1, percent: 0 });
  armed = true;
  void runBuild().catch((e) => { log.warn('main build', (e as Error).message); set({ state: 'buildFailed' }); });
  return true;
}

async function runBuild() {
  const fake = fakeMain();
  if (fake) {
    for (let i = 2; i <= BUILD_STEPS.length; i++) {
      await new Promise((r) => setTimeout(r, 300));
      if (fake.fail && i === 3) { set({ state: 'buildFailed', step: 3 }); return; }
      set({ step: i });
    }
    set({ state: 'ready', version: '1.0.999', url: null, percent: 100, commits: null });
    return;
  }
  const r = await buildMain(app.getVersion(), (n) => set({ step: n }));
  if (!r.ok) { set({ state: 'buildFailed', step: r.step }); return; }
  const feed = await serveBuild(r.dir, r.feed);
  try {
    const u = getUpdater();
    localFeed = true;
    u.setFeedURL({ provider: 'generic', url: feed.url });
    set({ state: 'downloading', version: r.version, url: null, percent: 0, commits: null });
    const res = await u.checkForUpdates();
    await res?.downloadPromise;
  } catch (e) {
    log.warn('main build download', (e as Error).message);
    if (state !== 'ready') set({ state: 'failed', percent: 0 });
  } finally {
    feed.close();
  }
}

/** An update Update was pressed for installs once it is ready and nothing is working (called as the work changes). */
export function installIfArmed() {
  // Without the app's view of the work (a test), nothing installs by itself.
  const b = hooks.blockers?.();
  if (armed && b && mayApply(state, b)) applyUpdate(b);
}

/** The checks fake mode ran (for the e2e flows). */
export const fakeChecked = () => fakeChecks;

/** The version fake mode installed (for the e2e flows). */
export const fakeApplied = () => appliedFake;

/** The update source changed: what the row shows is looked for again (a build, download or ready update stays). */
export function followSource() {
  if (state === 'building' || state === 'downloading' || state === 'ready') return;
  checkAnswered();
  set({ state: 'idle', version: null, url: null, commits: null, step: 0 });
  void checkUpdate();
}

/** The update as update_app reads it (T-0519, shared/updateApp.ts). */
export const selfUpdate = (): SelfUpdate => ({ canBuild: canBuild(), checks: loadSettings().updateCheck, source: source(), state, commits, version, problem: problem?.reason ?? null });

/** update_app asks: main is looked at now, unless a build, a download or a failed one is on the row. */
export async function refreshSelfUpdate() {
  if (fromMain() && (state === 'idle' || state === 'checking' || state === 'behind')) await checkUpdate();
}

/**
 * The user approved update_app's card: main is built (or the build already ready is taken) and installs, restarting
 * through the usual quit, as soon as nothing is working (installIfArmed). False when there is nothing to update to.
 */
export function startSelfUpdate(): boolean {
  if (!fromMain()) return false;
  if (state === 'ready' || state === 'building' || state === 'downloading') {
    // Armed only: the store's next change or the 30 s sweep installs it, after the Dispatcher's turn about the answer.
    armed = true;
    hooks.changed();
    return true;
  }
  return buildUpdate();
}

let seenSource: UpdateSource | null = null;
/** The source in use moved with the repositories (the app's own registered or removed): look again for that source. */
export function followSourceMove() {
  const now = source();
  if (seenSource !== null && now !== seenSource) followSource();
  seenSource = now;
}

/** The app is quitting: a main build running now stops (the next Update starts it again). */
export const stopUpdateBuild = () => stopBuild();

/**
 * Restarts into the downloaded update when nothing is working (the window asks; the rule is checked here again).
 * Returns false and changes nothing otherwise.
 */
export function applyUpdate(blockers: ApplyBlockers): boolean {
  if (!mayApply(state, blockers)) return false;
  armed = false;
  if (fakeMode()) { log.info('update apply (fake)', version); appliedFake = version; hooks.changed(); return true; }
  log.info('update apply', version);
  // Silent install, then the new version starts.
  getUpdater().quitAndInstall(true, true);
  return true;
}

/**
 * A restart the app does anyway (the language changed): with an update ready it installs on the way, so the installer
 * and the restarted app never run at once. Returns false when there is nothing to install or work is going on.
 */
export function restartIntoUpdate(blockers: ApplyBlockers): boolean {
  if (fakeMode() || state !== 'ready' || !updater) return false;
  // Work is going on: restart without installing, and the update waits for a later quit.
  if (!mayApply(state, blockers)) { held = true; syncInstallOnQuit(); return false; }
  updater.quitAndInstall(true, true);
  return true;
}

/** Install on quit only with the setting on (it was downloaded while it was) and not while held for this run. */
function syncInstallOnQuit() {
  if (updater) updater.autoInstallOnAppQuit = !held && loadSettings().updateCheck;
}

/** The update setting changed: a downloaded update installs on quit only while it is on. */
export const followUpdateSetting = () => syncInstallOnQuit();

/**
 * Windows is ending the session: an installer started now could be cut off half way (electron-builder #7807).
 * The update stays downloaded and installs on the next quit.
 */
export function holdInstallOnQuit() {
  held = true;
  syncInstallOnQuit();
}
