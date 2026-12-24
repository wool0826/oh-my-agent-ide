// "!" in the chat composer (T-0053 item 2): shell mode, where Enter runs the line as the user, and the run's block
// in the thread. The run itself is main/shell.ts; what is kept and handed over is shared/shell.ts.
import { outParts, SHELL_FOLDED, shellClock, shellRisky, shellTook, tailLines } from '../../shared/shell';
import { relayChoices, RELAY_DISPATCHER, RELAY_NONE, worktreePlace, type RelayWorker } from '../../shared/shellRelay';
import { openTask } from '../../shared/currentTask';
import type { ChatItem, ShellRun } from '../../shared/types';
import { ddTrigger, $, call, esc, prNum, S, spinner, sym, t, task, tryCall, ui, workerTask } from './core';
import { openPop, pop, type Opt } from './controls';
import { copyBtnHtml } from './copy';

/** The composer goes into shell mode: the "!" leaves the text and the composer gets a warn ring, with Shell and the folder. */
export function enterShell() {
  if (ui.shell) return;
  ui.shell = true;
  renderShellBar();
}

export function leaveShell() {
  if (!ui.shell) return;
  ui.shell = false;
  renderShellBar();
}

/** The folder picked is still a registered repository; else the IDE home. */
function repoNow(): string {
  return ui.shellRepo && S?.repos.some((r) => r.name === ui.shellRepo) ? ui.shellRepo : '';
}

/** The Worker whose worktree was picked, while it is still there; else '' (T-0320). */
function wtNow(): string {
  const w = ui.shellWt ? S?.workers.find((x) => x.id === ui.shellWt) : null;
  return w && worktreePlace(w) ? w.id : '';
}

/** The Workers as the relay rule reads them (shared/shellRelay.ts). */
const relayWorkers = (): RelayWorker[] => (S?.workers ?? []).map((w) => ({ id: w.id, repo: w.repo, cwd: w.cwd, status: w.status, lastActiveAt: w.lastActiveAt, open: !!openTask(w, task) }));

/** A place's name: "W-02 · demo" for a Worker's worktree, the repository, or the IDE home. */
const placeName = (repo: string, wt?: string) => (wt ? `${wt} · ${repo}` : repo || t('shell.home'));

export function renderShellBar() {
  const form = $('#chat-form');
  const bar = $('#chat-shbar');
  const input = $<HTMLTextAreaElement>('#chat-input');
  form.classList.toggle('shell', ui.shell);
  bar.hidden = !ui.shell;
  $('#chat-bang').hidden = !ui.shell;
  input.classList.toggle('mono', ui.shell);
  input.setAttribute('aria-label', t(ui.shell ? 'shell.aria' : 'aria.message'));
  input.placeholder = ui.shell ? t('shell.placeholder') : '';
  if (!ui.shell) { bar.innerHTML = ''; markRisky(input); return; }
  const wt = wtNow();
  const where = placeName(wt ? S!.workers.find((w) => w.id === wt)!.repo ?? '' : repoNow(), wt);
  bar.innerHTML = `<span class="sh-mode">${sym('s-term')}${t('shell.mode')}</span>${cwdButton('shell-cwd', where)}${askChip()}<span class="sh-risk" hidden>${sym('s-alert')}${t('shell.risky')}</span><span class="gap"></span><span class="sh-hint"><kbd>↵</kbd>${t('shell.hintRun')}<kbd>Esc</kbd>${t('shell.hintMessage')}</span>`;
  markRisky(input);
}

/** The folder button of the shell bar and the terminal: "in <folder>" as one piece of text, then its chevron. */
export function cwdButton(action: string, where: string, id = '') {
  return ddTrigger(`<span class="sh-cwd-t">${t('shell.in', { where: `<b>${esc(where)}</b>` })}</span>`, t('shell.folderAria', { where }), { place: 'row', cls: 'sh-cwd', attrs: `${id ? ` id="${id}"` : ''} data-action="${action}"` });
}

