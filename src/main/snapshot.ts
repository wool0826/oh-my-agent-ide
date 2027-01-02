import os from 'node:os';
import { loadSettings, settingsView } from './settings';
import { store } from './store';
import { accounts } from './accounts';
import { botMemoryChars, memorySync } from './memory';
import { addingRepo } from './repos';
import { dispatcher } from './agents/dispatcher';
import { runs } from './runs';
import { afterMerge } from './afterMerge';
import { appBehind } from './buildStatus';
import { fullRuns } from './fullRun';
import { automations } from './automations';
import { loops } from './loops';
import { bots } from './bots';
import { updateView } from './update';
import { applyBlockers } from '../shared/update';
import { fakeMode } from './fake';
import { lastPreflight } from './preflight';
import { failedCount } from '../shared/preflight';
import { month } from './util';
import { CHAT_SNAPSHOT } from '../shared/paging';
import { openTaskIds } from '../shared/currentTask';
import { ciWaivers, livePolicies } from '../shared/mergePolicy';
import { autoSleep } from './sleep';
import { away } from './away';
import { telegram } from './remote/telegramLink';
import { tries } from './tryBranch';
import { PREVIEW_ENV } from '../shared/tryBranch';
import type { AppState } from '../shared/types';

/** What a restart into a downloaded update would wait for. */
export const updateBlockers = () => applyBlockers({ workers: store.data.workers, tasks: store.data.tasks, dispatcherBusy: dispatcher.busy, dispatcherDue: dispatcher.wakeSoon, commands: afterMerge.commands + fullRuns.commands });

/** The state the window shows. */
export function snapshot(): AppState {
  const d = store.data;
  const byId = new Map(d.tasks.map((x) => [x.id, x]));
  const ran = lastPreflight();
  return {
    ready: true,
    cores: os.cpus().length,
    // Fake agents need no account; an end-to-end test of the first run asks for the account screen (OMA_E2E_NO_ACCOUNT).
    setupNeeded: (!fakeMode() || process.env.OMA_E2E_NO_ACCOUNT === '1') && accounts.list().length === 0,
    settings: settingsView(),
    accounts: accounts.views(),
    usageClock: accounts.clock,
    repos: d.repos,
    workers: d.workers,
    tasks: d.tasks,
    openTasks: openTaskIds(d.workers, (id) => byId.get(id)),
    mergeQueue: d.mergeQueue ?? [],
    mergePolicy: ciWaivers(livePolicies(d.mergePolicy, Date.now(), d.tasks)),
    decisions: d.decisions,
    autoAnswers: d.autoAnswers,
    memorySuggestions: loadSettings().memorySuggest ? d.memorySuggestions.filter((x) => x.status === 'pending') : [],
    skillOffers: loadSettings().skillSuggest ? (d.skillSuggest?.offers ?? []).filter((x) => x.status === 'pending') : [],
    chat: d.chat.slice(-CHAT_SNAPSHOT),
    // All of them, not only those in the chat snapshot, so the inspector's "Show more" reaches every one.
    results: d.chat.filter((c) => (c.kind === 'result' || (c.kind === 'error' && c.ref)) && !c.cleared),
    memos: d.memos ?? [],
    automations: automations.list(),
    loops: loops.views(),
    bots: bots.list(),
    botWait: dispatcher.botWait(),
    botMemory: Object.fromEntries(bots.list().map((b) => [b.id, botMemoryChars(b.name)])),
    scripts: d.scripts ?? [],
    afterMerge: d.afterMerge ?? {},
    appBehind: appBehind(),
    runs: runs.views(),
    memorySync: memorySync(),
    update: updateView(updateBlockers()),
    fake: fakeMode(),
    tries: tries.views(),
    preview: process.env[PREVIEW_ENV] || null,
    todayEdited: d.todayEdited ?? null,
    preflightFailed: ran ? failedCount(ran) : undefined,
    repoAdding: addingRepo(),
    sleep: autoSleep.view(),
    away: away.view(),
    telegram: telegram.view(),
    dispatcher: { busy: dispatcher.busy, contextTokens: d.dispatcher.contextTokens, window: d.dispatcher.window, modelWindow: d.dispatcher.modelWindow, accountId: d.dispatcher.accountId, statusText: dispatcher.statusText, busySince: dispatcher.busySince, spend: d.dispatcher.spend?.[month()] ?? null },
  };
}
