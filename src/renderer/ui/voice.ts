// Voice input (T-0202, mock-up 2A): the mic by the send button, the recording row over the text, and the text heard
// so far in the input, the still-guessed end grey. The key and button rules are shared/voice.ts; main has the engine.
// Then a quick Claude pass fixes the names in it (shared/voiceCorrect.ts): each fixed word underlined until it is
// changed, its original a hover away, all of them back with Ctrl/Cmd+Z.
import { imeKey } from '../../shared/ime';
import { VOICE_MAX_MS, insertSpoken, levelBar, osDictation, releaseAction, voiceBy, voiceClock, voiceKeyLabel, type VoiceError, type VoicePartial } from '../../shared/voice';
import { CORRECT_MS, offsetMarks, revertAll, revertMark, shiftMarks, type VoiceFix, type VoiceMark } from '../../shared/voiceCorrect';
import { downloadText, sizeText, type VoiceModelView } from '../../shared/voiceModel';
import { dlgOpen } from './popup';
import { $, closeBtn, esc, fileTarget, iconButton, ide, isMac, S, sym, t, tryCall, ui } from './core';
import { tipLeave, tipPlace } from '../../shared/tip';
import { hovIn } from './tip';
import { autosize } from './composer';

type Box = 'chat' | 'ws';

interface Rec {
  box: Box;
  /** The Worker whose composer it is: another one on screen throws the recording away. */
  worker: string | null;
  phase: 'rec' | 'busy';
  id: string | null;
  t0: number;
  /** Down on the key or the button now, since pressAt. */
  pressing: boolean;
  pressAt: number;
  /** The text before the recording, and where the spoken text goes in it. */
  base: string;
  s: number;
  e: number;
  partial: VoicePartial;
  levels: number[];
  stream: MediaStream | null;
  ctx: AudioContext | null;
  node: AudioWorkletNode | null;
  flushed: (() => void) | null;
  setup: Promise<void>;
  gone: boolean;
  raf: number;
  /** Ends the recording at its limit (VOICE_MAX_MS). */
  limit: number;
}

let rec: Rec | null = null;
/** Why the last recording put nothing in, per composer, until it is closed or the next one starts. */
const lastErr: Record<Box, VoiceError | null> = { chat: null, ws: null };
// The speech model as main last said (voice:model, voice-model): drawn on a 'model' row.
let model: VoiceModelView | null = null;
let modelSeen: ((m: VoiceModelView) => void) | null = null;
/** Settings › Voice draws the model row again on each change of it. */
export const onVoiceModel = (fn: (m: VoiceModelView) => void) => { modelSeen = fn; };
/** The key is down (Ctrl/Cmd+Shift+M), so its release ends a hold. */
let keyDown = false;

/** A recording's text in a composer after it went in: the correction pass on its way (wait), then its fixed words. */
interface Fix { box: Box; worker: string | null; value: string; start: number; end: number; wait: boolean; edited: boolean; marks: VoiceMark[] }
const fixes: Record<Box, Fix | null> = { chat: null, ws: null };
// The hover card of a fixed word: what was heard, what it became, and a button to put it back.
let pop: { el: HTMLElement; box: Box; i: number } | null = null;
let popHide = 0;
const undoKey = () => (isMac ? '⌘Z' : 'Ctrl+Z');

const els = (box: Box) => ({
  form: $<HTMLFormElement>(box === 'chat' ? '#chat-form' : '#ws-form'),
  input: $<HTMLTextAreaElement>(box === 'chat' ? '#chat-input' : '#ws-input'),
  mic: $<HTMLButtonElement>(box === 'chat' ? '#chat-mic' : '#ws-mic'),
  row: $(box === 'chat' ? '#chat-vrow' : '#ws-vrow'),
  err: $(box === 'chat' ? '#chat-verr' : '#ws-verr'),
  mirror: $(box === 'chat' ? '#chat-vmirror' : '#ws-vmirror'),
});

