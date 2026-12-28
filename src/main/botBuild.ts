import fs from 'node:fs';
import path from 'node:path';
import { store } from './store';
import { botWatch } from './botWatch';
import { missingClis } from './botRunner';
import { bots } from './bots';
import { createDecision, onDecisionSettled, withdraw } from './decisions';
import { workers } from './agents/workers';
import { assignedEvent, createTask } from './agents/dispatcher/tasks';
import { t } from './i18n';
import { log } from './log';
import { uid } from './util';
import { askTool } from './agents/workers/permissions';
import { needsPlan } from './agents/workerPrompt';
import { insideDir } from '../shared/awayMode';
import { BOT_DRY_RUN_TOOL, BOT_FILE_MAX, builderPrompt, builderTitle, proposalListener, proposalReply, proposalRows, proposeInput } from '../shared/botBuild';
import { ALLOW, DENY, type BotProposal, type Decision, type Task, type Worker } from '../shared/types';

/**
 * The bot builder's two tools (T-0315, shared/botBuild.ts): a dry run of its draft package, and its proposal as a
 * card. The card's answer installs the staged copy (a new bot is made first) and goes back to the Worker as a message.
 */

const notBuilder = 'Only a bot builder task can use this tool.';

/**
 * The draft folder the Worker named, under its working folder (relative, or absolute inside it), so not another
 * Worker's worktree or the app's own bot folders, which live outside every working folder. Links are followed first.
 */
function draftDir(w: Worker, dir: unknown): string | null {
  if (typeof dir !== 'string' || !dir.trim()) return null;
  try {
    const d = fs.realpathSync(path.resolve(w.cwd, dir.trim()));
    return insideDir(fs.realpathSync(w.cwd), d) && fs.statSync(d).isDirectory() ? d : null;
  } catch { return null; }
}

/**
 * bot_dry_run: the draft once, as its timer would run it, and what came of it. It runs code nobody approved, so it
 * waits for the plan's approval and then for the user's yes on a permission card, as a shell command does (T-0321).
 */
export async function dryRun(w: Worker, task: Task | null, a: { dir?: unknown; bot?: unknown }): Promise<string> {
  if (task?.role !== 'bot-builder') return notBuilder;
  const dir = draftDir(w, a.dir);
  if (!dir) return `No such folder in your working folder: ${String(a.dir ?? '')}`;
  const named = typeof a.bot === 'string' && a.bot.trim() ? a.bot.trim() : null;
  const bot = named ? bots.list().find((b) => b.name === named) ?? null : null;
  if (named && !bot) return `No bot has the name ${named}.`;
  if (needsPlan(task)) return 'Not run: a dry run runs code, so it waits until the user approves your plan.';
  // What runs is what was there when the user said yes: files changed while the card was open are refused.
  const before = botWatch.digest(dir);
  const ok = await askTool(workers, w, BOT_DRY_RUN_TOOL, { dir, ...(named ? { bot: named } : {}) });
  if (ok.behavior === 'deny') return `Not run. ${ok.message}`;
  if (workers.currentTask(w)?.id !== task.id) return 'Not run: your task ended while the card was open.';
  let now: string | null = null;
  try { now = botWatch.digest(dir); } catch { /* gone */ }
  if (now !== before) return 'Not run: the draft changed while the card was open. Ask again.';
  const r = await botWatch.trial(bot?.id ?? null, dir, false, task.repo);
  return JSON.stringify(r, null, 2);
}

/** propose_bot: checks the draft and what it is for, keeps a copy, and asks the user on a card. */
export function propose(w: Worker, task: Task | null, a: { dir?: unknown; name?: unknown; repo?: unknown; job?: unknown; bot?: unknown }): string {
  if (task?.role !== 'bot-builder') return notBuilder;
  const dir = draftDir(w, a.dir);
  if (!dir) return `No such folder: ${String(a.dir ?? '')}`;
  return makeProposal(dir, a, { workerId: w.id, taskId: task.id });
}

