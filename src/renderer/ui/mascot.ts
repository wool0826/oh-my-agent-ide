// The mascot (T-0435, plan T-0432 §3–§5): one element in a layer over the window, at home under the sidebar's last
// section, or with roaming on walking the window in 2D around what it must keep off (T-0481); it can be dragged and
// dropped anywhere. It reads rects only (nothing goes into the sidebar's DOM, so no row changes size), plays its pack's
// sheet with WAAPI `steps()` on `translate` (compositor only), and takes its mood from the app state (shared/mascot.ts).
import type { AppState } from '../../shared/types';
import { BUILTIN_PACK, MASCOT_SIZES, animatedFiles, fallback, isAnimatedFile, isNight, mascotEvents, mascotMood, mascotUrl, moodFacts, playFps, playsOnce, walks, type MascotAnim, type MascotManifest, type MascotMotion, type MascotState, type PackView } from '../../shared/mascot';
import { clampPt, clampX, covers, dragTo, dropRestMs, feetArea, fromFrac, homeFloor, isDrag, pauseMs, pickSpot, reach, readFrac, route, toFrac, walkMs, wander, type Body, type Box, type Floor, type Pt } from '../../shared/mascotPath';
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
/** Where it was last dropped with roaming on, as fractions of the window (kept across restarts). */
const SPOT = 'oma.mascot.spot';
/** What it keeps its box off while it roams: the composer, the decision tray and inbox, dialogs and menus. */
const KEEP = '#chat-form, .dtray, #side [data-sec="dec"], [role="dialog"], [role="menu"], [role="listbox"], #dlg > *';
/** A text field the user may be typing in. */
const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';
/** What counts as busy under it: controls and pictures (text is told by its own text nodes). */
const ACTIVE = 'a, button, input, textarea, select, img, svg, canvas, video, [data-action], [role="button"], [tabindex]:not([tabindex="-1"])';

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
  /** Where its feet may be now (the home strip is one with no height), and where they are. */
  area: null as Box | null,
  p: { x: Number.NaN, y: Number.NaN } as Pt,
  /** The home strip in the sidebar, when there is room for one. */
  home: null as Floor | null,
  /** The leg it walks now and the points after it. */
  seg: null as { from: Pt; to: Pt } | null,
  path: [] as Pt[],
  /** Dropped away from home with roaming off: it walks back after its rest. */
  placed: false,
  /** Dragged now; just dropped (the click that ends a drag is not a poke); no walk before this time. */
  drag: false,
  dragged: false,
  /** Lets go of a press in progress (its listeners and pointer capture), when there is one. */
  ungrab: null as (() => void) | null,
  restUntil: 0,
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
  /** Where it moves: along its home in the sidebar, or the window. */
  at: null as 'home' | 'room' | null,
  shyT: 0,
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
function geometry(man: MascotManifest): Body & { k: number } {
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
  el.addEventListener('pointerdown', grab);
  // Every animated state is decoded ahead, so a one-shot does not miss its first turn.
  for (const f of animatedFiles(p.manifest)) stripOf(p, f, replay(p));
  m.built = key;
  m.shown = '';
  forget();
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
  forget();
}

/** A new element starts with no place. */
function forget() {
  m.area = m.home = null;
  m.at = null;
  m.p = { x: Number.NaN, y: Number.NaN };
  m.placed = false;
}

/** Timers and animations off: hidden window, hidden mascot or a new element. */
function stopMotion() {
  clearTimeout(m.wanderT);
  clearTimeout(m.onceT);
  m.wanderT = 0;
  halt();
  m.frames?.cancel();
  m.frames = null;
  m.once = m.next = null;
  m.shown = '';
  clearTimeout(m.shyT);
  m.el?.classList.remove('shy');
  m.ungrab?.();
  if (m.drag) { m.drag = false; m.el?.classList.remove('held'); }
}

