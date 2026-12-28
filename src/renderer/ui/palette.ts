// The command palette (Ctrl/Cmd+K).
import { imeKey } from '../../shared/ime';
import { prSettled } from '../../shared/taskStatus';
import type { ChatItem } from '../../shared/types';
import { matchItems, stepIndex, type PaletteItem } from '../../shared/palette';
import { otherTitle, taskName } from '../../shared/taskLine';
import { taskGlyph } from '../../shared/taskList';
import { SEARCH_MIN, type TextHit } from '../../shared/textSearch';
import { PAGE } from '../../shared/paging';
import { type View } from '../../shared/history';
import { readyToQueue } from '../../shared/mergeQueue';
import { canStop } from '../../shared/canStop';
import { otherLook } from '../../shared/themes';
import { customs, systemDark } from './themes';
import { VIEW_ICON } from '../../shared/iconRoles';
import { act } from './act';
import { addLayer } from './close';
import { goWaiting, openWorker, switchAway } from './goto';
import { lineAnchor } from './handouts';
import { toggleBesideKey } from './split';
import { chatHeld, renderChat, renderChatInspector } from './chat';
import { closePop } from './controls';
import { startFind } from './find';
import { $, call, esc, holdTop, ic, INS_TABS, isMac, modelLabel, oneLine, prNum, S, sym, t, taskLabel, toast, ui, when, worker, workerTask } from './core';
import { caps } from './popup';
import { go } from './history';
import { layerClose, layerOpen } from './layer';
import { closeSettings, openSettings } from './settings';
import { PANES } from '../../shared/settingsPanes';
import { openShortcuts } from './shortcuts';
import { copyExport, openPublish, saveExport } from './exportMd';
import { rerun, rerunnable } from './rerun';
import { jumpLive, newJump, showLogLine } from './workers';
import { hideUsagePop, ms, togglePanel, workerIcon } from './sidebar';
import { openSide } from './side';
import { openTerm } from './terminal';
import { RAIL_ICON, RAIL_LABEL } from './rail';

export interface Cmd extends PaletteItem { icon: string; run: () => void; /** Listed only for a search: past tasks would bury the places to go. */ searchOnly?: boolean; /** The hint is a place and a time: it is never cut, the title is. */ wholeHint?: boolean }

export const cmdk = { open: false, i: 0, all: [] as Cmd[], shown: [] as Cmd[],
  /** What was typed, the things said that match it (read from the main process), and the timer that asks for them. */
  q: '', said: [] as Cmd[], saidFor: '', timer: 0 };

