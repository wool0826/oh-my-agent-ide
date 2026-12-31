// What every screen shares: the state the window holds, the bridge to the main process, text, small HTML helpers, scrolling, paging and sound.
/* eslint-disable @typescript-eslint/no-explicit-any -- IPC answers are typed by the caller (call<T>), any by default. */
import { hourMinute } from '../../shared/clockText';
import { nameParts } from '../../shared/middleName';
import { NOTES } from '../../shared/sounds';
import { toastLife, toastSpot } from '../../shared/popup';
import type { AppState, ChatItem, ClaudeInfo, DiffView, MemoryFile, MemoryHit, Mention, MentionKind, ModelList, MessagePreset, Task, Worker, WorkerLogItem, SoundName, Lang } from '../../shared/types';
import { splitMentions } from '../../shared/mentions';
import { currentTask } from '../../shared/currentTask';
import type { SideView } from '../../shared/side';
import type { Bookmark } from '../../shared/bookmarks';
import type { DiffLayout } from '../../shared/diffView';
import type { Pair } from '../../shared/split';
import type { TermView } from '../../shared/terminal';
import type { PtyView } from '../../shared/pty';
import { tr, type Key } from '../../shared/i18n';
import { modelLabel as labelFor } from '../../shared/models';
import { linkify } from '../../shared/linkify';
import { mdHtml } from '../../shared/markdown';
import { drawnChildren, nodesOf, ownedAnchor, patchHtml, patchNodes, placeNodes } from './patch';
import { copyBtnHtml } from './copy';
import { diffCodeBody, diffCodeHead } from './chatDiff';
import { isDiffLang } from '../../shared/diffText';
import { type DiffNote } from '../../shared/diffComment';
import { type Issue } from '../../shared/issues';
import { parseReply, replyExcerpt, withReply, type Reply } from '../../shared/reply';
import { SIDE_WHO } from '../../shared/side';
import { slotsUsed, waitsForSlot } from '../../shared/slots';
import { pauseAction } from '../../shared/pause';
import { restoreScroll, saveScroll } from '../../shared/scroll';
import { endsTopHold, firstPage, isUpKey } from '../../shared/paging';
import { endTop, type View as ThreadView } from '../../shared/trayRoom';
import { type NavDir, type View, type WorkerFilter } from '../../shared/history';
import { ms } from './sidebar';
import { refsHtml } from './taskRef';
import { keepThreadFocus } from './thread';
import { SettingsSaves } from '../../shared/settingsSaves';
import { countsAsAct, receive, type Held, type Part, type StateMsg } from '../../shared/stateSync';
import { INS_TABS, type InsTab } from '../../shared/insRail';
import { focusSelectors } from '../../shared/focusKey';
import { FILE_DAYS_KEY, storedFileDays } from '../../shared/fileList';
import { ddCls, iconBtnCls, type CtlPlace } from '../../shared/controlSize';
import type { UiNews } from '../../shared/uiValues';

declare global {
  interface Window {
    ide: {
      platform: string;
      call<T = any>(channel: string, ...args: unknown[]): Promise<T>;
      onState(fn: (msg: StateMsg) => void): void;
      onWorkerLog(fn: (id: string, item: WorkerLogItem) => void): void;
      onSideState(fn: (v: SideView) => void): void;
      onTermState(fn: (v: TermView) => void): void;
      /** The real terminal (main/pty.ts). */
      onPtyState(fn: (v: PtyView) => void): void;
      onPtyData(fn: (id: string, d: string, end: number) => void): void;
      ptySend(what: 'write', id: string, d: string): void;
      ptySend(what: 'resize', id: string, cols: number, rows: number): void;
      ptySend(what: 'drawn', id: string, n: number): void;
      onDecisionAlert(fn: (loud: boolean) => void): void;
      /** A task-end notification was clicked: show that task's result card. */
      onOpenResult(fn: (taskId: string) => void): void;
      onOpenDecision(fn: (id: string) => void): void;
      onUsageOpen(fn: () => void): void;
      /** A resource reading (main/resources.ts, T-0390). */
      onResSample(fn: (p: unknown) => void): void;
      /** A task ended and may sound: play the task-end sound. */
      onDoneAlert(fn: () => void): void;
      /** Back or Forward from the OS (mouse side buttons and Back keys arrive as app commands on Windows and Linux). */
      onNav(fn: (dir: NavDir) => void): void;
      /** Ctrl/Cmd+W, caught by the window before the page (shared/closeKey.ts). */
      onCloseKey(fn: () => void): void;
      /** The UI values changed (main/uiValues.ts, T-0760): applied, reset or taken back. */
      onUiValues(fn: (news: UiNews) => void): void;
      /** A zoom key while the file viewer has the pointer or the focus (T-0506): 1 in, -1 out, 0 back to 100%. */
      onViewerZoom(fn: (d: number) => void): void;
      /** The window entered or left full screen (macOS hides the traffic lights then). */
      onFullScreen(fn: (on: boolean) => void): void;
      voicePcm(id: string, pcm: ArrayBuffer): void;
      onVoicePartial(fn: (id: string, p: { done: string; pending: string }) => void): void;
      onVoiceModel(fn: (v: unknown) => void): void;
      pathForFile(f: File): string;
    };
  }
}

export const ide = window.ide;

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

export const isMac = ide.platform === 'darwin';

export let S: AppState | null = null;

/** Sets `S` from another module, which cannot assign to an import. */
export function setS(v: AppState | null) { S = v; }

/** The numbered state last taken from the main process (shared/stateSync.ts). */
let taken: Held | null = null;
/** The settings this window is saving: an older state that arrives meanwhile does not take them back (T-0898). */
const saves = new SettingsSaves();
let reread: ((msg: StateMsg) => void) | null = null;
let asking = false;
/** The newest message missed while the whole state was on its way. */
let behind = 0;

/**
 * Reads a state message from the main process: the state to draw and the parts that changed (null: all of them), or
 * null when it brings nothing to draw. After a missed message the whole state is asked for again; `again` reads it.
 */
export function readState(msg: StateMsg, again: (msg: StateMsg) => void): { state: AppState; parts: Set<Part> | null } | null {
  reread = again;
  const r = receive(taken, msg);
  if (r.step === 'resync') { behind = Math.max(behind, msg.seq); askWholeState(); }
  if (r.step !== 'take') return null;
  taken = { seq: r.held.seq, state: saves.over(r.held.state, r.held.seq) };
  return { state: taken.state, parts: r.parts };
}

/**
 * Asks the main process for the whole state: after a missed message, and after a call that failed, since the window
 * may have changed its copy before the call (a setting) and parts that did not change are not sent again.
 */
function askWholeState() {
  const back = reread;
  if (asking || !back) return;
  asking = true;
  void ide.call<StateMsg>('state:full').then(back, () => {}).finally(() => {
    asking = false;
    // One missed while it was on its way that is newer than what it brought: ask once more.
    if (taken && behind > taken.seq) askWholeState();
  });
}

export const lang = (): Lang => S?.settings.language ?? 'en';

export const t = (key: Key, vars?: Record<string, string | number>) => tr(lang(), key, vars);

/** A yes/no kept in this window's storage; false when storage is not available. */
export function stored(key: string) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}

/** A text kept in this window's storage; null when there is none or storage is not available. */
export function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function store(key: string, on: boolean) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* not kept */ }
}

/** The right sidebar's items, in the rail's order (shared/insRail.ts). */
export { INS_TABS, type InsTab };

import type { Pane } from '../../shared/settingsPanes';

export type { Pane };

