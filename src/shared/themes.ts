// Colour themes the VS Code way (T-0244): a theme is a VS Code colour theme (`type`, workbench `colors`, syntax colours
// from `tokenColors`), and one mapper turns it into the app's tokens (tokens.css) over the dark or light base.
// The built-in themes are written in the same form, so a built-in and an imported theme are drawn by the same rules.
import { contrast, isHex, lift, mix, over, parseColor, toHex, withAlpha } from './contrast';
import { KEY_TOKEN, SEE_SURFACES, depthVars, type Flat, type ThemeKeys } from './themeKeys';

/** VS Code's theme kinds: `dark` / `light` and their high-contrast forms (`hc-black` / `hc-light` in VS Code). */
export type ThemeType = 'dark' | 'light' | 'hc-dark' | 'hc-light';
export const THEME_TYPES: readonly ThemeType[] = ['dark', 'light', 'hc-dark', 'hc-light'];
/** The base the tokens fall back to (tokens.css `[data-theme]`). */
export type Look = 'dark' | 'light';
export const lookOf = (type: ThemeType): Look => (type === 'dark' || type === 'hc-dark' ? 'dark' : 'light');

/** The syntax colours read from `tokenColors`. */
export type SyntaxKey = 'keyword' | 'function' | 'string' | 'number' | 'comment';
export const SYNTAX_KEYS: readonly SyntaxKey[] = ['keyword', 'function', 'string', 'number', 'comment'];

export interface ThemeDef {
  id: string;
  name: string;
  type: ThemeType;
  /** VS Code workbench colour ids (`editor.background` …) and `oma.<token>` for a token of this app, as hex. */
  colors: Record<string, string>;
  syntax?: Partial<Record<SyntaxKey, string>>;
}

/** The token groups a theme is checked and adjusted by. */
export type Group = 'surface' | 'text' | 'accent' | 'status' | 'code' | 'terminal';
export const GROUPS: readonly Group[] = ['surface', 'text', 'accent', 'status', 'code', 'terminal'];

/**
 * Where a token's value came from: the file, worked out from other values, the base theme, or a hand edit; in a
 * key-colour theme, a key colour or made from them (auto).
 */
export type Origin = 'file' | 'derived' | 'base' | 'edit' | 'key' | 'auto';

type Get = (token: string) => string;
interface Rule {
  t: string;
  g: Group;
  /** VS Code colour ids in order of preference; `@x` is the syntax colour x. */
  from?: string[];
  /** Drawn as opaque over the canvas (a surface that must not show through). */
  solid?: boolean;
  /** Worked out from other tokens when one of them is not the base's. */
  on?: string[];
  f?: (v: Get, look: Look) => string;
}

const dk = (look: Look, d: number, l: number) => (look === 'dark' ? d : l);
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Surfaces over the canvas: lighter on a dark canvas, toward white on a light one. */
const raise = (amount: [number, number]) => (v: Get, look: Look) => mix(v('bg-canvas'), '#ffffff', dk(look, amount[0], amount[1]));
/** A status colour as readable text on the canvas. */
const asText = (c: string) => (v: Get) => lift(v(c), v('bg-canvas'), 4.5);