/** Everything the palette can go to, in the order it lists them while nothing is typed. */
export function paletteItems(): Cmd[] {
  const s = S!;
  const mod = isMac ? '⌘' : 'Ctrl+';
  const out: Cmd[] = [];
  // Waiting decisions first: they are what the user most likely came for.
  for (const d of s.decisions.filter((x) => x.status === 'pending')) {
    out.push({ id: `dec:${d.id}`, group: t('side.decisions'), title: oneLine(d.summary?.what || d.title, 80), hint: d.workerId ?? 'Dispatcher', icon: ic('ask'),
      run: () => { const row = document.createElement('i'); row.dataset.action = 'goto-decision'; row.dataset.id = d.id; void act(row, new Event('click')); } });
  }
  out.push({ id: 'next', group: t('cmdk.cmds'), title: t('next.tip'), keys: `${mod}I`, icon: sym('s-reply'), run: () => goWaiting(1) });
  out.push({ id: 'prev', group: t('cmdk.cmds'), title: t('next.prev'), keys: isMac ? '⇧⌘I' : 'Ctrl+Shift+I', icon: sym('s-reply'), run: () => goWaiting(-1) });
  // The open Worker's work, exported (item 12A): the same three as its header ⋯ menu.
  const open = ui.view === 'worker' && ui.wOpen ? worker(ui.wSel) : null;
  if (open) {
    const g = t('export.menu');
    out.push({ id: 'export:copy', group: g, title: t('export.copy'), hint: open.id, icon: sym('s-copy'), run: () => void copyExport(open.id) });
    out.push({ id: 'export:save', group: g, title: t('export.save'), hint: open.id, icon: sym('s-doc'), run: () => void saveExport(open.id) });
    out.push({ id: 'export:publish', group: g, title: t('export.publish'), hint: open.id, keys: isMac ? '⇧⌘E' : 'Ctrl+Shift+E', icon: sym('s-external'), run: () => void openPublish(open.id) });
  }
  // Stop: the Dispatcher at work, and the open Worker when its Stop button would show.
  if (s.dispatcher.busy) out.push({ id: 'stop:disp', group: t('cmdk.cmds'), title: t('chat.stop'), icon: sym('s-stop'), run: () => void call('chat:stop') });
  if (open && canStop(open, workerTask(open))) out.push({ id: `stop:${open.id}`, group: t('cmdk.cmds'), title: t('wk.stopWho', { id: open.id }), icon: sym('s-stop'), run: () => { const b = document.createElement('i'); b.dataset.action = 'worker-stop'; b.dataset.id = open.id; void act(b, new Event('click')); } });
  // Run again (4B): the open Worker's task, else the newest result in the inbox, once it has ended.
  const again = rerunnable(open ? workerTask(open)?.id : s.results.at(-1)?.ref);
  if (again) out.push({ id: `rerun:${again.id}`, group: t('cmdk.cmds'), title: t('res.rerunCmd'), hint: again.id, icon: sym('s-refresh'), run: () => void rerun(again.id, 'again') });
  // A second Worker beside the open one, or the second pane closed (item 15A): what Ctrl/Cmd+\ does there.
  if (open && s.workers.length > 1) out.push({ id: 'beside', group: 'Worker', title: t(ui.pair ? 'pane.close' : 'pane.beside'), keys: `${mod}\\`, icon: sym('s-side-r'), run: () => toggleBesideKey() });
  const views: [View, string, string][] = [['chat', t('nav.chat'), VIEW_ICON.chat], ['worker', 'Worker', VIEW_ICON.worker], ['bots', t('nav.bots'), VIEW_ICON.bots], ['repo', t('nav.repo'), VIEW_ICON.repo], ['memory', t('nav.memory'), VIEW_ICON.memory], ['board', t('nav.board'), VIEW_ICON.board], ['monitor', t('nav.monitor'), VIEW_ICON.monitor]];
  views.push(['today', t('today.title'), VIEW_ICON.today]);
  views.forEach(([v, title, icon], i) => out.push({ id: `view:${v}`, group: t('cmdk.go'), title, keys: `${mod}${i + 1}`, icon: sym(icon), run: () => go({ view: v }) }));
  for (const v of INS_TABS) {
    out.push({ id: `tab:${v}`, group: t('cmdk.go'), title: t(RAIL_LABEL[v]), hint: t('nav.chat'), icon: sym(RAIL_ICON[v]),
      run: () => { ui.insTab = v; if (ui.insMin) togglePanel('ins'); go({ view: 'chat' }); renderChatInspector(); } });
  }
  const live = s.workers.filter((w) => w.status !== 'archived').sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  const arch = s.workers.filter((w) => w.status === 'archived').sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  for (const w of [...live, ...arch]) {
    const x = workerTask(w);
    out.push({ id: `w:${w.id}`, group: w.status === 'archived' ? t('side.archived') : 'Worker', title: `${w.id} ${x?.title ?? w.title}`,
      hint: [x && otherTitle(x) && taskName(x), w.repo ?? t('general'), modelLabel(w.model)].filter(Boolean).join(' · '), icon: workerIcon(w), run: () => openWorker(w.id) });
  }
  // Past work, found by typing: a task's id, title or name, its PR number, a word of its report.
  for (const x of s.tasks.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (!x.workerId || !worker(x.workerId)) continue;
    const pr = x.prUrl ? `PR #${prNum(x.prUrl)}` : '';
    out.push({ id: `task:${x.id}`, group: t('cmdk.tasks'), title: `${x.id} ${x.title}`, hint: [otherTitle(x) && taskName(x), x.workerId, taskLabel(x), pr, x.summary ? oneLine(x.summary, 90) : ''].filter(Boolean).join(' · '),
      icon: x.prUrl ? sym('s-pr') : ic(taskGlyph(x)), searchOnly: true, run: () => go({ view: 'worker', wSel: x.workerId, wOpen: true, wTab: 'chat' }) });
  }
  for (const r of s.repos) out.push({ id: `repo:${r.name}`, group: t('nav.repo'), title: r.name, hint: r.description || undefined, icon: sym(VIEW_ICON.repo), run: () => go({ view: 'repo', repoSel: r.name }) });
  PANES.forEach((p, i) => out.push({ id: `set:${p.id}`, group: t('set.title'), title: t(p.key), hint: t('set.title'), keys: i ? undefined : `${mod},`, icon: sym(p.glyph), run: () => openSettings(p.id) }));
  // Merge N, as the sidebar's button: picking it arms that button's two-step ask, and the focus goes to it to confirm.
  if (readyToQueue(s.tasks, s.mergeQueue).length > 1 && document.querySelector('[data-action="pr-merge-all"]')) {
    out.push({ id: 'merge-all', group: t('side.prs'), title: t('pr.mergeAll', { n: readyToQueue(s.tasks, s.mergeQueue).length }), icon: sym('s-merge'), run: () => {
      const b = document.createElement('i'); b.dataset.action = 'pr-merge-all';
      void act(b, new Event('click')).then(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-action="pr-merge-all"]')?.focus()));
    } });
  }
  // A merge on GitHub shows within seconds anyway; this is for when it should show now.
  if (s.tasks.some((x) => x.prUrl && !prSettled(x)))
    out.push({ id: 'pr-refresh', group: t('side.prs'), title: t('pr.refresh'), icon: sym('s-pr'), run: () => void call('pr:refresh').then((ok) => { if (ok) toast(t('pr.refreshed')); }) });
  out.push({ id: 'term', group: t('cmdk.window'), title: t('term.title'), keys: isMac ? '⌃`' : 'Ctrl+`', icon: sym('s-term'), run: () => { go({ view: 'chat' }); openTerm(); } });
  out.push({ id: 'sq', group: t('cmdk.window'), title: t('sq.title'), keys: `${mod}J`, icon: sym('s-side-q'), run: () => { go({ view: 'chat' }); openSide(); } });
  out.push({ id: 'side', group: t('cmdk.window'), title: t('cmdk.side'), keys: `${mod}B`, icon: sym('s-side-l'), run: () => togglePanel('side') });
  out.push({ id: 'ins', group: t('cmdk.window'), title: t('cmdk.ins'), keys: isMac ? '⌥⌘B' : 'Ctrl+Alt+B', icon: sym('s-side-r'), run: () => togglePanel('ins') });
  out.push({ id: 'away', group: t('cmdk.window'), title: t(s.away?.on ? 'cmdk.awayOff' : 'cmdk.awayOn'), keys: isMac ? '⇧⌘A' : 'Ctrl+Shift+A', icon: sym('s-coffee'), run: () => void switchAway(!s.away?.on) });
  const theme = otherLook(s.settings, systemDark.matches, customs());
  out.push({ id: 'theme', group: t('cmdk.window'), title: t('cmdk.theme', { look: t(`theme.${theme.look}`) }), icon: sym(theme.look === 'dark' ? 's-moon' : 's-sun'), run: () => void call('settings:save', { theme: theme.theme }) });
  out.push({ id: 'keys', group: t('cmdk.window'), title: t('keys.title'), keys: `${mod}/`, icon: sym('s-key'), run: () => openShortcuts() });
  return out;
}

