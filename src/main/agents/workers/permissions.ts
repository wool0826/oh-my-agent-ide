import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { accounts } from '../../accounts';
import { isAttached, readPath } from '../../attachments';
import { createDecision, waitFor } from '../../decisions';
import { t } from '../../i18n';
import { loadSettings } from '../../settings';
import { store } from '../../store';
import { nowIso, oneLine } from '../../util';
import type { CodexApproval, CodexDecision } from '../codexSession';
import { connectorToolLabel } from '../connectors';
import { ALWAYS_ASK_PREFIX, alwaysAskRule, awayAct, selfMergeGate } from '../permissions';
import { effectivePermit, permitPasses, unsurePermit } from '../../../shared/ollamaPermit';
import { summarizeTool } from '../session';
import type { WorkerManager } from '../workers';
import { askCause, permissionPurpose, permissionReason } from '../../../shared/askWhy';
import { needsGuess, permissionBrief, shellBrief } from '../../../shared/brief';
import { guessWhy } from '../permissionGuess';
import { type GrantScope, answerLabel, grantScope, hasGrant, permissionOptions, withGrant, withoutGrant } from '../../../shared/grants';
import { turnDecisions } from '../../../shared/inbox';
import { withPermission } from '../../../shared/retro';
import { runsCommand, shellOf } from '../../../shared/shellWords';
import { setStatus } from '../../../shared/taskStatus';
import { ALLOW, ALLOW_TASK, DENY, GRANT_USED, type Decision, type Task, type Worker, type WorkerStatus } from '../../../shared/types';
import { type AwayAct, awayDenied, awayLocked } from '../../../shared/awayMode';
import { BOT_DRY_RUN_TOOL } from '../../../shared/botBuild';
import { botToolGate, serverBot } from '../../../shared/botMcp';
import { readOnlyGate } from '../../../shared/readOnly';
import { botWatch } from '../../botWatch';
import { reviewPlan } from './plans';
import { answerQuestions } from './questions';

/** How much of a command the record of a used rule keeps: a card shows all of it, but this one was never on a card. */
const MARK_MAX = 1200;

/** An action an allow-for-this-task rule let through, kept with the task's permission decisions. */
function grantUsed(task: Task, code: string) {
  const cut = code.length > MARK_MAX ? `${code.slice(0, MARK_MAX)}…` : code;
  task.permissions = withPermission(task.permissions, { at: nowIso(), answeredAt: null, code: cut, answer: GRANT_USED });
}

/** The user took back an "Allow for this task": that kind of action is asked about again. */
export function revokeGrant(m: WorkerManager, taskId: string, key: string) {
  const task = store.task(taskId);
  if (!task?.grants?.length) return;
  task.grants = withoutGrant(task.grants, key);
  if (task.workerId) store.log(task.workerId, 'event', t('log.grantRevoked'));
  store.changed();
}

/** The user is away and the call is a locked kind of action: an "Allow for this task" does not let it through. */
function lockedAway(w: Worker, tool: string, input: unknown): boolean {
  return !!store.data.away?.on && (tool === BOT_DRY_RUN_TOOL || awayLocked(awayAct(tool, input, w.cwd)));
}

/**
 * What "Allow for this task" would cover for this call, or null when it is not offered: an always-ask
 * rule is asked every time, and so are a shell line that deletes (brief.ts) and a call whose kind cannot be named.
 */
export function taskScope(m: WorkerManager, task: Task | null, tool: string, input: unknown): GrantScope | null {
  if (!task || alwaysAskRule(tool, input, loadSettings().askOff)) return null;
  if (shellOf(tool) && shellBrief(t, tool, input).tags.includes('delete')) return null;
  return grantScope(tool, input);
}