/** A line that deletes, overwrites or forces (shared/shell.ts shellRisky): the composer turns red and says so (G3). */
export function markRisky(input: HTMLTextAreaElement) {
  const risky = ui.shell && shellRisky(input.value);
  $('#chat-form').classList.toggle('risky', risky);
  const chip = document.querySelector<HTMLElement>('#chat-shbar .sh-risk');
  if (chip) chip.hidden = !risky;
}

/**
 * A run's output as shown (G2): stdout lines as they are, and each stretch of stderr in the danger colour with only its
 * first line until "+N lines" opens it. `id` names the run for what is opened (ui.errOpen); `text` is the kept output
 * from line `offset` on; `end` goes after the last line.
 */
export function outHtml(id: string, text: string, err: readonly number[] | undefined, offset = 0, end = '') {
  const parts = outParts(text, err, offset);
  return parts.map((p, i) => {
    const tail = i === parts.length - 1 ? end : '';
    if (!p.err) return `<span class="o-seg">${esc(p.lines.join('\n'))}${tail}</span>`;
    // Opened by where it starts in the kept output, so two stretches with the same first line open apart.
    const key = `${id}:${offset + p.at}`;
    const open = ui.errOpen.has(key);
    const rest = p.lines.length - 1;
    const shown = open ? p.lines : p.lines.slice(0, 1);
    const more = rest ? `<button type="button" class="btn btn-sm btn-ghost o-more" data-action="out-err" data-k="${esc(key)}" aria-expanded="${open}">${open ? t('shell.errLess') : t('shell.errMore', { n: rest })}</button>` : '';
    return `<span class="o-seg o-err">${esc(shown.join('\n'))}${tail}</span>${more}`;
  }).join('');
}

/** Whether a run hands its result to the Dispatcher for a turn of its own (Settings shellAsk), switched on the bar. */
function askChip() {
  const on = S?.settings.shellAsk !== false;
  return `<button type="button" class="sh-ask" data-action="shell-ask" aria-pressed="${on}" data-tip="${esc(t(on ? 'shell.askOnTip' : 'shell.askOffTip'))}">${on ? sym('s-check') : ''}${t('shell.ask')}</button>`;
}

/** The ask chip was pressed: saved as the setting, and the bar shows it at once. */
export function toggleShellAsk() {
  if (!S) return;
  S.settings.shellAsk = S.settings.shellAsk === false;
  void call('settings:save', { shellAsk: S.settings.shellAsk });
  renderShellBar();
  $('#chat-input').focus();
}

/** The folder picker on the shell bar: the IDE home, each registered repository, then the Workers' worktrees. */
export function pickShellFolder(owner: HTMLElement) {
  const wts = (S?.workers ?? []).filter(worktreePlace).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const items: Opt[] = [
    { value: '', label: t('shell.home') },
    ...(S?.repos ?? []).map((r) => ({ value: r.name, label: r.name, sub: r.path, tip: r.path })),
    ...wts.map((w) => ({ value: `wt:${w.id}`, label: `${w.id} · ${workerTask(w)?.title ?? w.title}`, sub: w.cwd, tip: w.cwd, group: t('shell.worktrees') })),
  ];
  const wt = wtNow();
  openPop(owner, items, wt ? `wt:${wt}` : repoNow(), (v) => {
    ui.shellWt = v.startsWith('wt:') ? v.slice(3) : '';
    if (!ui.shellWt) ui.shellRepo = v;
    localStorage.setItem('oma.shellRepo', ui.shellRepo);
    localStorage.setItem('oma.shellWt', ui.shellWt);
    renderShellBar();
    $('#chat-input').focus();
  }, 200);
}

/** The repository a line runs in now ('' for the IDE home). */
export function shellRepo() {
  return repoNow();
}

/** The Worker whose worktree a line runs in now ('' for none: shellRepo's checkout). */
export function shellWorktree() {
  return wtNow();
}

/**
 * Keys in the chat composer for shell mode: "!" typed first enters it; Esc, or Backspace on an empty line, leaves.
 * Returns true when the key was taken.
 */