/** The mapping, in an order where every token comes after the ones it is worked out from. */
const RULES: Rule[] = [
  // Surfaces
  { t: 'bg-canvas', g: 'surface', from: ['editor.background', 'sideBar.background', 'panel.background'], solid: true },
  { t: 'surface-panel-solid', g: 'surface', from: ['sideBar.background'], solid: true, on: ['bg-canvas'], f: raise([0.055, 0.6]) },
  { t: 'surface-card-solid', g: 'surface', from: ['editorWidget.background'], solid: true, on: ['bg-canvas'], f: raise([0.08, 0.9]) },
  { t: 'surface-raised-solid', g: 'surface', solid: true, on: ['bg-canvas'], f: raise([0.11, 0.95]) },
  { t: 'surface-selected-solid', g: 'surface', solid: true, on: ['bg-canvas'], f: (v, l) => (l === 'dark' ? mix(v('bg-canvas'), '#ffffff', 0.15) : mix(v('bg-canvas'), '#000000', 0.035)) },
  { t: 'surface-thumb-solid', g: 'surface', solid: true, on: ['bg-canvas'], f: raise([0.2, 1]) },
  { t: 'surface-overlay-solid', g: 'surface', from: ['menu.background', 'quickInput.background'], solid: true, on: ['bg-canvas'], f: raise([0.08, 0.85]) },
  { t: 'surface-composer-solid', g: 'surface', from: ['input.background'], solid: true, on: ['bg-canvas'], f: raise([0.07, 0.9]) },
  { t: 'surface-overlay', g: 'surface', on: ['surface-overlay-solid'], f: (v, l) => withAlpha(v('surface-overlay-solid'), dk(l, 0.72, 0.84)) },
  { t: 'surface-composer', g: 'surface', on: ['surface-composer-solid'], f: (v, l) => withAlpha(v('surface-composer-solid'), dk(l, 0.56, 0.74)) },
  // Text and lines
  { t: 'text-primary', g: 'text', from: ['foreground', 'editor.foreground'] },
  { t: 'text-secondary', g: 'text', from: ['descriptionForeground'], on: ['text-primary', 'bg-canvas'], f: (v) => mix(v('text-primary'), v('bg-canvas'), 0.25) },
  { t: 'text-tertiary', g: 'text', from: ['editorLineNumber.foreground'], on: ['text-primary', 'bg-canvas'], f: (v) => mix(v('text-primary'), v('bg-canvas'), 0.38) },
  { t: 'text-disabled', g: 'text', from: ['disabledForeground'], on: ['text-primary', 'bg-canvas'], f: (v) => mix(v('text-primary'), v('bg-canvas'), 0.6) },
  { t: 'reply-line', g: 'text', on: ['text-disabled'], f: (v) => v('text-disabled') },
  { t: 'border-subtle', g: 'text', from: ['sideBar.border', 'editorGroup.border'], on: ['text-primary'], f: (v, l) => withAlpha(v('text-primary'), dk(l, 0.09, 0.08)) },
  { t: 'border-default', g: 'text', from: ['panel.border', 'widget.border'], on: ['text-primary'], f: (v, l) => withAlpha(v('text-primary'), dk(l, 0.14, 0.12)) },
  { t: 'border-strong', g: 'text', from: ['contrastBorder', 'input.border'], on: ['text-primary'], f: (v, l) => withAlpha(v('text-primary'), dk(l, 0.4, 0.45)) },
  { t: 'scrollbar-thumb', g: 'text', from: ['scrollbarSlider.background'], on: ['text-primary'], f: (v, l) => withAlpha(v('text-primary'), dk(l, 0.16, 0.2)) },
  // Accent
  { t: 'accent', g: 'accent', from: ['focusBorder', 'button.background', 'activityBarBadge.background'] },
  { t: 'accent-solid', g: 'accent', from: ['button.background'], solid: true, on: ['accent'], f: (v) => mix(v('accent'), '#000000', 0.12) },
  { t: 'text-on-accent', g: 'accent', from: ['button.foreground'], on: ['accent-solid'], f: (v) => { const a = v('accent-solid'); const w = contrast('#ffffff', a); return w >= 4.5 || w >= contrast('#000000', a) ? '#ffffff' : '#000000'; } },
  { t: 'accent-text', g: 'accent', from: ['textLink.foreground'], on: ['accent', 'bg-canvas'], f: (v) => lift(v('accent'), v('bg-canvas'), 4.5) },
  { t: 'text-link', g: 'accent', from: ['textLink.foreground'], on: ['accent-text'], f: (v) => v('accent-text') },
  { t: 'focus-ring', g: 'accent', from: ['focusBorder'], on: ['accent-text'], f: (v) => v('accent-text') },
  { t: 'accent-fill-top', g: 'accent', on: ['accent-solid'], f: (v) => mix(v('accent-solid'), '#ffffff', 0.06) },
  { t: 'accent-fill-bottom', g: 'accent', on: ['accent-solid'], f: (v) => mix(v('accent-solid'), '#000000', 0.1) },
  { t: 'accent-soft', g: 'accent', on: ['accent'], f: (v, l) => withAlpha(v('accent'), dk(l, 0.14, 0.12)) },
  { t: 'accent-glow', g: 'accent', on: ['accent-solid'], f: (v, l) => withAlpha(v('accent-solid'), dk(l, 0.5, 0.32)) },
  { t: 'state-ask', g: 'accent', on: ['accent', 'accent-solid'], f: (v, l) => (l === 'dark' ? v('accent') : v('accent-solid')) },
  { t: 'state-run', g: 'accent', on: ['accent', 'accent-solid'], f: (v, l) => (l === 'dark' ? v('accent') : v('accent-solid')) },
  { t: 'reply-line-on', g: 'accent', on: ['accent'], f: (v) => v('accent') },
  { t: 'diff-hunk-bg', g: 'accent', on: ['accent'], f: (v, l) => withAlpha(v('accent'), dk(l, 0.08, 0.07)) },
  // Status
  { t: 'success', g: 'status', from: ['gitDecoration.addedResourceForeground', 'terminal.ansiGreen'] },
  { t: 'warning', g: 'status', from: ['editorWarning.foreground', 'list.warningForeground', 'terminal.ansiYellow'] },
  { t: 'danger', g: 'status', from: ['errorForeground', 'editorError.foreground', 'terminal.ansiRed'] },
  { t: 'review', g: 'status', from: ['terminal.ansiMagenta'] },
  ...(['success', 'warning', 'danger', 'review'] as const).flatMap((s): Rule[] => [
    { t: `${s}-text`, g: 'status', on: [s, 'bg-canvas'], f: asText(s) },
    { t: `${s}-soft`, g: 'status', on: [s], f: (v, l) => withAlpha(v(s), dk(l, 0.14, 0.12)) },
  ]),
  { t: 'success-solid', g: 'status', on: ['success'], f: (v) => mix(v('success'), '#000000', 0.3) },
  { t: 'danger-solid', g: 'status', on: ['danger'], f: (v) => mix(v('danger'), '#000000', 0.2) },
  { t: 'danger-fill-top', g: 'status', on: ['danger-solid'], f: (v) => mix(v('danger-solid'), '#ffffff', 0.06) },
  { t: 'danger-fill-bottom', g: 'status', on: ['danger-solid'], f: (v) => mix(v('danger-solid'), '#000000', 0.1) },
  { t: 'danger-glow', g: 'status', on: ['danger-solid'], f: (v, l) => withAlpha(v('danger-solid'), dk(l, 0.45, 0.3)) },
  ...([['state-done', 'success'], ['state-wait', 'warning'], ['state-error', 'danger'], ['state-review', 'review']] as const).map(([t, s]): Rule => (
    { t, g: 'status', on: [s, `${s}-text`], f: (v, l) => (l === 'dark' ? v(s) : v(`${s}-text`)) })),
  { t: 'meter-ok', g: 'status', on: ['state-done'], f: (v) => v('state-done') },
  { t: 'meter-warn', g: 'status', on: ['state-wait'], f: (v) => v('state-wait') },
  { t: 'meter-critical', g: 'status', on: ['state-error'], f: (v) => v('state-error') },
  { t: 'switch-on', g: 'status', on: ['state-done'], f: (v) => v('state-done') },
  { t: 'diff-add-bg', g: 'status', from: ['diffEditor.insertedTextBackground'], on: ['success'], f: (v, l) => withAlpha(v('success'), dk(l, 0.14, 0.16)) },
  { t: 'diff-del-bg', g: 'status', from: ['diffEditor.removedTextBackground'], on: ['danger'], f: (v, l) => withAlpha(v('danger'), dk(l, 0.14, 0.12)) },
  { t: 'diff-add-text', g: 'status', on: ['success-text'], f: (v) => v('success-text') },
  { t: 'diff-del-text', g: 'status', on: ['danger-text'], f: (v) => v('danger-text') },
  // Code
  { t: 'syn-kw', g: 'code', from: ['@keyword'] },
  { t: 'syn-fn', g: 'code', from: ['@function'] },
  { t: 'syn-str', g: 'code', from: ['@string'] },
  { t: 'syn-num', g: 'code', from: ['@number'] },
  { t: 'syn-com', g: 'code', from: ['@comment'] },
  // Terminal (xterm reads these, shared/pty.ts termTheme)
  { t: 'term-bg', g: 'terminal', from: ['terminal.background'], solid: true, on: ['bg-canvas'], f: (v, l) => (l === 'dark' ? mix(v('bg-canvas'), '#ffffff', 0.03) : mix(v('bg-canvas'), '#ffffff', 0.7)) },
  { t: 'term-fg', g: 'terminal', from: ['terminal.foreground'], on: ['text-primary'], f: (v) => v('text-primary') },
  { t: 'term-cursor', g: 'terminal', from: ['terminalCursor.foreground'], on: ['term-fg'], f: (v) => v('term-fg') },
  { t: 'term-selection', g: 'terminal', from: ['terminal.selectionBackground'], on: ['accent'], f: (v, l) => withAlpha(v('accent'), dk(l, 0.3, 0.2)) },
  ...ANSI.map((c): Rule => ({ t: `ansi-${c}`, g: 'terminal', from: [`terminal.ansi${cap(c)}`] })),
  ...ANSI.map((c): Rule => ({ t: `ansi-bright-${c}`, g: 'terminal', from: [`terminal.ansiBright${cap(c)}`], on: [`ansi-${c}`], f: (v, l) => lift(mix(v(`ansi-${c}`), l === 'dark' ? '#ffffff' : '#000000', 0.2), v('term-bg'), 3) })),
];

