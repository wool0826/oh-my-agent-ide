// "Sleep when done" (shared/autoSleep.ts) wired to the app: the work it waits for, the countdown's clock and the OS call.
import { execFile } from 'node:child_process';
import { SLEEP_COMMAND_MS, SLEEP_SECONDS, busyReason, finishedSince, sleepArm, sleepCommand, sleepNote, sleepOutcome, tellThenSleep, type SleepInput, type SleepView } from '../shared/autoSleep';
import { store } from './store';
import { afterMerge } from './afterMerge';
import { fullRuns } from './fullRun';
import { log } from './log';
import { t, whenText } from './i18n';
import { notifyInfo } from './notify';
import { fakeMode } from './fake';

interface Hooks {
  dispatcherBusy(): boolean;
  dispatcherDue(): boolean;
  /** Lets go of the keep-awake blocker (shared/awake.ts). */
  release(): void;
  pushState(): void;
  /** Sends the message before the sleep to the phone when Telegram is connected; settles once it went or was given up. */
  tellPhone(lines: string[]): Promise<unknown>;
}

let hooks: Hooks | null = null;
let timer: NodeJS.Timeout | null = null;
/** e2e: times the computer would have been put to sleep. */
let fakeSleeps = 0;
/** e2e: added to the clock, so a test ends a countdown without waiting for it. */
let skew = 0;
/** When it was armed (ms, the real clock), for what finished since. */
let armedAt = 0;

const now = () => Date.now() + skew;

function osSleep() {
  if (fakeMode()) { fakeSleeps++; return; }
  const cmd = sleepCommand(process.platform);
  if (!cmd) return log.warn('autosleep: no sleep command on', process.platform);
  log.info('autosleep: running', cmd.file, cmd.args[0]);
  const started = Date.now();
  execFile(cmd.file, cmd.args, { timeout: SLEEP_COMMAND_MS, windowsHide: true }, (e, _out, err) => {
    const ms = Date.now() - started;
    const how = sleepOutcome(!!e, !!e?.killed, ms);
    if (how === 'failed') log.warn('autosleep: sleep command failed', e!.message, String(err).trim());
    else log.info(`autosleep: sleep command ${how === 'woke' ? 'stopped on waking' : 'returned'} after ${Math.round(ms / 1000)} s`);
  });
}

const arm = sleepArm({
  // The message goes to the chat and the phone first: the sleep waits for the phone a few seconds at most.
  sleep: () => {
    const lines = sleepNote(t, whenText(Date.now()), finishedSince(store.data.tasks, armedAt));
    store.chat('event', lines.join(' '));
    void tellThenSleep(() => hooks?.tellPhone(lines) ?? Promise.resolve(), () => {
      // Armed again while the note went (a word from the phone): this sleep answers it, so it is not left on.
      if (arm.disarm('the sleep itself')) hooks?.pushState();
      clock();
      osSleep();
    });
  },
  release: () => hooks?.release(),
  log: (m) => log.info(`autosleep: ${m}`),
  notify: () => notifyInfo(t('sleep.title'), t('sleep.body', { s: String(SLEEP_SECONDS) })),
});

function input(): SleepInput {
  const d = store.data;
  return {
    tasks: d.tasks,
    workers: d.workers,
    decisions: d.decisions,
    mergeQueue: d.mergeQueue ?? [],
    dispatcherBusy: hooks?.dispatcherBusy() ?? false,
    dispatcherDue: hooks?.dispatcherDue() ?? false,
    commands: afterMerge.commands + fullRuns.commands,
  };
}

/** The 1 s clock runs only while a countdown does. */
function clock() {
  const running = arm.view().until !== null;
  if (running && !timer) timer = setInterval(() => sync(), 1000);
  if (!running && timer) { clearInterval(timer); timer = null; }
}

function sync() {
  if (arm.sync(input(), now())) hooks?.pushState();
  clock();
}

export const autoSleep = {
  init(h: Hooks) { hooks = h; },
  /** Called whenever the store changes. */
  sync,
  arm(by: string): SleepView {
    const at = Date.now();
    if (arm.arm(by, input(), now())) { armedAt = at; hooks?.pushState(); }
    clock();
    return arm.view();
  },
  disarm(by: string): SleepView {
    if (arm.disarm(by)) hooks?.pushState();
    clock();
    return arm.view();
  },
  view: (): SleepView => arm.view(),
  /** What still holds the sleep besides the Dispatcher's own turn, for its answer. */
  reason: () => busyReason({ ...input(), dispatcherBusy: false }),
  e2e: {
    tick(ms: number) { skew += ms; sync(); },
    get slept() { return fakeSleeps; },
  },
};