export function shellKeys(e: KeyboardEvent, input: HTMLTextAreaElement): boolean {
  if (!ui.shell) return false;
  // A key that ends or edits an IME composition (Korean, Japanese) is the composition's, not the mode's.
  if (pop.el || e.isComposing || e.keyCode === 229) return false;
  if (e.key === 'Escape' || (e.key === 'Backspace' && !input.value && input.selectionStart === 0)) {
    e.preventDefault();
    e.stopPropagation();
    leaveShell();
    return true;
  }
  return false;
}

/** After the text changed: a "!" at the start of the text moves into the mode. */
export function shellInput(input: HTMLTextAreaElement) {
  if (ui.shell || !input.value.startsWith('!')) { markRisky(input); return; }
  const at = input.selectionStart;
  input.value = input.value.slice(1);
  input.setSelectionRange(Math.max(0, at - 1), Math.max(0, at - 1));
  enterShell();
}

/** A shell run in the thread: command, where, state, time, the end of its output and where its hand-over stands. */
export function shellBlockHtml(c: ChatItem) {
  const r = c.shell;
  if (!r) return '';
  const open = ui.shellOpen.has(c.id);
  const kept = r.out.replace(/\n+$/, '');
  const keptLines = kept ? kept.split('\n').length : 0;
  const shown = open ? kept : tailLines(kept, SHELL_FOLDED);
  const shownLines = open ? keptLines : Math.min(keptLines, SHELL_FOLDED);
  // Folded: its last lines, with a button for the rest that is kept. Lines past what is kept are only counted.
  const more = keptLines > SHELL_FOLDED;
  const above = Math.max(0, r.lines - shownLines);
  const where = placeName(r.repo, r.worktree);
  const at = [r.cwd, r.branch].filter(Boolean).join(' · ');
  // A saved script can be several lines: its name, then its first line here, all of it in the tooltip.
  const lines = r.cmd.split('\n');
  const m = r.merge;
  const am = m ? S?.afterMerge?.[m.repo] : undefined;
  // An after-merge run (shared/afterMerge.ts): the PR it followed, today's count, and Resume while its failure pauses the script.
  const mergeOf = m ? `<span class="pill">${sym(m.pr ? 's-pr' : 's-merge')}${m.pr ? `#${prNum(m.pr)}` : esc(m.task)}</span>` : '';
  if (m?.notRun) {
    const why = m.notRun === 'changed' ? 'am.changed' : m.notRun === 'paused' ? 'am.paused' : 'am.limitHit';
    return `<div class="sh-run" data-id="${esc(c.id)}" data-am="${m.notRun}" role="group" aria-label="${esc(t('shell.blockAria', { cmd: r.cmd }))}"><header><span class="sh-bang" aria-hidden="true">${sym('s-merge')}</span><b class="sh-name">${esc(r.script ?? '')}</b><code${lines.length > 1 ? ` data-tip="${esc(r.cmd)}" data-tip-kind="code"` : ''}>${esc(lines[0])}${lines.length > 1 ? ` <span class="sh-more">${t('script.moreLines', { n: lines.length - 1 })}</span>` : ''}</code><span class="sh-in">${t('shell.in', { where: esc(where) })}</span>${mergeOf}<span class="pill" data-tone="warning">${t('am.notRun')}</span></header><footer><span class="sh-dlv">${sym('s-alert')}${t(why)}</span><span class="gap"></span><button type="button" class="linkbtn" data-action="am-review" data-id="${esc(m.repo)}">${t('am.review')}</button></footer></div>`;
  }
  const pausedBy = !!m && !r.running && !r.stopped && r.code !== 0 && !!am?.paused && am.paused.at >= r.startedAt;
  const today = m ? `<span class="sh-in">${t('am.todayOf', { n: m.n, limit: m.limit })}</span>${pausedBy ? `<span class="pill" data-tone="danger">${t('am.paused')}</span>` : ''}` : '';
  const resume = pausedBy ? `<button type="button" class="linkbtn" data-action="am-resume" data-id="${esc(m!.repo)}">${t('am.resume')}</button>` : '';
  const pill = r.running ? `<span class="pill" data-tone="accent">${spinner()}${t('shell.running')}</span>`
    : r.stopped ? `<span class="pill">${t('shell.stopped')}</span>`
    : `<span class="pill" data-tone="${r.code === 0 ? 'success' : 'danger'}">${t('shell.exit', { n: r.code ?? '?' })}</span>`;
  const time = r.running ? `<time data-start="${esc(r.startedAt)}">${shellClock(Date.now() - Date.parse(r.startedAt))}</time>` : `<time>${shellTook(r.ms)}</time>`;
  const stop = r.running ? `<button type="button" class="btn btn-icon btn-sm" data-action="shell-stop" data-id="${esc(c.id)}" aria-label="${esc(t('shell.stopAria', { cmd: r.cmd }))}" data-tip="${esc(t('shell.stop'))}">${sym('s-stop16')}</button>` : '';
  const fold = (more ? `<button type="button" class="sh-fold" data-action="shell-fold" data-id="${esc(c.id)}" aria-expanded="${open}">${open ? t('shell.fewer') : t('shell.earlier', { n: above })}</button>` : '')
    + ((open || !more) && above > 0 ? `<span class="sh-cut">${t('shell.cut', { n: above })}</span>` : '');
  const dlv = r.sent === 'sent' ? `<span class="sh-dlv ok">${sym('s-check')}${t('shell.sent')}</span>`
    : r.sent === 'queued' ? `<span class="sh-dlv wait"><i></i>${t('shell.queued')}</span>`
    : r.sent === 'off' ? `<span class="sh-dlv off">${t(r.stopped ? 'shell.notSent' : 'shell.notSentOff')}</span>`
    : r.to === RELAY_NONE ? ''
    : `<span class="sh-dlv wait"><i></i>${t(r.ask ? 'shell.willAsk' : 'shell.willSend')}</span>`;
  const relay = r.running ? toChip(c.id, r) : relayHtml(r);
  const acts = r.running ? '' : `<span class="gap"></span>${copyBtnHtml('shell-copy', `shell:${c.id}`, t('shell.copyAll'), 'mact', ` data-id="${esc(c.id)}"`)}<button type="button" class="linkbtn" data-action="shell-again" data-id="${esc(c.id)}">${t('shell.again')}</button>`.replace('<button type="button" class="linkbtn"', `${resume}<button type="button" class="linkbtn"`);
  const out = shown ? `<pre class="sh-out">${outHtml(c.id, shown, r.err, keptLines - shownLines, r.running ? '<span class="sh-caret" aria-hidden="true"></span>' : '')}</pre>` : '';
  return `<div class="sh-run${r.running ? ' live' : ''}" data-id="${esc(c.id)}" role="group" aria-label="${esc(t('shell.blockAria', { cmd: r.cmd }))}"><header><span class="sh-bang" aria-hidden="true">${m ? sym('s-merge') : '!'}</span>${r.script ? `<b class="sh-name">${esc(r.script)}</b>` : ''}<code${lines.length > 1 ? ` data-tip="${esc(r.cmd)}" data-tip-kind="code"` : ''}>${esc(lines[0])}${lines.length > 1 ? ` <span class="sh-more">${t('script.moreLines', { n: lines.length - 1 })}</span>` : ''}</code><span class="sh-in"${at ? ` data-tip="${esc(at)}"` : ''}>${t('shell.in', { where: esc(where) })}</span>${mergeOf}${pill}${time}${stop}</header>${fold}${out}<footer>${dlv}${relay}${today}${acts}</footer></div>`;
}

