// Where the mascot may stand and walk (T-0435, plan T-0432 §4): its home under the sidebar's last section, the free
// gaps of the band above the composer, and when and where it wanders. The window measures rects and passes them in;
// randomness comes in as `rng` so tests can fix it.

export interface Span { left: number; right: number }
/** A strip it walks on: `y` is the floor (where the feet stand), x within left–right is where its centre may be. */
export interface Floor extends Span { y: number }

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

/**
 * The gaps of `band` not taken by `blocks` (each widened by 8 px a side), at least the mascot plus 16 px wide,
 * left to right.
 */
export function freeSpans(band: Span, blocks: Span[], size: number): Span[] {
  const cut = blocks.map((b) => ({ left: b.left - PAD, right: b.right + PAD })).filter((b) => b.right > band.left && b.left < band.right).sort((a, b) => a.left - b.left);
  const out: Span[] = [];
  let x = band.left;
  for (const b of cut) {
    if (b.left > x) out.push({ left: x, right: b.left });
    x = Math.max(x, b.right);
  }
  if (x < band.right) out.push({ left: x, right: band.right });
  return out.filter((s) => width(s) >= size + 16);
}

/**
 * The roam floor over the chat: the band is the chat's width less 8 px a side, and the mascot's box (`size` tall, of
 * which `below` is under its feet) ends 4 px above `composerTop` (the composer's top, or the decision tray's). It walks
 * only in the widest gap the blocks leave in that box's rows; null when there is none.
 */
export function roamFloor(chat: Span, composerTop: number, blocks: { left: number; right: number; top: number; bottom: number }[], size: number, below = 0): Floor | null {
  const band = { left: chat.left + PAD, right: chat.right - PAD };
  const y = composerTop - 4 - below;
  const top = composerTop - 4 - size, bottom = composerTop - 4;
  const hit = blocks.filter((b) => b.bottom > top && b.top < bottom);
  const spans = freeSpans(band, hit, size);
  if (!spans.length) return null;
  const best = spans.reduce((a, b) => (width(b) > width(a) ? b : a));
  return centres(best, size, y);
}

/** Over the chat on a visit, or whenever it has no home in the sidebar (folded, too short), with roaming on. */
export const wantsBand = (roam: boolean, visiting: boolean, hasHome: boolean) => roam && (visiting || !hasHome);

/** `x` kept on the floor. */
export const clampX = (f: Span, x: number) => Math.min(f.right, Math.max(f.left, x));

/**
 * The next stroll (T-0456): mostly a pause of 2.5–8 s, but one time in three only 0.6–1.8 s so walks chain into a
 * longer trip; then a walk to a random point at least 45% of the floor away, so it crosses both ways.
 */
export function wander(rng: () => number, f: Span, x: number): { pauseMs: number; to: number } {
  const pauseMs = rng() < 1 / 3 ? 600 + Math.floor(rng() * 1200) : 2500 + Math.floor(rng() * 5500);
  const w = width(f);
  if (w <= 0) return { pauseMs, to: f.left };
  let to = f.left + rng() * w;
  const min = w * 0.45;
  if (Math.abs(to - x) < min) {
    // Too near: towards the side with more room, somewhere between `min` away and its edge.
    const right = f.right - x >= x - f.left;
    const room = right ? f.right - x : x - f.left;
    to = x + (right ? 1 : -1) * (min + rng() * Math.max(0, room - min));
  }
  return { pauseMs, to: clampX(f, to) };
}

/** When the next visit to the chat starts (2–5 min from now) and how long it lasts (45–90 s), in ms. */
export function roamVisit(rng: () => number): { inMs: number; forMs: number } {
  return { inMs: 120_000 + Math.floor(rng() * 180_000), forMs: 45_000 + Math.floor(rng() * 45_000) };
}

/** Milliseconds a walk of `dx` px takes at `speed` (1x frame px per second) drawn at `scale`. */
export const walkMs = (dx: number, speed: number, scale: number) => Math.round((Math.abs(dx) / Math.max(1, speed * scale)) * 1000);