const on = () => S?.settings.voiceOn === true;
const mode = () => S?.settings.voiceMode ?? 'both';
/** The system's dictation listens, not the app (shared/voice.ts VoiceBy): the key and the mic only focus the input. */
const byOs = () => voiceBy(S?.settings.voiceBy, ide.platform) === 'os';
/** A composer takes voice now: on screen, not in shell mode, nothing over the window. */
const takes = (box: Box | null): box is Box => !!box && on() && !(box === 'chat' && ui.shell) && !dlgOpen();

/** Send while a recording is on in this composer: it ends the recording, and the text waits to be sent. */
export function voiceSubmit(box: Box): boolean {
  if (rec?.box !== box) { endFix(box); return false; }
  void stop();
  return true;
}

/** Throws away a recording in this composer now (the Worker composer is about to show another Worker's draft). */
export function voiceCancel(box: Box) {
  // The input still has this recording's text in it (the swap comes after), so it goes back to what it was.
  if (rec?.box === box) cancel(true);
  endFix(box);
}

/** The composer the recording is for is no longer the one on screen: its text must not be touched. */
const away = (r: Rec) => fileTarget() !== r.box || (r.box === 'ws' && ui.wSel !== r.worker);

/** The mic shows with voice on; drawn with the state. */
export function syncVoice() {
  for (const box of ['chat', 'ws'] as Box[]) {
    const { mic } = els(box);
    if (!mic) continue;
    mic.hidden = !on();
    const os = byOs();
    // The app's recording has no place with the system's dictation: one that runs is thrown away.
    if ((!on() || os) && rec?.box === box) cancel();
    if ((!on() || os) && lastErr[box]) showErr(box, null);
    // Its name follows the language (applyStaticText would not know a recording is on), its key the method.
    if (rec?.box !== box) { const name = t(os ? 'voice.os' : 'voice.mic'); mic.setAttribute('aria-label', name); mic.dataset.tip = name; }
    mic.dataset.tipKey = os ? osDictation(ide.platform)!.key : voiceKeyLabel(isMac);
    if (!on()) endFix(box);
  }
}