/** A receiver's name on the chip: "W-02 · its task", the Dispatcher only or none. */
function toLabel(to: string | undefined) {
  if (!to || to === RELAY_DISPATCHER) return esc(t('shell.toDispatcher'));
  if (to === RELAY_NONE) return esc(t('shell.toNone'));
  const w = S?.workers.find((x) => x.id === to);
  const title = w ? workerTask(w)?.title ?? w.title : '';
  return `<b>${esc(to)}</b>${title ? ` · ${esc(title)}` : ''}`;
}

/** While a run goes: "On finish → W-02 · task ▾", which opens the receiver menu (pickShellTo). */
function toChip(id: string, r: ShellRun) {
  const label = toLabel(r.to);
  const plain = label.replace(/<[^>]+>/g, '');
  // Settings shellRelay "Failed runs only": the Worker gets it only if the run fails, until the user picks.
  const fail = !!r.onFail;
  return ddTrigger(`<span class="sh-to-k">${t(fail ? 'shell.toFail' : 'shell.to')}</span>${sym('s-arrow')}<span class="sh-to-v">${label}</span>`, t(fail ? 'shell.toFailAria' : 'shell.toAria', { to: plain }), { place: 'row', cls: 'sh-to', attrs: ` data-action="shell-to" data-id="${esc(id)}"` });
}