export const ui = {
  // The screen fields (Screen in shared/history: view, wSel, wOpen, wTab, repoSel, memSel, wFilter, pair):
  // a user navigation changes them through go(), so Back and Forward can retrace it.
  view: 'chat' as View,
  wSel: null as string | null,
  wOpen: false,
  wFilter: null as WorkerFilter | null,
  /** The second Worker pane beside the selected one (item 15A): its Worker, its tab, its side. */
  pair: null as Pair | null,
  repoSel: null as string | null,
  /** The bot whose home the Bots view shows (T-0317); not a history field, the view keeps the last one picked. */
  botSel: null as string | null,
  /** Bot Home's tab (T-0315): overview, runs or script; a bot without a script shows its overview. */
  botTab: 'overview',
  /** The Repositories view's add form is open in its right panel, and whether an add is under way (a clone can take minutes). */
  repoAdd: false,
  repoAdding: false,
  /** Why the last add failed, shown in the form until the next try. */
  repoAddError: '',
  memSel: null as string | null,
  /** The memory files; null until the first list came. */
  memFiles: null as MemoryFile[] | null,
  /** What could not be read: the list, or the open file's text. */
  memFail: { list: false, file: false },
  memHits: null as MemoryHit[] | null,
  /** The query memHits answer, and how many hits it has in all (they load a page at a time). */
  memQ: '',
  memTotal: 0,
  /** The open memory file's text as it is in the editor, and whether it holds edits not saved yet. */
  memText: '' as string,
  memDirty: false,
  /** The open file as the editor took it from disk: a save keeps what came into the file since (memory:write). */
  memBase: '' as string,
  /** The open file's text has come; the editor is read-only until then, so nothing typed is lost to the read. */
  memLoaded: false,
  /** Tidy on the open file (T-0393): being written, or its text in the editor with what the editor held before it. */
  memTidy: null as { path: string; busy?: boolean; before?: string } | null,
  aaSel: null as string | null,
  /** The selected decision card in the inbox (it takes the keys), and the pending ids it was chosen among. */
  decSel: null as string | null,
  decIds: [] as string[],
  /** The decision just answered from its card: once it is gone, the focus goes to the next card. */
  decAnswered: null as { id: string; at: number } | null,
  aaEdit: null as string | null,
  sugEdit: null as string | null,
  /** Each Worker's loaded conversation: lines logFrom to the end of its log (decision 85). */
  logs: new Map<string, WorkerLogItem[]>(),
  logFrom: new Map<string, number>(),
  /** Chat items older than the state's snapshot, loaded with chat:page as the reader scrolls up. */
  chatOlder: [] as ChatItem[],
  /** The id of the first chat item the thread shows, and of the first item known to have none before it. */
  chatFrom: null as string | null,
  chatEndAt: null as string | null,
  /** Threads loading their page before ('chat', or a Worker id). */
  loadingOlder: new Set<string>(),
  /** How many items each "Show more" list shows, by list key (moreBtn). */
  pages: new Map<string, number>(),
  undo: [] as { kind: 'result' | 'auto'; ids: string[] }[],
  /** Request cards the user opened or folded against their default (by their request; ui/handouts.ts). */
  handToggled: new Set<string>(),
  /** Task scopes the user opened in a request card, as "request/task" (ui/handouts.ts). */
  scopeOpen: new Set<string>(),
  /** Folded event bursts the user opened (by their first line; shared/chatEvents.ts). */
  evOpen: new Set<string>(),
  /** Inbox results whose summary is shown in full. */
  resOpen: new Set<string>(),
  lastChatKey: '',
  lastLogKey: '',
  settingsShown: false,
  pane: 'accounts' as Pane,
  attach: { chat: [] as string[], ws: [] as string[] },
  /** The chat composer is in shell mode ("!" typed first): Enter runs the line (ui/shell.ts). */
  shell: false,
  /** Where "!" lines run: a repository's name, or '' for the IDE home. */
  shellRepo: localStorage.getItem('oma.shellRepo') ?? '',
  /** Or a Worker's worktree, by the Worker's id ('' for none): it wins over shellRepo while that Worker is there. */
  shellWt: localStorage.getItem('oma.shellWt') ?? '',
  /** Shell run blocks shown with all their kept lines. */
  shellOpen: new Set<string>(),
  /** stderr stretches opened past their first line (G2): "<run id>:<first line number>". */
  errOpen: new Set<string>(),
  langApplied: '' as string,
  fontApplied: '' as string,
  accKey: '' as string,
  accMenu: null as string | null,
  /** The Worker whose open menu (item 3A) is showing. */
  openMenu: null as string | null,
  accRename: null as string | null,
  accRemove: null as string | null,
  setQ: '',
  version: '',
  claude: null as ClaudeInfo | null,
  accKind: 'token' as 'token' | 'login' | 'chatgpt',
  /** Open status groups and rows in Settings: a group's id, or `group:row` (ui/status.ts). */
  statusOpen: new Set<string>(),
  wTab: 'chat' as 'chat' | 'changes',
  diffs: new Map<string, DiffView | 'loading' | null>(),
  /** Files folded or opened by hand ("wid:path" → open); the rest are open until marked seen (item 10A). */
  diffFold: new Map<string, boolean>(),
  /** Files marked seen, per Worker, by shared/diffView.ts seenKey; big files expanded on request; the file J/K is on. */
  diffSeen: new Map<string, Set<string>>(),
  diffBig: new Set<string>(),
  diffFocus: null as { wid: string; path: string } | null,
  diffLayout: (localStorage.getItem('oma.diffLayout') === 'split' ? 'split' : 'unified') as DiffLayout,
  /** Review comments not sent yet, and the comment being written: its line and what is typed so far. Both per Worker. */
  diffNotes: new Map<string, DiffNote[]>(),
  diffDraft: new Map<string, { path: string; at: number; code: string; text: string }>(),
  /** Open issues per repository, read when its inspector first shows them. */
  issues: new Map<string, Issue[] | 'loading' | { error: string }>(),
  /** The checkpoint the Changes tab is asking about before it puts the files back. */
  ckptAsk: null as { wid: string; ref: string; at: string; label: string } | null,
  /** The task whose Merge button is asking "Merge it?", and when each task's Merge was confirmed (by task id). */
  mergeAsk: null as string | null,
  mergeSent: new Map<string, number>(),
  /** Plan cards whose full plan is unfolded below the summary, by decision id. */
  planOpen: new Set<string>(),
  /** Open folds of decision cards, as "<fold>:<decision id>": more (details), cmd (the whole command), reply (the text field). */
  decOpen: new Set<string>(),
  /** Queued tasks whose request is shown in full on the Worker view's waiting card. */
  qOpen: new Set<string>(),
  /** A waiting task with no Worker yet whose card the Worker view shows (T-0146). */
  qSel: null as string | null,
  models: { models: [], fetchedAt: null, error: null } as ModelList,
  modelsLoading: false,
  restartAsk: false,
  /** The left sidebar is a rail of glyphs, and the right one is hidden (kept across launches). */
  sideMin: stored('oma.sideMin'),
  insMin: stored('oma.insMin'),
  /** A narrow window (I1, shared/panelWidth narrowLayout): the right sidebar is a drawer over the chat, the left one a
   *  rail. While so, sideMin and insMin are not kept: the stored choice comes back once the window is wide again. */
  drawer: false,
  rail: false,
  /** The sidebar's Bots section is folded to its heading and a dot a bot (T-0317, kept across launches). */
  botsFold: stored('oma.botsFold'),
  /** The chat view's right sidebar shows the inbox or the memos; the memo being edited, and the one asked about before deleting. */
  /** The message being answered in each composer; the Worker's is dropped when another Worker is opened. */
  reply: { chat: null as Reply | null, ws: null as (Reply & { wid: string }) | null },
  insTab: 'inbox' as InsTab,
  /** The Files tab: what is typed in its search (ui/files.ts). */
  filesQ: '',
  /** Its days (YYYY-MM-DD) the user opened or folded, kept across restarts (T-0581); with a search, the ones folded since it was typed, which are not kept. */
  fileDays: storedFileDays(readStored(FILE_DAYS_KEY)),
  fileFolds: new Set<string>(),
  /** Bookmarks (ui/marks.ts): the list from main, what is typed in the tab's search, and the message opened from it (ringed). */
  marks: [] as Bookmark[],
  marksQ: '',
  markHit: null as { box: 'chat' | 'ws'; src: string } | null,
  /** The selected memo in the right sidebar (ui/panes.ts). */
  memoSel: null as string | null,
  /** The selected saved script ('new': the add form), and the one being edited (ui/scripts.ts). */
  scriptSel: null as string | null,
  scriptEdit: null as string | null,
  /** The preset chips over the chat composer, sent with its next message (shared/preset.ts). */
  presetChat: null as MessagePreset | null,
  /** The same over the Worker composer, per Worker (T-0550): its skills go with the next message to that Worker. */
  presetWs: new Map<string, MessagePreset>(),
  /** The "@" chips over each composer (decision 7C), the one Backspace chose (-1: none), and whether "+N" is open. */
  mentions: { chat: [] as Mention[], ws: [] as Mention[] },
  mentionSel: { chat: -1, ws: -1 },
  mentionOpen: { chat: false, ws: false },
  memoEdit: null as string | null,
  memoDel: null as string | null,
  /** The last chat item and Worker log length already drawn; what comes after them is new. */
  chatSeen: null as string | null,
  logSeen: null as { wid: string; n: number } | null,
  /** Asking before cancelling queued tasks: one task, or the whole queue. */
  cancelAsk: null as { ids: string[]; all: boolean } | null,
  /** The in-app confirm dialog for archiving a Worker or removing a repository; no OK label: it only explains. */
  confirmAsk: null as { title: string; body: string; ok: string | null; action: 'archive' | 'repo-remove' | 'ctx-clear' | 'pty-close' | 'revert'; id: string } | null,
  /** Open decisions the user chose to send a normal message past, and the ones the Worker composer has shown (M7). */
  decAsMessage: new Set<string>(),
  /** Workers whose composer passes each message on to the Dispatcher too (T-0219), until it is turned off (T-0550). */
  wFwd: new Set<string>(),
  decSeen: new Set<string>(),
  /** The decision the Worker composer's strip names right now, which a send answers. */
  decShown: null as { wid: string; id: string } | null,
  /** Workers whose Stop was sent and has not come back yet: their Stop button waits. */
  stopping: new Set<string>(),
  // Tasks whose Pause or Resume is on its way (T-0494), so the button is not pressed twice.
  pausing: new Set<string>(),
  /** Why the last send from a composer, or a new memo failed; shown until it is dismissed or sent again (L8). */
  sendErr: { chat: '', ws: '' } as Record<'chat' | 'ws', string>,
  formErr: { memo: '', script: '' } as Record<'memo' | 'script', string>,
};