export function initVoice() {
  for (const box of ['chat', 'ws'] as Box[]) {
    const { mic, row, err, input, mirror } = els(box);
    mic.dataset.tipKey = voiceKeyLabel(isMac);
    mic.setAttribute('aria-keyshortcuts', isMac ? 'Meta+Shift+M' : 'Control+Shift+M');
    // Held is push to talk, a tap starts and a second one stops; the button keeps the focus where it was.
    mic.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      mic.setPointerCapture(e.pointerId);
      press(box);
    });
    const up = () => release();
    mic.addEventListener('pointerup', up);
    mic.addEventListener('pointercancel', up);
    // Enter or Space on the focused button: on, and off again.
    mic.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      if (rec) { void stop(); return; }
      press(box);
      release(true);
    });
    row.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
      if (!b) return;
      const v = b.dataset.v;
      if (v === 'fx-x') endFix(box);
      else if (v === 'fx-undo') undoFix(box);
      else if (v === 'x') cancel(); else void stop();
    });
    // The user's own change to the text: a pass still on its way is dropped, the fixed words it did not touch stay.
    input.addEventListener('input', () => {
      const f = fixes[box];
      if (!f || input.value === f.value) return;
      if (f.wait) { endFix(box); return; }
      f.marks = shiftMarks(f.value, input.value, f.marks);
      f.value = input.value;
      f.edited = true;
      hidePop();
      if (f.marks.length) drawFix(box); else endFix(box);
    });
    input.addEventListener('scroll', () => { if (fixes[box]) { mirror.scrollTop = input.scrollTop; hidePop(); } });
    input.addEventListener('mousemove', (e) => {
      const f = fixes[box];
      if (!f || f.wait) return;
      const i = markAt(box, e.clientX, e.clientY);
      if (i >= 0) showPop(box, i); else laterHidePop();
    });
    input.addEventListener('mouseleave', laterHidePop);
    err.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
      if (!b) return;
      const v = b.dataset.v;
      if (v === 'dl') { void tryCall('voice:download'); return; }
      if (v === 'dlx') { void tryCall('voice:download-cancel'); return; }
      if (v === 'privacy') void tryCall('voice:privacy');
      showErr(box, null);
    });
  }
  // Before the composer's own keys: Esc throws the recording away, Enter puts its text in.
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyM') {
      const box = rec?.box ?? fileTarget();
      if (!takes(box)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      keyDown = true;
      press(box);
      return;
    }
    if (!rec) {
      const box = fileTarget();
      const f = box ? fixes[box] : null;
      if (!box || !f) return;
      // Keys meant elsewhere (a terminal, a dialog) are left alone (T-0323).
      if (!els(box).form.contains(document.activeElement)) return;
      // Esc skips a pass on its way; Ctrl/Cmd+Z in the text, before the user changed it, puts every fixed word back.
      if (e.key === 'Escape' && f.wait) { e.preventDefault(); e.stopPropagation(); endFix(box); return; }
      if (!f.wait && !f.edited && e.code === 'KeyZ' && (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && document.activeElement === els(box).input) {
        e.preventDefault();
        e.stopPropagation();
        undoFix(box);
      }
      return;
    }
    // Only in its composer: Esc there, Enter in the input (on ✗ and ✓ it presses them) (T-0323).
    const { form, input } = els(rec.box);
    if (e.key === 'Escape' && form.contains(document.activeElement)) { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !imeKey(e) && document.activeElement === input) { e.preventDefault(); e.stopPropagation(); void stop(); }
  }, true);
  window.addEventListener('keyup', (e) => {
    if (!keyDown) return;
    if (e.code === 'KeyM' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') { keyDown = false; release(); }
  }, true);
  window.addEventListener('blur', () => { if (keyDown) { keyDown = false; release(); } });
  ide.onVoiceModel((v) => {
    model = v as VoiceModelView;
    for (const box of ['chat', 'ws'] as Box[]) if (lastErr[box] === 'model') showErr(box, model.ready ? null : 'model');
    modelSeen?.(model);
  });
  ide.onVoicePartial((id, p) => {
    if (!rec || rec.id !== id || rec.phase !== 'rec') return;
    rec.partial = { done: String(p?.done ?? ''), pending: String(p?.pending ?? '') };
    drawText();
  });
  syncVoice();
}

/** The key or the button went down. A second press while one runs ends it. */
function press(box: Box) {
  if (rec) {
    if (rec.phase === 'rec' && !rec.pressing) void stop();
    return;
  }
  if (!takes(box)) return;
  // The system's dictation types where the cursor is, under its own key: all the app does is put the cursor there.
  if (byOs()) { els(box).input.focus(); return; }
  start(box);
}

/** Let go: push to talk ends, a tap leaves it running (shared/voice.ts releaseAction). */
function release(tap = false) {
  if (!rec || !rec.pressing) return;
  rec.pressing = false;
  const held = tap ? 0 : performance.now() - rec.pressAt;
  if (!tap && releaseAction(mode(), held) === 'stop') void stop();
  else drawRow();
}

function start(box: Box) {
  showErr(box, null);
  endFix(box);
  const { input } = els(box);
  const now = performance.now();
  const r: Rec = {
    box, worker: box === 'ws' ? ui.wSel : null, phase: 'rec', id: null, t0: now, pressing: true, pressAt: now,
    base: input.value, s: input.selectionStart ?? input.value.length, e: input.selectionEnd ?? input.value.length,
    partial: { done: '', pending: '' }, levels: [], stream: null, ctx: null, node: null, flushed: null,
    setup: Promise.resolve(), gone: false, raf: 0, limit: 0,
  };
  rec = r;
  r.setup = open(r);
  input.readOnly = true;
  drawAll();
  const tick = () => {
    if (rec !== r) return;
    // Gone from the screen (another view, another Worker, Settings): the recording goes with it.
    if (away(r)) { cancel(); return; }
    drawLive();
    r.raf = requestAnimationFrame(tick);
  };
  r.raf = requestAnimationFrame(tick);
  // Not in the frame: a hidden or minimized window gets none, and the microphone would stay on (T-0607).
  r.limit = window.setInterval(() => { if (r.phase === 'rec' && performance.now() - r.t0 >= VOICE_MAX_MS) void stop(); }, 1000);
}