/** What Ctrl/Cmd+F looks for first: the text selected on the page, when it is one short line. */
export function findSeed() {
  const s = String(window.getSelection() ?? '').trim();
  return s.length <= 80 && !/[\r\n]/.test(s) ? s : '';
}

export function openPalette(q = '') {
  if (!S || cmdk.open) return;
  closePop();
  hideUsagePop();
  $('#ctxmenu').hidden = true;
  cmdk.open = true;
  layerOpen('cmdk');
  cmdk.all = paletteItems();
  const root = $('#cmdk');
  root.innerHTML = `<div class="dlg-back" data-action="cmdk-close"></div>
    <div class="cmdk" role="dialog" aria-modal="true" aria-label="${t('cmdk.title')}">
      <label class="cmdk-in">${sym('s-search')}<input id="cmdk-q" type="text" role="combobox" aria-label="${t('cmdk.ph')}" aria-expanded="true" aria-controls="cmdk-list" aria-autocomplete="list" placeholder="${t('cmdk.ph')}" spellcheck="false" autocomplete="off">${caps('Esc')}</label>
      <div class="cmdk-list" id="cmdk-list" role="listbox"></div>
      <footer class="pp-ft"><span class="pp-keys">${caps('↑')}${caps('↓')}<span>${t('cmdk.move')}</span>${caps('↵')}<span>${t('cmdk.run')}</span></span></footer>
    </div>`;
  root.hidden = false;
  root.classList.add('opening');
  setTimeout(() => root.classList.remove('opening'), ms('--dur-slow') + 40);
  const input = $<HTMLInputElement>('#cmdk-q');
  input.value = q;
  renderPalette(q);
  input.focus();
  input.select();
}

