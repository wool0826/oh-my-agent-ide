// The mascot (T-0435, plan T-0432 §3–§5): one element in a layer over the window, at home under the sidebar's last
// section, or with roaming on walking the floor along the window's bottom, up over the composer (T-0534); it can be
// dragged (it swings from where it is held) and dropped anywhere, and falls to the floor from there. It reads rects only (nothing goes into the sidebar's DOM, so no row changes size), plays its pack's
// sheet with WAAPI `steps()` on `translate` (compositor only), and takes its mood from the app state (shared/mascot.ts).
import type { AppState } from '../../shared/types';
import { BUILTIN_PACK, MASCOT_SIZES, animatedFiles, arcKeys, dangleRate, fallback, isAnimatedFile, isNight, mascotEvents, mascotMood, mascotUrl, moodFacts, onceRun, playFps, playsOnce, walks, type MascotAnim, type MascotManifest, type MascotMotion, type MascotState, type PackView } from '../../shared/mascot';
import { clampPt, clampX, dragTo, dropRestMs, fallMs, feetArea, floorAt, floorLine, floorTo, floorWay, homeFloor, isDrag, lineSpan, pauseMs, reach, readFrac, settled, stepsOf, swing, toFrac, walkMs, wander, type Body, type Box, type Floor, type Pt, type Swing } from '../../shared/mascotPath';
import { railOpensView, type SideSec } from '../../shared/sideRail';
import { S, call, esc, t, ui } from './core';
import { closePop, openPop, pop, type Opt } from './controls';
import { openSettings } from './settings';
import { ms, still } from './motion';
import { dropStrips, stripOf } from './mascotAnim';
import { jumpTo, sideCounts } from './sidebar';
import { go } from './history';

/** How often the mood is looked at again with no state update (to fall asleep when nothing happens). */
const TICK = 60_000;
/** The fade when it leaves or comes back (matches --dur-base). */
const FADE = 200;
/** Where it was last dropped with roaming on, as a fraction of the floor's width (kept across restarts). */
const SPOT = 'oma.mascot.spot';
/** The panels down the window's sides: the floor's base is their bottom, and one laid over a composer hides that part. */
const PANELS = '.side-rail, .side-panel, .inspector:not([hidden]), .ins-rail';
/** The composers it may step up onto (the chat's and the Worker's), when their bottom is near the floor's base. */
const COMPOSERS = '#chat-form, #ws-form, #wp-form';
/** How near the floor's base a composer's bottom must be to count as one it steps up onto. */
const LOW = 48;
/** A text field the user may be typing in. */
const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';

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
  /** One-shots waiting behind the one playing (a cheer's own after its jump), each once. */
  next: [] as MascotState[],
  /** The pack's state on screen now (after its fallback). */
  state: null as MascotState | null,
  walking: false,
  frames: null as Animation | null,
  /** A one-shot's lift in code (jump `arc`), on the view. */
  arc: null as Animation | null,
  walk: null as Animation | null,
  /** Where its feet may be now (the home strip is one with no height; the floor's span), and where they are. */
  area: null as Box | null,
  /** The floor it walks on with roaming on or after a drop (shared/mascotPath.ts floorLine). */
  line: null as Pt[] | null,
  /** Falling to the floor after a drop, and where it lands. */
  fall: null as Animation | null,
  fallTo: null as Pt | null,
  /** The swing while held: its state, the pointer's speed across (px/s) and when it last moved, which way it hangs. */
  sw: { a: 0, w: 0 } as Swing,
  vx: 0,
  vxAt: 0,
  hang: 1 as 1 | -1,
  swingF: 0,
  swingT: 0,
  /** Upright again after the swing: the landing squash waits for it, since both turn round the element's origin. */
  unrot: null as Animation | null,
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
  /** Where it moves: along its home in the sidebar, or the floor. */
  at: null as 'home' | 'floor' | null,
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
  // Not rounded: a frame's step in the sheet must stay exactly the frame's width on screen.
  return { k, w: man.frame.w * k, h, ax: man.anchor.x * k, ay: man.anchor.y * k };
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
  m.area = m.home = m.line = null;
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
  m.arc?.cancel();
  m.arc = null;
  m.once = m.state = null;
  m.next = [];
  m.shown = '';
  clearTimeout(m.shyT);
  m.el?.classList.remove('shy');
  m.ungrab?.();
  // Held when the window hid: let go there, and placed again it stands on the floor under that spot (T-0542).
  if (m.drag) { m.drag = false; m.el?.classList.remove('held'); m.at = 'floor'; m.area = null; }
  unswing();
  if (m.fall) {
    m.fall.cancel();
    m.fall = null;
    if (m.fallTo) { m.p = m.fallTo; if (m.el) m.el.style.translate = at(m.p); }
    m.fallTo = null;
  }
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

