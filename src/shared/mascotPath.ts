// Where the mascot may stand and walk (T-0435, plan T-0432 §4; T-0481, T-0534): its home under the sidebar's last
// section, the floor along the window's bottom that it walks with roaming on (up over the composer), dragging it, its
// swing while held and its fall when let go. The window measures rects and passes them in; randomness comes in as
// `rng` so tests can fix it.

export interface Span { left: number; right: number }
/** A strip it walks on: `y` is the floor (where the feet stand), x within left–right is where its centre may be. */
export interface Floor extends Span { y: number }
export interface Box extends Span { top: number; bottom: number }
export interface Pt { x: number; y: number }
/** The mascot's box as drawn: `w`×`h`, with its feet at (`ax`, `ay`) inside it. */
export interface Body { w: number; h: number; ax: number; ay: number }

const PAD = 8;
const width = (s: Span) => s.right - s.left;

/**
 * Home in the sidebar: from 16 px under the last section to 24 px above the panel's bottom, 8 px in from its sides;
 * null when that is lower than the mascot plus 16 px.
 */
export function homeFloor(panel: { left: number; right: number; bottom: number }, lastBottom: number, size: number): Floor | null {
  const top = lastBottom + 16, y = panel.bottom - 24;
  if (y - top < size + 16) return null;
  return centres({ left: panel.left + PAD, right: panel.right - PAD }, size, y);
}

/** The span its centre may take so the whole box stays in `s`; null when the box does not fit. */
function centres(s: Span, size: number, y: number): Floor | null {
  const l = s.left + size / 2, r = s.right - size / 2;
  return r < l ? null : { left: l, right: r, y };
}

/** `x` kept on the floor. */
export const clampX = (f: Span, x: number) => Math.min(f.right, Math.max(f.left, x));

/** A pause between walks (T-0456): mostly 2.5–8 s, one time in three only 0.6–1.8 s so walks chain into a trip. */
export const pauseMs = (rng: () => number) => (rng() < 1 / 3 ? 600 + Math.floor(rng() * 1200) : 2500 + Math.floor(rng() * 5500));

/** The next stroll along the home strip: a pause, then a walk to a point at least 45% of the floor away. */
export function wander(rng: () => number, f: Span, x: number): { pauseMs: number; to: number } {
  const ms = pauseMs(rng);
  const w = width(f);
  if (w <= 0) return { pauseMs: ms, to: f.left };
  let to = f.left + rng() * w;
  const min = w * 0.45;
  if (Math.abs(to - x) < min) {
    // Too near: towards the side with more room, somewhere between `min` away and its edge.
    const right = f.right - x >= x - f.left;
    const room = right ? f.right - x : x - f.left;
    to = x + (right ? 1 : -1) * (min + rng() * Math.max(0, room - min));
  }
  return { pauseMs: ms, to: clampX(f, to) };
}

/* ---------- The window and its floor (T-0481, T-0534) ---------- */

/** Where its feet may be so the whole box stays 8 px inside `room`; null when it does not fit. */
export function feetArea(room: Box, b: Body): Box | null {
  const a = { left: room.left + PAD + b.ax, right: room.right - PAD - (b.w - b.ax), top: room.top + PAD + b.ay, bottom: room.bottom - PAD - (b.h - b.ay) };
  return a.right < a.left || a.bottom < a.top ? null : a;
}

export const clampPt = (a: Box, p: Pt): Pt => ({ x: Math.min(a.right, Math.max(a.left, p.x)), y: Math.min(a.bottom, Math.max(a.top, p.y)) });

/** How wide the slope is where the floor steps up onto a composer and down again. */
export const RAMP = 32;

/**
 * What the floor steps up onto: each composer at the window's bottom, less the part an overlaid panel covers (a
 * narrow window lays the sidebars over the chat).
 */
export function stepsOf(composers: Box[], over: Span[]): Box[] {
  let out = composers.filter((c) => c.right > c.left);
  for (const o of over) {
    out = out.flatMap((c) => {
      if (o.right <= c.left || o.left >= c.right) return [c];
      return [...(o.left > c.left ? [{ ...c, right: o.left }] : []), ...(o.right < c.right ? [{ ...c, left: o.right }] : [])];
    });
  }
  return out;
}

/**
 * The floor its feet walk on, left to right across `span` (where its feet may be): `base` (the panels' bottom), up a
 * RAMP-wide slope onto each step's top and down again after it. Only the points where it bends; straight between.
 */
export function floorLine(span: Span, base: number, steps: Box[]): Pt[] {
  const ups = steps.map((s) => ({ l: Math.max(span.left, s.left), r: Math.min(span.right, s.right), y: Math.min(base, s.top) })).filter((s) => s.r > s.l && s.y < base);
  const at = (x: number) => ups.reduce((v, s) => {
    const k = x < s.l ? (s.l - x) / RAMP : x > s.r ? (x - s.r) / RAMP : 0;
    return k < 1 ? Math.min(v, s.y + (base - s.y) * k) : v;
  }, base);
  const xs = [...new Set([span.left, span.right, ...ups.flatMap((s) => [s.l - RAMP, s.l, s.r, s.r + RAMP])])].filter((x) => x >= span.left && x <= span.right).sort((a, b) => a - b);
  const pts = xs.map((x) => ({ x, y: at(x) }));
  return pts.filter((p, i) => i === 0 || i === pts.length - 1 || !(pts[i - 1].y === p.y && pts[i + 1].y === p.y));
}

