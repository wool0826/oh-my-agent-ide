// The Dispatcher's session: which agent runs it, when a new one starts (a new day, the other agent's model, a new
// system prompt) and what it reports back (split from dispatcher.ts, T-0588).

import { AgentSession, type SessionEvents } from '../session';
import { ARTIFACT_TOOLS, connectorAllowedTools } from '../connectors';
import { CodexSession } from '../codexSession';
import { codexToolsFrom, type SdkToolDef } from '../codexTools';
import { codexClient } from '../../codex/client';
import { applyPreset } from '../../../shared/preset';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { bots } from '../../bots';
import { loops } from '../../loops';
import { botNotifies } from '../../../shared/bots';
import { paths } from '../../paths';
import { loadSettings } from '../../settings';
import { tellRemote } from '../../remote/bridge';
import { limitResetText, t } from '../../i18n';
import { nowIso, oneLine, today } from '../../util';
import { artifactCommentLine } from '../../../shared/artifactComment';
import { hasSpend } from '../../../shared/spend';
import { overlapNote } from '../../../shared/overlap';
import { FakeSession } from '../fakeSession';
import { fakeMode } from '../../fake';
import { dispatcherIdleAt, dispatcherWindow, kTokens, modelWindow } from '../../../shared/context';
import { DISPATCHER_COMPACT } from '../../../shared/compactInstructions';
import { recapChat } from '../../../shared/recap';
import { type RunDone } from '../../../shared/autoRuns';
import { isNoopReply } from '../../../shared/noopReply';
import { userPicks } from '../../../shared/skills';
import { boardServer, boardTools } from '../board/list';
import { sleepWhenDone } from '../board/app';
import { CardError } from './cards';
import { systemPrompt } from './prompt';
import { assignedEvent, createTask } from './tasks';
import type { Dispatcher } from '../dispatcher';

/** Automations whose turn ended: each one's result card to the phone. `stopped`: the user stopped it. */
function tellRuns(done: RunDone[], bad: 'stopped' | 'failed' | null = null) {
  // A loop goes on from here (T-0686): it has its own lines, not a card for every step.
  for (const d of done) if (d.loop) loops.turnEnded(d.id, bad ?? (d.ok ? 'ok' : 'failed'));
  // A bot keeps its triggers' runs (T-0339).
  for (const d of done) if (d.bot) bots.recordRun(d.bot, d);
  // A bot's run goes to the phone only when the bot is set to (T-0317); a question asked at the computer stays there (T-0347).
  for (const d of done) if (!d.ask && !d.loop && botNotifies(d.bot, bots.list())) tellRemote({ type: 'auto', ...d });
}

