// The mascot (T-0435, plan T-0432 §3–§5): one element in a layer over the window, at home under the sidebar's last
// section. It reads rects only (nothing goes into the sidebar's DOM, so no row changes size), plays its pack's sheet
// with WAAPI `steps()` on `translate` (compositor only), and takes its mood from the app state (shared/mascot.ts).
import type { AppState } from '../../shared/types';
import { BUILTIN_PACK, MASCOT_SIZES, animatedFiles, fallback, isAnimatedFile, isNight, mascotEvents, mascotMood, mascotUrl, moodFacts, playFps, playsOnce, walks, type MascotAnim, type MascotManifest, type MascotMotion, type MascotState, type PackView } from '../../shared/mascot';
import { clampX, homeFloor, roamFloor, roamVisit, walkMs, wander, wantsBand, type Floor } from '../../shared/mascotPath';
import { railOpensView, type SideSec } from '../../shared/sideRail';
import { S, call, esc, t, ui } from './core';
import { closePop, openPop, pop, type Opt } from './controls';
import { openSettings } from './settings';
import { still } from './motion';
import { dropStrips, stripOf } from './mascotAnim';
import { jumpTo, sideCounts } from './sidebar';
import { go } from './history';

/** How often the mood is looked at again with no state update (to fall asleep when nothing happens). */
const TICK = 60_000;
/** The fade when it leaves or comes back (matches --dur-base). */
const FADE = 200;

const m = {
  packs: null as PackView[] | null,
  el: null as HTMLButtonElement | null,
  view: null as HTMLElement | null,
  img: null as HTMLImageElement | null,
  badge: null as HTMLElement | null,
  /** What the element was built for: pack, rev and size. */
  built: '',
  /** What plays now: state, file and motion. */
  shown: '',
  mood: 'idle' as MascotState,
  once: null as MascotState | null,
  next: null as MascotState | null,
  walking: false,
  frames: null as Animation | null,
  walk: null as Animation | null,
  floor: null as Floor | null,
  x: Number.NaN,
  from: 0,
  to: 0,
  prev: null as AppState | null,
  lastInput: Date.now(),
  seenAt: 0,
  wanderT: 0,
  onceT: 0,
  tickT: 0,
  hideT: 0,
  /** The sidebar is folding or unfolding: its rects are mid-transition, so nothing is placed until it ends. */
  folding: false,
  /** The pack list asked of main now, and how many were asked (a late answer to an older ask is dropped). */
  loading: null as Promise<void> | null,
  asked: 0,
  /** A place() waiting for the next frame. */
  placeF: 0,
  /** Where it stands: its home in the sidebar or the band above the composer. */
  at: null as 'home' | 'band' | null,
  /** On one of its visits to the chat (roaming on), and the timer of the next start or end. */
  visiting: false,
  visitT: 0,
  shyT: 0,
  scrollT: 0,
};

/* ---------- Packs ---------- */

/** The packs main has (built-in first); null until the first load. */
export const mascotPacks = () => m.packs;

/**
 * Asks main for the packs again. Callers at the same time share one ask (unless `fresh`, after an import or a removal);
 * a failed ask leaves the list unknown, so the next Settings visit or sync asks again.
 */
export function loadMascotPacks(fresh = false): Promise<void> {
  if (m.loading && !fresh) return m.loading;
  const n = ++m.asked;
  const run = (async () => {
    const got = await call<PackView[]>('mascot:list');
    if (n !== m.asked) return;
    m.loading = null;
    if (!got) return;
    dropStrips(got);
    m.packs = got;
    m.built = '';
    syncMascot();
  })();
  m.loading = run;
  return run;
}

/** The chosen pack, or the built-in one when the chosen one is gone or failed its checks. */
function pack(): (PackView & { manifest: MascotManifest }) | null {
  const ok = (p: PackView | undefined) => (p?.manifest ? (p as PackView & { manifest: MascotManifest }) : null);
  return ok(m.packs?.find((p) => p.id === S?.settings.mascotPack)) ?? ok(m.packs?.find((p) => p.id === BUILTIN_PACK));
}

const motion = (): MascotMotion => (still() ? 'still' : S?.settings.mascotMotion ?? 'full');