/** Every token a theme can set, in mapping order. */
export const THEME_TOKENS: readonly string[] = RULES.map((r) => r.t);
/** Every token a rule works another out from (each must have a BASE value). */
export const DERIVED_FROM: readonly string[] = [...new Set(RULES.flatMap((r) => r.on ?? []))];
export const tokenGroup = (t: string): Group | undefined => RULES.find((r) => r.t === t)?.g;
/** The VS Code colour ids the mapper reads (an imported file's other keys are ignored). */
export const VS_KEYS: ReadonlySet<string> = new Set(RULES.flatMap((r) => (r.from ?? []).filter((k) => !k.startsWith('@'))));
/** The token a group is adjusted by, where it has one. */
export const GROUP_KEY: Partial<Record<Group, string>> = { surface: 'bg-canvas', text: 'text-primary', accent: 'accent', terminal: 'term-bg' };

/**
 * The base themes' values (tokens.css) of the tokens other tokens are worked out from or checked for contrast;
 * test/themes.test.ts keeps them equal to tokens.css.
 */
export const BASE: Record<Look, Record<string, string>> = {
  dark: {
    'bg-canvas': '#131316', 'text-primary': '#f5f5f7', 'text-secondary': '#b4b4bb', 'text-tertiary': '#a1a1a8', 'text-disabled': '#636369',
    accent: '#1a8cff', 'accent-solid': '#0a6ae8', 'accent-text': '#70b7ff',
    success: '#30d158', warning: '#ff9f0a', danger: '#ff4a40', review: '#c463f3',
    'success-text': '#3ddc68', 'warning-text': '#ffb340', 'danger-text': '#ff948e', 'review-text': '#d794f7', 'danger-solid': '#d42a20',
    'state-done': '#30d158', 'state-wait': '#ff9f0a', 'state-error': '#ff4a40',
    'surface-overlay-solid': '#27272a', 'surface-composer-solid': '#242427', 'surface-panel-solid': '#1e1e21', 'surface-card-solid': '#252528', 'surface-raised-solid': '#2c2c30',
    'accent-fill-top': '#1570ea', 'accent-fill-bottom': '#0659d4',
    'syn-kw': '#d794f7', 'syn-fn': '#70b7ff', 'syn-str': '#5de6ff', 'syn-num': '#ffd426', 'syn-com': '#a1a1a8',
    'term-bg': '#1d1d1f', 'term-fg': '#f5f5f7',
    'ansi-black': '#3a3a3f', 'ansi-red': '#ff4a40', 'ansi-green': '#30d158', 'ansi-yellow': '#ffd60a', 'ansi-blue': '#1a8cff', 'ansi-magenta': '#c463f3', 'ansi-cyan': '#40c8e0', 'ansi-white': '#b4b4bb',
    'ansi-bright-black': '#7d7d85', 'ansi-bright-red': '#ff948e', 'ansi-bright-green': '#3ddc68', 'ansi-bright-yellow': '#ffd426', 'ansi-bright-blue': '#70b7ff', 'ansi-bright-magenta': '#d794f7', 'ansi-bright-cyan': '#5de6ff', 'ansi-bright-white': '#ffffff',
  },
  light: {
    'bg-canvas': '#ececf0', 'text-primary': '#1d1d1f', 'text-secondary': '#4c4c53', 'text-tertiary': '#636369', 'text-disabled': '#a1a1a8',
    accent: '#007aff', 'accent-solid': '#0a6ae8', 'accent-text': '#0058c7',
    success: '#34c759', warning: '#ff9500', danger: '#ff3b30', review: '#af52de',
    'success-text': '#19702f', 'warning-text': '#a84300', 'danger-text': '#b8150c', 'review-text': '#7d3aa3', 'danger-solid': '#d42a20',
    'state-done': '#1e7d36', 'state-wait': '#c25400', 'state-error': '#d42a20',
    'surface-overlay-solid': '#fafafc', 'surface-composer-solid': '#ffffff', 'surface-panel-solid': '#f7f7f9', 'surface-card-solid': '#ffffff', 'surface-raised-solid': '#ffffff',
    'accent-fill-top': '#1570ea', 'accent-fill-bottom': '#0659d4',
    'syn-kw': '#7d3aa3', 'syn-fn': '#0058c7', 'syn-str': '#006b7f', 'syn-num': '#a84300', 'syn-com': '#636369',
    'term-bg': '#ffffff', 'term-fg': '#1d1d1f',
    'ansi-black': '#1d1d1f', 'ansi-red': '#d42a20', 'ansi-green': '#1e7d36', 'ansi-yellow': '#9a6c00', 'ansi-blue': '#0a6ae8', 'ansi-magenta': '#9442c4', 'ansi-cyan': '#006b7f', 'ansi-white': '#7d7d85',
    'ansi-bright-black': '#636369', 'ansi-bright-red': '#b8150c', 'ansi-bright-green': '#19702f', 'ansi-bright-yellow': '#8a5c00', 'ansi-bright-blue': '#0058c7', 'ansi-bright-magenta': '#7d3aa3', 'ansi-bright-cyan': '#30b0c7', 'ansi-bright-white': '#a1a1a8',
  },
};