/** A command or a file change a Codex Worker needs a yes for: the same decision card a Claude Worker's permission gets. */
export function codexApproval(m: WorkerManager, w: Worker) {
  return async (req: CodexApproval, signal?: AbortSignal): Promise<CodexDecision> => {
    const task = m.currentTask(w);
    // Codex names the shell it starts; a PowerShell line is read as PowerShell reads it.
    const tool = req.kind === 'command' ? (req.shell === 'powershell' ? 'PowerShell' : 'Bash') : 'Edit';
    const input = req.kind === 'command' ? { command: req.command } : { file_path: req.files.join(', ') };
    // Away checks each file of a change on its own.
    const awayInput = req.kind === 'command' ? input : { files: req.files };
    // Its own PR merged by hand (T-0537): declined without a card; request_merge is the way.
    const self = await selfMergeGate(tool, input, () => m.selfMergeOf(w));
    if (self) { store.log(w.id, 'event', t('log.selfMergeRefused')); return 'decline'; }
    const prev = awaitDecision(m, w, task);
    // Whole, however long (T-0603): what the end of a line does is part of what is asked.
    const code = req.kind === 'command' ? `$ ${req.command}` : req.files.join('\n');
    // One file names a folder; several files are asked about each time.
    const scope = taskScope(m, task, tool, req.kind === 'command' ? input : req.files.length === 1 ? { file_path: req.files[0] } : {});
    if (task && scope && hasGrant(task, scope.key) && !lockedAway(w, tool, awayInput)) {
      grantUsed(task, code);
      decided(m, w, task, prev);
      store.log(w.id, 'event', t('log.grantUsed', { what: scope.label }));
      return 'accept';
    }
    try {
      const rule = alwaysAskRule(tool, input, loadSettings().askOff);
      // Codex's own reason for the call is the why; it asks because its approval policy says so.
      const reason = permissionReason(t, { who: w.id, task, tool, input, rule });
      const act: AwayAct = awayAct(tool, awayInput, w.cwd);
      const { ans, dec } = await askPermission(m, w, {
        source: 'permission', workerId: w.id, taskId: task?.id ?? null,
        title: req.kind === 'command' ? t('perm.bash') : t('perm.files'),
        detail: '',
        code,
        options: permissionOptions(scope),
        questionKey: null,
        reason,
        purpose: permissionPurpose(t, { steps: task?.steps, said: m.said.get(w.id), input }),
        brief: permissionBrief(t, { tool, input, rule, steps: task?.steps, said: m.said.get(w.id), asked: reason.why, reason: req.reason }),
      }, act, signal);
      if (!dec.away) store.log(w.id, 'user', `${oneLine(code, 140)} → ${answerLabel(t, ans)}`);
      if (ans === ALLOW_TASK && task && scope) task.grants = withGrant(task.grants, scope);
      if (ans === ALLOW || ans === ALLOW_TASK) return 'accept';
      // A decline carries no words: why Away refused it goes to the turn as a note.
      if (dec.away) void (m.sessions.get(w.id) as { steer?: (text: string) => Promise<boolean> } | undefined)?.steer?.(`About "${oneLine(code, 140)}": ${awayDenied(dec.away)}`);
      return 'decline';
    } catch {
      return 'decline';
    } finally {
      decided(m, w, task, prev);
    }
  };
}

/**
 * Put a permission card up and wait for the answer. A card with no why of the Worker's own asks the small model for
 * one in the background (decision 318); the card does not wait for it.
 */
async function askPermission(m: WorkerManager, w: Worker, d: Parameters<typeof createDecision>[0], act: AwayAct, signal?: AbortSignal): Promise<{ ans: string; dec: Decision }> {
  if (signal?.aborted) throw new Error('aborted');
  // Away mode may settle it as it comes in (main/away.ts): then there is no card and nothing to guess.
  const dec = createDecision(d, act);
  if (dec.status === 'pending' && needsGuess(dec.brief)) {
    const task = dec.taskId ? store.task(dec.taskId) : null;
    guessWhy(dec.id, { task: task?.title ?? null, step: dec.brief?.step ?? null, said: m.said.get(w.id) ?? null, call: dec.code ?? dec.title });
  }
  return { ans: await waitFor(dec.id, signal), dec };
}

/** What a Worker hears when a permission is refused: the user's no or words, or the no given while the user is away. */
function denied(ans: string, dec: Decision): string {
  if (dec.away) return awayDenied(dec.away);
  return ans === DENY ? 'The user denied this action. Find another way, or skip it if it is not needed.' : `The user denied this and said: ${ans}`;
}