/** The microphone, the tap on it and the engine's session. A failure ends the recording with its row. */
async function open(r: Rec) {
  const fail = (code: VoiceError) => { if (rec === r) finish(r, { error: code }); };
  const access = await tryCall<string>('voice:access');
  if (r.gone) return;
  if (access.ok && (access.v === 'denied' || access.v === 'restricted')) return fail('denied');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    const name = (e as DOMException)?.name;
    return fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'nodevice');
  }
  r.stream = stream;
  if (r.gone) return closeAudio(r);
  const begun = await tryCall<string>('voice:begin');
  if (r.gone) { if (begun.ok) void tryCall('voice:cancel', begun.v); return closeAudio(r); }
  if (!begun.ok) { closeAudio(r); return fail((/voice:(\w+)/.exec(begun.error)?.[1] as VoiceError) || 'engine'); }
  r.id = begun.v;
  try {
    const ctx = new AudioContext();
    r.ctx = ctx;
    // A context made long after the press (a slow permission prompt) can start suspended and would hear nothing.
    if (ctx.state === 'suspended') await ctx.resume();
    await ctx.audioWorklet.addModule(new URL('voiceWorklet.js', location.href).href);
    if (r.gone) return closeAudio(r);
    const node = new AudioWorkletNode(ctx, 'oma-voice');
    r.node = node;
    node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number; last: boolean }>) => {
      const { pcm, level, last } = e.data;
      if (r.id && pcm.byteLength) ide.voicePcm(r.id, pcm);
      r.levels.push(level);
      if (r.levels.length > 600) r.levels.splice(0, r.levels.length - 600);
      if (last) r.flushed?.();
    };
    ctx.createMediaStreamSource(stream).connect(node);
    // Not heard: the tap writes nothing out, but a node the output does not pull may not run.
    node.connect(ctx.destination);
  } catch {
    closeAudio(r);
    fail('nodevice');
  }
}

function closeAudio(r: Rec) {
  r.node?.port.close();
  r.node?.disconnect();
  void r.ctx?.close().catch(() => {});
  r.stream?.getTracks().forEach((tr) => tr.stop());
  r.node = null;
  r.ctx = null;
  r.stream = null;
}

/** ✓, Enter, the key again or the end of a hold: the sound so far becomes text where the cursor was. */
async function stop() {
  const r = rec;
  if (!r || r.phase !== 'rec') return;
  r.phase = 'busy';
  r.pressing = false;
  drawAll();
  await r.setup;
  if (rec !== r) return;
  if (r.node) {
    const node = r.node;
    // The audio thread sends the rest of the sound and says it was the last; a busy one gets a second.
    await new Promise<void>((res) => {
      const late = setTimeout(res, 1000);
      r.flushed = () => { clearTimeout(late); res(); };
      node.port.postMessage('flush');
    });
  }
  closeAudio(r);
  if (rec !== r || !r.id) return;
  const got = await tryCall<{ text: string } | { error: VoiceError }>('voice:end', r.id);
  if (rec !== r) return;
  finish(r, got.ok && got.v ? got.v : { error: 'engine' });
}

/** Esc or ✗: nothing goes in, the text is as it was. */
function cancel(restore = false) {
  const r = rec;
  if (!r) return;
  r.gone = true;
  if (r.id) void tryCall('voice:cancel', r.id);
  closeAudio(r);
  finish(r, null, restore);
}