export interface Resolved {
  id: string;
  type: ThemeType;
  look: Look;
  /** The tokens that differ from the base, as CSS values. */
  values: Record<string, string>;
  origin: Record<string, Origin>;
  /** The file key a token was read from. */
  key: Record<string, string>;
  /** Other custom properties flatness sets (shadows, rims). */
  vars: Record<string, string>;
  /** See-through ones (surfaces, sheen), left out when transparency is reduced. */
  see: Record<string, string>;
}

export interface Adjust {
  /** Hand edits, token → hex. */
  edits?: Record<string, string>;
  /** Groups kept at the base theme's values. */
  off?: readonly Group[];
  /** The key colours a theme is made from (its colours are then themeKeys.ts keyColors). */
  keys?: ThemeKeys;
  /** How much depth is taken away. */
  flat?: Flat;
}

const KEY_TOKENS = new Set(Object.values(KEY_TOKEN));

/**
 * Surfaces no theme file sets and only a hand edit changes (T-0760). The see-through ones have a `-solid` twin for
 * reduced transparency and high contrast, which takes the same edit over the canvas unless it has its own.
 */
export const SURFACE_EDITS: readonly string[] = ['surface-panel', 'surface-card', 'surface-raised', 'surface-code'];
const SOLID_TWIN = SURFACE_EDITS.filter((t) => t !== 'surface-code');
/** --surface-code of tokens.css: [colour, alpha]. */
export const CODE_SURFACE: Record<Look, [string, number]> = { dark: ['#ffffff', 0.07], light: ['#000000', 0.045] };