/** The Worker asks the user something: it and its task wait. Returns the status to go back to. */
export function awaitDecision(m: WorkerManager, w: Worker, task: Task | null): WorkerStatus {
  const prev = w.status;
  w.status = 'waiting';
  if (task) setStatus(task, 'waiting');
  store.changed();
  return prev;
}

/** A decision was answered or withdrawn: back to work, unless another card holding up this Worker's turn is still open. */
export function decided(m: WorkerManager, w: Worker, task: Task | null, prev: WorkerStatus) {
  if (!turnDecisions(store.data.decisions, w.id).length) {
    if (w.status === 'waiting') w.status = prev === 'waiting' ? 'running' : prev;
    if (task && task.status === 'waiting') setStatus(task, 'running');
  }
  store.changed();
}

export function permissionHandler(m: WorkerManager, w: Worker): CanUseTool {
  return async (toolName, input, opts) => {
    // A report-only task (T-0345): anything but a read is refused without a card (readOnlyHook refuses the same first).
    const rule = m.readOnlyOf(w);
    const ro = rule.readOnly ? readOnlyGate(toolName, input, rule.botRead) : null;
    if (ro) return { behavior: 'deny', message: ro.deny };
    // Its own PR merged by hand (T-0537): refused, as selfMergeHook does first.
    const self = await selfMergeGate(toolName, input, () => m.selfMergeOf(w));
    if (self) return { behavior: 'deny', message: self.deny };
    if (toolName === 'AskUserQuestion') return answerQuestions(m, w, input, opts.signal);
    if (toolName === 'ExitPlanMode') return reviewPlan(m, w, input, opts.signal);
    // The app's own tools (recall, tell_dispatcher) change nothing in the worktree; in plan mode too. bot_dry_run runs
    // code: it asks inside the tool (askTool), for Claude and Codex Workers alike.
    if (toolName.startsWith('mcp__oma__')) return { behavior: 'allow', updatedInput: input };
    // A bot server's tool its Tools tab has off, or a server of no bot of the task (T-0344): refused without a card. An
    // allowed one is asked as any other tool (botToolHook refuses the same before the permission mode is applied).
    const gate = toolName.startsWith('mcp__bot-') ? botToolGate(toolName, botWatch.allowedTools(serverBot(m.currentTask(w)))) : null;
    if (gate) return { behavior: 'deny', message: gate.deny };
    // Files the user attached may be read without asking.
    const rp = readPath(toolName, input);
    if (rp && isAttached(rp)) return { behavior: 'allow', updatedInput: input };
    if (ollamaPasses(m, w, toolName, input) || unsurePasses(m, w, toolName, input, opts)) return { behavior: 'allow', updatedInput: input };
    return askTool(m, w, toolName, input, opts);
  };
}

/** The Worker's session is in its normal mode, not planning. It is read from cfg (unset is auto); with no session, no. */
function autoMode(m: WorkerManager, w: Worker): boolean {
  const s = m.sessions.get(w.id) as { cfg?: { permissionMode?: string } } | undefined;
  return !!s?.cfg && (s.cfg.permissionMode ?? 'auto') === 'auto';
}

/** Claude Code's own reason for asking; the always-ask hook's is ours, and the rule says it better. */
const ccReason = (reason?: string) => (reason?.startsWith(ALWAYS_ASK_PREFIX) ? null : reason);

/**
 * On a Claude account: auto mode handed the call over only because it was unsure, and the user switched that card off
 * (T-0717, askUnsure): it goes ahead, kept in the task's permission record. While Away is on, Away's rules decide it.
 */
function unsurePasses(m: WorkerManager, w: Worker, toolName: string, input: Record<string, unknown>, opts: { decisionReason?: string; blockedPath?: string }): boolean {
  if (store.data.away?.on || accounts.get(w.accountId)?.provider === 'ollama' || !autoMode(m, w)) return false;
  const { askOff, askUnsure } = loadSettings();
  const rule = alwaysAskRule(toolName, input, askOff);
  const cause = askCause({ rule, blockedPath: opts.blockedPath, decisionReason: ccReason(opts.decisionReason) });
  if (!permitPasses(unsurePermit(cause, askUnsure), toolName, input, !!rule)) return false;
  const task = m.currentTask(w);
  if (task) grantUsed(task, summarizeTool(toolName, input, Infinity));
  store.log(w.id, 'event', t('log.unsureAllowed', { what: summarizeTool(toolName, input) }));
  store.changed();
  return true;
}