/** The floor's ends. */
export const lineSpan = (line: Pt[]): Span => ({ left: line[0].x, right: line[line.length - 1].x });

/** The floor's height at `x` (kept on it). */
export function floorAt(line: Pt[], x: number): number {
  const c = clampX(lineSpan(line), x);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if (c <= b.x) return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (c - a.x)) / (b.x - a.x);
  }
  return line[line.length - 1].y;
}

/** The way along the floor from `from` to `to` (x): the bends on the way, then `to` on the floor. */
export function floorWay(line: Pt[], from: number, to: number): Pt[] {
  const end = clampX(lineSpan(line), to);
  const bends = line.filter((p) => (end > from ? p.x > from && p.x < end : p.x < from && p.x > end));
  if (end < from) bends.reverse();
  return [...bends, { x: end, y: floorAt(line, end) }];
}

/** How far a walk of about 12 s gets at `speed` (1x frame px per second) drawn at `scale`: slow packs take short trips. */
export const reach = (speed: number, scale: number) => Math.max(1, speed * scale) * 12;

/**
 * The next stroll along the floor: at most `reach` away and at least half of that (or 45% of the floor when it is
 * shorter), either way, towards the side with room when one side has too little.
 */
export function floorTo(rng: () => number, f: Span, x: number, far: number): number {
  const w = width(f);
  if (w <= 0) return f.left;
  const max = Math.min(far, w), min = Math.min(0.45 * w, max / 2);
  const room = (d: number) => (d < 0 ? x - f.left : f.right - x);
  let dir = rng() < 0.5 ? -1 : 1;
  if (room(dir) < min && room(-dir) > room(dir)) dir = -dir;
  return clampX(f, x + dir * Math.min(room(dir), min + rng() * (max - min)));
}

/* ---------- Falling and swinging (T-0534) ---------- */

/** Gravity, px/s². */
const G = 2600;

/** How long a drop of `h` px down to the floor takes; dropped under the floor it hops up in 160 ms; on it, none. */
export const fallMs = (h: number) => (h >= 1 ? Math.round(Math.sqrt((2 * h) / G) * 1000) : h <= -1 ? 160 : 0);

/** The swing while dragged: its angle (deg, clockwise) and how fast it turns (deg/s). */
export interface Swing { a: number; w: number }
const LEAN = 0.03, MAX_LEAN = 40, STIFF = 70, DAMP = 5;

/**
 * `dt` s of the swing: it leans away from the way the pointer moves (`vx` px/s), like a pendulum under the grab point
 * (`hang` 1; held from below, -1), and swings back and settles once the pointer stops.
 */
export function swing(s: Swing, vx: number, dt: number, hang: 1 | -1): Swing {
  const goal = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, hang * vx * LEAN));
  let { a, w } = s;
  for (let left = Math.min(dt, 2); left > 0; left -= 0.008) {
    const h = Math.min(0.008, left);
    w += (-STIFF * (a - goal) - DAMP * w) * h;
    a += w * h;
  }
  return { a: Math.max(-60, Math.min(60, a)), w };
}

/** The swing has come to rest. */
export const settled = (s: Swing) => Math.abs(s.a) < 0.3 && Math.abs(s.w) < 2;

/** Milliseconds a walk of `d` px takes at `speed` (1x frame px per second) drawn at `scale`. */
export const walkMs = (d: number, speed: number, scale: number) => Math.round((Math.abs(d) / Math.max(1, speed * scale)) * 1000);

/* ---------- Dragging (T-0481) ---------- */

/** How far the pointer must move after pressing before it is a drag and not a click. */
export const DRAG_PX = 5;
export const isDrag = (dx: number, dy: number) => Math.hypot(dx, dy) >= DRAG_PX;

/** Where its feet go while dragged: under the pointer by the offset it was grabbed at, kept in `area`. */
export const dragTo = (area: Box, pointer: Pt, grab: Pt): Pt => clampPt(area, { x: pointer.x + grab.x, y: pointer.y + grab.y });

/** How long it stays where it landed before it walks on: 1.5–3 s. */
export const dropRestMs = (rng: () => number) => 1500 + Math.floor(rng() * 1500);

/** A spot as fractions of `area`, to keep across restarts and window sizes, and back. */
export const toFrac = (a: Box, p: Pt): Pt => ({ x: frac(p.x, a.left, a.right), y: frac(p.y, a.top, a.bottom) });
export const fromFrac = (a: Box, f: Pt): Pt => clampPt(a, { x: a.left + f.x * (a.right - a.left), y: a.top + f.y * (a.bottom - a.top) });
const frac = (v: number, lo: number, hi: number) => (hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0.5);

/** A kept spot read back: two numbers in 0–1, else null. */
export function readFrac(raw: unknown): Pt | null {
  const o = raw as { x?: unknown; y?: unknown } | null;
  const ok = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
  return o && ok(o.x) && ok(o.y) ? { x: o.x, y: o.y } : null;
}