const withTwins = (edits: Record<string, string>) => ({
  ...Object.fromEntries(SOLID_TWIN.filter((t) => isHex(edits[t])).map((t) => [`${t}-solid`, edits[t]])),
  ...edits,
});

/** A theme's tokens: hand edit, then the file, then worked out from other tokens, then the base theme. */
export function resolveTheme(def: ThemeDef, adj: Adjust = {}): Resolved {
  const look = lookOf(def.type);
  const values: Record<string, string> = {}, origin: Record<string, Origin> = {}, key: Record<string, string> = {};
  const v: Get = (t) => values[t] ?? BASE[look][t] ?? '#000000';
  const canvas = () => v('bg-canvas');
  const edits = withTwins(adj.edits ?? {});
  for (const r of RULES) {
    const edit = edits[r.t];
    if (isHex(edit)) { values[r.t] = r.solid ? over(edit, r.t === 'bg-canvas' ? BASE[look]['bg-canvas'] : canvas()) : edit; origin[r.t] = 'edit'; continue; }
    if (adj.off?.includes(r.g)) { origin[r.t] = 'base'; continue; }
    const k = [`oma.${r.t}`, ...(r.from ?? [])].find((x) => isHex(x.startsWith('@') ? def.syntax?.[x.slice(1) as SyntaxKey] : def.colors[x]));
    if (k) {
      const raw = (k.startsWith('@') ? def.syntax![k.slice(1) as SyntaxKey] : def.colors[k])!.trim().toLowerCase();
      values[r.t] = r.solid ? over(raw, r.t === 'bg-canvas' ? BASE[look]['bg-canvas'] : canvas()) : raw;
      origin[r.t] = 'file';
      key[r.t] = k.startsWith('@') ? `tokenColors.${k.slice(1)}` : k;
      continue;
    }
    if (r.f && r.on!.some((d) => origin[d] && origin[d] !== 'base')) { values[r.t] = r.f(v, look); origin[r.t] = 'derived'; continue; }
    origin[r.t] = 'base';
  }
  if (adj.keys) for (const t of THEME_TOKENS) if (origin[t] === 'file' || origin[t] === 'derived') origin[t] = KEY_TOKENS.has(t) ? 'key' : 'auto';
  const surfaces = SURFACE_EDITS.filter((t) => isHex(edits[t]));
  for (const t of surfaces) origin[t] = 'edit';
  const depth = depthVars(look, adj.flat, adj.keys?.step ?? 50, (t) => values[t] ?? BASE[look][t], (t) => origin[t] === 'edit');
  Object.assign(values, depth.tokens);
  for (const t of Object.keys(depth.tokens)) origin[t] = 'auto';
  for (const t of surfaces) (SOLID_TWIN.includes(t) ? depth.see : values)[t] = edits[t];
  return { id: def.id, type: def.type, look, values, origin, key, vars: depth.vars, see: depth.see };
}

/** A token's value in effect, the base's when the theme leaves it. */
export const tokenValue = (r: Resolved, t: string) => r.values[t] ?? BASE[r.look][t];

/** One of SURFACE_EDITS as it is drawn: see-through, or its solid twin in high contrast. */
export function surfaceValue(r: Resolved, t: string): string {
  const [col, a] = t === 'surface-code' ? CODE_SURFACE[r.look] : SEE_SURFACES[r.look].find(([x]) => x === t)!.slice(1) as [string, number];
  if (t === 'surface-code') return r.values[t] ?? withAlpha(col, a);
  if (isHc(r)) return tokenValue(r, `${t}-solid`);
  const c = r.see[t] && parseColor(r.see[t]);
  return c ? toHex(c) : withAlpha(col, a);
}

/** High contrast: opaque surfaces, no blur or sheen, and every line as strong as the strongest (tokens.css reduced transparency). */
const HC_VARS: [string, string][] = [
  ...['panel', 'card', 'raised', 'selected', 'thumb', 'overlay', 'composer'].map((s): [string, string] => [`surface-${s}`, `var(--surface-${s}-solid)`]),
  ['surface-sheen-color', 'transparent'], ['bg-wash-color', 'transparent'],
  ['blur-panel', 'none'], ['blur-overlay', 'none'], ['blur-scrim', 'none'],
  ['border-subtle', 'var(--border-strong)'], ['border-default', 'var(--border-strong)'],
];