/**
 * On an Ollama account, outside plan mode: the call goes ahead without a card under the task's permission choice, else
 * its account's (T-0403, shared/ollamaPermit.ts). An always-ask rule and a kind of action locked while away still ask.
 */
export function ollamaPasses(m: WorkerManager, w: Worker, toolName: string, input: Record<string, unknown>): boolean {
  const acc = accounts.get(w.accountId);
  if (acc?.provider !== 'ollama' || lockedAway(w, toolName, input) || !autoMode(m, w)) return false;
  const permit = effectivePermit(m.currentTask(w)?.ollamaPermit, acc.ollamaPermit);
  return permitPasses(permit, toolName, input, !!alwaysAskRule(toolName, input, loadSettings().askOff));
}

/**
 * The user's yes for one call, on a permission card: an allow-for-this-task rule lets it through (not a locked kind of
 * action while away); else the Worker and its task wait for the card's answer.
 */
export async function askTool(m: WorkerManager, w: Worker, toolName: string, input: Record<string, unknown>,
  opts: { signal?: AbortSignal; decisionReason?: string; blockedPath?: string; description?: string } = {}): Promise<{ behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string }> {
  const task = m.currentTask(w);
  // Allowed for this task already: the same kind of action goes ahead, with a line in the conversation.
  const scope = taskScope(m, task, toolName, input);
  if (task && scope && hasGrant(task, scope.key) && !lockedAway(w, toolName, input)) {
    grantUsed(task, summarizeTool(toolName, input, Infinity));
    store.log(w.id, 'event', t('log.grantUsed', { what: scope.label }));
    store.changed();
    return { behavior: 'allow', updatedInput: input };
  }
  const prev = awaitDecision(m, w, task);
  try {
    const cc = ccReason(opts.decisionReason);
    const rule = alwaysAskRule(toolName, input, loadSettings().askOff);
    // On an Ollama server auto mode is off (shared/ollama.ts sessionMode): the card says so, not that it was unsure.
    const noAuto = accounts.get(w.accountId)?.provider === 'ollama';
    const reason = permissionReason(t, { who: w.id, task, tool: toolName, input, rule, blockedPath: opts.blockedPath, decisionReason: cc, impact: opts.description, noAuto });
    const { ans, dec } = await askPermission(m, w, {
      source: 'permission', workerId: w.id, taskId: task?.id ?? null,
      title: runsCommand(toolName, input) ? t('perm.bash') : t('perm.tool', { tool: connectorToolLabel(toolName) ?? toolName.replace(/^mcp__\w+__/, '') }),
      detail: '',
      // Whole, however long (T-0603): what the end of a line does is part of what is asked.
      code: summarizeTool(toolName, input, Infinity),
      options: permissionOptions(scope),
      questionKey: null,
      reason,
      purpose: permissionPurpose(t, { steps: task?.steps, said: m.said.get(w.id), input }),
      brief: permissionBrief(t, { tool: toolName, input, rule, steps: task?.steps, said: m.said.get(w.id), asked: reason.why }),
    }, awayAct(toolName, input, w.cwd), opts.signal);
    if (!dec.away) store.log(w.id, 'user', `${summarizeTool(toolName, input)} → ${answerLabel(t, ans)}`);
    if (ans === ALLOW_TASK && task && scope) task.grants = withGrant(task.grants, scope);
    if (ans === ALLOW || ans === ALLOW_TASK) return { behavior: 'allow', updatedInput: input };
    return { behavior: 'deny', message: denied(ans, dec) };
  } catch {
    return { behavior: 'deny', message: 'The request was cancelled.' };
  } finally {
    decided(m, w, task, prev);
  }
}