/** A state this window can play from the pack: a sheet row or a PNG strip (animated images and Lottie come later). */
function playable(man: MascotManifest, st: MascotState) {
  const a = man.states[st];
  if (!a) return false;
  if (a.row !== undefined) return !!man.sheet;
  if (a.lottie) return !!animated(a.lottie);
  if (a.file && isAnimatedFile(a.file)) return !!animated(a.file);
  return !!a.file && /\.png$/i.test(a.file);
}

/** An animated image's or Lottie file's strip; until it is cut the state falls back, and it plays as soon as it is ready. */
function animated(file: string) {
  const p = pack();
  if (!p) return null;
  return stripOf(p, file, replay(p));
}

/** Plays again once a strip is ready: its state's key holds the strip's URL, so only a state now playable changes. */
const replay = (p: PackView) => () => { if (pack() === p && m.el) play(); };

/** Display px per frame px, the box and its feet. */
function geometry(man: MascotManifest) {
  const h = MASCOT_SIZES[S?.settings.mascotSize ?? 'm'];
  const k = h / man.frame.h;
  return { k, w: Math.round(man.frame.w * k), h, ax: man.anchor.x * k, ay: man.anchor.y * k };
}

/* ---------- The element ---------- */

function build(p: PackView & { manifest: MascotManifest }) {
  const layer = document.getElementById('msc-layer');
  if (!layer) return false;
  const key = `${p.id}|${p.rev}|${S?.settings.mascotSize}`;
  if (m.el && m.built === key) return true;
  stopMotion();
  m.floor = null;
  const g = geometry(p.manifest);
  layer.innerHTML = '<button type="button" class="msc out" tabindex="-1"><span class="msc-view"><img alt="" draggable="false"></span><span class="n ask" hidden></span></button>';
  m.el = layer.querySelector('.msc');
  m.view = layer.querySelector('.msc-view');
  m.img = layer.querySelector('img');
  m.badge = layer.querySelector('.n');
  const el = m.el!;
  el.setAttribute('aria-label', t('mascot.on'));
  el.dataset.tip = t('mascot.on');
  el.style.width = `${g.w}px`;
  el.style.height = `${g.h}px`;
  el.classList.toggle('px', p.manifest.pixelArt);
  el.addEventListener('click', poked);
  // Every animated state is decoded ahead, so a one-shot does not miss its first turn.
  for (const f of animatedFiles(p.manifest)) stripOf(p, f, replay(p));
  m.built = key;
  m.shown = '';
  m.at = null;
  m.x = Number.NaN;
  return true;
}

function remove() {
  stopMotion();
  clearTimeout(m.hideT);
  m.folding = false;
  const layer = document.getElementById('msc-layer');
  if (layer) layer.innerHTML = '';
  m.el = m.view = m.img = m.badge = null;
  m.built = m.shown = '';
  m.floor = null;
  m.at = null;
  m.x = Number.NaN;
}

/** Timers and animations off: hidden window, hidden mascot or a new element. */
function stopMotion() {
  clearTimeout(m.visitT);
  m.visitT = 0;
  m.visiting = false;
  clearTimeout(m.wanderT);
  clearTimeout(m.onceT);
  m.wanderT = 0;
  halt();
  m.frames?.cancel();
  m.frames = null;
  m.once = m.next = null;
  m.shown = '';
  clearTimeout(m.shyT);
  clearTimeout(m.scrollT);
  m.el?.classList.remove('shy');
}

/** Stops a walk where it is now. */
function halt() {
  const run = m.walk;
  if (!run) return;
  const f = Number(run.effect?.getComputedTiming().progress ?? 1);
  m.x = m.from + (m.to - m.from) * (Number.isFinite(f) ? f : 1);
  run.cancel();
  m.walk = null;
  m.walking = false;
  if (m.el && m.floor) m.el.style.translate = at(m.x);
}

/** Where the element's corner goes for its feet to stand at `x` on the floor. */
function at(x: number) {
  const p = pack();
  if (!p || !m.floor) return '0 0';
  const g = geometry(p.manifest);
  return `${Math.round(x - g.ax)}px ${Math.round(m.floor.y - g.ay)}px`;
}