/**
 * What it shows now: dangle while held, fall on the way down (each played inside the swing or the drop, and idle in a
 * pack without them), else a one-shot, else walking, else its mood.
 */
const current = (): MascotState => (m.drag ? 'dangle' : m.fall ? 'fall' : m.once ?? (m.walking ? 'walk' : m.mood));

function play() {
  const p = pack();
  const { el, img } = m;
  if (!p || !el || !img) return;
  const man = p.manifest;
  const want = current();
  const { state, dim } = fallback(want, (s) => playable(man, s));
  el.classList.toggle('dim', dim);
  m.state = state;
  el.dataset.state = state;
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
  animate(img, strip ? { ...a, frames: strip.frames, fps: strip.fps } : a, g, mo, !!m.once && want === m.once);
}

/**
 * Frames by `steps(n)` on the image's `translate`. A one-shot plays once and ends, lifted along its `arc` when it has
 * one; a state that does not loop holds its last frame (the image's own place once the animation is over).
 */
function animate(img: HTMLImageElement, a: MascotAnim, g: ReturnType<typeof geometry>, mo: MascotMotion, once: boolean) {
  const n = a.frames ?? 1;
  const y = -(a.row ?? 0) * g.h;
  const fps = playFps(a, mo);
  clearTimeout(m.onceT);
  m.arc?.cancel();
  m.arc = null;
  img.style.translate = `${once || a.loop || fps === 0 ? 0 : -(n - 1) * g.w}px ${y}px`;
  if (fps > 0 && n > 1 && !document.hidden) {
    m.frames = img.animate([{ translate: `0 ${y}px` }, { translate: `${-n * g.w}px ${y}px` }], { duration: (n / fps) * 1000, iterations: once || !a.loop ? 1 : Infinity, easing: `steps(${n})` });
  }
  if (once && a.arc && fps > 0 && !document.hidden && m.view) {
    m.arc = m.view.animate(arcKeys(a.arc, n).map((f) => ({ offset: f.offset, translate: `0 ${(-f.lift * g.k).toFixed(2)}px` })), { duration: (n / fps) * 1000, easing: 'linear' });
  }
  if (once) m.onceT = window.setTimeout(onceDone, fps > 0 ? (n / fps) * 1000 : 0);
}

/**
 * A one-shot (cheer, poke, yawn, land): only at Full and not while held or falling; a cheer starts with the pack's
 * jump. One asked while another plays waits behind it, and one already playing or waiting is dropped.
 */
function playOnce(st: MascotState) {
  const p = pack();
  if (!p || !m.el || !playsOnce(motion()) || m.drag || m.fall) return;
  const run = onceRun(st, (s) => playable(p.manifest, s));
  const last = run.at(-1);
  if (!last) return;
  if (m.once) { if (m.once !== last && !m.next.includes(last)) m.next.push(...run); return; }
  m.once = run[0]!;
  m.next = run.slice(1);
  play();
}

/** The one-shot ended: the next one waiting, or back to the mood (which the app state sets, so `then` has no say here). */
function onceDone() {
  m.once = m.next.shift() ?? null;
  play();
}

/* ---------- Home, the window and walking ---------- */

/** The window under the top strip, where it may be dragged. */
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

/**
 * The floor now: the side panels' bottom across the window, up onto each composer at the bottom (and its open decision
 * tray) where no overlaid panel covers it; its box kept inside the window. Null when the window is too small for it.
 */