/** Stops a walk where it is now. */
function halt() {
  m.path = [];
  const run = m.walk, s = m.seg;
  if (!run || !s) return;
  const f = Number(run.effect?.getComputedTiming().progress ?? 1);
  const k = Number.isFinite(f) ? f : 1;
  m.p = { x: s.from.x + (s.to.x - s.from.x) * k, y: s.from.y + (s.to.y - s.from.y) * k };
  run.cancel();
  m.walk = null;
  m.seg = null;
  m.walking = false;
  if (m.el) m.el.style.translate = at(m.p);
}

/** Where the element's corner goes for its feet to stand at `p`. */
function at(p: Pt) {
  const pk = pack();
  if (!pk || !Number.isFinite(p.x)) return '0 0';
  const g = geometry(pk.manifest);
  return `${Math.round(p.x - g.ax)}px ${Math.round(p.y - g.ay)}px`;
}

/* ---------- Playing ---------- */

/** What it shows now: a one-shot, else idle while held, else walking, else its mood. */
const current = (): MascotState => m.once ?? (m.drag ? 'idle' : m.walking ? 'walk' : m.mood);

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

/* ---------- Home, the window and walking ---------- */

/** The window under the top strip, where it may roam and be dropped. */
function roomBox(): Box {
  const tb = document.querySelector('.toolbar')?.getBoundingClientRect();
  return { left: 0, top: tb && tb.height ? tb.bottom : 0, right: innerWidth, bottom: innerHeight };
}

/** The home strip under the sidebar's last section; null with the sidebar folded or no room under its sections. */
function homeNow(g: Body): Floor | null {
  const win = document.querySelector('.win');
  const r = document.querySelector<HTMLElement>('.side-panel')?.getBoundingClientRect();
  const last = document.getElementById('side')?.lastElementChild?.getBoundingClientRect();
  return r && r.width > 0 && !win?.classList.contains('side-min') ? homeFloor(r, last ? last.bottom : r.top, Math.max(g.w, g.h)) : null;
}

const strip = (f: Floor): Box => ({ left: f.left, right: f.right, top: f.y, bottom: f.y });
const sameBox = (a: Box, b: Box) => a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;

/** What its box keeps off now: KEEP, the open popover and a focused text field. */
function keepOut(): Box[] {
  const out: Box[] = [];
  const add = (e: Element | null) => {
    if (!e || e.closest('#msc-layer')) return;
    const r = e.getBoundingClientRect();
    if (r.width && r.height) out.push(r);
  };
  for (const e of document.querySelectorAll(KEEP)) add(e);
  add(pop.el);
  const f = document.activeElement;
  if (f?.matches(FIELD)) add(f);
  return out;
}

/** How much of what is under `b` is text or controls, 0–1, from five points (its middle and near its corners). */
function busy(b: Box) {
  let n = 0;
  const probes = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
  for (const [fx, fy] of probes) {
    const e = document.elementsFromPoint(b.left + fx * (b.right - b.left), b.top + fy * (b.bottom - b.top)).find((x) => !x.closest('#msc-layer'));
    if (e && (e.closest(ACTIVE) || [...e.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && !!c.textContent?.trim()))) n++;
  }
  return n / probes.length;
}

/** Its last drop spot with roaming on, if one is kept. */
function kept(): Pt | null {
  try { return readFrac(JSON.parse(localStorage.getItem(SPOT) ?? 'null')); } catch { return null; }
}

function keep(area: Box, p: Pt) {
  try { localStorage.setItem(SPOT, JSON.stringify(toFrac(area, p))); } catch { /* not kept: it starts at home next time */ }
}

/**
 * Where it may move, read again on a resize, a state update, the sidebar changing or something opening: the window
 * with roaming on (or when dropped away from home), else its home strip. A new area keeps it where it is, inside it.
 */