/** The list for what is typed. Sections have their names only while nothing is typed: a search mixes them by rank. */
export function renderPalette(q: string, keep = false) {
  const heads = !q.trim();
  cmdk.q = q;
  // Places and tasks first, then what was said: messages are many, and a place is what one usually wants.
  cmdk.shown = [...matchItems(heads ? cmdk.all.filter((c) => !c.searchOnly) : cmdk.all, q, 60), ...(cmdk.saidFor === q.trim() ? cmdk.said : [])];
  if (!keep) { cmdk.i = 0; searchSaid(q); }
  let last = '';
  $('#cmdk-list').innerHTML = cmdk.shown.map((c, i) => {
    const head = heads && c.group !== last ? `<div class="cmdk-g" role="presentation">${esc(c.group)}</div>` : '';
    last = c.group;
    return `${head}<div class="cmdk-it" id="cmdk-${i}" role="option" data-action="cmdk-run" data-i="${i}">${c.icon}<b>${esc(c.title)}</b>${c.hint ? `<small${c.wholeHint ? ' class="whole"' : ''}>${esc(c.hint)}</small>` : ''}<span class="gap"></span>${caps(c.keys ?? '')}</div>`;
  }).join('') || `<div class="cmdk-none">${t('search.none')}</div>`;
  markPalette(keep);
}

/** Asks the main process for what was said that matches, a moment after the typing stops, and adds it under the list. */
export function searchSaid(q: string) {
  clearTimeout(cmdk.timer);
  const query = q.trim();
  if (query.length < SEARCH_MIN) { cmdk.said = []; cmdk.saidFor = ''; return; }
  if (cmdk.saidFor === query) return;
  cmdk.timer = window.setTimeout(() => void (async () => {
    const hits = (await call<TextHit[]>('search:text', query)) ?? [];
    // Typed on, or closed, while it was read: this answer is for an older question.
    if (!cmdk.open || cmdk.q.trim() !== query) return;
    cmdk.saidFor = query;
    cmdk.said = hits.map((h, i) => ({
      id: `said:${i}`, group: t('cmdk.said'), title: h.snippet, hint: `${h.where === 'chat' ? t('nav.chat') : h.where} · ${when(h.ts)}`, icon: sym('s-chat'), searchOnly: true, wholeHint: true,
      run: () => (h.where === 'chat' ? void chatHit(h.id, query) : void jumpToWorker(h.where, query, Number(h.id))),
    }));
    renderPalette(cmdk.q, true);
  })(), 180);
}

/**
 * Shows the chat from a message on, loading older pages until it is there (at most 40), and marks what was searched
 * for in it: every match, with the first one in that message current and in the middle of the thread (find.ts).
 */