const isHc = (r: Resolved) => r.type === 'hc-dark' || r.type === 'hc-light';
const props = (m: Record<string, string>) => Object.entries(m).map(([t, v]): [string, string] => [`--${t}`, v]);

/** The custom properties a theme sets over its base, the see-through ones left out (`see` adds them, as for a preview). */
function solidVars(r: Resolved): [string, string][] {
  const out = [...props(r.values), ...props(r.vars ?? {})];
  if (!isHc(r)) return out;
  // A border the file sets stays; the see-through surfaces always become their solid ones.
  const hc = HC_VARS.filter(([t]) => !t.startsWith('border-') || r.origin[t] === 'base' || r.origin[t] === 'derived' || r.origin[t] === 'auto');
  const names = new Set(hc.map(([t]) => `--${t}`));
  return [...out.filter(([n]) => !names.has(n)), ...hc.map(([t, v]): [string, string] => [`--${t}`, v])];
}

/** The see-through properties of a theme; none in high contrast, whose surfaces are solid. */
const seeVars = (r: Resolved) => (isHc(r) ? [] : props(r.see ?? {}));

/** The custom properties a theme sets over its base, for a page or for one element's style. */
export function paletteVars(r: Resolved): [string, string][] {
  return [...solidVars(r), ...seeVars(r)];
}

const block = (sel: string, vars: [string, string][]) => `${sel} {\n${vars.map(([n, v]) => `  ${n}: ${v};`).join('\n')}\n}\n`;

/**
 * The page's style sheet for a theme: its values over the base, on `<html data-palette>`; the see-through ones only
 * while transparency is not reduced (tokens.css makes those surfaces solid then). Empty when it has none.
 */
export function paletteCss(r: Resolved): string {
  const vars = solidVars(r), see = seeVars(r);
  return (vars.length ? block(':root[data-palette]', vars) : '')
    + (see.length ? `@media (prefers-reduced-transparency: no-preference) {\n${block(':root[data-palette]:not([data-transparency="reduced"])', see)}}\n` : '');
}

/* ---------- Contrast ---------- */

export interface ContrastIssue { token: string; on: string; ratio: number; min: number }

/** The text that must stay readable: [text, on, minimum]. Body text 4.5:1, the rest 3:1 (WCAG). */
export function contrastChecks(look: Look): [string, string, number][] {
  const skip = look === 'dark' ? ['black'] : ['white', 'bright-white'];
  return [
    ['text-primary', 'bg-canvas', 4.5], ['text-secondary', 'bg-canvas', 3], ['text-tertiary', 'bg-canvas', 3], ['accent-text', 'bg-canvas', 3],
    ...['syn-kw', 'syn-fn', 'syn-str', 'syn-num', 'syn-com'].map((t): [string, string, number] => [t, 'bg-canvas', 3]),
    ['text-on-accent', 'accent-solid', 4.5], ['term-fg', 'term-bg', 4.5],
    ...[...ANSI, ...ANSI.map((c) => `bright-${c}`)].filter((c) => !skip.includes(c)).map((c): [string, string, number] => [`ansi-${c}`, 'term-bg', 3]),
  ];
}

/** Text that a theme makes unreadable; a pair both of whose colours are the base's is the base's business, not the theme's. */
export function contrastIssues(r: Resolved): ContrastIssue[] {
  const out: ContrastIssue[] = [];
  for (const [t, on, min] of contrastChecks(r.look)) {
    if (r.origin[t] === 'base' && r.origin[on] === 'base') continue;
    const ratio = contrast(tokenValue(r, t), tokenValue(r, on));
    if (ratio < min) out.push({ token: t, on, ratio: Math.round(ratio * 100) / 100, min });
  }
  return out;
}

/** The value that makes an unreadable token readable: moved toward white on a dark background (black on a light one). */
export const fixContrast = (r: Resolved, i: ContrastIssue) => lift(tokenValue(r, i.token), tokenValue(r, i.on), i.min);

/* ---------- Built-in themes ---------- */

const term = (bg: string, fg: string, ansi: string[], bright?: string[]) => ({
  'terminal.background': bg, 'terminal.foreground': fg,
  ...Object.fromEntries(ANSI.map((c, i) => [`terminal.ansi${cap(c)}`, ansi[i]])),
  ...(bright ? Object.fromEntries(ANSI.map((c, i) => [`terminal.ansiBright${cap(c)}`, bright[i]])) : {}),
});

/**
 * The built-in themes. Dark and Light are the app's own (tokens.css, nothing over them); the Modern and High Contrast
 * ones follow VS Code's default themes of those names; Sand, Ocean and Dusk are the T-0242 candidates.
 */