function place() {
  const p = pack();
  const el = m.el;
  if (!p || !el || m.folding || m.drag) return;
  const g = geometry(p.manifest);
  const roam = !!S?.settings.mascotWander;
  // Roaming turned off while out in the window: it walks home from there.
  if (roam) m.placed = false;
  else if (m.at === 'room' && Number.isFinite(m.p.x)) m.placed = true;
  const room = feetArea(roomBox(), g);
  m.home = homeNow(g);
  const out = roam || m.placed;
  const area = out ? room : m.home && strip(m.home);
  if (!area) { halt(); m.area = null; m.at = null; fade(true); return; }
  m.at = out ? 'room' : 'home';
  if (!m.area || !sameBox(m.area, area)) {
    const walked = m.walking;
    halt();
    m.area = area;
    if (walked) play();
    if (!Number.isFinite(m.p.x)) {
      const k = roam ? kept() : null;
      m.p = k ? fromFrac(area, k) : m.home ? { x: (m.home.left + m.home.right) / 2, y: m.home.y } : { x: (area.left + area.right) / 2, y: area.bottom };
    }
    m.p = clampPt(area, m.p);
    el.style.translate = at(m.p);
    fade(false);
    schedule();
    return;
  }
  fade(false);
  // Something it keeps off came over it or over where it is going (a field focused, a menu opened): it moves on now,
  // unless it was just dropped there.
  if (m.at === 'room' && roam && Date.now() >= m.restUntil) {
    const ko = keepOut();
    const end = m.walking ? m.path.at(-1) ?? m.seg?.to : m.p;
    if (end && covers(end, g, ko)) {
      const walked = m.walking;
      halt();
      if (walked) play();
      // It cannot walk now (not idle, not at Full, the window in the background): it goes out and comes in elsewhere.
      if (canWalk(p.manifest)) schedule(150); else hop(g, ko);
      return;
    }
  }
  if (!m.wanderT && !m.walk) schedule();
}

/** Whether a stroll would walk now: idle, nothing playing once, at Full, in a focused window, with a walk state. */
const canWalk = (man: MascotManifest) => m.mood === 'idle' && !m.once && !m.drag && walks(motion()) && document.hasFocus() && playable(man, 'walk');

/** Out, and back in at a free spot (no walking): off what it must not cover when it cannot walk there. */
function hop(g: Body, ko: Box[]) {
  const area = m.area;
  const to = area && pickSpot(Math.random, { area, from: m.p, body: g, keepOut: ko, busy, tries: 24 });
  if (!to || !m.el) return;
  fade(true);
  m.folding = true;
  clearTimeout(m.hideT);
  m.hideT = window.setTimeout(() => {
    m.folding = false;
    m.p = to;
    if (m.el) m.el.style.translate = at(to);
    soon();
  }, FADE);
}