/* ---------- helpers ---------- */

export function esc(s: unknown) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Escaped one-line text with `code` spans, for summaries written by agents. */
export function inline(s: unknown) {
  return esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

/**
 * The Reply button of an agent's message. `box` is the composer the reply is written in; `task` files the reply under
 * that report; `src` names the message, so it is ringed while it is being answered. Empty for a message with no text.
 */
export function replyBtn(box: 'chat' | 'ws', who: string, text: string, task?: string, src?: string) {
  const quote = replyExcerpt(text);
  if (!quote) return '';
  return `<button class="rbtn" data-action="reply" data-box="${box}" data-who="${esc(who)}" data-quote="${esc(quote)}"${task ? ` data-task="${esc(task)}"` : ''}${src ? ` data-src="${esc(src)}"` : ''} data-tip="${t('chat.reply')}"${box === 'chat' ? ' data-tip-key="R"' : ''} aria-label="${t('chat.reply')}"><svg aria-hidden="true"><use href="#s-reply"/></svg></button>`;
}

/** An agent's bubble with the Reply button beside it (replyBtn). */
export function replyable(bubble: string, box: 'chat' | 'ws', who: string, text: string, task?: string, src?: string) {
  const btn = replyBtn(box, who, text, task, src);
  return btn ? `<div class="bline"${src ? ` data-src="${esc(src)}"` : ''}>${bubble}${btn}</div>` : bubble;
}

/** Whose message a quote is from, as shown: a side question's answer reads as one. */
export const whoLabel = (who: string) => (who === SIDE_WHO ? t('sq.from') : who);

/**
 * The quote card inside a composer while a reply is written: whose message, two lines of it, and a way out. The
 * message being answered is ringed in the thread (markReplyTarget).
 */
export function renderReply(box: 'chat' | 'ws') {
  if (box === 'ws' && ui.reply.ws && ui.reply.ws.wid !== ui.wSel) ui.reply.ws = null;
  const r = ui.reply[box];
  const el = $(box === 'chat' ? '#chat-reply' : '#ws-reply');
  el.hidden = !r;
  const x = r ? t(r.rerun ? (r.rerun.mode === 'copy' ? 'rerun.cancelCopy' : 'rerun.cancel') : 'reply.cancel') : '';
  el.innerHTML = r ? `${r.icon ? sym(r.icon) : ''}<b>${esc(whoLabel(r.who))}</b><span>${esc(r.quote)}</span>${closeBtn('reply-cancel', x, { place: 'field', attrs: ` data-box="${box}"` })}` : '';
  el.classList.toggle('has-icon', !!r?.icon);
  markReplyTarget(box);
}

/** Rings the message a composer's reply answers, wherever its thread draws it (`data-src`). */
export function markReplyTarget(box: 'chat' | 'ws') {
  const th = document.querySelector(box === 'chat' ? '#chat-thread' : '#ws-thread');
  if (!th) return;
  // The message answered, and the one a bookmark was opened at.
  const srcs = [ui.reply[box]?.src, ui.markHit?.box === box ? ui.markHit.src : undefined].filter((s): s is string => !!s);
  for (const el of th.querySelectorAll('.target')) if (!srcs.includes(el.getAttribute('data-src') ?? '')) el.classList.remove('target');
  for (const src of srcs) for (const el of th.querySelectorAll(`[data-src="${CSS.escape(src)}"]:not([data-action="reply"]):not([data-action="mark"])`)) el.classList.add('target');
}

/** The text to send from a composer, with the quote on top while a reply is open. The reply stays until the send succeeds. */
export function replyText(box: 'chat' | 'ws', text: string) {
  const r = ui.reply[box];
  return r ? withReply(r, text) : text;
}

/** A composer's last send failed, or it went (''): the error line above its text, until dismissed (L8). */
/** The composer on screen that takes files and voice: the chat's, or the open Worker's. None while Settings covers it. */
export const fileTarget = (): 'chat' | 'ws' | null => (ui.settingsShown ? null : ui.view === 'chat' ? 'chat' : ui.view === 'worker' && ui.wOpen && ui.wSel ? 'ws' : null);

export function setSendErr(box: 'chat' | 'ws', msg: string) {
  ui.sendErr[box] = msg;
  const el = document.getElementById(box === 'chat' ? 'chat-err' : 'ws-err');
  if (!el) return;
  el.hidden = !msg;
  el.innerHTML = msg ? `${sym('s-alert', 'c-error')}<span>${esc(t('err.notSent', { msg }))}</span>${closeBtn('send-err-x', t('err.dismiss'), { attrs: ` data-box="${box}"` })}` : '';
}

/** Agent markdown: code blocks, headings, lists, tables, bold, italics, links, line breaks (shared/markdown.ts). */
export function md(src: string) {
  return refsHtml(mdHtml(src, codeHead, codeBody, codeClass));
}

/**
 * The bar over a code block in a message: its language and a copy button (actions/chat.ts, code-copy), keyed by its code. A
 * patch's bar has its counts and, when it is long, a fold button (ui/chatDiff.ts). A block with no language has no bar,
 * only the copy button over its code (`.code.bare`, T-0472).
 */
function codeHead(lang: string, code: string) {
  const copy = copyBtnHtml('code-copy', `code:${textKey(code)}`, t('shell.copy'), 'code-copy');
  if (!lang) return copy;
  const d = isDiffLang(lang) ? diffCodeHead(code, textKey(code)) : null;
  return `<div class="code-h"><span>${d ? d.label : esc(lang)}</span>${d?.fold ?? ''}${copy}</div>`;
}

/** A patch's lines in place of its plain code (T-0367). */
const codeBody = (lang: string, code: string) => (isDiffLang(lang) ? diffCodeBody(code) : null);
const codeClass = (lang: string, code: string) => {
  const d = isDiffLang(lang) ? diffCodeHead(code, textKey(code)) : null;
  return d ? `dcode${d.open ? '' : ' shut'}` : lang ? '' : 'bare';
};

/** A short key for a text (FNV-1a), the same each time it is drawn. */
function textKey(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}${s.length.toString(36)}`;
}

/**
 * What a reply quotes, at the top of its bubble: whose message and its first words. It goes back to the message
 * (goto-quote); a side question's answer has no message in the thread, so its quote only reads.
 */
export function quoteHtml(who: string, quote: string) {
  const inner = `<b>${esc(whoLabel(who))}</b><span>${esc(quote)}</span>`;
  return who === SIDE_WHO ? `<span class="bq">${inner}</span>` : `<button type="button" class="bq" data-action="goto-quote" data-who="${esc(who)}" data-quote="${esc(quote)}">${inner}</button>`;
}

/** A file name's start and end in a `.nm` box, which cuts the start with an ellipsis by the room it has (T-0238). */
export function nameHtml(name: string) {
  const [head, tail] = nameParts(name);
  return `<span class="nh">${esc(head)}</span>${tail ? `<span class="nt">${esc(tail)}</span>` : ''}`;
}

/** A file sent with a message, as a chip that shows it in its folder; its menu also copies the path (T-0230). */
export const sentChip = (f: string) => `<a class="fchip" tabindex="0" role="link" data-action="att-reveal" data-ctx="att" data-path="${esc(f)}" data-tip="${esc(f)}">${sym('s-doc')}<span class="fn nm">${nameHtml(base(f))}</span></a>`;

/**
 * A user message: plain text, with the "[Attached files]" block drawn by `files` (`sentFiles`: images as
 * thumbnails), or else as file chips.
 */
export function userText(text: string, files?: (paths: string[]) => string): string {
  const reply = parseReply(text);
  if (reply) return `${quoteHtml(reply.who, reply.quote)}${userText(reply.body, files)}`;
  // The "[Mentioned]" block is drawn as chips over the bubble (sentMentions).
  text = splitMentions(text).text;
  const i = text.indexOf('\n\n[Attached files]\n');
  if (i < 0) return refsHtml(linkify(esc(text)));
  const paths = text.slice(i).split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  return `${refsHtml(linkify(esc(text.slice(0, i))))}${files ? files(paths) : `<span class="sent-files">${paths.map(sentChip).join('')}</span>`}`;
}

/** The symbol of each kind of "@" chip. */
export const MENTION_ICON: Record<MentionKind, string> = { repo: 'e-repo', file: 's-doc', pr: 's-pr', task: 'e-started', worker: 's-person' };

/** A chip as it is drawn over the composer's text and over a sent message. */
export const mentionChip = (m: Pick<Mention, 'kind' | 'label'>, inner = '') => `${sym(MENTION_ICON[m.kind])}<span class="fn">${esc(m.label)}</span>${inner}`;

/** The chips a sent message's "[Mentioned]" block names, as a row over its bubble; nothing when it has none. */
export function sentMentions(text: string, preset?: MessagePreset): string {
  const { mentions } = splitMentions(parseReply(text)?.body ?? text);
  const pre = (preset?.skills ?? []).map((n) => `<span class="fchip skchip">${sym('s-bolt')}<span class="fn">/${esc(n)}</span></span>`).join('');
  const men = mentions.map((m) => `<span class="fchip mchip">${mentionChip(m)}</span>`).join('');
  if (!pre && !men) return '';
  return `<div class="sent-chips">${pre}${pre && men ? '<span class="chip-sep" aria-hidden="true"></span>' : ''}${men}</div>`;
}

export function oneLine(s: string, n = 120) {
  const x = String(s ?? '').replace(/\s+/g, ' ').trim();
  return x.length > n ? x.slice(0, n - 1) + '…' : x;
}

export function ic(kind: string, glyph = kind) {
  return `<span class="ic k-${kind}" aria-hidden="true"><svg><use href="#g-${glyph}"/></svg></span>`;
}

/** A switch (C20): the one markup of an on/off. `attrs`: its id, data-change, aria-label and the like. */
export const switchHtml = (on: boolean, attrs = '') => `<input class="switch" type="checkbox"${attrs}${on ? ' checked' : ''}>`;

/** A checkbox with the app's tick (C20). `attrs`: its data-change, value, aria-label, disabled and the like. */
/** A box named by its own aria-label (no row label around it) is a label itself, so its 24px hit area ticks it (T-0396 H15). */
export const checkHtml = (on: boolean, attrs = '') => {
  const tag = /(?<![\w-])aria-label=/.test(attrs) ? 'label' : 'span';
  return `<${tag} class="xck-w"><input type="checkbox" class="xck"${attrs}${on ? ' checked' : ''}><svg class="xck-t" aria-hidden="true"><use href="#s-tick"/></svg></${tag}>`;
};

/** The one spinner (C13): the sprite's arc, turning; it stops with reduced motion (--dur-spin is 0). */
export const spinner = () => '<svg class="sym spinner" aria-hidden="true"><use href="#s-spin"/></svg>';

/** Placeholder rows shown while a list is being read: grey bars where the rows will be. */
export function skel(n: number, kind: 'mini' | 'file') {
  const row = kind === 'mini' ? '<div class="mini skel" aria-hidden="true"><i></i><i></i></div>' : '<div class="skel file" aria-hidden="true"><i></i></div>';
  return row.repeat(n);
}

/** A label that starts a row starts with a capital. */
export const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A pill's tone as the attribute the stylesheet reads; none for the neutral pill. */
export const pillTone = (v: string) => (v ? ` data-tone="${v}"` : '');

export function sym(id: string, cls = '') {
  return `<svg class="sym ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
}

