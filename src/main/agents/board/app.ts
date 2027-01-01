// The Dispatcher's board tools for the app itself: build, update, screen, automations, sleep (split from dispatcher.ts, T-0523).
import os from 'node:os';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { automations } from '../../automations';
import { pollAutomationEvents } from '../../prmonitor';
import { PER_DAY_DEFAULT, isEventKind } from '../../../shared/automations';
import { SLEEP_SECONDS } from '../../../shared/autoSleep';
import { remoteRefusal } from '../../../shared/remoteChat';
import { langName } from '../../i18n';
import { type AutoTrigger } from '../../../shared/types';
import { buildStatusText } from '../../../shared/buildStatus';
import { appBuildStatus } from '../../buildStatus';
import { selfUpdate } from '../../update';
import { updateHow } from '../../../shared/updateApp';
import { captureAppScreen } from '../../appScreen';
import { autoSleep } from '../../sleep';
import { cachedModels } from '../../models';
import { loadSettings } from '../../settings';
import { putSettings, settingNow } from '../../settingsSave';
import { shownValue } from '../../../shared/changeCard';
import { settingChanges, settingsText } from '../../../shared/settingsAccess';
import { ok, fail } from './reply';
import { attempt, cardSaid, needsWord, noRepo, userSaid } from './word';
import { clock } from '../dispatcher/lines';
import type { Dispatcher } from '../dispatcher';

/** The sleep_when_done tool: arms or disarms "sleep when done" and says how it stands. `remote`: the turn came from the phone. */
export function sleepWhenDone(on: boolean, remote: boolean): string {
  const by = remote ? 'Dispatcher (from Telegram)' : 'Dispatcher';
  const v = on ? autoSleep.arm(by) : autoSleep.disarm(by);
  if (!v.armed) return 'Off: the computer will not be put to sleep.';
  const why = autoSleep.reason();
  return `On.${why ? ` Waiting for: ${why}.` : ' Nothing else is running, so the countdown starts once this turn ends.'}`;
}

const TRIGGERS = ['daily', 'weekly', 'every', 'merged', 'ciFailed', 'prOpened', 'reviewRequested', 'issueLabel', 'prComment', 'mergeConflict', 'securityAlert'] as const;

interface TriggerFields { kind: AutoTrigger['kind']; time?: string; weekdays_only?: boolean; day?: number; hours?: number; repo?: string; branch?: string; label?: string }

/** The trigger the tools' fields ask for. A field left out is as in `was` when that has it, else the default. */
function triggerOf(a: TriggerFields, was?: AutoTrigger): AutoTrigger {
  const w: Partial<{ time: string; weekdays: boolean; day: number; hours: number; repo: string; branch: string; label: string }> = was ?? {};
  const k = a.kind;
  const time = a.time ?? w.time ?? '09:00';
  if (k === 'daily') return { kind: k, time, weekdays: a.weekdays_only ?? !!w.weekdays };
  if (k === 'weekly') return { kind: k, time, day: a.day ?? w.day ?? 1 };
  if (k === 'every') return { kind: k, hours: a.hours ?? w.hours ?? 6 };
  return { kind: k, repo: a.repo ?? w.repo, branch: a.branch ?? w.branch, label: a.label ?? w.label };
}

