import { store } from './store';
import { automations } from './automations';
import { botWatch } from './botWatch';
import { archiveBotMemory, botMemory, ensureBotMemory } from './memory';
import { nowIso, uid } from './util';
import { t } from './i18n';
import { log } from './log';
import { AT_ONCE } from '../shared/botWatch';
import { nextRun, normalizeTrigger, clampPerDay } from '../shared/automations';
import { PRECHECK_MS, TEMPLATE_IDS, botAutoTitle, botRunFor, botAutos, botHolds, botNameError, botNote, cleanBotModel, cleanBotName, cleanPrecheck, precheckShell, precheckSkip, runNowPlan, triggerRunPlan, withRepo, withRun, type BotTrigger } from '../shared/bots';
import { scriptEnv } from '../shared/botWatch';
import { runScript } from './botRunner';
import { loadSettings } from './settings';
import type { RunDone } from '../shared/autoRuns';
import type { Automation, Bot, BotPermission, BotRun, BotTemplateId } from '../shared/types';

/** What the window sends for a new bot or a changed one. A trigger with an `id` is one the bot already has. */
export interface BotInput {
  name: string;
  repo: string;
  job: string;
  permission: BotPermission;
  /** The model its tasks run on (T-0341); null or left out: the settings' Worker model. */
  model?: string | null;
  /** Its precheck command (T-0345); null or empty: none; left out: unchanged. */
  precheck?: string | null;
  telegram: boolean;
  template?: BotTemplateId;
  triggers: (BotTrigger & { id?: string })[];
}

/**
 * Bots (T-0317): kept with the state, each with its triggers as automations (botId) and its memory file in the memory
 * folder. A paused bot's automations stay as they are and are held (automations.held), so pausing does not lose
 * which of them the user switched off. When one fires, the Dispatcher hears the bot's job and memory first (note()).
 */
class Bots {
  list(): Bot[] {
    return (store.data.bots ??= []);
  }

  get(id: string): Bot | undefined {
    return this.list().find((b) => b.id === id);
  }

  /** The user's question to a bot as its turn (T-0347): index.ts hands it to the Dispatcher; its chat message's id. */
  private asker: ((b: Bot, text: string, note: string) => string) | null = null;

  /** Hooks the bots into the automations: a paused or removed bot's do not fire. `ask` starts a question's turn. */
  start(ask?: (b: Bot, text: string, note: string) => string) {
    automations.held = (a) => botHolds(a, this.list());
    if (ask) this.asker = ask;
    automations.precheck = (a) => this.precheck(a);
  }

  /**
   * Ask <bot> under its home (T-0347): the user's words go to the Dispatcher as a turn of the bot's own, told its job
   * and memory first, so the tasks it makes are the bot's. Kept among its runs when the turn ends. The chat message's id.
   */
  ask(id: string, text: string): string {
    const b = this.get(id);
    const words = text.trim();
    if (!b || !this.asker) throw new Error(t('err.noItem'));
    if (!words) return '';
    return this.asker(b, words, botNote(b, botMemory(b.name), store.repo(b.repo)?.url ?? '', true));
  }

  /**
   * Run now by the bot's name (T-0347), from the command line (--bot-run) or `/bot` on the phone, which needs its
   * Telegram switch on. A paused bot does not run. Throws why it did not.
   */
  runNamed(name: string, phone = false): Bot {
    const r = botRunFor(name, this.list(), phone);
    if ('error' in r) throw new Error(t(`bot.err.${r.error}`, { name: r.name }));
    this.runNow(r.bot.id);
    return r.bot;
  }