/** The card for a draft folder, from a builder (or an e2e hook); what the tool answers. */
export function makeProposal(dir: string, a: { name?: unknown; repo?: unknown; job?: unknown; bot?: unknown }, by: { workerId: string | null; taskId: string | null }): string {
  const draft = botWatch.draft(dir);
  if ('error' in draft) return `Not proposed: ${draft.error}`;
  const repo = typeof a.repo === 'string' ? store.repo(a.repo)?.name ?? a.repo : a.repo;
  const input = proposeInput({ ...a, repo }, bots.list(), store.data.repos.map((r) => r.name));
  if ('error' in input) return `Not proposed: ${PROPOSE_ERRORS[input.error]}`;
  const prev = input.botId ? botWatch.approved(input.botId) : null;
  // The card is made from the staged copy, and its hash kept: Approve installs exactly what the card shows (T-0321).
  let staged: string;
  try { staged = botWatch.stage(dir, uid()); } catch (e) { return `Not proposed: ${(e as Error).message}`; }
  const shown = botWatch.draft(staged);
  const long = 'error' in shown ? null : shown.files.find((f) => f.text.length > BOT_FILE_MAX);
  if ('error' in shown || long) {
    fs.rmSync(staged, { recursive: true, force: true });
    return `Not proposed: ${'error' in shown ? shown.error : `${long!.name} is longer than ${BOT_FILE_MAX} characters, more than the card shows; make it shorter.`}`;
  }
  const sha256 = botWatch.digest(staged);
  // One open proposal per bot: a newer one replaces it, and another proposer hears so (T-0321).
  for (const d of store.data.decisions.filter((x) => x.source === 'bot' && x.status === 'pending' && x.bot?.name === input.name)) {
    withdraw(d.id);
    if (d.workerId && d.workerId !== by.workerId) tellProposer(d, `[Bot approval] Your proposal of ${input.name} v${d.bot!.version} was replaced by a newer one${by.workerId ? ` from ${by.workerId}` : ''}; the user no longer sees it.`);
  }
  const cut = (s: string) => (s.length > BOT_FILE_MAX ? `${s.slice(0, BOT_FILE_MAX)}\n…` : s);
  const kept = input.botId ? botWatch.secretNames(input.botId) : [];
  const version = botWatch.nextVersion(input.name);
  const bot: BotProposal = {
    botId: input.botId, name: input.name, repo: input.repo, job: input.job, version, from: prev?.version ?? null, dir: staged, sha256,
    rows: proposalRows(prev?.manifest ?? null, shown.manifest),
    files: shown.files.map((f) => {
      const before = prev?.files.find((x) => x.name === f.name)?.text;
      return { name: f.name, before: before === undefined ? null : cut(before), after: f.text };
    }),
    secrets: shown.manifest.secrets.map((name) => ({ name, set: kept.includes(name) })),
    cli: missingClis(shown.manifest.requires, process.env),
  };
  createDecision({
    source: 'bot', workerId: by.workerId, taskId: by.taskId, title: t('bot.proposal', { name: input.name, v: version }), detail: input.job,
    code: null, options: [{ label: ALLOW }], questionKey: null, bot,
  });
  return `Proposed ${input.name} v${version} for approval. End your turn with your report; the user's answer comes as a "[Bot approval]" message.`;
}

const PROPOSE_ERRORS: Record<string, string> = {
  name: 'name must be lower-case letters, digits and "-" (up to 40).',
  taken: 'a bot has that name already; to change it, pass bot: "<its name>" instead of name.',
  repo: 'repo is not a registered repository (list them with the user or the Dispatcher).',
  job: 'job is empty: say in a sentence what the bot does.',
  bot: 'no bot has that name.',
};

/** The answer goes to the Worker that proposed, or to the Dispatcher when that Worker moved on (proposalListener). */
function tellProposer(d: Decision, text: string) {
  const w = d.workerId ? store.worker(d.workerId) ?? null : null;
  if (w && proposalListener(w, workers.currentTask(w)?.id ?? null, d.taskId) === 'worker') {
    workers.send(w.id, 'dispatcher', text).catch((e) => log.warn('bot approval not sent', (e as Error).message));
    return;
  }
  store.pushUpdate(`An answer for ${d.workerId ?? 'a bot builder'} (${d.taskId ?? 'no task'}), which has moved on: ${text}`);
}

/** The staged copy is still what the card showed. */
function unchanged(p: BotProposal): boolean {
  try { return !!p.sha256 && botWatch.digest(p.dir) === p.sha256; } catch { return false; }
}

/**
 * Approved: the bot (made now when it is new) gets the staged copy as its next version. Throws when it cannot, with
 * a reason for the builder, in English (T-0321).
 */