/** After the run: the Worker it went to, with a button that opens that Worker, or that the Worker had ended. */
function relayHtml(r: ShellRun) {
  const x = r.relay;
  if (!x) return '';
  if (x.state === 'gone') return `<span class="sh-dlv off sh-relay gone">${esc(t('shell.relayGone', { id: x.worker }))}</span>`;
  if (x.state === 'skipped') return `<span class="sh-dlv off sh-relay skipped">${esc(t('shell.relaySkipped', { id: x.worker }))}</span>`;
  const view = esc(t('chat.viewWorker', { id: x.worker }));
  const open = `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="open-worker" data-id="${esc(x.worker)}" aria-label="${view}" data-tip="${view}">${sym('s-chat')}</button>`;
  return x.state === 'sent'
    ? `<span class="sh-dlv ok sh-relay">${sym('s-fwd')}${esc(t('shell.relaySent', { id: x.worker }))}</span>${open}`
    : `<span class="sh-dlv wait sh-relay${x.state === 'later' ? ' later' : ''}"><i></i>${esc(t(x.state === 'later' ? 'shell.relayLater' : 'shell.relayHeld', { id: x.worker }))}</span>${open}`;
}

/** The receiver menu of a run still going: Workers of its repository, the others, then the Dispatcher only and none. */
export function pickShellTo(owner: HTMLElement) {
  const id = owner.dataset.id ?? '';
  const r = S?.chat.find((c) => c.id === id)?.shell;
  if (!r || !S) return;
  const ws = S.workers;
  const items: Opt[] = relayChoices(r.repo, relayWorkers()).map((c) => {
    if (!c.worker) return c.value === RELAY_NONE ? { value: c.value, label: t('shell.toNone') } : { value: c.value, label: t('shell.toDispatcher'), icon: 's-chat', sep: true };
    const w = ws.find((x) => x.id === c.worker)!;
    // One with no task open gets it with its next message: it is not woken for it.
    const sub = [w.repo ?? t('general'), ...(c.later ? [t('shell.toLater')] : [])].join(' · ');
    return { value: c.value, label: `${c.worker} · ${workerTask(w)?.title ?? w.title}`, sub, group: t(c.same ? 'shell.toSame' : 'shell.toOther') };
  });
  openPop(owner, items, r.to ?? RELAY_DISPATCHER, (v) => {
    r.to = v;
    delete r.onFail;
    void tryCall('shell:to', id, v);
  }, 240);
}

/** What makes a run's block change: drawn again when it does. */
export function shellKey(items: ChatItem[]) {
  return items.filter((c) => c.shell).map((c) => `${c.id}${c.shell!.running}${c.shell!.sent}${c.shell!.to ?? ''}${c.shell!.onFail ? 'f' : ''}${c.shell!.relay?.state ?? ''}${c.shell!.merge ? `m${S?.afterMerge?.[c.shell!.merge.repo]?.paused?.at ?? ''}` : ''}${c.shell!.lines}${c.shell!.out.length}${c.shell!.err?.length ?? 0}${ui.shellOpen.has(c.id)}${[...ui.errOpen].filter((k) => k.startsWith(`${c.id}:`)).join('|')}`).join();
}

/** The time on running blocks goes on by itself, without drawing the thread again. */
setInterval(() => {
  for (const el of document.querySelectorAll<HTMLElement>('#chat-thread .sh-run.live time[data-start]')) {
    el.textContent = shellClock(Date.now() - Date.parse(el.dataset.start!));
  }
}, 1000);