/** How an icon-only button looks: its place sets its size (shared/controlSize.ts, T-0433), `ghost` overrides the place's
 *  look, and `cls` adds a component's hook class (e.g. `row-act`, `ubtn`) that carries no shape of its own. */
// `off`: why the button cannot be used now, in its tooltip (T-0647); aria-disabled, so it can still be pointed at and focused.
export type IconBtnLook = { place?: CtlPlace; ghost?: boolean; cls?: string; attrs?: string; own?: boolean; off?: string };
/** Every icon-only button (UI audit C9): its name is its label and its tooltip. `action` may be '' when `attrs` routes it. */
export function iconButton(action: string, icon: string, label: string, o: IconBtnLook = {}) {
  // `own`: a control with a look of its own outside the button families (the composer's voice buttons).
  const name = o.off ? `${label} · ${o.off}` : label;
  const cls = o.own ? o.cls ?? '' : `${iconBtnCls(o.place, o.ghost)}${o.cls ? ` ${o.cls}` : ''}`;
  return `<button type="button"${cls ? ` class="${cls}"` : ''}${action ? ` data-action="${esc(action)}"` : ''} aria-label="${esc(name)}" data-tip="${esc(name)}"${o.off ? ' aria-disabled="true"' : ''}${o.attrs ?? ''}>${sym(icon)}</button>`;
}

/** A dropdown's trigger (UI audit C11): `face` (HTML) shows the value, the ↕ mark says it opens a list. `attrs` route
 *  it (data-dd, data-action); `tip` shows its name on hover where the face alone does not say what it sets. */
export const ddTrigger = (face: string, label: string, o: { attrs?: string; cls?: string; tip?: boolean; place?: CtlPlace } = {}) =>
  `<button type="button" class="${['dd-btn', ddCls(o.place), o.cls ?? ''].filter(Boolean).join(' ')}"${o.attrs ?? ''} aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}"${o.tip ? ` data-tip="${esc(label)}"` : ''}>${face}${sym('s-updown')}</button>`;

/** A close or remove ✕ (UI audit C10): one markup for all of them, sized by its place (a pane's head 32, a popup or
 *  row 28, inside a field or chip a 20 mark). `cls` adds a hook class. */
export const closeBtn = (action: string, label: string, o: { place?: CtlPlace; attrs?: string; cls?: string } = {}) =>
  iconButton(action, 's-x', label, { place: o.place, cls: `x-btn${o.cls ? ` ${o.cls}` : ''}`, attrs: o.attrs });

/** An error in a line of its own (UI audit C1): the alert mark, the text in the danger tone, announced. `html` is
 *  escaped by the caller; `tail` is what follows the text (a retry); `alert` false inside a box that is the alert. */
export const errLine = (html: string, cls = '', tail = '', alert = true) =>
  `<div class="err-line${cls && ` ${cls}`}"${alert ? ' role="alert"' : ''}>${sym('s-alert')}<span>${html}</span>${tail}</div>`;

export const locale = () => (lang() === 'ko' ? 'ko-KR' : 'en-US');

/** Short time for lists: the time today, the date before that. */
export function when(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? hourMinute(d)
    : d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}

export function hhmm(iso: string) {
  const d = new Date(iso);
  const time = hourMinute(d);
  if (d.toDateString() === new Date().toDateString()) return t('time.today', { t: time });
  return `${d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })} ${time}`;
}

export function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return t('time.now');
  if (m < 60) return t('time.min', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('time.hour', { n: h });
  return t('time.day', { n: Math.round(h / 24) });
}

/** "5m ago", and "just now" on its own: the word for under a minute already says when. */
export function agoText(iso: string) {
  const d = ago(iso);
  return d === t('time.now') ? d : t('time.ago', { d });
}

/**
 * How a time that reads differently as time goes by is shown: "5m", "5m ago" (agoText), a queued task's "Queued 5m
 * ago", or a list's time today and date before (when).
 */
export type AgoForm = 'ago' | 'text' | 'since' | 'when';
const agoIn = (form: AgoForm, iso: string) => (form === 'ago' ? ago(iso) : form === 'text' ? agoText(iso) : form === 'when' ? when(iso)
  : t('q.since', { t: Date.now() - Date.parse(iso) < 60_000 ? t('time.now') : t('time.ago', { d: ago(iso) }) }));

/**
 * A relative time in markup, marked so tickAges keeps its text current without drawing anything again (F3 of T-0384).
 * `tag`/`attrs`: the element it is, when the place already has its own (a `time` with a tooltip).
 */
export function agoHtml(iso: string, form: AgoForm = 'ago', tag = 'span', attrs = '') {
  return `<${tag} data-ago="${form}" data-at="${esc(iso)}"${attrs}>${esc(agoIn(form, iso))}</${tag}>`;
}

/** Writes every shown relative time again: its text only, so no element is replaced. */
export function tickAges(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-ago][data-at]').forEach((el) => {
    const text = agoIn(el.dataset.ago as AgoForm, el.dataset.at!);
    if (el.textContent !== text) el.textContent = text;
  });
}

export function k(n: number) { return `${Math.round(n / 1000)}K`; }