export const BUILTIN_THEMES: readonly ThemeDef[] = [
  { id: 'dark', name: 'Dark', type: 'dark', colors: {} },
  { id: 'light', name: 'Light', type: 'light', colors: {} },
  {
    id: 'dark-modern', name: 'Dark Modern', type: 'dark',
    colors: {
      'editor.background': '#1f1f1f', 'sideBar.background': '#252526', foreground: '#cccccc', descriptionForeground: '#9d9d9d',
      'editorLineNumber.foreground': '#8b929b', disabledForeground: '#6e6e6e', 'menu.background': '#2b2b2b', 'input.background': '#2a2a2a',
      focusBorder: '#0078d4', 'button.background': '#0078d4', 'button.foreground': '#ffffff', 'textLink.foreground': '#4daafc',
      'gitDecoration.addedResourceForeground': '#81b88b', 'editorWarning.foreground': '#cca700', errorForeground: '#f85149',
      ...term('#181818', '#cccccc',
        ['#3c3c3c', '#f14c4c', '#23d18b', '#e5e510', '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5'],
        ['#8a8a8a', '#ff6b6b', '#3fe0a0', '#f5f543', '#6aa9f0', '#e090e0', '#4cc9e8', '#ffffff']),
    },
    syntax: { keyword: '#569cd6', function: '#dcdcaa', string: '#ce9178', number: '#b5cea8', comment: '#6a9955' },
  },
  {
    id: 'light-modern', name: 'Light Modern', type: 'light',
    colors: {
      'editor.background': '#f8f8f8', 'sideBar.background': '#ffffff', foreground: '#3b3b3b', descriptionForeground: '#5f5f5f',
      'editorLineNumber.foreground': '#6e7681', disabledForeground: '#8f8f8f', 'menu.background': '#ffffff', 'input.background': '#ffffff',
      focusBorder: '#005fb8', 'button.background': '#005fb8', 'button.foreground': '#ffffff', 'textLink.foreground': '#005fb8',
      'gitDecoration.addedResourceForeground': '#2c7a3a', 'editorWarning.foreground': '#a36b00', errorForeground: '#c72e0f',
      ...term('#ffffff', '#3b3b3b',
        ['#000000', '#cd3131', '#107c10', '#8a7700', '#0451a5', '#bc05bc', '#0e7490', '#8a8a8a'],
        ['#666666', '#b02020', '#0e6b0e', '#7a6800', '#0a64c8', '#a000a0', '#0b6a83', '#a5a5a5']),
    },
    syntax: { keyword: '#0000ff', function: '#795e26', string: '#a31515', number: '#098658', comment: '#008000' },
  },
  {
    id: 'hc-dark', name: 'Dark High Contrast', type: 'hc-dark',
    colors: {
      'editor.background': '#000000', 'sideBar.background': '#000000', 'editorWidget.background': '#0c141f', 'menu.background': '#000000', 'input.background': '#000000',
      foreground: '#ffffff', descriptionForeground: '#ffffff', 'editorLineNumber.foreground': '#ffffff', disabledForeground: '#a5a5a5',
      contrastBorder: '#6fc3df', focusBorder: '#f38518', 'oma.accent': '#3794ff', 'button.background': '#0e639c', 'button.foreground': '#ffffff', 'textLink.foreground': '#21a6ff',
      'gitDecoration.addedResourceForeground': '#a1e3ad', 'editorWarning.foreground': '#ffd370', errorForeground: '#f48771',
      ...term('#000000', '#ffffff',
        ['#7f7f7f', '#f48771', '#89d185', '#ffd370', '#75beff', '#d670d6', '#29b8db', '#ffffff'],
        ['#a5a5a5', '#ff9e8a', '#a1e3ad', '#ffe08a', '#9cd0ff', '#e598e5', '#5fd0e8', '#ffffff']),
    },
    syntax: { keyword: '#569cd6', function: '#dcdcaa', string: '#ce9178', number: '#b5cea8', comment: '#7ca668' },
  },
  {
    id: 'hc-light', name: 'Light High Contrast', type: 'hc-light',
    colors: {
      'editor.background': '#ffffff', 'sideBar.background': '#ffffff', 'editorWidget.background': '#ffffff', 'menu.background': '#ffffff', 'input.background': '#ffffff',
      foreground: '#292929', descriptionForeground: '#292929', 'editorLineNumber.foreground': '#292929', disabledForeground: '#5e5e5e',
      contrastBorder: '#0f4a85', focusBorder: '#006bbd', 'button.background': '#0f4a85', 'button.foreground': '#ffffff', 'textLink.foreground': '#0f4a85',
      'gitDecoration.addedResourceForeground': '#374e06', 'editorWarning.foreground': '#895503', errorForeground: '#b5200d',
      ...term('#ffffff', '#292929',
        ['#292929', '#b5200d', '#136c2b', '#7a5a00', '#0f4a85', '#7f1d9e', '#0b5e6e', '#5e5e5e'],
        ['#5e5e5e', '#9a1a0b', '#0f5a24', '#664b00', '#0b3a6a', '#6a1884', '#094e5c', '#7a7a7a']),
    },
    syntax: { keyword: '#0f4a85', function: '#5e2cbc', string: '#0f6f18', number: '#096d48', comment: '#515151' },
  },
  {
    id: 'sand', name: 'Sand', type: 'light',
    colors: {
      'editor.background': '#ede6da', foreground: '#2b241b', descriptionForeground: '#5a4f42', 'editorLineNumber.foreground': '#776b5d', 'menu.background': '#fbf7f0',
      focusBorder: '#c05a26', 'button.background': '#ad4c1b', 'button.foreground': '#ffffff', 'textLink.foreground': '#9a4419',
      'gitDecoration.addedResourceForeground': '#3d7f3f', 'editorWarning.foreground': '#b9770c', errorForeground: '#c0392b',
      ...term('#fbf7f0', '#2b241b', ['#2b241b', '#b8392b', '#4b7f2a', '#8a6200', '#2f6aa3', '#8a4fb0', '#22777a', '#8c8070']),
    },
    syntax: { keyword: '#8a4fb0', function: '#2f6aa3', string: '#3d7f3f', number: '#a8550f', comment: '#7a6e60' },
  },
  {
    id: 'ocean', name: 'Ocean', type: 'dark',
    colors: {
      'editor.background': '#0a1418', foreground: '#e6f3f5', descriptionForeground: '#a7c2c8', 'editorLineNumber.foreground': '#87a3aa', 'menu.background': '#14262b',
      focusBorder: '#2cc2d3', 'button.background': '#0b7f8e', 'button.foreground': '#ffffff', 'textLink.foreground': '#72e0ec',
      'gitDecoration.addedResourceForeground': '#3fd69a', 'editorWarning.foreground': '#ffb347', errorForeground: '#ff6b6b',
      ...term('#07151a', '#dff1f4', ['#1d3a42', '#ff6b6b', '#3fd69a', '#f2d264', '#4fa8ff', '#b69cff', '#2cc2d3', '#a7c2c8']),
    },
    syntax: { keyword: '#b6a8ff', function: '#72e0ec', string: '#8fe3b5', number: '#f2d264', comment: '#87a3aa' },
  },
  {
    id: 'dusk', name: 'Dusk', type: 'dark',
    colors: {
      'editor.background': '#1c1d20', foreground: '#dcdce0', descriptionForeground: '#a7a8ae', 'editorLineNumber.foreground': '#8e8f95', 'menu.background': '#2a2b2f',
      focusBorder: '#7f9cc8', 'button.background': '#566f96', 'button.foreground': '#ffffff', 'textLink.foreground': '#a9c0e0',
      'gitDecoration.addedResourceForeground': '#83b38f', 'editorWarning.foreground': '#d3a465', errorForeground: '#d27a72',
      ...term('#18191b', '#d4d4d8', ['#3a3b40', '#d27a72', '#83b38f', '#d8c38a', '#7f9cc8', '#ab93c9', '#7ab3b5', '#a7a8ae']),
    },
    syntax: { keyword: '#b9a5d2', function: '#a9c0e0', string: '#95bfbf', number: '#d8c38a', comment: '#8e8f95' },
  },
];