  /**
   * A bot's precheck before a scheduled or event run (T-0345): its command in the platform shell, in the repository,
   * with a script's environment (no app sign-in) plus the GitHub host. A failure keeps a skipped run and stops the
   * fire. The command and its output never go to the log.
   */
  precheck(a: Automation): Promise<boolean> | null {
    const b = a.botId ? this.get(a.botId) : undefined;
    if (!b?.precheck) return null;
    const host = loadSettings().githubHost.trim();
    const sh = precheckShell(b.precheck, process.platform, process.env.SHELL);
    const cwd = store.repo(b.repo)?.path;
    // No repository to run it in: the run is skipped rather than run somewhere else.
    if (!cwd) return Promise.resolve(this.skip(b, a, { exit: null, tail: '' }));
    return runScript({ ...sh, cwd, env: scriptEnv(process.env, host ? { GH_HOST: host } : {}), timeoutMs: PRECHECK_MS, maxBytes: 16_384, secrets: [] }).then((r) => {
      const skipped = precheckSkip(r);
      return skipped ? this.skip(b, a, skipped) : true;
    });
  }

  /** A run its precheck stopped: kept among the bot's runs as skipped. */
  private skip(b: Bot, a: Automation, skipped: NonNullable<BotRun['skipped']>): false {
    const at = nowIso();
    b.runs = withRun(b.runs, { at, end: at, auto: a.id, chat: '', ok: false, skipped });
    log.info('bot precheck skipped a run', b.name, skipped.exit);
    store.changed();
    return false;
  }

  add(input: BotInput): Bot {
    const v = this.check(input);
    const b: Bot = {
      id: uid(), name: v.name, repo: v.repo, job: input.job.trim(), permission: v.permission, telegram: input.telegram !== false,
      paused: false, template: TEMPLATE_IDS.includes(input.template as BotTemplateId) ? input.template! : 'custom', createdAt: nowIso(),
      ...(cleanBotModel(input.model) ? { model: cleanBotModel(input.model) } : {}),
      ...(cleanPrecheck(input.precheck) ? { precheck: cleanPrecheck(input.precheck) } : {}),
    };
    this.list().push(b);
    for (const x of input.triggers ?? []) this.addTrigger(b, x);
    ensureBotMemory(b.name);
    store.changed();
    return b;
  }

  /**
   * Its job, repository, permission, model, phone setting and triggers. The name stays: it names the memory file. A trigger
   * not sent any more is removed; a new one is added; one kept keeps its own settings (changed in Automations).
   */
  update(id: string, input: BotInput): Bot {
    const b = this.get(id);
    if (!b) throw new Error(t('err.noItem'));
    const v = this.check({ ...input, name: b.name }, b.id);
    Object.assign(b, { repo: v.repo, job: input.job.trim(), permission: v.permission, telegram: input.telegram !== false });
    // A window from before the Model row sends none: the bot keeps its model.
    if (input.model !== undefined) b.model = cleanBotModel(input.model);
    if (input.precheck !== undefined) b.precheck = cleanPrecheck(input.precheck);
    const keep = new Set((input.triggers ?? []).map((x) => x.id).filter(Boolean));
    // The events it keeps watch its repository, which may have changed.
    for (const a of botAutos(b, automations.list())) {
      if (!keep.has(a.id)) automations.remove(a.id);
      else a.trigger = withRepo(a.trigger, b.repo);
    }
    for (const x of input.triggers ?? []) if (!x.id) this.addTrigger(b, x);
    store.changed();
    return b;
  }

  /** Paused, its triggers do not fire; resumed, its schedules run from now, not for the times missed while paused. */
  setPaused(id: string, paused: boolean) {
    const b = this.get(id);
    if (!b || b.paused === paused) return;
    b.paused = paused;
    if (!paused) for (const a of botAutos(b, automations.list())) if (a.enabled) a.nextRunAt = nextRun(a.trigger, new Date())?.toISOString() ?? null;
    store.changed();
  }

