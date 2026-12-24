// update_app (T-0519): the Dispatcher proposes updating the app to main's newest build. It only posts a card; the
// user's own press on it starts the build (main/selfBuild.ts), never an answer on their behalf, also while they are
// away. The update then installs through the usual quit (main/update.ts installIfArmed) once nothing is working.

import type { ApplyBlockers, UpdateSource, UpdateState } from './update';

/** What the updater knows, as update_app reads it. */
export interface SelfUpdate {
  /** This build can build main and install it (an installed Windows build). */
  canBuild: boolean;
  /** Settings > Updates > Check for updates is on. */
  checks: boolean;
  source: UpdateSource;
  state: UpdateState;
  /** Main's commits past this build, when known. */
  commits: number | null;
  /** The newer build: main's short sha while behind, the version once built. */
  version: string | null;
  /** Why the last check of main failed (GitHub or git said no); null when it answered. */
  problem: string | null;
}

/** An update_app card: whether it was posted while Workers ran (its yes then waits for them), and how far main is. */
export interface UpdateAsk { wait: boolean; commits: number | null }

/** The states update_app can start from: main is ahead, a build or download failed, or one is under way or ready. */
const STARTS = new Set<UpdateState>(['behind', 'buildFailed', 'failed', 'building', 'downloading', 'ready']);

/** Why update_app cannot ask now, or the card it posts. */
export function updateAppAsk(u: SelfUpdate, b: Pick<ApplyBlockers, 'workers'>): { ask: UpdateAsk } | { error: string } {
  if (!u.canBuild) return { error: 'This app cannot build itself: it is not an installed Windows build (it runs from a checkout, or on macOS). The user rebuilds it by hand.' };
  if (!u.checks) return { error: 'Update checks are off (Settings > Updates); tell the user, who can turn them on.' };
  if (u.source !== 'main') return { error: 'Updates come from releases (the user\'s choice in Settings > Updates > Source). update_app builds main only with the source set to main; tell the user if they want that.' };
  if (u.state === 'checking') return { error: 'The app is checking main right now; call update_app again in a moment.' };
  if (!STARTS.has(u.state)) {
    return { error: u.problem
      ? `Main could not be checked: ${u.problem}. Nothing is known about a newer main; tell the user, or call update_app again once that is fixed.`
      : 'The app has main\'s newest commit: there is nothing to update to.' };
  }
  return { ask: { wait: b.workers > 0, commits: u.state === 'behind' ? u.commits : null } };
}

/**
 * What the user's answer to an update_app card does: start the update, nothing (declined), or nothing because Workers
 * started after a card that did not offer to wait for them, or because there is nothing to update to any more.
 */
export function updateAppAnswer(ask: UpdateAsk, answer: string, yes: string, u: SelfUpdate, b: Pick<ApplyBlockers, 'workers'>): 'start' | 'declined' | 'busy' | 'gone' {
  if (answer !== yes) return 'declined';
  if (!ask.wait && b.workers > 0) return 'busy';
  if (!u.canBuild || !u.checks || u.source !== 'main' || !STARTS.has(u.state)) return 'gone';
  return 'start';
}

/** The answer as the Dispatcher hears it. */
export function updateAppHeard(answer: string, v: ReturnType<typeof updateAppAnswer>): string {
  if (v === 'start') return `${answer} (the app builds main now; once nothing is working (no Worker running, no task queued, your turn over) it installs and restarts. The user sees the progress on the update chip at the top of the window and in Settings > Updates.)`;
  if (v === 'busy') return `${answer} (not updated: Workers started running after the card was posted; call update_app again, and its card offers to wait for them)`;
  if (v === 'gone') return `${answer} (not updated: the app has no newer main build to install right now, for example just after a restart before its first check; check app_build_status and call update_app again if a rebuild is still needed)`;
  return answer;
}

/** How app_build_status says to update this app, given what the updater knows. */
export function updateHow(u: Pick<SelfUpdate, 'canBuild' | 'checks' | 'source'>): string {
  if (!u.canBuild) return 'by hand: this app is not an installed Windows build, so it cannot build itself.';
  if (!u.checks) return 'update checks are off (Settings > Updates); the user turns them on, then update_app works.';
  if (u.source !== 'main') return 'from releases only (the user\'s choice in Settings > Updates > Source); update_app needs the source set to main.';
  return 'update_app (the user approves a card; the app builds main, then installs and restarts once nothing is working).';
}