export function ring(frac: number) {
  const v = Math.max(0, Math.min(100, frac * 100)).toFixed(1);
  return `<svg class="ring" viewBox="0 0 20 20" aria-hidden="true"><circle class="trk" cx="10" cy="10" r="7.5"/><circle class="val" cx="10" cy="10" r="7.5" pathLength="100" stroke-dasharray="${v} 100" transform="rotate(-90 10 10)"/></svg>`;
}

/** A bar meter's `data-level` attribute: the same four steps as the rings; none while it is in the first one. */
export function meterLevel(v: number | null) {
  const l = v === null || v <= 30 ? '' : v <= 50 ? 'caution' : v <= 80 ? 'warn' : 'critical';
  return l ? ` data-level="${l}"` : '';
}

export function lv(v: number | null) {
  if (v === null) return 'lv-n';
  return v <= 30 ? 'lv-g' : v <= 50 ? 'lv-y' : v <= 80 ? 'lv-o' : 'lv-r';
}

export const pct = (v: number | null) => (v === null ? '–' : `${v}%`);

export function modelLabel(m: string) {
  return labelFor(m, ui.models.models);
}

export function acctLabel(id: string | null) { return S?.accounts.find((a) => a.id === id)?.label ?? '–'; }

export function prNum(url: string | null) { return url?.match(/\/pull\/(\d+)/)?.[1] ?? ''; }

/** Long paths and URLs keep their last segments, e.g. …/worktrees/demo/W-02. */
export function shortPath(p: string, keep = 3) {
  const sep = p.includes('\\') && !p.includes('/') ? '\\' : '/';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > keep + 1 ? `…${sep}${parts.slice(-keep).join(sep)}` : p;
}

export function base(p: string) { return p.split(/[\\/]/).filter(Boolean).pop() ?? p; }

export const task = (id: string | null | undefined) => (id ? S?.tasks.find((x) => x.id === id) ?? null : null);
/** The task a Worker is shown with: its open task, otherwise its latest (shared/currentTask.ts, as main picks it). */
export const workerTask = (w: Pick<Worker, 'taskIds'>) => currentTask(w, task);

export const worker = (id: string | null | undefined) => (id ? S?.workers.find((w) => w.id === id) ?? null : null);

export const taskStatus = (st: string) => t(`task.${st}` as Key);

/** Pause or Resume for a Worker's open task (T-0494, shared/pause.ts) as an icon button, or ''. */
export function pauseButton(w: Worker, o: IconBtnLook = {}) {
  const x = workerTask(w);
  const act = pauseAction(w, x);
  if (!act || !x) return '';
  const label = t(act === 'pause' ? 'wk.pauseWho' : 'wk.resumeWho', { id: w.id });
  const busy = ui.pausing.has(x.id) ? ' disabled aria-busy="true"' : '';
  return iconButton(`task-${act}`, act === 'pause' ? 'e-pause' : 's-play', label, { ...o, attrs: ` data-id="${esc(x.id)}"${busy}${o.attrs ?? ''}` });
}

/** What a queued task waits for: a free Worker slot ("Waiting for a slot 3/3") or a usage limit. */
export const queuedLabel = (x: Task) => (x.held ? (x.startAt ? t('st.sched', { time: hhmm(x.startAt) }) : t('st.held')) : waitsForSlot(x) ? t('st.slotWait', { n: slotsUsed(S!.tasks), max: S!.settings.maxWorkers }) : t('st.limitWait'));
/**
 * The task is open because its Worker needs the Dispatcher, not the user (decision 87): the turn ended, so the Worker
 * is idle, and the task keeps its slot.
 */

export const awaitsDispatcher = (x: Task | null | undefined) => {
  const w = x?.status === 'waiting' ? worker(x.workerId) : null;
  return !!w && w.status === 'idle' && !!w.request;
};

/** Failed because the user (or the Dispatcher) pressed Stop: shown apart from failures, never in red. */
export const stoppedTask = (x: Task | null | undefined) => x?.status === 'failed' && !!x.stopped;

export const taskLabel = (x: Task) => (x.status === 'queued' ? queuedLabel(x) : awaitsDispatcher(x) ? t('st.awaitDispatcher') : stoppedTask(x) ? t('task.stopped') : taskStatus(x.status));

export interface ToastAction { label: string; run: () => void }
/**
 * A toast that stays (C17): `id` names it, so a later call with the same id updates its text and its bar instead of
 * adding another; its bar runs out at `until` (a time; it does not go when the bar ends); `close` is its ✕ and what it does.
 */
export interface StickyToast { id: string; until?: number; close: ToastAction }

/** At most this many toasts at once; a newer one pushes the oldest out. */
const TOAST_MAX = 3;

/** A sticky toast's bar, run out at `until` from now; a new time starts a new bar. */
function stickyLife(el: HTMLElement, until: number) {
  el.dataset.until = String(until);
  const life = until - Date.now();
  el.querySelector(':scope > .life')?.remove();
  const bar = document.createElement('i');
  bar.className = 'life';
  bar.style.animationDuration = `${Math.max(0, life)}ms`;
  el.append(bar);
}

/** Takes away the toast named `id` (a sticky one), if it shows. */
export function dropToastId(id: string) {
  const el = document.getElementById(id);
  if (el) dropToast(el);
}

function dropToast(el: Element) {
  if (!el.isConnected || el.classList.contains('out')) return;
  el.classList.add('out');
  window.setTimeout(() => el.remove(), ms('--dur-base'));
}

/**
 * A short message over the composer. They stack, newest at the bottom, each on its own timer; `action` adds a button
 * (Undo). An error is announced at once and stays until it is dismissed. `glyph`: an ic kind before the text (done,
 * run, wait, err…), the same marks the rows use; an error toast takes `err`. `sticky`: one that stays until closed.
 */
export function toast(text: string, err = false, action?: ToastAction, glyph?: string, sticky?: StickyToast) {
  const box = $('#toasts');
  const kept = sticky ? document.getElementById(sticky.id) : null;
  // One closed a moment ago is still fading out: it gives up its id to a new one.
  if (kept?.classList.contains('out')) kept.removeAttribute('id');
  else if (kept) {
    kept.querySelector(':scope > span:not(.ic)')!.textContent = text;
    if (sticky?.until !== undefined && kept.dataset.until !== String(sticky.until)) stickyLife(kept, sticky.until);
    return;
  }
  // The same message again moves to the bottom instead of showing twice.
  for (const old of box.children) if (old.querySelector(':scope > span:not(.ic)')?.textContent === text) old.remove();
  const el = document.createElement('div');
  el.className = `toast${err ? ' err' : ''}`;
  if (err) el.setAttribute('role', 'alert');
  else if (sticky) el.setAttribute('role', 'status');
  if (sticky) { el.id = sticky.id; el.dataset.sticky = ''; }
  const msg = document.createElement('span');
  msg.textContent = text;
  if (glyph) el.insertAdjacentHTML('afterbegin', ic(glyph));
  el.append(msg);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm btn-ghost toast-act';
    b.textContent = action.label;
    b.addEventListener('click', () => { dropToast(el); action.run(); });
    el.append(b);
  }
  if (err || sticky) {
    const label = sticky?.close.label ?? t('toast.dismiss');
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'btn btn-icon btn-ghost ubtn toast-x';
    x.setAttribute('aria-label', label);
    x.dataset.tip = label;
    x.innerHTML = '<svg aria-hidden="true"><use href="#s-x"/></svg>';
    x.addEventListener('click', () => { dropToast(el); sticky?.close.run(); });
    el.append(x);
  }
  box.append(el);
  placeToasts();
  // Past the limit the oldest go first, the ones that stay (errors, sticky ones) last: they stay until dismissed.
  const stays = (c: Element) => c.getAttribute('role') === 'alert' || c.hasAttribute('data-sticky');
  const live = [...box.children].filter((c) => !c.classList.contains('out'));
  const byAge = [...live.filter((c) => !stays(c)), ...live.filter(stays)];
  for (const old of byAge.slice(0, Math.max(0, live.length - TOAST_MAX))) dropToast(old);
  if (sticky) { if (sticky.until !== undefined) stickyLife(el, sticky.until); return; }
  const life = toastLife(err, !!action);
  if (!life) return;
  // The bar along the bottom runs out as the toast's time does.
  const bar = document.createElement('i');
  bar.className = 'life';
  bar.style.animationDuration = `${life}ms`;
  el.append(bar);
  window.setTimeout(() => dropToast(el), life);
}

