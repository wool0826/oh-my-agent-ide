// Colour arithmetic for themes: parsing, mixing, and the WCAG contrast of text on its background (T-0244).

export interface Rgba { r: number; g: number; b: number; a: number }

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGBA = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i;

/** A colour as a theme file may write it: #rgb, #rgba, #rrggbb or #rrggbbaa. */
export function isHex(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v.trim());
}

/** A hex colour or an rgb()/rgba() one, as tokens.css writes them; null for anything else. */
export function parseColor(v: string): Rgba | null {
  const s = v.trim();
  if (HEX.test(s)) {
    let h = s.slice(1);
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = RGBA.exec(s);
  if (!m) return null;
  const c = (x: string) => Math.min(255, Number(x));
  return { r: c(m[1]), g: c(m[2]), b: c(m[3]), a: m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4]))) };
}

const two = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');

/** #rrggbb, or #rrggbbaa when it is not opaque. */
export function toHex(c: Rgba): string {
  const a = Math.max(0, Math.min(1, c.a));
  return `#${two(c.r)}${two(c.g)}${two(c.b)}${a < 1 ? two(a * 255) : ''}`;
}

const rgba = (v: string): Rgba => parseColor(v) ?? { r: 0, g: 0, b: 0, a: 1 };

/** `a` moved toward `b` by `t` (0 = a, 1 = b), alpha included. */
export function mix(a: string, b: string, t: number): string {
  const x = rgba(a), y = rgba(b);
  const k = (p: number, q: number) => p + (q - p) * t;
  return toHex({ r: k(x.r, y.r), g: k(x.g, y.g), b: k(x.b, y.b), a: k(x.a, y.a) });
}

/** The colour at an opacity. */
export function withAlpha(c: string, a: number): string {
  return toHex({ ...rgba(c), a });
}

/** A see-through colour as it shows over an opaque one. */
export function over(fg: string, bg: string): string {
  const f = rgba(fg), b = rgba(bg);
  const k = (p: number, q: number) => p * f.a + q * (1 - f.a);
  return toHex({ r: k(f.r, b.r), g: k(f.g, b.g), b: k(f.b, b.b), a: 1 });
}

/** WCAG relative luminance. */
export function luminance(c: string): number {
  const { r, g, b } = rgba(c);
  const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast of text `fg` on `bg` (1 to 21); a see-through text colour counts as it shows over `bg`. */
export function contrast(fg: string, bg: string): number {
  const b = over(bg, '#000000');
  const x = luminance(over(fg, b)), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Whether a colour reads as dark (black text would be the better one on it). */
export const isDark = (c: string) => contrast('#ffffff', c) >= contrast('#000000', c);

/**
 * `c` moved toward white on a dark `bg` (black on a light one) in small steps until it reaches `min` against `bg`;
 * unchanged when it already does.
 */
export function lift(c: string, bg: string, min: number): string {
  const to = isDark(bg) ? '#ffffff' : '#000000';
  const solid = over(c, bg);
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const v = mix(solid, to, t);
    if (contrast(v, bg) >= min) return t === 0 ? c : v;
  }
  return to;
}

/** A colour as hue (0 to 360), saturation, value and alpha (0 to 1), as a colour picker moves it. */
export interface Hsva { h: number; s: number; v: number; a: number }

export function toHsva(c: string): Hsva {
  const { r, g, b, a } = rgba(c);
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), d = max - Math.min(R, G, B);
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max, a };
}

export function fromHsva({ h, s, v, a }: Hsva): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255; };
  return toHex({ r: f(5), g: f(3), b: f(1), a });
}