/** What the Dispatcher's session reports, whichever agent runs it. */
export function sessionEvents(disp: Dispatcher): SessionEvents {
  const d = store.data.dispatcher;
  return {
    onInit: (sid) => { d.sessionId = sid; store.changed(); },
    onAccount: (id) => { d.accountId = id; store.changed(); },
    // A turn with nothing to say answers NOOP, which is not shown (also when the user spoke mid-turn).
    onText: (text) => {
      // An automation's run still records it as its result, as before.
      if (isNoopReply(text)) { if (!disp.auto) disp.runs.text(text); return; }
      const item = disp.said(text, disp.replyTo);
      disp.linkTurn(item.id, null);
      disp.runs.text(text);
      // An automation's turn goes to the phone as its result card, not as an answer.
      disp.answered(item, disp.remoteTurn && !disp.runs.active);
    },
    onTurnEnd: (r) => {
      // A session reports its turn's end before the error or the stop it ended in (onStatus).
      const bad = disp.stopping ? 'stopped' : r.isError ? 'failed' : null;
      disp.turnReplied(!bad);
      disp.turnCards = [];
      disp.turnMsgs = [];
      disp.turnWords = r.queued ? disp.queuedWords ?? '' : '';
      disp.queuedWords = undefined;
      disp.request.end(!!r.queued);
      // With more input queued, another turn follows: it answers what was queued.
      if (r.queued) {
        tellRuns(disp.runs.end(true, true), bad);
        if (disp.queuedReply !== undefined) { disp.replyTo = disp.queuedReply; disp.queuedReply = undefined; }
        if (disp.queuedRemote !== undefined) { disp.remoteTurn = disp.queuedRemote; disp.queuedRemote = undefined; }
        return;
      }
      disp.replyTo = null;
      disp.queuedReply = undefined;
      disp.remoteTurn = false;
      disp.queuedRemote = undefined;
      tellRuns(disp.runs.end(true, false), bad);
      if (!r.internal) {
        if (disp.auto && disp.autoActed) disp.autoTurns += 1;
        disp.auto = false;
        disp.autoActed = false;
      }
      // News that came during the turn gets its own.
      if (disp.wakeDue) disp.wake();
    },
    onTool: (_n, summary) => { disp.statusText = summary; store.changed(); },
    onArtifactComment: (e) => store.event(artifactCommentLine(t, e), e.phase === 'end' ? { k: 'replied', alt: !e.replied } : { k: 'comment', title: e.comment.excerpt || undefined }),
    onContext: (n) => { d.contextTokens = n; store.changed(); },
    onWindow: (n) => { d.window = n; store.changed(); },
    onModelWindow: (real, asked) => { d.modelWindow = modelWindow(d.modelWindow, real, asked); store.changed(); },
    onSpend: (turn, session) => {
      d.sessionSpend = session;
      loops.spent(disp.turnLoop(), turn.costUsd);
      if (hasSpend(turn)) store.dispatcherSpent(turn);
      else store.changed();
    },
    // By hand, after a turn at the size picked in Settings, or by Claude Code mid-turn: all shown in the chat.
    onCompact: (e) => {
      if (e.phase === 'start') disp.statusText = t('st.compacting');
      else {
        disp.statusText = '';
        if (e.phase === 'done') store.event(t('ev.compacted', { a: kTokens(e.from), b: kTokens(e.to) }), { k: 'compacted', note: `${kTokens(e.from)} → ${kTokens(e.to)}` });
        else store.event(t('ev.compactFailed', { msg: oneLine(e.error, 200) }), { k: 'compactFailed', title: oneLine(e.error, 200) }, { kind: 'error' });
      }
      store.changed();
    },
    onStatus: (st, text) => {
      // The turn the user stopped ends here, in an error or not: shown as stopped, as a Worker's is.
      const stopped = st !== 'busy' && disp.stopping;
      if (stopped) {
        disp.stopping = false;
        store.event(t('ev.dispatcherStopped'), { k: 'dStopped' });
        tellRuns(disp.runs.end(false, false), 'stopped');
        disp.queuedReply = undefined;
        disp.queuedRemote = undefined;
        disp.auto = false;
        disp.autoActed = false;
      } else if (st === 'error') {
        store.event(t('err.dispatcher', { msg: text }), { k: 'dError', title: oneLine(text, 200) }, { kind: 'error' });
        // Cut off by a usage limit, the turn goes on after the reset and answers its automations then.
        if (disp.cutOff) disp.runs.park();
        else tellRuns(disp.runs.end(false, false));
        disp.queuedReply = undefined;
        disp.queuedRemote = undefined;
        // A session that died mid-turn ends no turn, so an automatic one is over here.
        disp.auto = false;
        disp.autoActed = false;
      }
      if (stopped || st === 'error') { disp.request.end(false); disp.turnReplied(false); }
      if (st !== 'busy') disp.statusText = '';
      // The preset goes with the turns of the message it came with, not with a later turn (a report, a wake).
      if (st !== 'busy') disp.preset = null;
      // What waited for this turn to end (input behind a bot's turn, the next bot run) goes once it has settled.
      if (st !== 'busy') setImmediate(() => disp.nextTurn());
      // Queued turns follow each other without an idle between them: the clock runs from the first.
      disp.busyAt = st === 'busy' ? disp.busyAt ?? nowIso() : null;
      store.changed();
    },
    onLimited: () => {
      disp.cutOff = true;
      // What it said already does not wait for the reset to reach the phone.
      disp.turnReplied(false);
      store.event(t('ev.limitPaused', { time: limitResetText(accounts.nextFreeAt(disp.provider)) }), { k: 'limitPaused', note: limitResetText(accounts.nextFreeAt(disp.provider)) });
    },
  };
}

