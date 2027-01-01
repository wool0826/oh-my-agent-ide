import type { ChildProcess } from 'node:child_process';
import { addOffer } from '../agents/skillSuggest';
import { BrowserWindow, type KeyboardInputEvent } from 'electron';
import { beforeNext, failNext, handle } from './handle';
import { workers } from '../agents/workers';
import { spawnTracked } from '../agents/spawnTracked';
import { paths } from '../paths';
import { store } from '../store';
import { automations } from '../automations';
import { botWatch } from '../botWatch';
import { makeProposal } from '../botBuild';
import { tidyNightly } from '../memoryTidy';
import { nearSaved } from '../memory';
import { nowIso, uid } from '../util';
import { checkPrs, pollAutomationEvents, runMergeQueue } from '../prmonitor';
import { diagnostics } from '../diagnostics';
import { autoSleep } from '../sleep';
import { away } from '../away';
import { badge, openDecision, usageNotes } from '../notify';
import { accounts } from '../accounts';
import { e2eWindow } from '../windowPlace';
import { voice, type MicAccess } from '../voice';
import { fakeVoice } from '../voice/fake';
import { runFromLaunch } from '../botCli';
import { resources } from '../resources';
import { chargeTurn } from '../agents/workers/spend';
import { captureAppScreen } from '../appScreen';
import { setMergeChecks, waiveCi } from '../ciGate';
import { fakeToday } from '../today';
import { fakeApplied, fakeChecked } from '../update';
import { fixOldSpend } from '../spendFix';
import type { MemInput } from '../../shared/sysMem';

/** With fake agents (the end-to-end tests), what would have been opened on the computer, kept instead. */
export const e2eOpened: [string, string][] = [];
/** With fake agents, how the next artifact publish ends (shared/exportMd.ts) and how long it takes. */
export const e2ePublish: { why: 'login' | 'failed' | null; delay: number } = { why: null, delay: 0 };
/** With fake agents, what the next mascot pack dialog picks instead of showing (T-0435). */
export const e2eMascot: { pick: string | null } = { pick: null };