function floorNow(g: Body): Pt[] | null {
  const room = feetArea(roomBox(), g);
  if (!room) return null;
  // A folded panel keeps its box but is not seen (visibility hidden, opacity 0): it covers nothing.
  const panels = [...document.querySelectorAll(PANELS)].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const base = Math.min(room.bottom, panels.length ? Math.max(...panels.map((r) => r.bottom)) : room.bottom);
  const composers: Box[] = [];
  for (const c of document.querySelectorAll<HTMLElement>(COMPOSERS)) {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < base - LOW || c.closest('#msc-layer')) continue;
    const tray = c.querySelector('.dtray.open')?.getBoundingClientRect();
    composers.push({ left: r.left, right: r.right, bottom: r.bottom, top: Math.max(room.top, tray && tray.height ? Math.min(r.top, tray.top) : r.top) });
  }
  return floorLine(room, base, stepsOf(composers, panels));
}

const strip = (f: Floor): Box => ({ left: f.left, right: f.right, top: f.y, bottom: f.y });
const lineBox = (l: Pt[]): Box => ({ ...lineSpan(l), top: Math.min(...l.map((p) => p.y)), bottom: Math.max(...l.map((p) => p.y)) });
const sameBox = (a: Box, b: Box) => a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;
const sameLine = (a: Pt[] | null, b: Pt[] | null) => !!a && !!b && a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
/** Its feet on the floor at `x`. */
const onFloor = (l: Pt[], x: number): Pt => ({ x: clampX(lineSpan(l), x), y: floorAt(l, x) });

/** Its last drop spot with roaming on (a fraction of the floor's width), if one is kept. */
function kept(): number | null {
  try { return readFrac(JSON.parse(localStorage.getItem(SPOT) ?? 'null'))?.x ?? null; } catch { return null; }
}

function keep(l: Pt[], x: number) {
  try { localStorage.setItem(SPOT, JSON.stringify(toFrac({ ...lineSpan(l), top: 0, bottom: 1 }, { x, y: 1 }))); } catch { /* not kept: it starts at home next time */ }
}

/**
 * Where it may move, read again on a resize, a state update, the sidebar changing or a composer growing: the floor with
 * roaming on (or when dropped away from home), else its home strip. A new floor keeps it where it is across, on it.
 */
function place() {
  const p = pack();
  const el = m.el;
  if (!p || !el || m.folding || m.drag || m.fall) return;
  const g = geometry(p.manifest);
  const roam = !!S?.settings.mascotWander;
  // Roaming turned off while out on the floor: it walks home from there.
  if (roam) m.placed = false;
  else if (m.at === 'floor' && Number.isFinite(m.p.x)) m.placed = true;
  m.home = homeNow(g);
  const out = roam || m.placed;
  const line = out ? floorNow(g) : null;
  const area = out ? line && lineBox(line) : m.home && strip(m.home);
  if (!area) { halt(); m.area = m.line = null; m.at = null; fade(true); return; }
  m.at = out ? 'floor' : 'home';
  if (!m.area || !sameBox(m.area, area) || (line && !sameLine(m.line, line))) {
    const walked = m.walking;
    halt();
    m.area = area;
    m.line = line;
    if (walked) play();
    if (!Number.isFinite(m.p.x)) {
      const k = roam && line ? kept() : null;
      const w = area.right - area.left;
      m.p = { x: k !== null ? area.left + k * w : m.home ? (m.home.left + m.home.right) / 2 : area.left + w / 2, y: m.home ? m.home.y : area.bottom };
    }
    m.p = line ? onFloor(line, m.p.x) : clampPt(area, m.p);
    el.style.translate = at(m.p);
    fade(false);
    schedule();
    return;
  }
  fade(false);
  if (!m.wanderT && !m.walk) schedule();
}

/** Whether a stroll would walk now: idle, nothing playing once, at Full, in a focused window, with a walk state. */
const canWalk = (man: MascotManifest) => m.mood === 'idle' && !m.once && !m.drag && !m.fall && walks(motion()) && document.hasFocus() && playable(man, 'walk');