/** See-through and click-through for a while (typing next to it, the pointer coming at something under it). */
function shy(ms: number) {
  const el = m.el;
  if (!el || m.at !== 'room' || m.drag) return;
  el.classList.add('shy');
  clearTimeout(m.shyT);
  m.shyT = window.setTimeout(() => el.classList.remove('shy'), ms);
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

/** The next stroll after `ms`, or a pause (and no sooner than its rest after a drop). */
function schedule(ms?: number) {
  clearTimeout(m.wanderT);
  m.wanderT = 0;
  if (!m.area || document.hidden || m.drag) return;
  const wait = ms ?? Math.max(pauseMs(Math.random), m.restUntil - Date.now());
  m.wanderT = window.setTimeout(() => { m.wanderT = 0; stroll(); }, wait);
}

/** After a pause: a walk when idle at Full in a focused window, or now and then (`nap`) a yawn at night. */
function stroll(nap = true) {
  const p = pack();
  const el = m.el;
  if (!p || !el || !m.area || m.drag) return;
  // The bubble stays put while it is open.
  if (pop.owner === el) { schedule(); return; }
  const free = m.mood === 'idle' && !m.once && !m.walking;
  if (nap && free && isNight(new Date()) && Math.random() < 0.3) playOnce('yawn');
  else if (free && canWalk(p.manifest)) {
    const way = nextWay(geometry(p.manifest));
    if (way?.length) { walk(way); return; }
  }
  schedule();
}

/** Where to walk now: along home, back home after a drop with roaming off, or to a free spot in the window. */
function nextWay(g: Body & { k: number }): Pt[] | null {
  const area = m.area!;
  if (m.at === 'home') {
    const to = wander(Math.random, area, m.p.x).to;
    return Math.abs(to - m.p.x) >= 1 ? [{ x: to, y: area.top }] : null;
  }
  const ko = keepOut();
  if (m.placed) {
    if (!m.home) return null;
    const to = { x: clampX(m.home, m.p.x), y: m.home.y };
    return Math.hypot(to.x - m.p.x, to.y - m.p.y) < 1 ? [to] : route(m.p, to, ko, g, area) ?? [to];
  }
  const to = pickSpot(Math.random, { area, from: m.p, body: g, keepOut: ko, busy, reach: reach(pack()!.manifest.states.walk?.speed ?? 28, g.k) });
  return to && route(m.p, to, ko, g, area);
}

/** Walks `way` leg by leg, facing each leg's way across. */
function walk(way: Pt[]) {
  m.path = way;
  m.walking = true;
  play();
  leg();
}

function leg() {
  const p = pack();
  const el = m.el;
  const to = m.path.shift();
  if (!p || !el || !to) { arrived(); return; }
  const from = m.p;
  const g = geometry(p.manifest);
  if (Math.abs(to.x - from.x) >= 1) m.view!.style.scale = (to.x < from.x) !== (p.manifest.facing === 'left') ? '-1 1' : '';
  m.seg = { from, to };
  const run = el.animate([{ translate: at(from) }, { translate: at(to) }], { duration: walkMs(Math.hypot(to.x - from.x, to.y - from.y), p.manifest.states.walk!.speed ?? 28, g.k), easing: 'linear', fill: 'forwards' });
  m.walk = run;
  run.onfinish = () => {
    if (m.walk !== run) return;
    m.p = to;
    el.style.translate = at(to);
    run.cancel();
    m.walk = null;
    m.seg = null;
    leg();
  };
}

function arrived() {
  m.walking = false;
  m.seg = null;
  m.path = [];
  play();
  // Home again after a drop: back on the strip.
  if (m.placed && m.home && Math.abs(m.p.y - m.home.y) < 1) { m.placed = false; m.area = null; m.at = 'home'; place(); return; }
  schedule();
}

/* ---------- Dragging ---------- */

/** Pressed on it: past a few pixels it is a drag (it follows the pointer, kept in the window), else a click. */
function grab(e: PointerEvent) {
  const el = m.el;
  const p = pack();
  if (!el || !p || e.button !== 0 || !Number.isFinite(m.p.x)) return;
  m.ungrab?.();
  const id = e.pointerId, start = { x: e.clientX, y: e.clientY };
  let on = false, off = { x: 0, y: 0 };
  try { el.setPointerCapture(id); } catch { /* the pointer is already gone */ }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (!on) {
      if (!isDrag(ev.clientX - start.x, ev.clientY - start.y)) return;
      on = true;
      // Stopped first, so a walking mascot is held where it is now, not where its leg began.
      lift();
      off = { x: m.p.x - start.x, y: m.p.y - start.y };
    }
    const room = feetArea(roomBox(), geometry(p.manifest));
    if (!room) return;
    m.p = dragTo(room, { x: ev.clientX, y: ev.clientY }, off);
    el.style.translate = at(m.p);
  };
  const off_ = () => {
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.removeEventListener(t, end);
    el.removeEventListener('pointermove', move);
    try { el.releasePointerCapture(id); } catch { /* already released */ }
    if (m.ungrab === off_) m.ungrab = null;
  };
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    off_();
    if (on && m.drag) dropped();
  };
  m.ungrab = off_;
  el.addEventListener('pointermove', move);
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
}