export async function jumpToChat(id: string, query = ''): Promise<boolean | null> {
  const n = newJump();
  go({ view: 'chat' });
  for (let i = 0; i < 40 && !chatHeld().some((c) => c.id === id); i++) {
    const first = chatHeld()[0]?.id;
    if (!first) break;
    const r = await call<{ items: ChatItem[]; more: boolean }>('chat:page', first, PAGE.chat);
    // Another jump started, or the user went elsewhere, while the page came: null, and nothing is said (T-0323).
    if (!jumpLive(n) || ui.view !== 'chat') return null;
    if (!r?.items.length) break;
    ui.chatOlder = [...r.items, ...ui.chatOlder];
  }
  if (!chatHeld().some((c) => c.id === id)) return false;
  // A line drawn in a request's card: the card, opened.
  const { from, msg: at } = lineAnchor(chatHeld(), id, $('#chat-thread'));
  ui.chatFrom = from;
  ui.lastChatKey = '';
  // The top is within reach right after the jump: the page before the message waits until the user scrolls up.
  holdTop($('#chat-thread'));
  renderChat(false, true);
  startFind('chat-thread', query, at);
  // Nothing to mark (the words are in a card's hidden detail): the message itself comes to the middle.
  const th = $('#chat-thread');
  if (!th.querySelector('mark.find')) th.querySelector<HTMLElement>(`[data-msg="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'center' });
  return true;
}

/** A chat search hit: the message, or a toast when it is no longer there (T-0323). */
async function chatHit(id: string, query: string) {
  if ((await jumpToChat(id, query)) === false) toast(t('marks.gone'), true);
}

/**
 * A Worker's conversation from line `line` of its log on (a search hit's id), loading older pages until it is there,
 * with what was searched for marked and the first match in that line current. Without the line (or when it is no
 * longer there, which a toast says): the newest match.
 */
export async function jumpToWorker(id: string, query: string, line = -1) {
  const n = newJump();
  const el = line >= 0 ? await showLogLine(id, line, n) : null;
  // Another jump started, or the user went elsewhere, while the pages loaded: nothing more is done.
  if (el === 'left' || !jumpLive(n)) return;
  if (line >= 0 && !el) toast(t('marks.gone'), true);
  if (!el) go({ view: 'worker', wSel: id, wOpen: true, wTab: 'chat' });
  startFind('ws-thread', query, el ? `log:${line}` : '');
  // Nothing marked in the line (the words are in a hidden part): the line itself comes to the middle.
  if (el && !el.querySelector('mark.find')) el.scrollIntoView({ block: 'center' });
}

export function markPalette(scroll = true) {
  document.querySelectorAll<HTMLElement>('#cmdk-list .cmdk-it').forEach((el, i) => {
    el.setAttribute('aria-selected', String(i === cmdk.i));
    if (i === cmdk.i && scroll) el.scrollIntoView({ block: 'nearest' });
  });
  const input = $('#cmdk-q');
  if (cmdk.shown.length) input.setAttribute('aria-activedescendant', `cmdk-${cmdk.i}`); else input.removeAttribute('aria-activedescendant');
  if (!scroll) $('#cmdk-list').scrollTop = 0;
}

export function closePalette(restore = true) {
  if (!cmdk.open) return;
  cmdk.open = false;
  const root = $('#cmdk');
  root.hidden = true;
  root.innerHTML = '';
  layerClose('cmdk', restore);
  clearTimeout(cmdk.timer);
  cmdk.said = [];
  cmdk.saidFor = '';
}
addLayer({ name: 'palette', kind: 'palette', open: () => cmdk.open, close: closePalette });

export function runPalette(i: number) {
  const c = cmdk.shown[i];
  if (!c) return;
  // The focus goes back first; what runs may then move it (Settings, the side question).
  closePalette();
  // Settings covers the window: leave it for anywhere else, stay in it for one of its own panes.
  if (ui.settingsShown && !c.id.startsWith('set:')) closeSettings();
  c.run();
}

/** Keys while the palette is open. Typing goes to its field; the window's other shortcuts wait. */
export function paletteKeys(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cmdk.i = stepIndex(cmdk.i, e.key === 'ArrowDown' ? 1 : -1, cmdk.shown.length); markPalette(); return; }
  if (e.key === 'Enter' && !imeKey(e)) { e.preventDefault(); runPalette(cmdk.i); return; }
  if (e.key === 'Tab') { e.preventDefault(); $('#cmdk-q').focus(); }
}