function install(p: BotProposal): number {
  if (!unchanged(p)) throw new Error('the proposed files changed after the card was made');
  const id = p.botId;
  const b = id ? bots.get(id) : undefined;
  if (id && !b) throw new Error(`the bot ${p.name} was removed while the card waited`);
  // The card compared with the version in use then; one rolled back or replaced since would get files it never showed.
  if (b && (b.watch?.version ?? null) !== p.from) throw new Error(`${p.name} is at ${b.watch ? `v${b.watch.version}` : 'no version'} now, not the v${p.from} the card compared with`);
  if (id) return botWatch.install(id, p.dir).version;
  if (bots.list().some((x) => x.name === p.name)) throw new Error(`a bot named ${p.name} was made while the card waited; propose with bot: "${p.name}"`);
  const made = bots.add({ name: p.name, repo: p.repo, job: p.job, permission: 'auto', telegram: true, template: 'custom', triggers: [] }).id;
  try {
    const v = botWatch.install(made, p.dir).version;
    p.botId = made;
    return v;
  } catch (e) {
    // Not half made: a bot with no script would take the name from the builder's next try.
    bots.remove(made);
    throw e;
  }
}

/** The answer to a proposal: installed or not, the staged copy goes, and the Worker hears it. */
export function startBotBuild() {
  // With the state unread (store.readOnly `locked`) its open cards are not known: none of their copies may go.
  if (store.readOnly?.why !== 'locked') botWatch.sweepStaged(store.data.decisions.filter((d) => d.source === 'bot' && d.status === 'pending' && d.bot).map((d) => d.bot!.dir));
  onDecisionSettled((d, answered) => {
    const p = d.bot;
    if (d.source !== 'bot' || !p) return;
    const approved = answered && d.answer === ALLOW;
    if (approved) {
      try { p.installed = install(p); } catch (e) { p.error = (e as Error).message; log.warn('bot proposal not installed', p.name, p.error); }
    }
    // A copy that cannot go now (a folder open elsewhere on Windows) is swept at the next start; the answer still goes.
    try { if (botWatch.isStaged(p.dir)) fs.rmSync(p.dir, { recursive: true, force: true }); } catch (e) { log.warn('staged proposal not removed', p.dir, (e as Error).message); }
    store.changed();
    if (!answered || !d.workerId) return;
    const reason = approved || d.answer === DENY ? null : d.answer;
    tellProposer(d, proposalReply({ name: p.name, version: p.installed ?? p.version, approved, reason, error: p.error }));
  });
}

/**
 * A builder task from the window (the new-bot dialog's Builder, or "fix with the builder" on a bot): the request, the
 * bot it changes with its latest failures, and the builder's rules.
 */
export async function buildBot(request: string, repo: string, botId: string | null): Promise<{ id: string; worker: string | null }> {
  const text = request.trim();
  if (!text) throw new Error(t('bot.err.request'));
  const bot = botId ? bots.get(botId) ?? null : null;
  const name = store.repo(bot?.repo ?? repo)?.name;
  if (!name) throw new Error(t('bot.err.repo'));
  const fails = bot ? botWatch.runs(bot.id, 10).filter((r) => r.error).slice(0, 3).map((r) => `${r.at} ${r.error}: ${r.stderr.slice(-400)}`).join('\n') : '';
  const prompt = builderPrompt(text, bot ? { name: bot.name, version: bot.watch?.version ?? null, job: bot.job, trouble: fails || null } : null);
  const { task, worker } = await createTask({ title: builderTitle(text), prompt, kind: 'other', repo: name, role: 'bot-builder', ...(bot ? { bot_id: bot.id } : {}) });
  store.handout(assignedEvent(task, worker, false), task.id);
  store.pushUpdate(`The user asked the bot builder for ${bot ? `a change to the bot ${bot.name}` : 'a new bot'} as ${task.id}${worker ? ` on ${worker.id}` : ''}.`);
  return { id: task.id, worker: worker?.id ?? null };
}

/** The pending proposal behind a card. */
function proposal(id: string): BotProposal {
  const d = store.data.decisions.find((x) => x.id === id && x.source === 'bot' && x.status === 'pending');
  if (!d?.bot) throw new Error(t('err.noItem'));
  return d.bot;
}

/** A dry run of the proposed files from the card, as the builder's own. */
export async function trialProposal(id: string) {
  const p = proposal(id);
  if (!unchanged(p)) return { error: t('bot.err.proposalChanged') };
  return botWatch.trial(p.botId, p.dir, true, p.repo);
}

/** The proposed files' folder. */
export function proposalDir(id: string): string {
  return proposal(id).dir;
}