/* ---------- Playing ---------- */

/** What it shows now: a one-shot, else walking, else its mood. */
const current = (): MascotState => m.once ?? (m.walking ? 'walk' : m.mood);

function play() {
  const p = pack();
  const { el, img } = m;
  if (!p || !el || !img) return;
  const man = p.manifest;
  const { state, dim } = fallback(current(), (s) => playable(man, s));
  el.classList.toggle('dim', dim);
  const a = man.states[state];
  if (!a || !playable(man, state)) { el.hidden = true; return; }
  el.hidden = false;
  const g = geometry(man);
  const dense = a.row !== undefined && !!man.sheet2x && devicePixelRatio * g.k > 1;
  const file = a.row !== undefined ? (dense ? man.sheet2x! : man.sheet!) : a.file!;
  const strip = a.lottie ? animated(a.lottie) : a.file && isAnimatedFile(a.file) ? animated(a.file) : null;
  const src = strip ? strip.url : mascotUrl(p.id, file, p.rev);
  const mo = motion();
  const key = `${state}|${src}|${mo}`;
  if (key === m.shown) return;
  m.shown = key;
  m.frames?.cancel();
  m.frames = null;
  if (img.getAttribute('src') !== src) {
    const scale = g.k / (dense ? 2 : 1);
    img.onload = () => { img.style.width = `${img.naturalWidth * scale}px`; };
    img.src = src;
  }
  animate(img, strip ? { ...a, frames: strip.frames, fps: strip.fps } : a, g, mo);
}

/**
 * Frames by `steps(n)` on the image's `translate`. A one-shot plays once and ends; a state that does not loop holds its
 * last frame (the image's own place once the animation is over).
 */
function animate(img: HTMLImageElement, a: MascotAnim, g: ReturnType<typeof geometry>, mo: MascotMotion) {
  const n = a.frames ?? 1;
  const y = -(a.row ?? 0) * g.h;
  const once = !!m.once;
  const fps = playFps(a, mo);
  clearTimeout(m.onceT);
  img.style.translate = `${once || a.loop || fps === 0 ? 0 : -(n - 1) * g.w}px ${y}px`;
  if (fps > 0 && n > 1 && !document.hidden) {
    m.frames = img.animate([{ translate: `0 ${y}px` }, { translate: `${-n * g.w}px ${y}px` }], { duration: (n / fps) * 1000, iterations: once || !a.loop ? 1 : Infinity, easing: `steps(${n})` });
  }
  if (once) m.onceT = window.setTimeout(onceDone, fps > 0 ? (n / fps) * 1000 : 0);
}

/** A one-shot (cheer, poke, yawn): only at Full; one waits behind the one playing, a second of the same is dropped. */
function playOnce(st: MascotState) {
  const p = pack();
  if (!p || !m.el || !playsOnce(motion())) return;
  const f = fallback(st, (s) => playable(p.manifest, s));
  if (f.state !== st && f.state === 'idle') return;
  if (m.once) { if (m.once !== f.state) m.next = f.state; return; }
  m.once = f.state;
  play();
}

/** The one-shot ended: the one waiting, or back to the mood (which the app state sets, so `then` has no say here). */
function onceDone() {
  m.once = m.next;
  m.next = null;
  play();
}

/* ---------- Home and walking ---------- */

