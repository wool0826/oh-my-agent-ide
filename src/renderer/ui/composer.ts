// The two composers (the Dispatcher's and the open Worker's): what is written for each Worker, sending, attached
// files from the file dialog or a drop.
import { growField } from './field';
import { imeKey } from '../../shared/ime';
import { Drafts } from '../../shared/drafts';
import { addFiles, pasteFiles, Box, renderChat, renderChips, updateSendButton } from './chat';
import { rerun } from './rerun';
import { leaveShell, shellInput, shellKeys, shellRepo, shellWorktree } from './shell';
import { voiceCancel, voiceSubmit } from './voice';
import { closeCpop, cpopKeys, historyKeys, historyTyped, rememberSent } from './cpop';
import { $, fileTarget, isMac, renderReply, replyText, scrollQuietly, setSendErr, t, toast, tryCall, ui, worker } from './core';
import type { Mention } from '../../shared/types';
import { ideSkillOf } from '../../shared/ideSkills';
import { namesOtherWorker } from '../../shared/mentions';
import { drawComposerChips, mentionKeys, mentionsSent, mentionTyped, withMentions } from './mentions';
import { floatTray } from './tray';
import { endTop } from '../../shared/trayRoom';
import { chatPreset, setPreset, slashTyped, wsPreset, wsPresetSent } from './slash';
import { renderComposerDecision, renderSession } from './workers';

/** What is written for each Worker that is not on screen: the Worker composer is one field for all of them. */
export const wsDrafts = new Drafts<NonNullable<typeof ui.reply.ws>>();

/** What is written for Worker `id` while it is not the selected one: the pane beside shows it (15A). */
export const draftOf = (id: string) => wsDrafts.peek(id);

/**
 * Another Worker is selected: the composer's text, files and reply stay with the Worker it leaves, and what was
 * written for the one it comes to is back.
 */
export function swapDraft(from: string | null, to: string | null) {
  if (from === to) return;
  closeCpop('ws');
  // A recording for the Worker going off screen ends first, so its draft is the text from before it.
  voiceCancel('ws');
  const input = $<HTMLTextAreaElement>('#ws-input');
  if (from) wsDrafts.put(from, { text: input.value, files: ui.attach.ws, reply: ui.reply.ws, mentions: ui.mentions.ws });
  wsDrafts.keep((id) => !!worker(id));
  const d = to ? wsDrafts.take(to) : { text: '', files: [], reply: null };
  input.value = d.text;
  ui.attach.ws = d.files;
  ui.reply.ws = d.reply;
  ui.mentions.ws = d.mentions ?? [];
  ui.mentionSel.ws = -1;
  ui.mentionOpen.ws = false;
  drawFwd();
  drawComposerChips('ws');
  // A failed send is said where it failed; what was not sent is in that Worker's draft.
  setSendErr('ws', '');
  renderReply('ws');
  renderChips('ws');
}

/** The Worker composer's "forward to the Dispatcher" toggle (T-0219): per Worker, on until turned off (T-0550). */
export function setFwd(wid: string, on: boolean) {
  if (on) ui.wFwd.add(wid); else ui.wFwd.delete(wid);
  drawFwd();
}

/** The toggle as the selected Worker has it. */
function drawFwd() {
  const on = !!ui.wSel && ui.wFwd.has(ui.wSel);
  const b = $('#ws-fwd');
  b.setAttribute('aria-pressed', String(on));
  b.classList.toggle('on', on);
}

/** The composer grows with its text up to half the window; past that it scrolls with no visible bar. */
export function autosize(el: HTMLTextAreaElement) {
  growField(el, Math.round(window.innerHeight * 0.5));
}