export function appTools(d: Dispatcher) {
  return [
    tool('app_build_status', 'Which main commit the running app was built from, main of the app\'s own repository now, the PRs and tasks merged between them, and whether a rebuild is needed: before telling the user a fix is in their app.', {}, async () => ok(buildStatusText(await appBuildStatus(), clock, updateHow(selfUpdate())))),
    tool('update_app', 'Ask to update the app to the newest build of main, when app_build_status says a rebuild is needed. It never starts at once: a card asks the user, and only their own press starts it, never an answer on their behalf, also while they are away. With Workers running, the card offers to wait for them instead. On yes the app builds main, then installs and restarts by itself once nothing is working. Refused where the app cannot build itself or updates come from releases.', {
      why: z.string().optional().describe(`One line in ${langName()}, a phrase: what the update brings.`),
    }, async (a) => {
      const r = await d.askUpdate(a);
      return 'error' in r ? fail(r.error) : ok(r.again ? `A card already asks to update the app (${r.id}); it is still waiting for the user.` : `Card ${r.id} asks the user to update the app${r.wait ? '; Workers are running, so its yes waits for them' : ''}. Nothing starts until they approve it.`);
    }),
    tool('capture_app_screen', 'A picture of the app window as the user sees it now (a PNG path to Read) and its state as JSON: view, tabs, the open Worker and task, panel widths and stored sizes, window size, theme, open dialogs and menus. Read-only; only the app\'s own window.', {}, async () => ok(await captureAppScreen())),
    tool('create_automation', 'Set up work that starts by itself: on a schedule (daily, weekly, every N hours) or on an event (the work of a task merged, with or without a PR, or on GitHub a PR opened, CI failing, a review requested from the user, an issue with a label, a new comment on a PR, a PR in merge conflict, a security alert). When it fires you get its prompt as a message starting with "[Automation: title]", with what set it off, and handle it like any request. Use it when the user asks for something to happen regularly or when something happens on GitHub.', {
      prompt: z.string().describe('What to do each time, written so it stands on its own.'),
      title: z.string().optional().describe('Short name for the list.'),
      trigger: z.enum(TRIGGERS),
      time: z.string().optional().describe('For daily and weekly: local time of day as HH:MM. Default 09:00.'),
      weekdays_only: z.boolean().optional().describe('For daily: skip Saturday and Sunday.'),
      day: z.number().int().min(0).max(6).optional().describe('For weekly: 0 Sunday to 6 Saturday. Default 1 (Monday).'),
      hours: z.number().int().min(1).max(24).optional().describe('For every: the hours between runs.'),
      repo: z.string().optional().describe('For events: the registered repository to watch. Omit for all of them.'),
      branch: z.string().optional().describe('For merged, ciFailed, prOpened and mergeConflict: the branch (the PR base, or the branch CI ran on). Omit for any.'),
      label: z.string().optional().describe('For issueLabel: the label.'),
      max_per_day: z.number().int().min(1).max(24).optional().describe('At most this many runs a day. Default 3 for events, none for schedules.'),
    }, async (a) => {
      const no = remoteRefusal('create_automation', d.remoteTurn);
      if (no) return fail(no);
      try {
        const k = a.trigger;
        if (a.repo && !store.repo(a.repo)) return fail(noRepo(a.repo));
        const trigger = triggerOf({ ...a, kind: k });
        const made = automations.add({ prompt: a.prompt, title: a.title, trigger, maxPerDay: a.max_per_day ?? (isEventKind(k) ? PER_DAY_DEFAULT : null) });
        void pollAutomationEvents();
        return ok(`Automation ${made.id} "${made.title}" created.${made.nextRunAt ? ` Next run: ${made.nextRunAt}.` : ''}`);
      } catch (e) { return fail((e as Error).message); }
    }),
    tool('list_automations', 'List automations with their trigger, whether they are on, and their last and next run.', {}, async () => {
      const list = automations.list();
      return ok(list.length ? JSON.stringify(list, null, 2) : 'No automations.');
    }),
    tool('update_automation', 'Change an automation in place, switch it on or off, or run it now, when the user asks. Fields left out stay; the trigger\'s fields are create_automation\'s. Not for a bot\'s triggers or a loop.', {
      id: z.string().describe('From list_automations.'),
      enabled: z.boolean().optional(),
      run_now: z.boolean().optional(),
      prompt: z.string().optional().describe('The whole new text.'),
      trigger: z.enum(TRIGGERS).optional(),
      time: z.string().optional(),
      weekdays_only: z.boolean().optional(),
      day: z.number().int().min(0).max(6).optional(),
      hours: z.number().int().min(1).max(24).optional(),
      repo: z.string().optional().describe('"" for every repository.'),
      branch: z.string().optional().describe('"" for any.'),
      label: z.string().optional(),
      max_per_day: z.number().int().min(0).max(24).optional().describe('0 for no limit.'),
      user_said: userSaid,
    }, async (a) => {
      const no = remoteRefusal('update_automation', d.remoteTurn) ?? needsWord(d, a.user_said, 'changing an automation');
      if (no) return fail(no);
      const x = automations.list().find((y) => y.id === a.id);
      if (!x) return fail('No such automation.');
      if (x.botId) return fail('It is a bot\'s trigger: pause the bot, or have it changed with bots (build).');
      if (a.repo && !store.repo(a.repo)) return fail(noRepo(a.repo));
      return attempt(() => {
        const was = { enabled: x.enabled, prompt: x.prompt, trigger: x.trigger, max_per_day: x.maxPerDay ?? null };
        const fields = [a.trigger, a.time, a.weekdays_only, a.day, a.hours, a.repo, a.branch, a.label].some((v) => v !== undefined);
        const edits = fields || a.prompt !== undefined || a.max_per_day !== undefined;
        if (!edits && a.enabled === undefined && !a.run_now) throw new Error('Nothing to change.');
        if (edits) {
          automations.update(x.id, { prompt: a.prompt ?? x.prompt, trigger: fields ? triggerOf({ ...a, kind: a.trigger ?? x.trigger.kind }, x.trigger) : x.trigger, ...(a.max_per_day === undefined ? {} : { maxPerDay: a.max_per_day || null }) });
        }
        if (a.enabled !== undefined) automations.setEnabled(x.id, a.enabled);
        if (edits || a.enabled) void pollAutomationEvents();
        const now = automations.list().find((y) => y.id === x.id)!;
        const is = { enabled: now.enabled, prompt: now.prompt, trigger: now.trigger, max_per_day: now.maxPerDay ?? null };
        const said = (Object.keys(is) as (keyof typeof is)[]).flatMap((k) => (JSON.stringify(was[k]) === JSON.stringify(is[k]) ? [] : [`${k}: ${JSON.stringify(was[k])} → ${JSON.stringify(is[k])}`]));
        if (a.run_now) automations.runNow(x.id);
        return [`"${now.title}"`, ...said, now.enabled && now.nextRunAt ? `Next run: ${now.nextRunAt}.` : '', a.run_now ? 'It runs now.' : ''].filter(Boolean).join('\n');
      });
    }),
    tool('app_settings', 'Read the app\'s settings, or change some when the user asks. Without set it lists them: which change at once, which need the user\'s press on a card, and which only the user changes in Settings (permissions, connections, secrets). Models are dispatcherModel, workerModel and designModel, by the ids of list_accounts. Never change one to make your own work easier.', {
      set: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])).optional().describe('Setting names and new values, as the list shows them: {"maxWorkers": 4, "phone.results": false}.'),
      why: z.string().optional().describe(`For the card, one line in ${langName()}, a phrase.`),
      user_said: userSaid,
    }, async (a) => {
      if (!a.set || !Object.keys(a.set).length) return ok(settingsText(settingNow));
      const no = needsWord(d, a.user_said, 'changing a setting');
      if (no) return fail(no);
      const r = settingChanges(a.set, settingNow, loadSettings(), { platform: process.platform, cores: os.cpus().length, models: cachedModels().models.map((m) => m.id) });
      if ('errors' in r) return fail(`Nothing was changed. ${r.errors.join(' ')}`);
      return attempt(() => {
        const { quickKeyOk } = r.now.length ? putSettings(r.now) : { quickKeyOk: true };
        const said = r.now.map((c) => `${c.key}: ${shownValue(c.from)} → ${shownValue(settingNow(c.key))}`);
        if (!quickKeyOk) said.push('The system did not give the shortcut: another app holds it.');
        if (r.card.length) said.push(cardSaid(d.askChange({ items: r.card.map((c) => ({ kind: 'setting', ...c })) }, a.why), `change ${r.card.map((c) => c.key).join(', ')}`));
        return said.join('\n') || 'Nothing to change: it is so already.';
      });
    }),
    tool('remove_automation', 'Delete an automation by its id (from list_automations).', { id: z.string() }, async (a) => {
      const no = remoteRefusal('remove_automation', d.remoteTurn);
      if (no) return fail(no);
      return automations.remove(a.id) ? ok('Removed.') : fail('No such automation.');
    }),
    tool('sleep_when_done', `Put the computer to sleep once all work is finished (on: true), or call that off (on: false). Use it only when the user asks for it in this conversation (in the window or from Telegram), never on your own. Once nothing is running, queued, blocked, waiting for the user or for CI, and your turn has ended, a ${SLEEP_SECONDS} s countdown shows in the window and can be cancelled there, or by the user asking you (on: false); a short message then goes to the chat and to Telegram, and the computer sleeps. It is then off again, and it is not kept across restarts.`, { on: z.boolean() }, async (a) => ok(sleepWhenDone(a.on, d.remoteTurn))),
  ];
}