/** The floor under the sidebar's last section, read again on a resize, a state update or the sidebar changing. */
function place() {
  const p = pack();
  const el = m.el;
  if (!p || !el || m.folding) return;
  const win = document.querySelector('.win');
  const panel = document.querySelector<HTMLElement>('.side-panel');
  const side = document.getElementById('side');
  const g = geometry(p.manifest);
  const size = Math.max(g.w, g.h);
  const r = panel?.getBoundingClientRect();
  const last = side?.lastElementChild?.getBoundingClientRect();
  const home = r && r.width > 0 && !win?.classList.contains('side-min') ? homeFloor(r, last ? last.bottom : r.top, size) : null;
  // The chat on a visit, or when there is no home (the sidebar folded, a short window) and roaming is on.
  const band = wantsBand(!!S?.settings.mascotRoam, m.visiting, !!home) ? bandFloor(size, g.h - g.ay) : null;
  const f = band ?? home;
  const where = band ? 'band' : home ? 'home' : null;
  // From one place to the other it does not walk across the window: out, then in at the new place.
  if (m.at && where && m.at !== where && !el.classList.contains('out')) {
    halt();
    fade(true);
    m.folding = true;
    clearTimeout(m.hideT);
    m.hideT = window.setTimeout(() => { m.folding = false; m.at = null; soon(); }, FADE);
    return;
  }
  m.at = where;
  el.classList.toggle('on-band', where === 'band');
  const same = f && m.floor && f.y === m.floor.y && f.left === m.floor.left && f.right === m.floor.right;
  if (same) {
    fade(false);
    if (!m.wanderT && !m.walk) schedule();
    return;
  }
  const walked = m.walking;
  halt();
  m.floor = f;
  if (walked) play();
  if (!f) { fade(true); return; }
  m.x = Number.isFinite(m.x) ? clampX(f, m.x) : (f.left + f.right) / 2;
  el.style.translate = at(m.x);
  fade(false);
  schedule();
}

/**
 * The floor above the composer (its top, so the decision tray's when it is open), in the widest gap the thread's
 * messages and the jump button leave in the band; null when there is none or the chat is not shown.
 */
function bandFloor(size: number, below: number): Floor | null {
  const thread = document.getElementById('chat-thread');
  const form = document.getElementById('chat-form');
  if (ui.view !== 'chat' || !thread || !form) return null;
  const t = thread.getBoundingClientRect();
  const f = form.getBoundingClientRect();
  if (!t.width || !f.width) return null;
  const top = f.top - 4 - size;
  const blocks: DOMRect[] = [];
  // From the newest message up, until one ends above the band.
  for (let c = thread.lastElementChild; c; c = c.previousElementSibling) {
    if (c.classList.contains('jump')) {
      const b = c.querySelector('.jump-btn');
      if (b && !(c as HTMLElement).hidden) blocks.push(b.getBoundingClientRect());
      continue;
    }
    // The empty chat's box fills the thread; what it shows (icon, title, starts) is what must stay clear.
    if (c.classList.contains('empty-view')) {
      for (const x of c.children) blocks.push(x.getBoundingClientRect());
      continue;
    }
    const cr = c.getBoundingClientRect();
    if (cr.bottom < top) break;
    blocks.push(cr);
  }
  return roamFloor({ left: t.left, right: t.right }, f.top, blocks, size, below);
}

/** See-through and click-through for a while (typing below it, the pointer coming at something under it). */
function shy(ms: number) {
  const el = m.el;
  if (!el || m.at !== 'band') return;
  el.classList.add('shy');
  clearTimeout(m.shyT);
  m.shyT = window.setTimeout(() => el.classList.remove('shy'), ms);
}

/** The next visit to the chat (roaming on): in 3–8 minutes, for 30–60 seconds. */
function planVisit() {
  clearTimeout(m.visitT);
  m.visitT = 0;
  if (!S?.settings.mascotRoam || document.hidden) { m.visiting = false; return; }
  const v = roamVisit(Math.random);
  m.visitT = window.setTimeout(() => {
    m.visiting = true;
    soon();
    m.visitT = window.setTimeout(() => { m.visiting = false; soon(); planVisit(); }, v.forMs);
  }, v.inMs);
}

/** Out (opacity 0, no clicks) or back in. */
function fade(out: boolean) {
  const el = m.el;
  if (!el) return;
  el.classList.toggle('out', out);
  el.inert = out;
  if (!out) return;
  // Gone: no see-through left on for its return, and no bubble left pointing at nothing.
  el.classList.remove('shy');
  if (pop.owner === el) closePop();
}

function schedule() {
  clearTimeout(m.wanderT);
  if (!m.floor || document.hidden) return;
  const w = wander(Math.random, m.floor, m.x);
  m.wanderT = window.setTimeout(() => { m.wanderT = 0; stroll(w.to); }, w.pauseMs);
}