function finish(r: Rec, out: { text: string } | { error: VoiceError } | null, restore = false) {
  r.gone = true;
  cancelAnimationFrame(r.raf);
  clearInterval(r.limit);
  closeAudio(r);
  rec = null;
  const { input } = els(r.box);
  input.readOnly = false;
  if (away(r) && !restore) {
    // Another Worker's draft is in the input now; otherwise it still holds the heard words, which go (T-0323).
    if (!(r.box === 'ws' && ui.wSel !== r.worker)) { input.value = r.base; autosize(input); }
    drawAll();
    return;
  }
  if (out && 'text' in out) {
    const put = insertSpoken(r.base, r.s, r.e, out.text);
    input.value = put.value;
    input.setSelectionRange(put.end, put.end);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (S?.settings.voiceCorrect !== false && put.end > put.start) void startFix(r, put);
  } else {
    input.value = r.base;
    input.setSelectionRange(r.s, r.e);
    autosize(input);
  }
  drawAll();
  if (out && 'error' in out) showErr(r.box, out.error);
  if (fileTarget() === r.box) input.focus();
}

/** The row over the text for a recording that put nothing in; what to do about it when there is something. */
function showErr(box: Box, code: VoiceError | null) {
  lastErr[box] = code;
  const { err, mic } = els(box);
  if (!err) return;
  err.hidden = !code;
  err.classList.toggle('warn', code === 'nospeech');
  mic?.classList.toggle('off', code === 'denied' || code === 'engine' || code === 'model' || code === 'nodevice');
  if (!code) { err.innerHTML = ''; return; }
  if (code === 'model') { drawModel(box); return; }
  const icon = code === 'engine' ? sym('s-cpu') : sym('s-alert', code === 'nospeech' ? '' : 'c-error');
  const act = code === 'denied' ? `<button type="button" class="btn btn-sm btn-ghost cbtn" data-v="privacy">${sym('s-external')}${esc(t('voice.privacy'))}</button>` : '';
  err.innerHTML = `${icon}<span>${esc(t(`voice.err.${code}`))}</span>${act}${xBtn('x', t('err.dismiss'))}`;
}

const xBtn = (v: string, label: string) => closeBtn('', label, { attrs: ` data-v="${v}"` });

/** The no-model row: the model's size to download it, then its progress (cancellable), or a retry when it failed. */
function drawModel(box: Box) {
  const { err } = els(box);
  if (!model) {
    void tryCall<VoiceModelView>('voice:model').then((r) => { if (r.ok) { model = r.v; if (lastErr[box] === 'model') drawModel(box); } });
    return;
  }
  const m = model;
  err.classList.remove('warn');
  if (m.done !== null) {
    const pct = m.bytes > 0 ? Math.min(100, Math.floor((m.done / m.bytes) * 100)) : 0;
    err.innerHTML = `${sym('s-cpu')}<i class="vbar" role="progressbar" aria-label="${esc(t('voice.dl'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" style="--p: ${pct}%"><b></b></i><span class="vdl">${esc(downloadText(m.done, m.bytes))}</span>${xBtn('dlx', t('voice.dlCancel'))}`;
    return;
  }
  const msg = m.failed ? t('voice.err.download') : t('voice.err.model');
  const act = m.failed
    ? `<button type="button" class="btn btn-sm btn-ghost cbtn" data-v="dl">${sym('s-refresh')}${esc(t('retry'))}</button>`
    : `<button type="button" class="btn btn-sm btn-ghost cbtn" data-v="dl" data-tip="${esc(t('voice.dl'))}" aria-label="${esc(`${t('voice.dl')} · ${sizeText(m.bytes)}`)}">${sym('s-down')}${esc(sizeText(m.bytes))}</button>`;
  err.innerHTML = `${m.failed ? sym('s-alert', 'c-error') : sym('s-cpu')}<span>${esc(msg)}</span>${act}${xBtn('x', t('err.dismiss'))}`;
}