/** Stands the toasts above the composer in sight and the decisions tray over it (shared/popup toastSpot); Settings covers both. */
export function placeToasts() {
  const box = document.getElementById('toasts');
  if (!box) return;
  const span = (el: HTMLElement | null | undefined) => {
    if (!el?.offsetHeight) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, right: r.right };
  };
  const form = ui.settingsShown ? undefined : [...document.querySelectorAll<HTMLElement>('#chat-form, #ws-form')].find((f) => f.offsetParent);
  const tray = form?.querySelector<HTMLElement>(':scope > .dtray');
  const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-12')) || 12;
  const spot = toastSpot({ w: window.innerWidth, h: window.innerHeight }, span(form), tray && !tray.hidden ? span(tray) : null, gap, window.innerWidth * 0.7);
  box.style.bottom = spot ? `${spot.bottom}px` : '';
  box.style.left = spot ? `${spot.left}px` : '';
  box.style.maxWidth = spot ? `${spot.width}px` : '';
}

/** Reads a new agent message out to screen readers (#live), instead of making a whole thread a live region. */
export function announce(text: string) {
  const el = document.getElementById('live');
  if (!el || !text.trim()) return;
  el.textContent = '';
  // A change a moment later is read even when the text is the same as before.
  window.setTimeout(() => { el.textContent = oneLine(text, 300); }, 50);
}

/** The message of an error from the main process, without Electron's wrapping. */
export const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export async function call<T = any>(ch: string, ...args: unknown[]): Promise<T | undefined> {
  const r = await tryCall<T>(ch, ...args);
  if (r.ok) return r.v;
  toast(r.error, true);
  return undefined;
}

/** Like call(), but the caller shows the error where it belongs (L8): next to the text that was not sent. */
export async function tryCall<T = any>(ch: string, ...args: unknown[]): Promise<{ ok: true; v: T } | { ok: false; error: string }> {
  const save = ch === 'settings:save' ? saves.begin(args[0] as Partial<AppState['settings']>) : null;
  try {
    const v = await ide.call<T>(ch, ...args);
    if (save) saves.saved(save, (v as { seq: number }).seq);
    return { ok: true, v };
  } catch (e) {
    if (save) saves.failed(save);
    askWholeState();
    return { ok: false, error: errText(e) };
  }
}

/**
 * Draws a part of the window again by replacing its HTML and gives the focus back to the control that took the place of
 * the one focused in it (as renderAll does for the whole window), so a redraw the user did not ask for does not drop
 * the keyboard's place (T-0323).
 */
export function keepFocus(root: HTMLElement, draw: () => void) {
  const el = document.activeElement;
  const focused = el instanceof HTMLElement && root.contains(el) ? el : null;
  const keys = focused ? focusSelectors(focused.tagName, focused.dataset) : [];
  draw();
  if (!focused || focused.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
  for (const k of keys) {
    const again = root.querySelector<HTMLElement>(k);
    if (again) { again.focus({ preventScroll: true }); return; }
  }
}

/* ---------- draws that wait: IME composition, a press on a decision card ---------- */

/** The field a composition (Korean, Japanese) is going on in, from compositionstart to compositionend. */
let composing: Element | null = null;
/** Draws put off until that composition or a press ends: the latest one per panel. */
const held = new Map<Element, () => void>();
/** Runs the draws held, each through its own checks again: what it waits for may go on or have begun anew. */
function drawHeld() {
  for (const [root, draw] of [...held]) {
    // One before it may have drawn this root already.
    if (held.get(root) !== draw) continue;
    held.delete(root);
    draw();
  }
}
/** The composition is over. */
function release() {
  composing = null;
  // After the input event that carries the finished syllable.
  setTimeout(drawHeld, 0);
}
document.addEventListener('compositionstart', (e) => { composing = e.target as Element; }, true);
document.addEventListener('compositionend', release, true);
// A field left mid-syllable does not always say compositionend.
document.addEventListener('focusout', (e) => { if (e.target === composing) release(); }, true);

/** What the mouse is held down on in a decision card, from the press to its click. */
let pressed: Element | null = null;
const letGo = () => { if (pressed) { pressed = null; setTimeout(drawHeld, 0); } };
document.addEventListener('pointerdown', (e) => {
  const on = e.button === 0 && e.target instanceof Element ? e.target : null;
  if (on?.closest('.dec')) pressed = on; else letGo();
}, true);
// The click comes right after the button goes up; what its handler draws itself is not held.
window.addEventListener('click', letGo, true);
for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, () => { setTimeout(letGo, 0); }, true);
window.addEventListener('blur', letGo);

/**
 * A draw between the mouse going down and up on a decision card's button replaces or moves the button, and no click
 * comes (T-0850). True while the mouse is down on a card inside `root`; `draw` then runs after the click, and the
 * caller draws nothing now.
 */
export function holdWhilePressed(root: Element, draw: () => void): boolean {
  if (!pressed || !root.contains(pressed)) return false;
  held.set(root, draw);
  return true;
}

/**
 * Drawing a panel again replaces its fields. Replacing the one being composed in ends the composition: the IME
 * commits the half-built syllable and the next key starts a new one ("하" + "ㄴ" becomes "하ㄴ", not "한").
 * True when a composition is going on inside `root`; `draw` then runs once it ends, and the caller draws nothing now.
 */
export function holdWhileComposing(root: Element, draw: () => void, replaced = '[data-keep]'): boolean {
  // Leaving the field by a press on the card ends the composition: its held draw waits for the click too.
  if (holdWhilePressed(root, draw)) return true;
  if (composing && !composing.isConnected) release();
  // Only a field the draw replaces: a composition elsewhere in the root does not hold it.
  if (!composing || !root.contains(composing) || !composing.matches(replaced)) {
    // Drawn now: an older draw still held for the root would undo it.
    held.delete(root);
    return false;
  }
  held.set(root, draw);
  return true;
}

/** Keep typed values and focus across re-renders (inputs with data-keep, rows with data-focus), and scroll offsets (keepScroll). */
export function keepInputs(root: HTMLElement, render: () => void) {
  if (holdWhileComposing(root, () => keepInputs(root, render))) return;
  const vals = new Map<string, string>();
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-keep]').forEach((el) => vals.set(el.dataset.keep!, el.value));
  const active = document.activeElement as HTMLInputElement | null;
  const focusKey = active && root.contains(active) ? active.dataset.keep : undefined;
  const sel = focusKey ? [active!.selectionStart, active!.selectionEnd] : null;
  // A row that is not an input but holds the keyboard (data-focus) gets it back too.
  const rowKey = active && root.contains(active) && !focusKey ? active.dataset.focus : undefined;
  // Scroll offsets go back last: setting a value resets a textarea's, and focusing scrolls root.
  keepScroll(root, () => {
    render();
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-keep]').forEach((el) => {
      const v = vals.get(el.dataset.keep!);
      // A field the draw kept still has its value: writing it again would drop its undo history.
      if (v !== undefined && el.type !== 'radio' && el.value !== v) el.value = v;
    });
    if (focusKey) {
      const el = root.querySelector<HTMLInputElement>(`[data-keep="${CSS.escape(focusKey)}"]`);
      if (el && el !== document.activeElement) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not selectable */ } }
    }
    if (rowKey && !root.contains(document.activeElement)) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(rowKey)}"]`)?.focus({ preventScroll: true });
  });
}

/* ---------- drawing only what changed (decision 140) ---------- */

/** Goes up each time the user does something, so the next draw of every panel is a real one. */
let drawTurn = 0;
export function userActed(e?: Event) {
  const k = e instanceof KeyboardEvent ? e : null;
  const field = e?.target instanceof HTMLElement ? e.target.id : '';
  if (!e || countsAsAct({ type: e.type, field, key: k?.key, mods: !!k && (k.ctrlKey || k.metaKey || k.altKey) })) drawTurn++;
}

/** The draw turn at the last state update that drew every panel. */
let wholeTurn = 0;
/**
 * True once after the user did something: that state update draws every panel, as all of them were before
 * decision 216, so what handlers changed by hand is put right in every panel, not only where a part changed.
 */
export function actedSinceWholeDraw() {
  const acted = wholeTurn !== drawTurn;
  wholeTurn = drawTurn;
  return acted;
}

/**
 * Makes a panel skip a write of the HTML it already shows, and patch the elements it shows for any other
 * (ui/patch.ts, T-0395). Every state update draws every panel of the screen again by setting its innerHTML;
 * replacing it threw away the hover, focus, text selections, tooltips, scroll positions and running animations
 * inside it.
 *
 * The panel's own `innerHTML` setter is replaced, so the code that draws it stays as it is. A write is skipped
 * only when the HTML is identical and the user has done nothing since the last write. After a click or a key the
 * next write still keeps the elements, but puts back on them what handlers changed by hand (a disabled button, a
 * class), as a whole draw did.
 */
export function skipSameHtml(el: HTMLElement) {
  const native = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (!native?.get || !native.set) return;
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() { return native.get!.call(el) as string; },
    set(html: string) { patchInto(el, html); },
  });
}