/** After a pause: a walk to `to` when idle at Full in a focused window, or now and then a yawn at night. */
function stroll(to: number) {
  const p = pack();
  const el = m.el;
  if (!p || !el || !m.floor) return;
  // The bubble stays put while it is open.
  if (pop.owner === el) { schedule(); return; }
  const free = m.mood === 'idle' && !m.once && !m.walking;
  if (free && isNight(new Date()) && Math.random() < 0.3) playOnce('yawn');
  else if (free && walks(motion()) && document.hasFocus() && playable(p.manifest, 'walk') && Math.abs(to - m.x) >= 1) {
    const from = m.x;
    const g = geometry(p.manifest);
    const left = to < from;
    m.view!.style.scale = left !== (p.manifest.facing === 'left') ? '-1 1' : '';
    m.walking = true;
    m.from = from;
    m.to = to;
    play();
    const run = el.animate([{ translate: at(from) }, { translate: at(to) }], { duration: walkMs(to - from, p.manifest.states.walk!.speed ?? 28, g.k), easing: 'linear', fill: 'forwards' });
    m.walk = run;
    run.onfinish = () => {
      if (m.walk !== run) return;
      m.x = to;
      el.style.translate = at(to);
      run.cancel();
      m.walk = null;
      m.walking = false;
      play();
      schedule();
    };
    return;
  }
  schedule();
}

/* ---------- Mood ---------- */

function moodNow() {
  if (!S) return;
  const mood = mascotMood(moodFacts(S, Date.now(), m.lastInput, m.seenAt));
  const pending = S.decisions.filter((d) => d.status === 'pending').length;
  if (m.badge) {
    m.badge.hidden = mood !== 'alert' || pending === 0;
    m.badge.textContent = String(pending);
  }
  m.el?.setAttribute('aria-label', mood === 'alert' && pending ? `${t('mascot.on')} · ${pending}` : t('mascot.on'));
  if (mood === m.mood && m.shown) return;
  m.mood = mood;
  if (mood !== 'idle') { halt(); schedule(); }
  play();
}

/** Alert opens the decisions; otherwise a poke, and a failure it was worried about counts as seen. */
function poked() {
  if (m.mood === 'alert') { jumpTo('dec', false); return; }
  m.seenAt = Date.now();
  playOnce('poke');
  moodNow();
  bubble();
}

/** The status bubble: the sidebar's counts, each a jump to its section, then Hide and the Settings. */
function bubble() {
  const el = m.el;
  if (!el) return;
  if (pop.owner === el) { closePop(); return; }
  const n = (sec: SideSec) => esc(String(sideCounts[sec] ?? 0));
  const items: Opt[] = [
    { value: 'dec', label: t('side.decisions'), html: n('dec') },
    { value: 'run', label: t('side.running'), html: n('run') },
    { value: 'queue', label: t('side.queue'), html: n('queue') },
    { value: 'done', label: t('side.doneToday'), html: n('done') },
    { value: 'hide', label: t('mascot.hide'), icon: 's-x', sep: true },
    { value: 'settings', label: t('mascot.settings'), icon: 's-gear' },
  ];
  openPop(el, items, '', (v) => {
    if (v === 'hide') void call('settings:save', { mascot: false });
    else if (v === 'settings') openSettings('display');
    // Done today opens the Today view (T-0444); the others scroll the sidebar to their section.
    else if (railOpensView(v as SideSec)) go({ view: 'today' });
    else jumpTo(v as SideSec, false);
  }, 200);
}

/** Whether it shows at all: on, Settings closed, the window seen. */
const wanted = () => !!S?.settings.mascot && !ui.settingsShown && !document.hidden;

/**
 * Draws, moves or removes the mascot after a state update, a Settings change or the window showing again. `next` is
 * the new app state when one came in: done tasks and merged PRs since `m.prev` cheer once.
 */
export function syncMascot(next?: AppState) {
  const events = next ? mascotEvents(m.prev, next) : [];
  if (next) m.prev = next;
  if (!S?.settings.mascot) { if (m.el) remove(); return; }
  if (!m.packs) { void loadMascotPacks(); return; }
  const p = pack();
  if (!p || !build(p)) return;
  if (!wanted()) { stopMotion(); fade(true); return; }
  if (!S.settings.mascotRoam) { clearTimeout(m.visitT); m.visitT = 0; m.visiting = false; } else if (!m.visitT && !m.visiting) planVisit();
  moodNow();
  play();
  place();
  if (events.includes('cheer')) playOnce('cheer');
}