function drawAll() {
  for (const box of ['chat', 'ws'] as Box[]) {
    const { form, mic, row, mirror, input } = els(box);
    const mine = rec?.box === box ? rec : null;
    form.classList.toggle('vrec', !!mine);
    mic.classList.toggle('rec', !!mine && mine.phase === 'rec');
    mic.setAttribute('aria-pressed', mine ? 'true' : 'false');
    const label = mine ? t('voice.stop') : t('voice.mic');
    mic.setAttribute('aria-label', label);
    mic.dataset.tip = label;
    if (!mine) { drawFix(box); continue; }
    form.classList.remove('vfixing');
    row.classList.remove('vfix');
    mirror.classList.remove('vmarks');
    row.hidden = false;
    mirror.hidden = false;
    row.innerHTML = `<span class="vdot" aria-hidden="true"></span><canvas class="vwave" aria-hidden="true"></canvas><span class="vtime"></span><span class="vmode"></span>`
      + `<button type="button" class="sqb vx" data-v="x" aria-label="${esc(t('voice.cancel'))}" data-tip="${esc(t('voice.cancel'))}" data-tip-key="Esc">${sym('s-x')}</button>`
      + `<button type="button" class="sqb vok" data-v="ok" aria-label="${esc(t('voice.insert'))}" data-tip="${esc(t('voice.insert'))}" data-tip-key="Enter">${sym('s-tick')}</button>`;
    row.setAttribute('aria-label', t(mine.phase === 'busy' ? 'voice.busy' : 'voice.rec'));
    if (!input.matches(':focus') && fileTarget() === box) input.focus();
  }
  drawRow();
  drawText();
}

/** The parts of the row that change with the press: busy, held or running on. */
function drawRow() {
  if (!rec) return;
  const { row, mic } = els(rec.box);
  const busy = rec.phase === 'busy';
  row.classList.toggle('busy', busy);
  const held = rec.pressing && mode() !== 'toggle';
  mic.classList.toggle('hold', held);
  const m = row.querySelector<HTMLElement>('.vmode');
  if (m) {
    m.className = `vmode${held ? ' held' : ''}`;
    m.innerHTML = busy ? '' : held ? `${sym('s-mic')}${esc(t('voice.hold'))}` : `${sym('s-lock')}${esc(t('voice.toggle'))}`;
    m.hidden = busy;
  }
  const ok = row.querySelector<HTMLButtonElement>('.vok');
  if (ok && ok.disabled !== busy) { ok.disabled = busy; ok.classList.toggle('spin', busy); ok.innerHTML = sym(busy ? 's-spin' : 's-tick'); }
  for (const b of row.querySelectorAll<HTMLElement>('.vx, .vok')) b.hidden = held;
}

/** The input shows the text heard so far in place, the grey guess at its end drawn by the mirror over it. */
function drawText() {
  if (!rec || away(rec)) return;
  const { input, mirror } = els(rec.box);
  const { done, pending } = rec.partial;
  const said = [done, pending].filter(Boolean).join(' ');
  const put = said ? insertSpoken(rec.base, rec.s, rec.e, said) : { value: rec.base, start: rec.s, end: rec.s };
  const grey = rec.phase === 'busy' ? said.length : pending.length;
  const gs = put.end - grey;
  input.value = put.value;
  autosize(input);
  mirror.innerHTML = `${esc(put.value.slice(0, gs))}<span class="pend">${esc(put.value.slice(gs, put.end))}</span>${esc(put.value.slice(put.end))}\u200b`;
  placeMirror(input, mirror);
  if (said) { input.setSelectionRange(put.end, put.end); input.scrollTop = input.scrollHeight; mirror.scrollTop = input.scrollTop; }
}

function placeMirror(input: HTMLTextAreaElement, mirror: HTMLElement) {
  mirror.style.left = `${input.offsetLeft}px`;
  mirror.style.top = `${input.offsetTop}px`;
  mirror.style.width = `${input.offsetWidth}px`;
  mirror.style.height = `${input.offsetHeight}px`;
  mirror.scrollTop = input.scrollTop;
}

