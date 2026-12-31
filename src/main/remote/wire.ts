// The phone's messages into the app (decision 250): the owner's updates from the link go to Inbound, which hands
// words to the Dispatcher as a turn from the phone and answers commands from the board. Called once at boot.
import path from 'node:path';
import { powerMonitor } from 'electron';
import { dispatcher } from '../agents/dispatcher';
import { store } from '../store';
import { log } from '../log';
import { t } from '../i18n';
import { inboxButtons, inboxText, statusButtons, statusText } from '../../shared/remoteChat';
import { connectedMessage, decisionNews, platformName } from '../../shared/remoteNotice';
import { Inbound } from './inbound';
import { outbox } from './bridge';
import { notSentNote } from '../../shared/tgAttach';
import { telegram } from './telegramLink';
import { onDecisionEdited, onDecisionSettled, stepDecision } from '../decisions';
import { sendParts, userAnswer } from '../ipc/decisions';
import { remoteChoices, shownAnswer } from '../../shared/remoteDecision';
import { rerunTask } from '../ipc/workers';
import { openOnScreen } from '../notify';
import { automations } from '../automations';
import { bots } from '../bots';
import { TG_FILE_MAX } from '../../shared/remoteFile';
import { hourMinute } from '../../shared/clockText';
import { paths } from '../paths';
import { dropRemoteFiles, saveRemoteFile } from './files';

/** Update ids kept: as many as the poller remembers (remote.ts Seen). */
const SEEN_MAX = 200;

export function wireRemote() {
  const remote = () => (store.data.remote ??= {});
  const waiting = () => store.data.decisions.filter((d) => d.status === 'pending').length;
  outbox.waiting = waiting;
  const seenList = () => (remote().telegramSeen ??= []);
  const inbound = new Inbound({
    say: t,
    now: Date.now,
    toDispatcher: (text, replyTo, files, msg) => {
      outbox.replyHint = msg;
      dispatcher.send(text, files, replyTo, 'telegram');
      return { held: dispatcher.holding };
    },
    pressReply: (id, n, msg) => {
      const was = outbox.replyHint;
      outbox.replyHint = msg;
      const sent = dispatcher.pressReply(id, n, 'telegram');
      if (!sent) outbox.replyHint = was;
      return sent ? { held: dispatcher.holding } : null;
    },
    stop: async () => {
      const was = dispatcher.busy;
      await dispatcher.stop();
      return was;
    },
    lock: () => telegram.setPrefs({ requests: false, buttons: false }),
    requests: () => telegram.prefs().requests,
    buttons: () => telegram.prefs().buttons,
    files: () => telegram.prefs().files,
    fetchFile: async (file) => saveRemoteFile(path.join(paths().data, 'telegram'), file.name, await telegram.download(file.fileId, TG_FILE_MAX)),
    dropFiles: (files) => dropRemoteFiles(path.join(paths().data, 'telegram'), files),
    level: () => telegram.prefs().level,
    answer: (text, to, buttons) => { outbox.answer(text, to, buttons); },
    decision: (id) => store.data.decisions.find((d) => d.id === id) ?? null,
    answerDecision: (id, ans) => userAnswer(id, ans, 'telegram'),
    stepDecision: (id, act) => stepDecision(id, act),
    sendParts: (id) => sendParts(id, 'telegram'),
    redrawDecision: (msg, d) => {
      const task = d.taskId ? store.data.tasks.find((x) => x.id === d.taskId) : undefined;
      outbox.redrawDecision(msg, decisionNews(d, [], task?.repo ?? null));
    },
    ack: (id, text) => { void telegram.ack(id, text); },
    clearButtons: (id) => outbox.clearButtons(id),
    refOf: (id) => outbox.sent.get(id),
    stepShown: (id) => outbox.steps.get(id),
    statusText: () => statusText(t, { dispatcherBusy: dispatcher.busy, workers: store.data.workers, tasks: store.data.tasks, decisions: store.data.decisions, at: hourMinute(new Date()) }),
    statusButtons: () => statusButtons(t, { waiting: waiting(), busy: dispatcher.busy }),
    redraw: (id, text, buttons) => { outbox.redraw(id, text, buttons); },
    inboxButtons: () => inboxButtons(t, store.data.decisions),
    showDecision: (id) => {
      const d = store.data.decisions.find((x) => x.id === id);
      if (d?.status !== 'pending') return false;
      const task = d.taskId ? store.data.tasks.find((x) => x.id === d.taskId) : undefined;
      return outbox.tell(decisionNews(d, remoteChoices(t, d), task?.repo ?? null), { again: true });
    },
    open: (task) => openOnScreen(task),
    runBot: (name) => {
      if (!name) {
        const names = bots.list().filter((b) => b.telegram && !b.paused).map((b) => b.name);
        return names.length ? t('tg.r.bots', { names: names.join(', ') }) : t('tg.r.noBots');
      }
      try { return t('bot.ran', { name: bots.runNamed(name, true).name }); } catch (e) { return (e as Error).message; }
    },
    autoOff: (id) => {
      const a = automations.list().find((x) => x.id === id);
      if (!a) return null;
      automations.setEnabled(id, false);
      return a.title;
    },
    retry: async (task) => (await rerunTask(task, 'again', null, [], 'The user (from the phone)')).id,
    write: (text, ref) => { outbox.prompt(text, ref); },
    connectedText: () => connectedMessage(t, platformName(process.platform), telegram.prefs()),
    inboxText: () => inboxText(t, store.data.decisions),
    seen: {
      has: (id) => seenList().includes(id),
      add: (id) => {
        const l = seenList();
        l.push(id);
        if (l.length > SEEN_MAX) l.splice(0, l.length - SEEN_MAX);
        store.changed();
      },
    },
    waiting: {
      load: () => [...(remote().telegramHeld ?? [])],
      save: (list) => { remote().telegramHeld = [...list]; store.changed(); },
    },
    flush: () => { try { store.flush(); } catch (e) { log.warn('telegram flush', (e as Error).message); } },
  });
  telegram.inbound = (u) => inbound.handle(u);
  // Files that did not go with a message (T-0573): a line the Dispatcher reads with its next turn, waking nothing.
  outbox.onUnsent = (skipped, about) => { const note = notSentNote(skipped, about); if (note) store.pushUpdate(note); };
  // After sleep the poll starts over at once instead of waiting on a connection that is gone.
  powerMonitor.on('resume', () => { void telegram.resume(); });
  // Answered or withdrawn anywhere: its message on the phone loses its buttons (decision 251).
  onDecisionSettled((d, answered) => outbox.settle(d.id, answered ? shownAnswer(t, d, d.answer ?? '') : null));
  // A card the Dispatcher changed (update_decision): its message on the phone shows the new version.
  onDecisionEdited((d) => outbox.revise(decisionNews(d, remoteChoices(t, d), d.taskId ? store.task(d.taskId)?.repo ?? null : null)));
  // Update ids count per bot: another bot, or none, starts them over.
  telegram.onForget = () => {
    const r = remote();
    r.telegramSeen = [];
    r.telegramHeld = [];
    inbound.forget();
    store.changed();
  };
  telegram.syncPoll();
}