/** `send` resolves to null once the text went, or to why it did not; then the text, files and reply stay (L8). */
export function bindComposer(box: Box, formSel: string, inputSel: string, send: (text: string, files: string[], mentions: Mention[]) => Promise<string | null>) {
  // Who a send is on its way to ('' for the Dispatcher): a second Enter for the same one waits, another Worker's does not.
  const sending = new Set<string>();
  const form = $<HTMLFormElement>(formSel);
  const input = $<HTMLTextAreaElement>(inputSel);
  // The composer floats over the end of its thread, so the thread keeps that much room below the last message; its
  // decision tray is a popup over the thread that keeps none (ui/tray.ts).
  floatTray(form);
  // Its end: the last message just above the composer.
  const toEnd = (th: HTMLElement) => endTop(th);
  const thread = form.parentElement!.querySelector<HTMLElement>('.thread');
  input.addEventListener('input', () => { if (box === 'chat') shellInput(input); autosize(input); updateSendButton(); historyTyped(box); slashTyped(box); mentionTyped(box); });
  // The list over the composer goes with the focus; a press on one of its rows keeps the focus here.
  input.addEventListener('blur', () => closeCpop(box));
  // Files copied in Explorer or Finder attach as if dropped here.
  input.addEventListener('paste', (e) => pasteFiles(box, e));
  // The + at the left of the bar picks files with the system's dialog; they attach as a drop does.
  const att = form.querySelector<HTMLButtonElement>('.att');
  if (att) { att.dataset.tipKey = isMac ? '⌘U' : 'Ctrl+U'; att.addEventListener('click', () => pickFiles(box)); }
  input.addEventListener('keydown', (e) => {
    if (cpopKeys(e, box)) return;
    if (mentionKeys(e, box)) return;
    if (box === 'chat' && shellKeys(e, input)) { updateSendButton(); return; }
    if (historyKeys(e, box, box === 'chat' && ui.shell)) return;
    if (e.key === 'Enter' && !e.shiftKey && !imeKey(e)) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => void (async () => {
    e.preventDefault();
    if (voiceSubmit(box)) return;
    // The Worker composer is shared: what comes after the send belongs to the Worker it went to.
    const target = box === 'ws' ? ui.wSel : null;
    const to = target ?? '';
    if (sending.has(to)) return;
    // A shell line takes no files and no reply: they stay for the next message.
    const sh = box === 'chat' && ui.shell;
    const files = sh ? [] : [...ui.attach[box]];
    const mentions = sh ? [] : [...ui.mentions[box]];
    const typed = input.value;
    const text = typed.trim() || (files.length ? t('attach.defaultText') : '');
    if (!text) return;
    const reply = ui.reply[box];
    closeCpop(box);
    sending.add(to);
    // Sending goes to the end of the thread, scrolled up or not, and follows what comes after it.
    if (thread) {
      if (box === 'chat') renderChat(true); else renderSession(true);
      scrollQuietly(thread, toEnd(thread));
    }
    const err = await send(text, files, mentions);
    sending.delete(to);
    if (!err && !sh) void rememberSent(box, target, typed);
    if (box === 'ws' && ui.wSel !== target) {
      // Another Worker is on screen by now: what went leaves the draft kept for the one it went to.
      if (err) toast(err, true); else if (target) wsDrafts.sent(target, typed, files, reply as typeof ui.reply.ws, mentions);
      return;
    }
    setSendErr(box, err ?? '');
    if (err) return;
    if (thread) scrollQuietly(thread, toEnd(thread));
    if (!sh && ui.reply[box] === reply) { ui.reply[box] = null; renderReply(box); }
    // What was typed while it went stays.
    if (input.value === typed) input.value = '';
    ui.attach[box] = ui.attach[box].filter((f) => !files.includes(f));
    renderChips(box);
    if (!sh) mentionsSent(box, mentions);
    autosize(input);
    updateSendButton();
    if (box === 'ws') renderComposerDecision();
  })());
}


/** The system's file dialog for a composer (item 1A): the files it picks attach as dropped ones do, and the field gets the focus back. */
// The Worker composer is shared: the files are for the Worker that was on screen when the dialog opened.
let pickFor: { box: Box; worker: string | null } = { box: 'chat', worker: null };
export function pickFiles(box: Box) {
  // A shell line takes no files, so the + is hidden then and Ctrl/Cmd+U does nothing.
  if (box === 'chat' && ui.shell) return;
  pickFor = { box, worker: box === 'ws' ? ui.wSel : null };
  $<HTMLInputElement>('#att-file').click();
}

function bindPicker() {
  const fi = $<HTMLInputElement>('#att-file');
  fi.addEventListener('change', () => {
    const { box, worker } = pickFor;
    const files = fi.files;
    // Another Worker on screen by now: its composer does not take them.
    if (box === 'ws' && ui.wSel !== worker) { fi.value = ''; return; }
    addFiles(box, files);
    fi.value = '';
    if (fileTarget() === box) $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
  });
}

/** Files dropped anywhere go to the visible composer; never let the window navigate to them. */
export function bindDrop() {
  let depth = 0;
  const target = fileTarget;
  bindPicker();
  const setHot = (on: boolean) => {
    const box = target();
    document.querySelectorAll('.composer').forEach((c) => c.classList.remove('drop'));
    if (on && box) $(box === 'chat' ? '#chat-form' : '#ws-form').classList.add('drop');
  };
  document.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; setHot(true); } });
  document.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) setHot(false); });
  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = target() ? 'copy' : 'none';
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    setHot(false);
    const box = target();
    if (!box) { toast(t('attach.where'), true); return; }
    addFiles(box, e.dataTransfer?.files ?? null);
    $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
  });
}