/** Each frame: the time, the wave from the loudness of the last blocks, newest on the right. */
function drawLive() {
  if (!rec) return;
  const { row, input, mirror } = els(rec.box);
  placeMirror(input, mirror);
  const time = row.querySelector<HTMLElement>('.vtime');
  if (time && rec.phase === 'rec') time.textContent = voiceClock(performance.now() - rec.t0);
  const cv = row.querySelector<HTMLCanvasElement>('.vwave');
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.fillStyle = getComputedStyle(cv).color;
  const bar = 2.5;
  const step = bar + 2;
  const n = Math.floor((w + 2) / step);
  const lv = rec.levels.slice(-n);
  for (let i = 0; i < n; i++) {
    const l = lv[i - (n - lv.length)];
    const bh = Math.max(2, Math.round(h * levelBar(l ?? 0)));
    const x = w - (n - i) * step + 2;
    g.beginPath();
    g.roundRect(x, (h - bh) / 2, bar, bh, bar / 2);
    g.fill();
  }
}


/** The text just put in goes to the correction pass; its answer takes the text's place if nobody changed it meanwhile. */
async function startFix(r: Rec, put: { value: string; start: number; end: number }) {
  const box = r.box;
  const f: Fix = { box, worker: r.worker, value: put.value, start: put.start, end: put.end, wait: true, edited: false, marks: [] };
  fixes[box] = f;
  drawFix(box);
  // Main ends the pass at CORRECT_MS; a little after it the shimmer goes whatever happens.
  const late = new Promise<{ ok: false }>((res) => { window.setTimeout(() => res({ ok: false }), CORRECT_MS + 2000); });
  const got = await Promise.race([tryCall<VoiceFix | null>('voice:correct', put.value.slice(put.start, put.end), box), late]);
  if (fixes[box] !== f || !f.wait) return;
  const { input } = els(box);
  if (!got.ok || !got.v || input.value !== f.value || (box === 'ws' && ui.wSel !== f.worker)) { endFix(box); return; }
  const caret = input.selectionEnd === f.end;
  const v = f.value.slice(0, f.start) + got.v.text + f.value.slice(f.end);
  f.marks = offsetMarks(got.v.marks, f.start);
  f.end = f.start + got.v.text.length;
  f.value = v;
  f.wait = false;
  input.value = v;
  if (caret) input.setSelectionRange(f.end, f.end);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  drawFix(box);
}

/** The pass or its marks are over: skipped, sent, changed away, or every word put back. */
function endFix(box: Box) {
  const f = fixes[box];
  if (!f) return;
  fixes[box] = null;
  if (f.wait) void tryCall('voice:correct-cancel', box);
  hidePop();
  drawFix(box);
}

