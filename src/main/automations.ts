import { store } from './store';
import { log } from './log';
import { nowIso, uid } from './util';
import { t } from './i18n';
import { atLimit, autoTitle, automationMessage, clampPerDay, countRun, editedAutomation, eventContext, isDue, matchesEvent, nextRun, normalizeTrigger, type AutoEvent } from '../shared/automations';
import type { Automation, AutoTrigger, LoopAuto } from '../shared/types';

type Input = { prompt: string; title?: string; trigger: AutoTrigger; maxPerDay?: number | null; botId?: string };

/**
 * Automations hand the Dispatcher a message by themselves: on a schedule, or on a GitHub event (prmonitor.ts reads
 * them). The message goes in like one the user typed, so tasks are made, routed and queued the way they always are.
 * A scheduled one whose time passed while the app was closed runs once at the next start. One at its limit for the
 * day skips what sets it off until the next day.
 * A loop (T-0686, main/loops.ts) is kept in the same list and its steps go the same way, but its rounds set it off:
 * what lists, edits or fires an automation does not see it.
 */
class Automations {
  private timer: NodeJS.Timeout | null = null;
  private send: (text: string, a: Automation | LoopAuto) => string | void = () => undefined;
  /** An automation that must not fire now: a paused bot's (main/bots.ts sets it). */
  held: (a: Automation) => boolean = () => false;
  /** A bot's precheck (T-0345, main/bots.ts): null when none applies, else whether the run goes on. */
  precheck: (a: Automation) => Promise<boolean> | null = () => null;
  /** Hears each look at the clock (main/loops.ts): a loop's end time, and a step that waits for a free moment. */
  onTick: (now: Date) => void = () => undefined;

  private all(): (Automation | LoopAuto)[] {
    return (store.data.automations ??= []);
  }

  list(): Automation[] {
    return this.all().filter((x): x is Automation => !isLoop(x));
  }

  loops(): LoopAuto[] {
    return this.all().filter(isLoop);
  }

  addLoop(a: LoopAuto) {
    this.all().push(a);
    store.changed();
  }

