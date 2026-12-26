// Key-colour themes and flatness (T-0259): a background, a text and an accent colour (with contrast and surface
// spacing) make every token of a theme, and one flatness (each part of it can be set on its own) takes depth away:
// gradients, shadows and dividers. Option 1 of the T-0257 mock-up.
import { isDark, isHex, lift, mix, parseColor, toHex, withAlpha } from './contrast';
import type { Look, ThemeType } from './themes';

/** The colours a key-colour theme is made from, and how far apart its texts and its surfaces sit (0–100, 50 = the app's). */
export interface ThemeKeys { bg: string; fg: string; accent: string; contrast: number; step: number }
export type KeyName = 'bg' | 'fg' | 'accent';
export const KEY_NAMES: readonly KeyName[] = ['bg', 'fg', 'accent'];
/** The token each key colour is. */
export const KEY_TOKEN: Record<KeyName, string> = { bg: 'bg-canvas', fg: 'text-primary', accent: 'accent' };

/** The parts of depth flatness takes away. */
export type Part = 'grad' | 'shadow' | 'line';
export const PARTS: readonly Part[] = ['grad', 'shadow', 'line'];
/** Flatness 0–100 (0 = the app's own depth): one for all, and the parts set on their own. */
export interface Flat { all: number; own: Partial<Record<Part, number>> }

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v)) : d);
const hex6 = (c: string) => { const p = parseColor(c); return p ? toHex({ ...p, a: 1 }) : '#000000'; };

/** Stored keys, or undefined when they are not. */
export function cleanKeys(v: unknown): ThemeKeys | undefined {
  if (!isObj(v) || !isHex(v.bg) || !isHex(v.fg) || !isHex(v.accent)) return undefined;
  return { bg: hex6(v.bg), fg: hex6(v.fg), accent: hex6(v.accent), contrast: num(v.contrast, 50), step: num(v.step, 50) };
}

/** Stored flatness, or undefined when it is not one or changes nothing. */
export function cleanFlat(v: unknown): Flat | undefined {
  if (!isObj(v)) return undefined;
  const own: Flat['own'] = {};
  if (isObj(v.own)) for (const p of PARTS) if (typeof v.own[p] === 'number' && Number.isFinite(v.own[p])) own[p] = num(v.own[p], 0);
  const f = { all: num(v.all, 0), own };
  return f.all || Object.keys(own).length ? f : undefined;
}

/** The look a key-colour theme takes from its background. */
export const keyType = (k: Pick<ThemeKeys, 'bg'>): ThemeType => (isDark(k.bg) ? 'dark' : 'light');

/** Keys that start from a theme's colours in effect (`get` gives a token's value). */
export function keysFrom(get: (token: string) => string): ThemeKeys {
  return { bg: hex6(get('bg-canvas')), fg: hex6(get('text-primary')), accent: hex6(get('accent')), contrast: 50, step: 50 };
}

/* ---------- The base theme's depth (tokens.css), which flatness and spacing scale ---------- */

type Layer = [y: number, blur: number, spread: number, alpha: number];
/** --shadow-1 … --shadow-5. */
export const SHADOWS: Record<Look, Layer[][]> = {
  dark: [[[1, 4, 0, 0.3]], [[6, 18, -8, 0.5]], [[18, 40, -14, 0.6], [2, 8, 0, 0.16]], [[24, 48, -12, 0.7]], [[30, 70, -20, 0.8]]],
  light: [[[1, 3, 0, 0.14]], [[6, 18, -8, 0.16]], [[18, 40, -16, 0.2], [2, 8, 0, 0.05]], [[24, 48, -12, 0.24]], [[30, 70, -20, 0.32]]],
};
/** The see-through surfaces over the canvas: [token, colour, alpha]. */
export const SEE_SURFACES: Record<Look, [string, string, number][]> = {
  dark: [['surface-panel', '#ffffff', 0.055], ['surface-card', '#ffffff', 0.04], ['surface-raised', '#ffffff', 0.075], ['surface-track', '#ffffff', 0.07], ['surface-hover', '#ffffff', 0.045], ['surface-selected', '#ffffff', 0.09]],
  light: [['surface-panel', '#ffffff', 0.62], ['surface-card', '#ffffff', 0.72], ['surface-raised', '#ffffff', 0.9], ['surface-track', '#000000', 0.06], ['surface-hover', '#000000', 0.045], ['surface-selected', '#000000', 0.07]],
};
/** The top sheen of panels and of the window: [token, alpha of white]. */
export const SHEENS: Record<Look, [string, number][]> = {
  dark: [['surface-sheen-color', 0.03], ['bg-wash-color', 0.03]],
  light: [['surface-sheen-color', 0.5], ['bg-wash-color', 0.55]],
};
/** The dividers: [token, colour, alpha]. */
export const BORDERS: Record<Look, [string, string, number][]> = {
  dark: [['border-subtle', '#ffffff', 0.09], ['border-default', '#ffffff', 0.14], ['border-strong', '#ffffff', 0.4]],
  light: [['border-subtle', '#000000', 0.08], ['border-default', '#000000', 0.12], ['border-strong', '#000000', 0.45]],
};