/** What the Dispatcher's composer sends: a shell line, a task's new request, or a message. */
export async function sendChat(text: string, files: string[], mentions: Mention[]): Promise<string | null> {
  if (ui.shell) {
    const r = await tryCall<string>('shell:run', text, shellRepo(), shellWorktree());
    if (r.ok) leaveShell();
    return r.ok ? null : r.error;
  }
  // A command of the app (T-0877) answers no message: no quote goes above its name, and it is no task's new request.
  const command = !!ideSkillOf(text);
  // Under a rerun chip (4B) the text is that task's new request, not a message to the Dispatcher.
  const again = command ? undefined : ui.reply.chat?.rerun;
  if (again) return rerun(again.of, again.mode, withMentions(text, mentions), files);
  // The open screen is one of the likely targets of a short request (T-0423).
  const r = await tryCall('chat:send', withMentions(command ? text : replyText('chat', text), mentions), files, command ? null : ui.reply.chat?.task ?? null, chatPreset(), { view: ui.view, worker: ui.wOpen ? ui.wSel : null, repo: ui.repoSel });
  // The chips went with it.
  if (r.ok) setPreset(null);
  return r.ok ? null : r.error;
}

/** What the Worker composer sends: the answer to the decision its strip names, or a message. */
export async function sendWs(text: string, files: string[], mentions: Mention[]): Promise<string | null> {
  if (!ui.wSel) return null;
  // The decision the strip above the text names, if any; otherwise a normal message (M7). Main answers it only
  // while it is still open.
  const wid = ui.wSel;
  // A message naming another Worker goes to the Dispatcher too, which can pass it on (shared/mentions.ts): it is a
  // message then, not the answer to the decision the chip names, which goes to the Worker alone.
  const other = namesOtherWorker(mentions, wid);
  const answers = !other && ui.decShown?.wid === wid ? ui.decShown.id : null;
  const forward = ui.wFwd.has(wid) || other;
  // Skill chips go with a message, not into an answer; they stay for the next message.
  const preset = answers ? null : wsPreset(wid);
  const r = await tryCall('worker:send', wid, withMentions(replyText('ws', text), mentions), files, answers, forward, preset);
  if (r.ok && preset) wsPresetSent(wid);
  return r.ok ? null : r.error;
}