/** Hooks for the end-to-end tests (test/e2e), which have no button for them; the window does not call them. */
export function registerE2eIpc(awake: { readonly held: boolean }, pushWhole: () => void) {
  handle('diag:text', () => diagnostics());
  handle('e2e:mascotPick', (file: string) => { e2eMascot.pick = String(file); });
  // A turn's cost on a task, as its session reports it (T-0578): fake agents cost nothing.
  handle('e2e:spend', (id: string, costUsd: number) => {
    const task = store.task(String(id));
    const w = task?.workerId ? store.worker(task.workerId) : null;
    if (!task || !w) return false;
    const usd = Number(costUsd) || 0;
    chargeTurn(workers, w, task, { costUsd: usd, input: Math.round(usd * 21_000), output: Math.round(usd * 12_000), cacheRead: Math.round(usd * 1_900_000), cacheWrite: Math.round(usd * 117_000) });
    store.changed();
    return true;
  });
  // The resource monitor (T-0390): the next fake reading, and one real reading of this computer.
  handle('e2e:resNext', () => resources.fakeFill(true));
  handle('e2e:resReal', () => resources.read());
  // A program as a Worker's Claude Code is started, which fake agents are without (T-0961).
  handle('e2e:workerRun', (args: string[]) => {
    const child = spawnTracked('W-01', () => {}, undefined, true)({ command: 'node', args: args.map(String), cwd: paths().home, env: { ...process.env }, signal: new AbortController().signal });
    return (child as ChildProcess).pid;
  });
  // capture_app_screen's answer, as the Dispatcher gets it.
  handle('e2e:capture', () => captureAppScreen());
  handle('e2e:resMem', (input: MemInput) => resources.fakeMem(input));
  // A key as the keyboard sends it: DevTools' own never pass 'before-input-event'.
  handle('e2e:key', (keyCode: string, modifiers: KeyboardInputEvent['modifiers']) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.sendInputEvent({ type: 'keyDown', keyCode: String(keyCode), modifiers }); });
  handle('e2e:window', (op: Parameters<typeof e2eWindow>[0]) => e2eWindow(op ?? {}));
  // The next `times` calls of a channel fail, so a flow sees what the window does with an error (T-0323).
  handle('e2e:failNext', (channel: string, times = 1) => { failNext.set(String(channel), Math.max(1, Number(times) || 1)); });
  // The window's next question for the whole state is answered after a pushed one, as at a start where that is first (T-0607).
  // For another channel, the state from before that call reaches the window while it waits for the answer (T-0898).
  handle('e2e:pushFirst', (channel = 'state:full') => { beforeNext.set(String(channel), pushWhole); });
  handle('pr:check', () => checkPrs({ full: true }));
  // The merge policy's CI waiver, as the Dispatcher's set_merge_policy sets it (T-0424).
  handle('e2e:waive', (scope: string, taskId?: string) => waiveCi(scope === 'task' ? 'task' : 'today', taskId ? String(taskId) : undefined, 'dispatcher'));
  // What the merge queue runs, for one repository or all (null), as the same tool sets it (T-0659).
  handle('e2e:mergeChecks', (checks: string, repo?: string | null) => setMergeChecks(checks === 'build' ? 'build' : 'full', repo ? String(repo) : null, 'dispatcher'));
  // The half-minute checks run as if `ms` had passed: a slot given up after a long wait, a daily automation's time.
  handle('e2e:autoPoll', () => pollAutomationEvents());
  // The topics each fake Today summary pass was asked for, and the next passes made to fail (T-0444).
  handle('e2e:todayAsked', () => fakeToday.asked);
  handle('e2e:todayFail', (n: number) => { fakeToday.fail = Math.max(0, Number(n) || 0); });
  handle('e2e:todayFailRead', (n: number) => { fakeToday.failRead = Math.max(0, Number(n) || 0); });
  // A second launch's arguments, as main/index.ts's second-instance hands them on (T-0347).
  // The version an update installed, where the real app would have quit into the installer (T-0491).
  handle('e2e:updateApplied', () => fakeApplied());
  // How many update checks fake mode ran (OMA_FAKE_CHECK_FAILS, T-0571).
  handle('e2e:updateChecks', () => fakeChecked());
  // The one recount of old spend (T-0532), from a projects folder the flow wrote, where the real app waits a minute.
  handle('e2e:spendFix', (projects: string) => fixOldSpend(String(projects)));
  handle('e2e:launch', (argv: string[]) => runFromLaunch(Array.isArray(argv) ? argv.map(String) : []));
  handle('e2e:clock', (ms: number) => { const now = Date.now() + Number(ms); workers.sweepWaiting(now); automations.tick(new Date(now)); botWatch.tick(new Date(now)); });
  // A bot's script package approved as its next version, as a builder's approved card will do (T-0312).
  handle('e2e:watchInstall', (id: string, dir: string) => botWatch.install(String(id), String(dir)));
  // A bot builder's proposal card for a package folder, as its propose_bot tool makes it (T-0315).
  handle('e2e:botPropose', (dir: string, a: Record<string, unknown>) => makeProposal(String(dir), a ?? {}, { workerId: null, taskId: null }));
  // The nightly memory tidy's check at the given time (T-0346).
  handle('e2e:tidyNightly', (iso: string) => tidyNightly(new Date(String(iso))));
  // A "Remember this?" card for the preferences as the check makes one (T-0393): with the saved entry most like it.
  handle('e2e:suggest', (text: string) => {
    const near = nearSaved('preference', String(text));
    store.data.memorySuggestions.push({
      id: uid(), key: `e2e-${uid()}`, taskId: null, workerId: null, repo: null, scope: 'preference', text: String(text), reason: '',
      source: 'e2e', status: 'pending', createdAt: nowIso(), ...(near ? { near } : {}),
    });
    store.changed();
  });
  // A "Save as a skill?" card as the check makes one (T-0875): fake agents have no helper model to ask.
  handle('e2e:skillOffer', (o: Parameters<typeof addOffer>[0]) => addOffer(o));
  // What a test run would have opened on the computer (open:path, open:external keep it instead).
  handle('e2e:opened', () => e2eOpened);
  // The Worker news waiting for the Dispatcher's next turn.
  handle('e2e:updates', () => [...store.data.pendingUpdates]);
  // All of it since the start, with what a turn already took: the Dispatcher starts one by itself a few seconds after
  // a Worker's news, so a flow that looks for one line cannot count on it still waiting (T-0699).
  const taken: string[] = [];
  const take = store.takeUpdates.bind(store);
  store.takeUpdates = () => { const u = take(); taken.push(...u); return u; };
  handle('e2e:told', () => [...taken, ...store.data.pendingUpdates]);
  handle('e2e:badge', () => badge);
  // A click on a decision's OS notification (T-0548), which a test run cannot press.
  handle('e2e:notifyClick', (id: string) => openDecision(String(id)));
  handle('e2e:publish', (why: 'login' | 'failed' | null, delay?: number) => { e2ePublish.why = why === 'login' || why === 'failed' ? why : null; e2ePublish.delay = Math.min(Number(delay) || 0, 10_000); });
  // A session reports an account's 5h usage (and its 7d one, when given); the usage warnings told so far (T-0180).
  handle('e2e:usage', (id: string, pct: number, resetsAt: string, weekPct?: number, weekResetsAt?: string) => accounts.applyUsage(id, { five_hour: { utilization: pct, resets_at: resetsAt }, ...(typeof weekPct === 'number' ? { seven_day: { utilization: weekPct, resets_at: weekResetsAt ?? null } } : {}) }));
  handle('e2e:usageNotes', () => usageNotes);
  // A usage limit rejects every account until `resetsAtMs`, as a session's rejection does (T-0339).
  handle('e2e:limit', (resetsAtMs: number) => { for (const a of accounts.list()) accounts.markLimited(a.id, Number(resetsAtMs)); });
  handle('mq:run', () => runMergeQueue());
  handle('e2e:awake', () => awake.held);
  // "Sleep when done": the countdown's clock moved on by `ms`, and how often the computer would have slept.
  handle('e2e:sleepTick', (ms: number) => autoSleep.e2e.tick(Number(ms)));
  // Away mode's chosen length ran out.
  handle('e2e:awayExpire', () => away.e2e.expire());
  handle('e2e:slept', () => autoSleep.e2e.slept);
  // Voice input: what the fake engine hears (or how it fails), and what the OS says about the microphone.
  handle('e2e:voice', (o: { text?: unknown; fail?: unknown; notReady?: unknown; engine?: unknown; downloadFail?: unknown; stepMs?: unknown; fix?: unknown; fixMs?: unknown; access?: unknown }) => {
    fakeVoice.set(o ?? {});
    if (typeof o?.access === 'string') voice.setFakeAccess(o.access as MicAccess);
  });
}