/** An alpha the way tokens.css writes it: `.3`, `1`. */
const a2 = (a: number) => { const s = String(Math.round(clamp(a, 0, 1) * 1000) / 1000); return s.startsWith('0.') ? s.slice(1) : s; };
const rgbaOf = (c: string, a: number) => { const p = parseColor(c) ?? { r: 0, g: 0, b: 0, a: 1 }; return `rgba(${Math.round(p.r)}, ${Math.round(p.g)}, ${Math.round(p.b)}, ${a2(a)})`; };
const px = (n: number) => (n ? `${n}px` : '0');

/** One shadow token with its alpha times `k`; none at 0. */
export function shadow(look: Look, n: number, k = 1): string {
  if (k <= 0.005) return 'none';
  return SHADOWS[look][n - 1].map(([y, b, s, a]) => `0 ${px(y)} ${px(b)}${s ? ` ${px(s)}` : ''} ${rgbaOf('#000000', a * k)}`).join(', ');
}

/* ---------- Key colours → tokens ---------- */

/** How far a surface sits above the canvas, [dark, light] (the same steps as themes.ts). */
const RAISE: [string, number, number][] = [
  ['surface-panel-solid', 0.055, 0.6], ['surface-card-solid', 0.08, 0.9], ['surface-raised-solid', 0.11, 0.95], ['surface-thumb-solid', 0.2, 1],
  ['surface-overlay-solid', 0.08, 0.85], ['surface-composer-solid', 0.07, 0.9],
];
/** The text and status colours of the base theme, kept readable on the new background. */
const KEEP_HUE = ['success', 'warning', 'danger', 'review', 'syn-kw', 'syn-str', 'syn-num'];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

/**
 * Every colour of a key-colour theme, as the `oma.<token>` colours of a theme file; the tokens left out are worked out
 * from these by themes.ts. `base` is the base theme's values of the look (themes.ts BASE).
 */
export function keyColors(k: ThemeKeys, base: Record<Look, Record<string, string>>): Record<string, string> {
  const look: Look = keyType(k) === 'dark' ? 'dark' : 'light';
  const B = base[look];
  const dark = look === 'dark';
  const s = 0.5 + k.step / 100, c = 0.7 + (k.contrast / 100) * 0.6;
  const out: Record<string, string> = { 'bg-canvas': k.bg, 'text-primary': k.fg, accent: k.accent };
  // Surfaces: toward the text colour on a dark canvas (they take its tint), toward white on a light one.
  for (const [t, d, l] of RAISE) out[t] = mix(k.bg, dark ? k.fg : '#ffffff', Math.min(1, (dark ? d : l) * s));
  out['surface-selected-solid'] = mix(k.bg, k.fg, Math.min(1, (dark ? 0.15 : 0.035) * s));
  // Texts: further from the text colour with less contrast, never below what they must reach.
  out['text-secondary'] = lift(mix(k.fg, k.bg, 0.25 / c), k.bg, 4.5);
  out['text-tertiary'] = lift(mix(k.fg, k.bg, 0.38 / c), k.bg, 3);
  out['text-disabled'] = mix(k.fg, k.bg, Math.min(0.85, 0.6 / c));
  for (const [t, , a] of BORDERS[look]) out[t] = withAlpha(k.fg, Math.min(1, a * c));
  for (const t of KEEP_HUE) out[t] = lift(B[t], k.bg, 3);
  out['syn-fn'] = lift(k.accent, k.bg, 3);
  out['syn-com'] = out['text-tertiary'];
  // The terminal: the canvas a step away, its colours readable on it.
  const term = dark ? mix(k.bg, '#000000', 0.18) : mix(k.bg, '#ffffff', 0.7);
  out['term-bg'] = term;
  out['term-fg'] = k.fg;
  const skip = dark ? 'black' : 'white';
  for (const a of ANSI) out[`ansi-${a}`] = a === skip ? mix(term, k.fg, 0.22) : lift(B[`ansi-${a}`], term, 3);
  return Object.fromEntries(Object.entries(out).map(([t, v]) => [`oma.${t}`, v]));
}