/** See-through and click-through for a while (typing next to it, the pointer coming at something under it). */
function shy(ms: number) {
  const el = m.el;
  if (!el || m.at !== 'floor' || m.drag) return;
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
  if (!m.area || document.hidden || m.drag || m.fall) return;
  const wait = ms ?? Math.max(pauseMs(Math.random), m.restUntil - Date.now());
  m.wanderT = window.setTimeout(() => { m.wanderT = 0; stroll(); }, wait);
}

/** After a pause: a walk when idle at Full in a focused window, or now and then (`nap`) a yawn at night. */
function stroll(nap = true) {
  const p = pack();
  const el = m.el;
  if (!p || !el || !m.area || m.drag || m.fall) return;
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

/** Where to walk now: along home, back home along the floor after a drop with roaming off, or along the floor. */
function nextWay(g: Body & { k: number }): Pt[] | null {
  const area = m.area!;
  if (m.at === 'home' || !m.line) {
    const to = wander(Math.random, area, m.p.x).to;
    return Math.abs(to - m.p.x) >= 1 ? [{ x: to, y: area.top }] : null;
  }
  if (m.placed) {
    if (!m.home) return null;
    const x = clampX(m.home, m.p.x);
    return [...floorWay(m.line, m.p.x, x), { x, y: m.home.y }];
  }
  const to = floorTo(Math.random, lineSpan(m.line), m.p.x, reach(pack()!.manifest.states.walk?.speed ?? 28, g.k));
  return Math.abs(to - m.p.x) >= 1 ? floorWay(m.line, m.p.x, to) : null;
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
  // `finished` rather than onfinish: it settles at once when the animation is finished early (the e2e flows do).
  run.finished.then(() => {
    if (m.walk !== run) return;
    m.p = to;
    el.style.translate = at(to);
    run.cancel();
    m.walk = null;
    m.seg = null;
    leg();
  }, () => { /* cancelled: halted or dragged */ });
}

function arrived() {
  m.walking = false;
  m.seg = null;
  m.path = [];
  play();
  // Home again after a drop: back on the strip.
  if (m.placed && m.home && Math.abs(m.p.y - m.home.y) < 1) { m.placed = false; m.area = m.line = null; m.at = 'home'; place(); return; }
  schedule();
}

/* ---------- Dragging, swinging and falling ---------- */

/** Whether it swings and falls (else it is just put on the floor): not at Still, not with reduced motion. */
const moving = () => !still() && motion() !== 'still';

/** Pressed on it: past a few pixels it is a drag (it follows the pointer, kept in the window), else a click. */
function grab(e: PointerEvent) {
  const el = m.el;
  const p = pack();
  if (!el || !p || e.button !== 0 || !Number.isFinite(m.p.x)) return;
  m.ungrab?.();
  const id = e.pointerId, start = { x: e.clientX, y: e.clientY };
  let on = false, off = { x: 0, y: 0 }, lastX = e.clientX, lastT = e.timeStamp;
  try { el.setPointerCapture(id); } catch { /* the pointer is already gone */ }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (!on) {
      if (!isDrag(ev.clientX - start.x, ev.clientY - start.y)) return;
      on = true;
      // Stopped first, so a walking or falling mascot is held where it is now, not where its leg began.
      lift();
      off = { x: m.p.x - start.x, y: m.p.y - start.y };
      hold(geometry(p.manifest), off);
    }
    // The swing runs on to this move at the speed so far, then takes the new speed (by the events' own times, so moves
    // that reach the page together still swing it).
    const now = ev.timeStamp, dt = (now - lastT) / 1000;
    if (moving()) {
      advance(now, m.vx);
      if (dt > 0) m.vx = m.vx * 0.5 + ((ev.clientX - lastX) / dt) * 0.5;
      if (!m.swingF) m.swingF = requestAnimationFrame(swung);
    }
    lastX = ev.clientX;
    lastT = m.vxAt = now;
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
  if (m.fall) land(false, true);
  clearTimeout(m.wanderT);
  m.wanderT = 0;
  // Held: a one-shot playing or waiting is dropped, and it dangles.
  clearTimeout(m.onceT);
  m.once = null;
  m.next = [];
  m.drag = true;
  el.classList.add('held');
  el.classList.remove('shy');
  if (pop.owner === el) closePop();
  play();
}

/** It hangs from the point it was grabbed at (`off`: its feet from the pointer): it swings round that point. */
function hold(g: Body, off: Pt) {
  const el = m.el!;
  const px = g.ax - off.x, py = g.ay - off.y;
  el.style.transformOrigin = `${px}px ${py}px`;
  m.hang = py <= g.h / 2 ? 1 : -1;
  m.sw = { a: 0, w: 0 };
  m.vx = 0;
  m.swingT = performance.now();
}

/** The swing run on to `now` (ms, the page's clock) with the pointer at `vx`, and drawn. */
function advance(now: number, vx: number) {
  if (m.swingT && now > m.swingT) m.sw = swing(m.sw, vx, (now - m.swingT) / 1000, m.hang);
  m.swingT = Math.max(m.swingT, now);
  if (m.el) m.el.style.rotate = settled(m.sw) ? '' : `${m.sw.a.toFixed(2)}deg`;
  // The pack's dangle loop plays faster as the pointer moves faster (an idle in its place keeps its pace).
  if (m.frames && m.drag && m.state === 'dangle') m.frames.playbackRate = dangleRate(vx);
}

/** A frame of the swing while held; the pointer still for 80 ms counts as stopped, and it ends once it has settled. */
function swung() {
  m.swingF = 0;
  if (!m.el || !m.drag || !moving()) { unswing(); return; }
  const now = performance.now();
  if (now - m.vxAt > 80) m.vx = 0;
  advance(now, m.vx);
  if (!m.vx && settled(m.sw)) { m.sw = { a: 0, w: 0 }; return; }
  m.swingF = requestAnimationFrame(swung);
}

/** The swing ends: upright again (eased back when it was leaning and may move). */
function unswing() {
  cancelAnimationFrame(m.swingF);
  m.swingF = m.swingT = 0;
  const el = m.el, a = m.sw.a;
  m.sw = { a: 0, w: 0 };
  m.vx = 0;
  if (!el) return;
  el.style.rotate = '';
  if (Math.abs(a) >= 1 && moving()) m.unrot = el.animate([{ rotate: `${a}deg` }, { rotate: '0deg' }], { duration: 180, easing: 'ease-out' });
}

/** Let go: it falls to the floor under it (or is put there), lands, and walks on from there a moment later. */
function dropped() {
  const el = m.el;
  const p = pack();
  m.drag = false;
  m.dragged = true;
  window.setTimeout(() => { m.dragged = false; }, 0);
  unswing();
  // A fall shown with the dangle loop plays it at its own pace.
  if (m.frames) m.frames.playbackRate = 1;
  if (!el || !p) return;
  el.classList.remove('held');
  m.restUntil = Date.now() + dropRestMs(Math.random);
  const line = floorNow(geometry(p.manifest));
  if (!line) { play(); schedule(); return; }
  m.line = line;
  m.area = lineBox(line);
  m.at = 'floor';
  if (!S?.settings.mascotWander) m.placed = true;
  const to = onFloor(line, m.p.x);
  if (S?.settings.mascotWander) keep(line, to.x);
  m.fallTo = to;
  const ms = moving() ? fallMs(to.y - m.p.y) : 0;
  if (!ms) { land(moving()); return; }
  const run = el.animate([{ translate: at(m.p) }, { translate: at(to) }], { duration: ms, easing: to.y > m.p.y ? 'cubic-bezier(.55, .085, .68, .53)' : 'ease-out', fill: 'forwards' });
  m.fall = run;
  // Its fall state (or the dangle standing in) from the first frame of the fall.
  play();
  run.finished.then(() => { if (m.fall === run) land(true); }, () => { /* cancelled: grabbed again or hidden */ });
}

/**
 * On the floor: where it fell to, with a squash on landing (`squash`); or, grabbed again on the way (`held`), where
 * it is now.
 */
function land(squash: boolean, held = false) {
  const el = m.el, run = m.fall, to = m.fallTo;
  m.fall = null;
  m.fallTo = null;
  if (held && el && run) {
    const [x, y] = getComputedStyle(el).translate.split(' ').map((v) => parseFloat(v));
    const g = pack() && geometry(pack()!.manifest);
    if (g && Number.isFinite(x) && Number.isFinite(y)) m.p = { x: x + g.ax, y: y + g.ay };
  } else if (to) m.p = to;
  run?.cancel();
  if (!el) return;
  el.style.translate = at(m.p);
  if (held) return;
  const p = pack();
  const g = p && geometry(p.manifest);
  // The pack's land one-shot when it has one (at Full), else the squash in code.
  if (squash && p && playable(p.manifest, 'land') && playsOnce(motion())) playOnce('land');
  else if (squash && g) {
    const go = () => {
      if (m.el !== el || m.drag) return;
      el.style.transformOrigin = `${g.ax}px ${g.ay}px`;
      el.animate([{ scale: '1 1' }, { scale: '1.14 .84', offset: 0.3 }, { scale: '.96 1.05', offset: 0.65 }, { scale: '1 1' }], { duration: 320, easing: 'ease-out' });
    };
    const up = m.unrot;
    if (up && up.playState === 'running') up.finished.then(go, () => {}); else go();
  }
  play();
  // Its rest only (not a pause on top), and the floor read again: it may have changed while it fell.
  schedule(Math.max(0, m.restUntil - Date.now()));
  soon();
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
  // And a cheer now, as a done task would start.
  addEventListener('oma-mascot-cheer', () => playOnce('cheer'));
  // Out on the floor: see-through while the user types next to it or the pointer comes at something clickable under it.
  addEventListener('keydown', (e) => {
    const f = (e.target as Element | null)?.closest?.(FIELD);
    if (f && m.el && near(f.getBoundingClientRect(), 48)) shy(2000);
  }, { capture: true, passive: true });
  addEventListener('pointermove', (e) => {
    if (m.at !== 'floor' || !m.el || m.drag || m.el.classList.contains('out')) return;
    // Over it, the pointer is going for the mascot (a click or a drag); only reaching past it makes it see-through.
    const pt = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY };
    if (!near(pt, 32) || near(pt, 0)) return;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('#msc-layer'));
    if (under?.closest('a, button, input, textarea, select, [data-action], [role="button"], [tabindex]:not([tabindex="-1"])')) shy(800);
  }, { passive: true });

  const win = document.querySelector('.win');
  if (win) {
    // The sidebar folding: out at once, placed again when the panel's transition ends (it never moves with it).
    let min = win.classList.contains('side-min'), ins = win.classList.contains('ins-min');
    new MutationObserver(() => {
      const now = win.classList.contains('side-min'), insNow = win.classList.contains('ins-min');
      if (now === min && insNow === ins) return;
      const side = now !== min;
      min = now;
      ins = insNow;
      // Out on the floor it stays where it is; the floor is read again once the panel has faded in or out (a folded
      // panel over the composer stops counting only when it is hidden).
      if (!m.el || m.at !== 'home' || !side) { soon(); window.setTimeout(soon, ms('--dur-slow') + 50); return; }
      fade(true);
      m.folding = true;
      clearTimeout(m.hideT);
      m.hideT = window.setTimeout(() => { m.folding = false; soon(); }, FADE + 200);
    }).observe(win, { attributes: true, attributeFilter: ['class'] });
    // The timers above assume the panel's transition began with the fold. In a window that draws a frame a second it
    // begins a frame later, so the floor was read with the folded panel still counted and never again (T-0570): the
    // moment the panel is hidden, or seen again, is the one that counts.
    win.addEventListener('transitionend', (e) => {
      if ((e as TransitionEvent).propertyName === 'visibility' && (e.target as Element | null)?.matches?.('.side-panel, .inspector')) soon();
    });
  }
  // The panels' and composers' sizes (the floor: a composer growing as the user types, a panel opening over it), and
  // the sidebar's sections: a row added or a section folded moves the last one's bottom without any state update (Done
  // today, the bots fold). The sections are watched again whenever the sidebar is redrawn.
  const sizes = new ResizeObserver(soon);
  for (const x of document.querySelectorAll('.side-rail, .side-panel, .inspector, .ins-rail')) sizes.observe(x);
  for (const id of ['chat-form', 'chat-tray', 'ws-form', 'wp-form']) {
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
