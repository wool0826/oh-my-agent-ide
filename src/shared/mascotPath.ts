// Where the mascot may stand and walk (T-0435, plan T-0432 §4; T-0481): its home under the sidebar's last section,
// the window it roams in 2D, the spots it walks to and the path around what it must not cover, and dragging it. The
// window measures rects and passes them in; randomness comes in as `rng` so tests can fix it.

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

/* ---------- The window in 2D (T-0481) ---------- */

/** Where its feet may be so the whole box stays 8 px inside `room`; null when it does not fit. */
export function feetArea(room: Box, b: Body): Box | null {
  const a = { left: room.left + PAD + b.ax, right: room.right - PAD - (b.w - b.ax), top: room.top + PAD + b.ay, bottom: room.bottom - PAD - (b.h - b.ay) };
  return a.right < a.left || a.bottom < a.top ? null : a;
}

export const clampPt = (a: Box, p: Pt): Pt => ({ x: Math.min(a.right, Math.max(a.left, p.x)), y: Math.min(a.bottom, Math.max(a.top, p.y)) });

/** The box it takes with its feet at `p`. */
export const bodyBox = (p: Pt, b: Body): Box => ({ left: p.x - b.ax, top: p.y - b.ay, right: p.x - b.ax + b.w, bottom: p.y - b.ay + b.h });

/** `k` as the feet positions that would put its box (plus 8 px) over `k`. */
const grow = (k: Box, b: Body): Box => ({ left: k.left - (b.w - b.ax) - PAD, right: k.right + b.ax + PAD, top: k.top - (b.h - b.ay) - PAD, bottom: k.bottom + b.ay + PAD });
const inside = (p: Pt, o: Box) => p.x > o.left && p.x < o.right && p.y > o.top && p.y < o.bottom;
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Whether the segment a→b passes through the inside of `o` (Liang–Barsky). */
function crosses(a: Pt, b: Pt, o: Box): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, a.x - o.left], [dx, o.right - a.x], [-dy, a.y - o.top], [dy, o.bottom - a.y]] as const) {
    if (p === 0) { if (q <= 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t0) t0 = r; } else if (r < t1) t1 = r;
    if (t0 >= t1) return false;
  }
  return true;
}

/** Whether its box at `p` covers any of `keepOut`. */
export const covers = (p: Pt, b: Body, keepOut: Box[]) => keepOut.some((k) => inside(p, grow(k, b)));

/** How far a walk of about 12 s gets at `speed` (1x frame px per second) drawn at `scale`: slow packs take short trips. */
export const reach = (speed: number, scale: number) => Math.max(1, speed * scale) * 12;

/**
 * The next spot to walk to in `area`: of up to `tries` random points (in the ring from `near` to `reach` around it when
 * a reach is given and that falls in the area) whose box covers none of `keepOut`, the one with
 * the least `busy` (0–1, how much of what is under the box is text or controls), counted twice, plus a cost for
 * being nearer than `near` (45% of the area's longer side, at most 320 px and half of `reach`) or farther than `reach`.
 * Null when no point is free.
 */
export function pickSpot(rng: () => number, o: { area: Box; from: Pt; body: Body; keepOut: Box[]; busy?: (b: Box) => number; reach?: number; tries?: number }): Pt | null {
  const { area, from, body, keepOut } = o;
  const w = area.right - area.left, h = area.bottom - area.top;
  const far = o.reach ?? Infinity;
  const near = Math.min(0.45 * Math.max(w, h), 320, far / 2);
  let best: Pt | null = null, cost = Infinity;
  for (let i = 0; i < (o.tries ?? 16); i++) {
    // With a reach, a point in the ring between near and far around it; one outside the area (or no reach) is taken
    // anywhere in it instead, so the walls and corners get no extra share.
    let p: Pt | null = null;
    if (Number.isFinite(far)) {
      const a = rng() * 2 * Math.PI, r = near + rng() * (far - near);
      p = { x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r };
      if (p.x < area.left || p.x > area.right || p.y < area.top || p.y > area.bottom) p = null;
    }
    p ??= { x: area.left + rng() * w, y: area.top + rng() * h };
    if (covers(p, body, keepOut)) continue;
    const d = dist(from, p);
    const c = (o.busy?.(bodyBox(p, body)) ?? 0) * 2 + (near > 0 && d < near ? 1 + (near - d) / near : 0) + (d > far ? 1 + (d - far) / far : 0);
    if (c < cost) { best = p; cost = c; }
  }
  return best;
}

/**
 * The way from `from` to `to` (the points after `from`): straight when that covers none of `keepOut`, else the
 * shortest way through the corners around them that stays in `area`. What it already stands on does not count, so it
 * can walk off it. Null when `to` is covered or no such way exists.
 */
export function route(from: Pt, to: Pt, keepOut: Box[], body: Body, area: Box): Pt[] | null {
  const obs = keepOut.map((k) => grow(k, body)).filter((o) => !inside(from, o));
  if (obs.some((o) => inside(to, o))) return null;
  const clear = (a: Pt, b: Pt) => obs.every((o) => !crosses(a, b, o));
  if (clear(from, to)) return [to];
  // The corners just outside each kept-off box, then the shortest way over the ones that see each other (Dijkstra).
  const nodes: Pt[] = [from, to];
  for (const o of obs) {
    for (const c of [{ x: o.left - 1, y: o.top - 1 }, { x: o.right + 1, y: o.top - 1 }, { x: o.left - 1, y: o.bottom + 1 }, { x: o.right + 1, y: o.bottom + 1 }]) {
      if (c.x >= area.left && c.x <= area.right && c.y >= area.top && c.y <= area.bottom && !obs.some((q) => inside(c, q))) nodes.push(c);
    }
  }
  const n = nodes.length, d = Array<number>(n).fill(Infinity), prev = Array<number>(n).fill(-1), done = Array<boolean>(n).fill(false);
  d[0] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && d[i] < Infinity && (u < 0 || d[i] < d[u])) u = i;
    if (u < 0 || u === 1) break;
    done[u] = true;
    for (let v = 1; v < n; v++) {
      if (done[v]) continue;
      const l = d[u] + dist(nodes[u], nodes[v]);
      if (l < d[v] && clear(nodes[u], nodes[v])) { d[v] = l; prev[v] = u; }
    }
  }
  if (d[1] === Infinity) return null;
  const way: Pt[] = [];
  for (let v = 1; v > 0; v = prev[v]) way.unshift(nodes[v]);
  return way;
}

/** Milliseconds a walk of `d` px takes at `speed` (1x frame px per second) drawn at `scale`. */
export const walkMs = (d: number, speed: number, scale: number) => Math.round((Math.abs(d) / Math.max(1, speed * scale)) * 1000);

/* ---------- Dragging (T-0481) ---------- */

/** How far the pointer must move after pressing before it is a drag and not a click. */
export const DRAG_PX = 5;
export const isDrag = (dx: number, dy: number) => Math.hypot(dx, dy) >= DRAG_PX;

/** Where its feet go while dragged: under the pointer by the offset it was grabbed at, kept in `area`. */
export const dragTo = (area: Box, pointer: Pt, grab: Pt): Pt => clampPt(area, { x: pointer.x + grab.x, y: pointer.y + grab.y });

/** How long it stays where it was dropped before it walks again: 15–30 s. */
export const dropRestMs = (rng: () => number) => 15_000 + Math.floor(rng() * 15_000);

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