export const BUILTIN_IDS: readonly string[] = BUILTIN_THEMES.map((d) => d.id);

/** A theme by id among the built-ins and the given custom ones (with their hand edits); Dark when it is gone. */
export function findTheme(id: string, custom: readonly (ThemeDef & Adjust)[] = []): ThemeDef & Adjust {
  return BUILTIN_THEMES.find((d) => d.id === id) ?? custom.find((d) => d.id === id) ?? BUILTIN_THEMES[0];
}

/** The id in effect: the chosen theme, or under `system` the slot that matches the OS. */
export function pickThemeId(s: { theme: string; themeLight: string; themeDark: string }, systemDark: boolean): string {
  return s.theme === 'system' ? (systemDark ? s.themeDark : s.themeLight) : s.theme;
}

/**
 * The palette's theme switch: the theme of the other look than the one in effect, the one its slot (Light or Dark of
 * "match the OS") holds, else the built-in one; fixed from then on.
 */
export function otherLook(s: { theme: string; themeLight: string; themeDark: string }, systemDark: boolean, custom: readonly (ThemeDef & Adjust)[] = []): { theme: string; look: Look } {
  const look: Look = lookOf(findTheme(pickThemeId(s, systemDark), custom).type) === 'dark' ? 'light' : 'dark';
  const slot = findTheme(look === 'light' ? s.themeLight : s.themeDark, custom);
  return { theme: lookOf(slot.type) === look ? slot.id : look, look };
}

/** The theme in effect for these settings and the OS's look. */
export function activeTheme(s: { theme: string; themeLight: string; themeDark: string }, systemDark: boolean, custom: readonly (ThemeDef & Adjust)[] = []): Resolved {
  const d = findTheme(pickThemeId(s, systemDark), custom);
  return resolveTheme(d, d);
}

/** The swatch a theme shows in lists: canvas, text, accent and the terminal. */
export function themeSwatch(r: Resolved): string[] {
  return ['bg-canvas', 'text-primary', 'accent', 'term-bg'].map((t) => tokenValue(r, t));
}