/** What each patched element was last given, and the draw turn it was given in. */
const lastPatch = new WeakMap<Element, { html: string; turn: number }>();

/**
 * Writes markup into an element as skipSameHtml does: nothing when it is what the element was last given and the user
 * did nothing since, else a patch of its elements (ui/patch.ts). For a part drawn now and then, or one made anew with
 * the panel around it, where a replaced setter would not last.
 *
 * Not while a syllable is composed in one of its fields (T-0607): a panel whose fields have no data-keep, or whose draw
 * does not go through keepInputs, waits for it too.
 */
export function patchInto(el: Element, html: string) {
  if (holdWhileComposing(el, () => patchInto(el, html), 'input, textarea')) return;
  const was = lastPatch.get(el);
  if (was && was.html === html && was.turn === drawTurn) return;
  lastPatch.set(el, { html, turn: drawTurn });
  patchHtml(el, html, !was || was.turn !== drawTurn);
}

/* ---------- scrolling ---------- */

/** How long a scrollbar stays up after its element's last scroll event. */
export const SCROLLBAR_LINGER_MS = 1200;

/** When each showing bar hides (Date.now() ms), and its timer. */
export const bars = new WeakMap<Element, { until: number; timer: number }>();

/** Offsets the app itself moved an element to. The scroll event that follows is not the user's, so it shows no bar. */
export const quietAt = new WeakMap<Element, string>();

export const offsets = (el: Element) => `${el.scrollTop},${el.scrollLeft}`;

/**
 * Scrollbars show only while their element scrolls (styles.css, "scrollbars"): .sb-on shows the thumb,
 * and SCROLLBAR_LINGER_MS after the last scroll .sb-off fades it out. One capture-phase scroll listener (init)
 * calls this for every scrolling element; keepScroll calls it, with the time left, for a new element that
 * replaced one whose bar was showing.
 */

export function showBar(el: Element, ms = SCROLLBAR_LINGER_MS) {
  clearTimeout(bars.get(el)?.timer);
  // Only real changes: rewriting the class attribute wakes the observer that places the glass pills.
  if (el.classList.contains('sb-off')) el.classList.remove('sb-off');
  if (!el.classList.contains('sb-on')) el.classList.add('sb-on');
  bars.set(el, { until: Date.now() + ms, timer: window.setTimeout(() => { el.classList.replace('sb-on', 'sb-off'); bars.delete(el); }, ms) });
}

export function onScroll(e: Event) {
  const el = e.target;
  // Text fields scroll as the caret moves and have no bar.
  if (!(el instanceof HTMLElement) || el instanceof HTMLInputElement) return;
  const quiet = quietAt.get(el);
  if (quiet !== undefined) {
    quietAt.delete(el);
    if (quiet === offsets(el)) return;
  }
  showBar(el);
}

/** Move an element without showing its bar: following new messages, or putting an offset back. */
export function scrollQuietly(el: HTMLElement, top: number, left = el.scrollLeft) {
  if (el.scrollTop === top && el.scrollLeft === left) return;
  const before = offsets(el);
  el.scrollTop = top;
  el.scrollLeft = left;
  // A write the element can't follow (already at the bottom, or hidden) fires no scroll event to clear the mark.
  if (offsets(el) !== before) quietAt.set(el, offsets(el));
}

/**
 * Keep scroll offsets across a render that rebuilds root's content: root's own, and those of the elements
 * inside marked data-scroll (lists, plans, diffs), which the render replaces with new elements at the start.
 * Without this every state push (each tool call of a running Worker) sent them back to the top.
 * A bar that was showing stays up on the new element for the time it had left, so pushes don't keep it up.
 */

export function keepScroll(root: HTMLElement, render: () => void) {
  const keyed = () => root.querySelectorAll<HTMLElement>('[data-scroll]');
  const saved = saveScroll(keyed(), (el) => (bars.get(el)?.until ?? 0) - Date.now());
  const top = root.scrollTop, left = root.scrollLeft;
  render();
  scrollQuietly(root, top, left);
  if (!saved.size) return;
  // An element the render kept still has its bar and timer; only a new one needs them.
  for (const [el, ms] of restoreScroll(keyed(), saved, (el) => quietAt.set(el, offsets(el)))) if (!bars.has(el)) showBar(el, ms);
}

/* ---------- paging (decision 85) ---------- */

/** How many items a "Show more" list shows now: one page until its button is pressed. */
export function shownOf(key: string, page: number) { return Math.max(page, ui.pages.get(key) ?? 0); }

/** The button that ends a list with `left` more items; each press shows `page` more. */
export function moreBtn(key: string, left: number, page: number) {
  if (left <= 0) return '';
  return `<button type="button" class="more-btn" data-action="page-more" data-page="${esc(key)}" data-n="${page}">${t('page.more', { n: Math.min(left, page) })}</button>`;
}

/** The part of a list on screen, and the "Show more" button for the rest. */
export function paged<T>(key: string, items: T[], page: number) {
  const { items: shown, left } = firstPage(items, shownOf(key, page));
  return { items: shown, more: moreBtn(key, left, page) };
}

/** The start of a thread with earlier items: they load as it comes within reach (watchTop), or on a click. */
export function olderBtn(thread: 'chat' | 'log', loading: boolean) {
  return `<button type="button" class="pg-top" data-action="page-older" data-v="${thread}">${t(loading ? 'page.loading' : 'page.older')}</button>`;
}

/** Each thread's watch on its .pg-top. Within reach is up to 600px above the top, so a page loads before the reader gets there. */
export const topWatch = new Map<HTMLElement, IntersectionObserver>();

export function watchTop(th: HTMLElement, load: () => void) {
  let io = topWatch.get(th);
  if (!io) {
    io = new IntersectionObserver((es) => { if (!topHeld.has(th) && es.some((e) => e.isIntersecting)) load(); }, { root: th, rootMargin: '600px 0px 0px 0px' });
    topWatch.set(th, io);
  }
  rearmTop(th);
}

/** Watch the thread's .pg-top afresh: the observer reports at once whether it is within reach now. */
function rearmTop(th: HTMLElement) {
  const io = topWatch.get(th);
  if (!io) return;
  io.disconnect();
  const top = th.querySelector('.pg-top');
  if (top) io.observe(top);
}

/** Threads whose top watch waits until the user goes up (shared/paging.ts endsTopHold). */
const topHeld = new Set<HTMLElement>();
const holdListening = new WeakSet<HTMLElement>();

/** A jump showed `th` from a message on purpose: older pages load only once the user scrolls up from there. */
export function holdTop(th: HTMLElement) {
  topHeld.add(th);
  if (holdListening.has(th)) return;
  holdListening.add(th);
  let last = th.scrollTop;
  // A scroll is the user's while they hold the scroll bar or a finger on the thread, or just after a key that
  // scrolls it up while the focus is in it (or nowhere).
  let held = false;
  let keyAt = -Infinity;
  const end = () => { if (topHeld.delete(th)) rearmTop(th); };
  th.addEventListener('wheel', (e) => { if (topHeld.has(th) && endsTopHold({ kind: 'wheel', dy: e.deltaY })) end(); }, { passive: true });
  th.addEventListener('pointerdown', () => { held = true; });
  th.addEventListener('touchstart', () => { held = true; }, { passive: true });
  for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) window.addEventListener(ev, () => { held = false; });
  document.addEventListener('keydown', (e) => {
    const f = document.activeElement;
    if (isUpKey(e.key) && (!f || f === document.body || th.contains(f))) keyAt = performance.now();
  });
  th.addEventListener('scroll', () => {
    const dy = th.scrollTop - last;
    last = th.scrollTop;
    if (topHeld.has(th) && endsTopHold({ kind: 'scroll', dy, byUser: held || performance.now() - keyAt < 1000 })) end();
  }, { passive: true });
}

/**
 * Put a thread's new content in, keeping the reader's place: at the end when following it, the same distance
 * from the end when a page went in above (`older`), and otherwise the same offset, since what is above stays put.
 */

/** Marks where a thread's new items begin; they rise in after it. */
export const NEW_FROM = '<i class="new-from" hidden></i>';

/** One piece of a thread as drawn: its HTML, the nodes made from it, and whether the user did something in it since. */
interface Piece { html: string; nodes: ChildNode[]; touched: boolean }
/** What a thread drawn from pieces shows (setThread). */
const drawn = new WeakMap<HTMLElement, Piece[]>();
/** Threads that already tell `touch` what the user does in them. */
const listening = new WeakSet<HTMLElement>();

/** What the user does that handlers answer by changing the page by hand (init in app.ts, and threads here). */
export const ACTS = ['click', 'keydown', 'input', 'change', 'drop', 'contextmenu'] as const;