let bound = false;

/** Listeners for the window: input (for sleep), showing and hiding, resizes and the sidebar folding. Once. */
export function bindMascot() {
  if (bound) return;
  bound = true;
  const input = () => {
    m.lastInput = Date.now();
    if (m.el && m.mood === 'sleep') moodNow();
  };
  addEventListener('keydown', input, { capture: true, passive: true });
  addEventListener('pointerdown', input, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopMotion(); clearInterval(m.tickT); m.tickT = 0; } else { start(); syncMascot(); }
  });
  // The system's reduced motion turned on or off: the state plays again at the new motion level.
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => syncMascot());
  addEventListener('resize', soon);
  // For the e2e flows (test/e2e/mascot.e2e.mjs): a visit starts and ends now instead of minutes away.
  addEventListener('oma-mascot-visit', (e) => { m.visiting = !!(e as CustomEvent<boolean>).detail; soon(); });
  // On the band: see-through while the user types below it or the pointer comes at something clickable under it;
  // out while the thread scrolls, placed again when it stops (the gaps moved).
  addEventListener('keydown', (e) => { if ((e.target as Element | null)?.closest?.('#chat-form')) shy(2000); }, { capture: true, passive: true });
  addEventListener('pointermove', (e) => {
    if (m.at !== 'band' || !m.el || m.el.classList.contains('out')) return;
    const b = m.el.getBoundingClientRect();
    const dx = Math.max(b.left - e.clientX, 0, e.clientX - b.right), dy = Math.max(b.top - e.clientY, 0, e.clientY - b.bottom);
    if (Math.hypot(dx, dy) > 32) return;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('#msc-layer'));
    if (under?.closest('a, button, input, textarea, select, [data-action], [role="button"], [tabindex]:not([tabindex="-1"])')) shy(800);
  }, { passive: true });
  const thread = document.getElementById('chat-thread');
  if (thread) {
    thread.addEventListener('scroll', () => {
      if (m.at !== 'band' || !m.el) return;
      fade(true);
      clearTimeout(m.scrollT);
      m.scrollT = window.setTimeout(() => { m.floor = null; soon(); }, 600);
    }, { passive: true });
    // A message added or the tray opening changes the gaps without a state update the mascot listens to.
    new MutationObserver(() => { if (m.at === 'band') soon(); }).observe(thread, { childList: true });
  }

  const win = document.querySelector('.win');
  if (win) {
    // The sidebar folding: out at once, placed again when the panel's transition ends (it never moves with it).
    let min = win.classList.contains('side-min');
    new MutationObserver(() => {
      const now = win.classList.contains('side-min');
      if (now === min) return;
      min = now;
      if (!m.el) return;
      fade(true);
      m.folding = true;
      clearTimeout(m.hideT);
      m.hideT = window.setTimeout(() => { m.folding = false; soon(); }, FADE + 200);
    }).observe(win, { attributes: true, attributeFilter: ['class'] });
  }
  // The panel's size, and the sidebar's sections: a row added or a section folded moves the last one's bottom without
  // any state update (Done today, the bots fold). The sections are watched again whenever the sidebar is redrawn.
  const sizes = new ResizeObserver(soon);
  const panel = document.querySelector('.side-panel');
  if (panel) sizes.observe(panel);
  const form = document.getElementById('chat-form');
  if (form) sizes.observe(form);
  const side = document.getElementById('side');
  if (side) {
    const watch = () => { for (const c of side.children) sizes.observe(c); };
    watch();
    new MutationObserver(() => { watch(); soon(); }).observe(side, { childList: true });
  }
  start();
}

/** place() at the next frame, once however many asked; only while the mascot shows. */
function soon() {
  if (!m.el || m.placeF) return;
  m.placeF = requestAnimationFrame(() => { m.placeF = 0; if (m.el && wanted()) place(); });
}

function start() {
  clearInterval(m.tickT);
  m.tickT = window.setInterval(() => { if (m.el && wanted()) moodNow(); }, TICK);
}