  /**
   * The bot and its triggers go; its tasks keep their history. Its memory file is kept as bots/<name>.<date>.md
   * (T-0319): a new bot of the same name starts with an empty memory, not this one's. Its script's folder is set
   * aside (botWatch.forget).
   */
  remove(id: string): boolean {
    const list = this.list();
    const i = list.findIndex((b) => b.id === id);
    if (i < 0) return false;
    const { name } = list[i];
    for (const a of botAutos(list[i], automations.list())) automations.remove(a.id);
    try {
      const kept = archiveBotMemory(list[i].name);
      if (kept) log.info('bot memory kept as', kept);
    } catch (e) { log.warn('bot memory not archived', (e as Error).message); }
    list.splice(i, 1);
    store.changed();
    // Last, so a secrets file that cannot be read or a folder in use never leaves the bot half removed (T-0321).
    try { botWatch.forget(id, name); } catch (e) { log.warn('bot folder or secrets not removed', name, (e as Error).message); }
    return true;
  }

  /**
   * "Run now": its script watch when it has one (T-0312); else, as "Run now" does on an automation (shared/bots.ts
   * runNowPlan), its first schedule with its prompt, or with only event triggers a run asked to go over what is open
   * now. A bot with neither has nothing to run.
   */
  runNow(id: string) {
    const b = this.get(id);
    if (!b) throw new Error(t('err.noItem'));
    if (b.watch) {
      if (botWatch.busy()) throw new Error(t('bot.err.busy', { n: AT_ONCE }));
      void botWatch.run(b.id);
      return;
    }
    const plan = runNowPlan(b, automations.list());
    if (!plan) throw new Error(t('bot.err.noTrigger'));
    automations.runNow(plan.auto.id, plan.prompt);
  }

  /**
   * One of its triggers run now (T-0343: the Runs tab's Rerun, the trigger chip's Run now), as shared/bots.ts
   * triggerRunPlan says. One the bot does not have any more cannot run.
   */
  rerun(id: string, autoId: string) {
    const b = this.get(id);
    const plan = b ? triggerRunPlan(b, automations.list(), autoId) : null;
    if (!plan) throw new Error(t('err.noItem'));
    automations.runNow(plan.auto.id, plan.prompt);
  }

  /** A trigger's turn for the bot ended (T-0339): kept as its newest run. */
  recordRun(id: string, d: Pick<RunDone, 'id' | 'run' | 'ok' | 'iso' | 'ask'>) {
    const b = this.get(id);
    if (!b) return;
    const end = nowIso();
    b.runs = withRun(b.runs, { at: d.iso ?? end, end, auto: d.ask ? '' : d.id, chat: d.run, ok: d.ok, ...(d.ask ? { ask: true as const } : {}) });
    store.changed();
  }

  /** What the Dispatcher hears before a bot's automation message; '' for an automation of no bot. */
  note(a: Pick<Automation, 'botId'>): string {
    const b = a.botId ? this.get(a.botId) : undefined;
    return b ? botNote(b, botMemory(b.name), store.repo(b.repo)?.url ?? '') : '';
  }

  private addTrigger(b: Bot, x: BotTrigger) {
    const n = normalizeTrigger(withRepo(x.trigger, b.repo));
    if ('error' in n) throw new Error(t(`auto.${n.error}`));
    const prompt = x.prompt?.trim() || t('bot.defaultPrompt');
    automations.add({ prompt, title: botAutoTitle(b.name, prompt), trigger: n, maxPerDay: clampPerDay(x.maxPerDay), botId: b.id });
  }

  private check(input: BotInput, self?: string) {
    const name = cleanBotName(String(input.name ?? ''));
    const err = botNameError(name, this.list(), self);
    if (err) throw new Error(t(`bot.err.${err}`, { n: 32 }));
    const repo = store.repo(String(input.repo ?? ''))?.name;
    if (!repo) throw new Error(t('bot.err.repo'));
    const permission: BotPermission = input.permission === 'plan' || input.permission === 'report' ? input.permission : 'auto';
    return { name, repo, permission };
  }
}

export const bots = new Bots();