function lift() {
  const el = m.el!;
  halt();
  clearTimeout(m.wanderT);
  m.wanderT = 0;
  m.drag = true;
  el.classList.add('held');
  el.classList.remove('shy');
  if (pop.owner === el) closePop();
  play();
}

/** Let go: a small bounce, then it stays a while before it walks on from there (or home, with roaming off). */
function dropped() {
  const el = m.el;
  const p = pack();
  m.drag = false;
  m.dragged = true;
  window.setTimeout(() => { m.dragged = false; }, 0);
  if (!el || !p) return;
  el.classList.remove('held');
  const room = feetArea(roomBox(), geometry(p.manifest));
  if (room) {
    m.area = room;
    m.at = 'room';
    if (S?.settings.mascotWander) keep(room, m.p);
    else m.placed = true;
  }
  m.restUntil = Date.now() + dropRestMs(Math.random);
  if (!still() && motion() !== 'still') m.view?.animate([{ translate: '0 -6px' }, { translate: '0 0' }], { duration: 240, easing: 'cubic-bezier(.3, 1.6, .6, 1)' });
  play();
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
  if (m.dragged) return;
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
    { value: 'done', label: t('today.title'), html: n('done') },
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
  // For the e2e flows (test/e2e/mascot.e2e.mjs): the next stroll now instead of after its pause.
  addEventListener('oma-mascot-walk', () => { clearTimeout(m.wanderT); m.wanderT = 0; m.restUntil = 0; stroll(false); });
  // Out in the window: see-through while the user types next to it or the pointer comes at something clickable under it.
  addEventListener('keydown', (e) => {
    const f = (e.target as Element | null)?.closest?.(FIELD);
    if (f && m.el && near(f.getBoundingClientRect(), 48)) shy(2000);
  }, { capture: true, passive: true });
  addEventListener('pointermove', (e) => {
    if (m.at !== 'room' || !m.el || m.drag || m.el.classList.contains('out')) return;
    // Over it, the pointer is going for the mascot (a click or a drag); only reaching past it makes it see-through.
    const pt = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY };
    if (!near(pt, 32) || near(pt, 0)) return;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('#msc-layer'));
    if (under?.closest('a, button, input, textarea, select, [data-action], [role="button"], [tabindex]:not([tabindex="-1"])')) shy(800);
  }, { passive: true });
  // A field focused or left, a menu, dialog or popover opening or closing: what it keeps off changed.
  addEventListener('focusin', soon);
  addEventListener('focusout', soon);
  const opens = new MutationObserver(soon);
  opens.observe(document.body, { childList: true });
  for (const id of ['sheet', 'ctxmenu', 'away-pop', 'res-pop', 'usage-pop', 'dlg']) {
    const x = document.getElementById(id);
    if (x) opens.observe(x, { attributes: true, attributeFilter: ['hidden'], childList: true });
  }

  const win = document.querySelector('.win');
  if (win) {
    // The sidebar folding: out at once, placed again when the panel's transition ends (it never moves with it).
    let min = win.classList.contains('side-min');
    new MutationObserver(() => {
      const now = win.classList.contains('side-min');
      if (now === min) return;
      min = now;
      // Out in the window it stays where it is; only its home moved.
      if (!m.el || m.at !== 'home') { soon(); return; }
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
  for (const id of ['chat-form', 'chat-tray']) {
    const x = document.getElementById(id);
    if (x) sizes.observe(x);
  }
  const side = document.getElementById('side');
  if (side) {
    const watch = () => { for (const c of side.children) sizes.observe(c); };
    watch();
    new MutationObserver(() => { watch(); soon(); }).observe(side, { childList: true });
  }
  start();
}

/** Whether its box comes within `px` of `r`. */
function near(r: { left: number; right: number; top: number; bottom: number }, px: number) {
  const b = m.el!.getBoundingClientRect();
  return Math.max(b.left - r.right, r.left - b.right, 0) ** 2 + Math.max(b.top - r.bottom, r.top - b.bottom, 0) ** 2 <= px * px;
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