function undoFix(box: Box) {
  const f = fixes[box];
  if (!f || f.wait) return;
  const { input } = els(box);
  const v = revertAll(f.value, f.marks);
  const at = Math.max(0, Math.min(v.length, (input.selectionEnd ?? v.length) + v.length - f.value.length));
  endFix(box);
  input.value = v;
  input.setSelectionRange(at, at);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

function undoOne(box: Box, i: number) {
  const f = fixes[box];
  if (!f || f.wait || !f.marks[i]) return;
  const { input } = els(box);
  const r = revertMark(f.value, f.marks, i);
  f.value = r.value;
  f.marks = r.marks;
  input.value = r.value;
  input.setSelectionRange(r.caret, r.caret);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  hidePop();
  if (f.marks.length) drawFix(box); else endFix(box);
}

const sqbBtn = (v: string, label: string, icon: string, key: string) =>
  iconButton('', icon, label, { own: true, cls: 'sqb', attrs: ` data-v="${v}"${key ? ` data-tip-key="${esc(key)}"` : ''}` });

// A zero-width space ends the mirror, so a last empty line keeps its height.
const ZW = String.fromCharCode(0x200b);

/** The row and the mirror of a composer with no recording: the pass on its way, its fixed words, or nothing. */
function drawFix(box: Box) {
  if (rec?.box === box) return;
  const f = fixes[box];
  const { form, row, mirror, input } = els(box);
  form.classList.toggle('vfixing', !!f?.wait);
  row.classList.remove('busy');
  row.classList.toggle('vfix', !!f);
  mirror.classList.toggle('vmarks', !!f && !f.wait);
  row.hidden = !f;
  mirror.hidden = !f;
  if (!f) { row.innerHTML = ''; mirror.innerHTML = ''; return; }
  const n = f.marks.length;
  const label = f.wait ? t('voice.fixing') : t('voice.fixed', { n });
  row.setAttribute('aria-label', label);
  row.innerHTML = `<span class="vspark${f.wait ? ' spin' : ''}" aria-hidden="true">${sym('s-sparkle')}</span><span class="vmode acc">${esc(label)}</span><span class="vfill"></span>`
    + (f.wait ? sqbBtn('fx-x', t('voice.fixSkip'), 's-x', 'Esc') : sqbBtn('fx-undo', t('voice.revertAll'), 's-refresh', undoKey()));
  const v = f.value;
  if (f.wait) {
    mirror.innerHTML = `${esc(v.slice(0, f.start))}<span class="shim">${esc(v.slice(f.start, f.end))}</span>${esc(v.slice(f.end))}${ZW}`;
  } else {
    let h = '';
    let at = 0;
    f.marks.forEach((m, i) => { h += `${esc(v.slice(at, m.start))}<span class="fx" data-i="${i}">${esc(v.slice(m.start, m.end))}</span>`; at = m.end; });
    mirror.innerHTML = `${h}${esc(v.slice(at))}${ZW}`;
  }
  placeMirror(input, mirror);
  // Again once the input has its new height (autosize runs on the same input event).
  requestAnimationFrame(() => { if (fixes[box] === f) placeMirror(input, mirror); });
}

/** The fixed word under the pointer, from the mirror's boxes of it. */
function markAt(box: Box, x: number, y: number): number {
  for (const s of els(box).mirror.querySelectorAll<HTMLElement>('.fx')) {
    for (const r of s.getClientRects()) if (x >= r.left && x <= r.right && y >= r.top - 2 && y <= r.bottom + 2) return Number(s.dataset.i);
  }
  return -1;
}

function showPop(box: Box, i: number) {
  clearTimeout(popHide);
  if (pop?.box === box && pop.i === i) return;
  const f = fixes[box];
  const span = els(box).mirror.querySelector<HTMLElement>(`.fx[data-i="${i}"]`);
  const m = f?.marks[i];
  if (!f || !span || !m) return;
  hidePop();
  const el = document.createElement('div');
  el.className = 'vpop';
  el.innerHTML = `<s>${esc(m.from)}</s>${sym('s-chev', 'ar')}<b>${esc(f.value.slice(m.start, m.end))}</b>${sqbBtn('fx-one', t('voice.revert'), 's-refresh', '')}`;
  el.addEventListener('pointerdown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-v="fx-one"]')) undoOne(box, i); });
  el.addEventListener('mouseenter', () => clearTimeout(popHide));
  el.addEventListener('mouseleave', laterHidePop);
  document.body.append(el);
  pop = { el, box, i };
  // Over the word and inside the window: near an edge or in a narrow pane the card moves, it is never clipped.
  const r = span.getClientRects()[0] ?? span.getBoundingClientRect();
  const p = tipPlace(r, el.offsetWidth, el.offsetHeight, innerWidth, innerHeight, false);
  el.style.left = `${p.left}px`;
  el.style.top = `${p.top}px`;
  el.dataset.side = p.below ? 'below' : 'above';
  hovIn(el);
  // It goes as every hover popup does: on Escape, when the window is resized or loses the focus.
  window.addEventListener('keydown', popKey, true);
  window.addEventListener('resize', hidePop);
  window.addEventListener('blur', hidePop);
}

function popKey(e: KeyboardEvent) {
  if (e.key === 'Escape') hidePop();
}

function hidePop() {
  clearTimeout(popHide);
  if (!pop) return;
  window.removeEventListener('keydown', popKey, true);
  window.removeEventListener('resize', hidePop);
  window.removeEventListener('blur', hidePop);
  pop.el.remove();
  pop = null;
}

function laterHidePop() {
  clearTimeout(popHide);
  popHide = window.setTimeout(hidePop, tipLeave(true));
}