/**
 * The nodes of a thread's piece may no longer be what its HTML made (a handler, a loading line): that piece is patched
 * back to its HTML next time. Without `at`, every piece is.
 */
function touch(th: Element, at?: Node) {
  const pieces = drawn.get(th as HTMLElement) ?? [];
  const hit = at ? pieces.filter((p) => p.nodes.some((n) => n.contains(at))) : [];
  // Outside every piece (the jump button, the thread itself): any of them may have been changed.
  for (const p of hit.length ? hit : pieces) p.touched = true;
}

/**
 * Only what a handler may answer by changing the page (F6 of T-0384): not a click that ends a text selection, nor a key
 * that copies, selects or moves.
 */
function changesPiece(e: Event, th: HTMLElement) {
  if (e.type === 'click') { const s = getSelection(); return !s || s.isCollapsed || !th.contains(s.anchorNode); }
  if (!(e instanceof KeyboardEvent)) return true;
  return !(e.ctrlKey || e.metaKey || e.altKey) && !/^(Arrow|Page|Home|End|Shift|Control|Alt|Meta|Tab|Escape)/.test(e.key);
}

/**
 * Puts a thread's pieces in place (each a whole element or a few: a message, a time line, a branch with its
 * replies). A piece with the same HTML as last time keeps its nodes untouched, so a new message adds only its own and
 * the browser lays out only what changed. The rest is patched into the nodes left over (ui/patch.ts): a message that
 * grew, a status line that changed and a piece the user did something in keep their elements, and only what differs
 * changes, so a text selection, a loaded image and a running spinner stay.
 */
function placePieces(th: HTMLElement, pieces: string[]) {
  if (!listening.has(th)) {
    listening.add(th);
    for (const type of ACTS) th.addEventListener(type, (e) => { if (changesPiece(e, th)) touch(th, e.target as Node); }, true);
  }
  const was = drawn.get(th) ?? [];
  const same = new Map<string, Piece[]>();
  if (was.every((p) => p.nodes.every((n) => n.parentNode === th))) for (const p of was) if (!p.touched) same.set(p.html, [...(same.get(p.html) ?? []), p]);
  const next: Piece[] = pieces.map((html) => ({ html, nodes: same.get(html)?.shift()?.nodes ?? [], touched: false }));
  const kept = new Set(next.flatMap((p) => p.nodes));
  const fresh = next.filter((p) => !p.nodes.length);
  const want = fresh.map((p) => nodesOf(p.html));
  const got = patchNodes(drawnChildren(th).filter((n) => !kept.has(n)), want.flat(), true);
  let i = 0;
  fresh.forEach((p, k) => { p.nodes = got.slice(i, (i += want[k].length)); });
  const all = next.flatMap((p) => p.nodes);
  const keep = new Set(all);
  for (const n of drawnChildren(th)) if (!keep.has(n)) n.remove();
  placeNodes(th, all, ownedAnchor(th));
  drawn.set(th, next);
}

/** A message's HTML with the message it is, for a search that goes to it (find.ts) and a piece drawn on its own. */
export const msgPiece = (html: string, id: string) => html.replace(/^<(\w+)(?=[\s>])/, `<$1 data-msg="${esc(id)}"`);

/** Draws one message of a thread again in place (its `msgPiece`), leaving the others and the scroll position alone. */
export function redrawPiece(th: HTMLElement, id: string, html: string) {
  const p = drawn.get(th)?.find((x) => x.nodes.some((n) => n instanceof HTMLElement && n.dataset.msg === id));
  if (!p || (p.html === html && !p.touched)) return;
  const end = p.nodes[p.nodes.length - 1].nextSibling;
  const got = patchNodes(p.nodes, nodesOf(html), true);
  for (const n of p.nodes) if (!got.includes(n)) n.remove();
  placeNodes(th, got, end);
  Object.assign(p, { html, nodes: got, touched: false });
}

/** Takes a thread to its end. */
export const toEnd = (th: HTMLElement) => scrollQuietly(th, endTop(th));

/** A thread's scroll box (shared/trayRoom.ts). */
export function threadView(th: HTMLElement): ThreadView {
  return { scrollHeight: th.scrollHeight, scrollTop: th.scrollTop, clientHeight: th.clientHeight };
}

/**
 * Draws a thread from one string, or from pieces that keep their elements while their HTML stays the same. A thread
 * that follows its end goes to its very end; a decision tray over it changes nothing (shared/trayRoom.ts). `drawnNow`
 * finishes the new content before the place is set.
 */
export function setThread(th: HTMLElement, html: string | string[], follow: boolean, older: boolean, drawnNow?: () => void) {
  const fromEnd = th.scrollHeight - th.scrollTop;
  // The message that has the keyboard is a new element after this: the focus goes to the one in its place.
  const refocus = keepThreadFocus(th);
  if (typeof html === 'string') { drawn.delete(th); patchHtml(th, html, true); } else placePieces(th, html);
  drawnNow?.();
  if (older) scrollQuietly(th, th.scrollHeight - fromEnd);
  else if (follow) toEnd(th);
  refocus?.(older);
}

/** A field whose text cannot be used: the red outline, and the same said to a screen reader. */
export function markBad(el: Element | null, bad: boolean) {
  if (!el) return;
  el.classList.toggle('bad', bad);
  if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
}

/** Fade in what a container shows now (a tab or a pane just picked). Later re-renders of it don't fade. */
export const swapTimers = new WeakMap<HTMLElement, number>();

export function swapIn(el: HTMLElement) {
  clearTimeout(swapTimers.get(el));
  el.classList.remove('swap');
  void el.offsetWidth;
  el.classList.add('swap');
  swapTimers.set(el, window.setTimeout(() => el.classList.remove('swap'), ms('--dur-slow')));
}

const enterTimers = new WeakMap<HTMLElement, number>();
/**
 * Shows or hides a view. One that comes into sight plays its entrance while .entering is on it (styles.css), and only
 * then: a draw that adds an element to a view already shown does not play it again (A1 of T-0384).
 */
export function revealView(el: HTMLElement, on: boolean) {
  const was = el.hidden;
  if (was === !on) return;
  el.hidden = !on;
  if (!on || !was) return;
  clearTimeout(enterTimers.get(el));
  el.classList.add('entering');
  enterTimers.set(el, window.setTimeout(() => el.classList.remove('entering'), ms('--dur-base') + 50));
}

/** Says "Loading…" on a thread's .pg-top while its page is on the way. */
export function markLoading(th: HTMLElement) {
  touch(th);
  const top = th.querySelector('.pg-top');
  if (top) top.textContent = t('page.loading');
}

/** Back to "Show earlier messages" when the page didn't come. */
export function unmarkLoading(th: HTMLElement) {
  touch(th);
  const top = th.querySelector('.pg-top');
  if (top) top.textContent = t('page.older');
}

/** Static text in index.html carries data-i18n / data-i18n-ph / data-i18n-tip keys. A tip is the control's name too. */
export function applyStaticText() {
  if (ui.langApplied === lang()) return;
  ui.langApplied = lang();
  document.documentElement.lang = lang();
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-ph]').forEach((el) => { (el as HTMLInputElement).placeholder = t(el.dataset.i18nPh as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-tip]').forEach((el) => { const s = t(el.dataset.i18nTip as Key); el.dataset.tip = s; el.setAttribute('aria-label', s); });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria as Key)); });
}

/* ---------- sound ---------- */

export let actx: AudioContext | null = null;

export let customCache: { file: string; url: string | null } | null = null;

/** Sets `customCache` from another module, which cannot assign to an import. */
export function setCustomCache(v: { file: string; url: string | null } | null) { customCache = v; }

export function tone(ctx: AudioContext, freq: number, start: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
}

export async function playSound(name: SoundName, volume: number, file = '') {
  const vol = Math.max(0, Math.min(100, volume)) / 100;
  if (name === 'none' || vol === 0) return;
  if (name === 'custom') {
    if (!file) return;
    if (customCache?.file !== file) customCache = { file, url: (await call<string | null>('sound:data', file)) ?? null };
    if (!customCache.url) { toast(t('set.soundMissing'), true); return; }
    const a = new Audio(customCache.url);
    a.volume = vol;
    void a.play().catch(() => {});
    return;
  }
  actx ??= new AudioContext();
  if (actx.state === 'suspended') await actx.resume().catch(() => {});
  const now = actx.currentTime + 0.02;
  const v = 0.35 * vol;
  // An unknown stored name (hand-edited, or from a later version) plays nothing.
  for (const n of NOTES[name as keyof typeof NOTES] ?? []) tone(actx, n.freq, now + n.at, n.dur, v * n.gain, n.wave);
}