/* ---------- Flatness ---------- */

/** How much of each part's depth is left, 0–1: the part's own flatness, or the one for all. */
export function depthOf(f: Flat | undefined): Record<Part, number> {
  const d = (p: Part) => 1 - (f?.own[p] ?? f?.all ?? 0) / 100;
  return { grad: d('grad'), shadow: d('shadow'), line: d('line') };
}

/** A divider keeps a third of its strength when flat: a flat layout still needs its lines. */
export const lineScale = (depth: number) => 0.35 + 0.65 * depth;

export interface FlatOut {
  /** Tokens of themes.ts given a new value. */
  tokens: Record<string, string>;
  /** Other custom properties (shadows, rims). */
  vars: Record<string, string>;
  /** See-through ones, dropped when transparency is reduced. */
  see: Record<string, string>;
}

/**
 * What flatness and surface spacing change: `get` gives a token's value in effect (undefined when the theme leaves it
 * at the base), `keep` the tokens set by hand, which stay.
 */
export function depthVars(look: Look, f: Flat | undefined, step: number, get: (t: string) => string | undefined, keep: (t: string) => boolean): FlatOut {
  const out: FlatOut = { tokens: {}, vars: {}, see: {} };
  const d = depthOf(f);
  const put = (t: string, v: string) => { if (!keep(t)) out.tokens[t] = v; };
  if (d.grad !== 1) {
    const g = d.grad;
    for (const x of ['accent', 'danger']) {
      const solid = get(`${x}-solid`);
      if (!solid) continue;
      put(`${x}-fill-top`, mix(solid, '#ffffff', 0.06 * g));
      put(`${x}-fill-bottom`, mix(solid, '#000000', 0.1 * g));
    }
    out.vars['accent-rim'] = `inset 0 1px 0 ${rgbaOf('#ffffff', 0.28 * g)}, 0 2px 10px -2px var(--accent-glow)`;
    out.vars['danger-rim'] = `inset 0 1px 0 ${rgbaOf('#ffffff', 0.26 * g)}, 0 2px 10px -2px var(--danger-glow)`;
    for (const [t, a] of SHEENS[look]) if (!keep(t)) out.see[t] = rgbaOf('#ffffff', a * g);
  }
  if (d.shadow !== 1) {
    for (let n = 1; n <= 5; n++) out.vars[`shadow-${n}`] = shadow(look, n, d.shadow);
    const glow: [string, number, number][] = [['accent', 0.5, 0.32], ['danger', 0.45, 0.3]];
    for (const [x, dk, lt] of glow) { const solid = get(`${x}-solid`); if (solid) put(`${x}-glow`, withAlpha(solid, (look === 'dark' ? dk : lt) * d.shadow)); }
  }
  if (d.line !== 1) {
    const k = lineScale(d.line);
    for (const [t, col, a] of BORDERS[look]) {
      const p = parseColor(get(t) ?? withAlpha(col, a));
      if (p) put(t, toHex({ ...p, a: p.a * k }));
    }
  }
  const s = 0.5 + clamp(step) / 100;
  if (Math.abs(s - 1) > 0.001) for (const [t, col, a] of SEE_SURFACES[look]) if (!keep(t)) out.see[t] = rgbaOf(col, a * s);
  return out;
}