export function open(disp: Dispatcher): AgentSession | CodexSession | FakeSession | null {
  const d = store.data.dispatcher;
  const provider = disp.provider;
  // A conversation cannot move between Claude Code and Codex: after the model changed sides, a new one starts.
  const switched = (d.provider ?? 'claude') !== provider;
  const freshDay = d.date !== today() || switched;
  // A turn under way is never cut: the new session starts with the first message after it (a new day, a new
  // system prompt or the other agent's model).
  const keep = !freshDay && !disp.stale;
  // Between turns on an account switched off in Settings it moves to another; with none on, the message waits.
  if (disp.session && !disp.session.closed && (keep || disp.session.busy)) return disp.session.ready(false) ? disp.session : null;
  if (disp.session) disp.session.close();
  disp.stale = false;
  disp.memoryRead();
  // Fake agent mode: the Dispatcher follows the script in the user's message; "@fake task" makes a task as create_task does.
  if (fakeMode()) {
    // Accounts a test gave it hold it at their limit as they hold a real session (T-0339).
    if (accounts.list().length && accounts.wait(provider)) return null;
    const fake = new FakeSession({
      label: 'Dispatcher', model: loadSettings().dispatcherModel, cwd: paths().home, accountId: null, resume: d.sessionId,
      createTask: async (a) => {
        const args = applyPreset(a, disp.preset);
        const owner = disp.taskBot(undefined);
        if ('error' in owner) throw new Error(owner.error);
        const { task, worker: w, reused } = await createTask({ ...args, by_kind: true, picked_skills: userPicks(args.picked_skills, a.skills, disp.userSkills), bot_id: owner.bot, loop_turn: disp.turnLoop(), turn_request: disp.request.now }, (x) => disp.sayScope(x.scope ?? null));
        disp.acted();
        store.handout(assignedEvent(task, w, !!reused), task.id);
        return `${task.id} ${w ? `assigned to ${w.id}` : 'queued with no Worker yet'}.${overlapNote(task, task.overlaps ?? [], store.data.tasks)}`;
      },
      decide: (a) => { try { disp.postDecision(a); } catch (e) { if (!(e instanceof CardError)) throw e; } },
      recard: (a) => {
        const open = store.data.decisions.filter((x) => x.source === 'dispatcher' && x.status === 'pending').at(-1);
        if (open) disp.editCard({ decision_id: open.id, ...a });
      },
      suggest: (r) => { disp.suggestReplies(r); },
      settle: (answers) => {
        const c = store.data.chat.filter((x) => x.replies).at(-1);
        if (c) disp.closeReplies(c.id, answers);
      },
      sleep: (on) => sleepWhenDone(on, disp.remoteTurn),
      board: async (name, args) => {
        const x = boardTools(disp).find((y) => y.name === name);
        const r = x ? await x.handler(args as never, {}) : null;
        return r ? r.content.map((c) => ('text' in c ? c.text : '')).join('') : 'No such tool.';
      },
    }, disp.sessionEvents());
    disp.session = fake;
    store.changed();
    return fake;
  }
  const own = accounts.get(d.accountId);
  const model = accounts.modelFor(loadSettings().dispatcherModel);
  const acc = own && own.provider === provider && accounts.isFree(own.id, model) ? own : accounts.pick(undefined, provider, model);
  if (!acc) return null;
  d.provider = provider;
  if (freshDay) {
    // Said in the chat, and the new session hears how the earlier conversation ended.
    if (d.sessionId) {
      const recap = recapChat(store.data.chat);
      disp.carry = recap ? `[Earlier conversation] ${switched ? 'The Dispatcher model changed' : 'A new day started'}, so this is a new session. The end of the earlier conversation, for context (tasks and Workers are as the board tools show them now):\n${recap}` : null;
      store.event(t(switched ? 'ev.dispatcherNewModel' : 'ev.dispatcherNewDay'), { k: 'newChat' });
    }
    d.sessionId = null;
    d.sessionSpend = null;
    d.date = today();
    d.contextTokens = 0;
  }
  const events = disp.sessionEvents();
  const s = provider === 'chatgpt' ? new CodexSession({
    label: 'Dispatcher',
    model: loadSettings().dispatcherModel,
    cwd: paths().home,
    instructions: systemPrompt(true),
    accountId: acc.id,
    resume: d.sessionId,
    spent: d.sessionSpend,
    effort: loadSettings().dispatcherEffort,
    tools: codexToolsFrom(boardTools(disp) as unknown as SdkToolDef[]),
    // The Dispatcher reads and hands out work; it changes nothing itself, and has nobody to ask.
    sandbox: 'read-only',
    approvalPolicy: 'never',
  }, events, codexClient()) : new AgentSession({
    label: 'Dispatcher',
    model: loadSettings().dispatcherModel,
    cwd: paths().home,
    systemAppend: systemPrompt(),
    accountId: acc.id,
    resume: d.sessionId,
    spent: d.sessionSpend,
    mcpServers: { board: boardServer(disp) },
    // Artifact appears only once the account has it; claude.ai connectors are MCP servers, not in this list.
    tools: ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', ...(loadSettings().claudeConnectors ? ARTIFACT_TOOLS : [])],
    connectors: loadSettings().claudeConnectors,
    allowedTools: connectorAllowedTools(loadSettings().claudeConnectors, loadSettings().artifactAutoReply),
    additionalDirectories: [paths().repos],
    effort: loadSettings().dispatcherEffort,
    // Both by the size picked in Settings, read anew: a change holds from the next message, in the same conversation.
    compactAt: () => dispatcherIdleAt(loadSettings().dispatcherCompactAt, provider),
    contextWindow: () => dispatcherWindow(loadSettings().dispatcherCompactAt, provider),
    compactInstructions: DISPATCHER_COMPACT,
    // The Dispatcher only has read-only tools, including for attached files.
    canUseTool: async (_name, input) => ({ behavior: 'allow', updatedInput: input }),
  }, events);
  disp.session = s;
  store.changed();
  return s;
}