  /** `send` hands an automation's message to the Dispatcher and gives back its chat message's id. */
  start(send: (text: string, a: Automation | LoopAuto) => string | void) {
    this.send = send;
    this.timer ??= setInterval(() => this.tick(), 30_000);
    setTimeout(() => this.tick(), 5_000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  add(input: Input): Automation {
    const prompt = input.prompt.trim();
    if (!prompt) throw new Error(t('auto.err.empty'));
    const trigger = normalize(input.trigger);
    const a: Automation = {
      id: uid(), title: input.title?.trim() || autoTitle(prompt), prompt, trigger, enabled: true,
      lastRunAt: null, nextRunAt: nextRun(trigger, new Date())?.toISOString() ?? null, createdAt: nowIso(),
      maxPerDay: clampPerDay(input.maxPerDay),
      ...(input.botId ? { botId: input.botId } : {}),
    };
    this.all().push(a);
    store.changed();
    return a;
  }

  /** Change what an automation asks for, when it runs or its limit (shared/automations.ts, editedAutomation). */
  update(id: string, input: Input): Automation {
    const list = this.list();
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) throw new Error(t('err.noItem'));
    if (!input.prompt?.trim()) throw new Error(t('auto.err.empty'));
    const max = input.maxPerDay === undefined ? list[i].maxPerDay ?? null : clampPerDay(input.maxPerDay);
    Object.assign(list[i], editedAutomation(list[i], input.prompt, normalize(input.trigger), new Date(), max));
    store.changed();
    return list[i];
  }

  setEnabled(id: string, enabled: boolean) {
    const a = this.list().find((x) => x.id === id);
    if (!a) return;
    a.enabled = enabled;
    // Switched back on: from now, not for the runs it missed while off.
    if (enabled) a.nextRunAt = nextRun(a.trigger, new Date())?.toISOString() ?? null;
    store.changed();
  }

  remove(id: string): boolean {
    const a = this.list().find((x) => x.id === id);
    if (!a) return false;
    this.all().splice(this.all().indexOf(a), 1);
    store.changed();
    return true;
  }

  /**
   * "Run now" from its card: at once, on or off, and counted toward today's limit like any run. `prompt`: said instead
   * of its own (a bot's event trigger run with no event, main/bots.ts runNow).
   */
  runNow(id: string, prompt?: string) {
    const a = this.list().find((x) => x.id === id);
    if (!a) throw new Error(t('err.noItem'));
    this.fire(a, '', new Date(), false, prompt);
  }

  /** Something happened on GitHub, or a task's work was merged (main/taskMerged.ts): every automation switched on and waiting for it fires, under its limit. */
  onEvent(ev: AutoEvent, now = new Date()) {
    for (const a of this.list()) {
      if (!a.enabled || !matchesEvent(a.trigger, ev) || this.held(a)) continue;
      if (atLimit(a, now)) { log.info('automation at its limit for today', a.title); continue; }
      this.fire(a, eventContext(ev), now);
    }
  }

  /** Fires what is due at `now` (the end-to-end tests pass a later time instead of waiting for it). */
  tick(now = new Date()) {
    for (const a of this.list()) {
      if (!isDue(a, now)) continue;
      // A paused bot's schedule is skipped like one at its limit: the next run is worked out from now.
      if (atLimit(a, now) || this.held(a)) {
        // Its time came at the limit: skipped, and the next one is worked out from now.
        a.nextRunAt = nextRun(a.trigger, now)?.toISOString() ?? null;
        store.changed();
        continue;
      }
      this.fire(a, '', now);
    }
    this.onTick(now);
  }

  /** A loop's step, under a line that says where it is. */
  sendStep(a: LoopAuto, text: string, context: string, now = new Date()) {
    this.go(a, context, now, false, text);
  }

  /**
   * `schedule` false: Run now or Rerun, the user's own click, which no precheck stops. A bot's precheck runs first
   * otherwise: its next time moves at once, so a tick does not fire it again meanwhile, and only a run that goes on
   * counts toward the day's limit.
   */
  private fire(a: Automation, context = '', now = new Date(), schedule = true, prompt?: string) {
    // An event that comes while this automation's precheck runs is dropped: one check, one run at most.
    if (schedule && this.checking.has(a.id)) return;
    const check = schedule ? this.precheck(a) : null;
    if (!check) return this.go(a, context, now, schedule, prompt);
    this.checking.add(a.id);
    a.nextRunAt = nextRun(a.trigger, now)?.toISOString() ?? null;
    store.changed();
    void check.then((on) => {
      // Paused, switched off, removed or at its limit while its precheck ran: it does not fire.
      const at = new Date();
      if (on && a.enabled && this.list().includes(a) && !this.held(a) && !atLimit(a, at)) this.go(a, context, at, false, prompt);
    }, (e) => log.warn('precheck failed to run', (e as Error).message)).finally(() => this.checking.delete(a.id));
  }

  /** Automations whose precheck is running. */
  private checking = new Set<string>();

  private go(a: Automation | LoopAuto, context: string, now: Date, schedule: boolean, prompt?: string) {
    a.lastRunAt = nowIso();
    a.runs = countRun(a, now);
    if (schedule && !isLoop(a)) a.nextRunAt = nextRun(a.trigger, now)?.toISOString() ?? null;
    log.info('automation fired', a.title);
    store.changed();
    try {
      const id = this.send(automationMessage(prompt ? { ...a, prompt } : a, context), a);
      if (id) { a.lastRunChatId = id; store.changed(); }
    } catch (e) { log.warn('automation failed to send', (e as Error).message); }
  }
}

const isLoop = (a: Automation | LoopAuto): a is LoopAuto => 'loop' in a;

function normalize(trigger: AutoTrigger): AutoTrigger {
  const n = normalizeTrigger(trigger ?? { kind: 'merged' });
  if ('error' in n) throw new Error(t(`auto.${n.error}`));
  return n;
}

export const automations = new Automations();
