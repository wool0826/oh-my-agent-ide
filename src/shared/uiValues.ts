// The UI values a user may change in Settings (T-0760): one list with each value's group, range, default, token and the
// part of the example screen it shows on, and the rules for storing, checking, applying and resetting them.
// - Numbers are kept in the `uiValues` setting, only where they differ from the default, so a value the user never
//   touched follows the app's own default after an update.
// - The text size is the `fontSize` setting and the panel widths are the ones dragging stores (panelWidth.ts).
// - Colours are hand edits of a custom theme marked `from`: a copy of the theme in use, never the user's own theme.
import { contrast, isHex, lift, mix, over } from './contrast';
import { MAX_CUSTOM_THEMES, freeName, newCustomId, putCustom, type CustomTheme } from './customThemes';
import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN } from './font';
import type { Key } from './i18n';
import { PANELS, type Widths } from './panelWidth';
import { SURFACE_EDITS, contrastIssues, findTheme, lookOf, pickThemeId, resolveTheme, surfaceValue, tokenValue, type Adjust, type Look, type Resolved, type ThemeDef } from './themes';

export type UiGroup = 'width' | 'size' | 'text' | 'color';
export const UI_GROUPS: readonly UiGroup[] = ['width', 'size', 'text', 'color'];
/** The example's screens. */
export type UiScreen = 'chat' | 'worker' | 'settings';
export const UI_SCREENS: readonly UiScreen[] = ['chat', 'worker', 'settings'];

interface Base {
  id: string;
  group: UiGroup;
  label: Key;
  /** The token it sets, or the family of tokens (`--space-*`). */
  token: string;
  /** The example screen it shows on and the elements marked there; no marks for one that changes everything. */
  screen: UiScreen;
  mark: string;
}
export interface UiNumber extends Base {
  kind: 'number';
  unit: '' | 'px' | '%';
  min: number;
  max: number;
  step: number;
  def: number;
  /** Where it is stored: the `uiValues` setting, the `fontSize` setting, or a panel's dragged width. */
  store: 'uiValues' | 'fontSize' | 'side' | 'ins';
  /** The custom properties it sets; left out for one another module draws (text size, panel widths). */
  css?: (n: number) => [string, string][];
}
export interface UiColor extends Base { kind: 'color' }
export type UiValue = UiNumber | UiColor;

/** tokens.css' spacing and radius steps, in px (test/uiValues.test.ts keeps them equal). */
export const SPACE_STEPS: readonly number[] = [2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 48];
export const RADIUS_STEPS: Readonly<Record<string, number>> = { xs: 4, sm: 8, md: 10, lg: 14, xl: 20, '2xl': 24 };

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const one = (token: string, unit: string) => (n: number): [string, string][] => [[token, `${n}${unit}`]];
type Num = Omit<UiNumber, 'kind' | 'label' | 'group' | 'store'> & { store?: UiNumber['store'] };
const num = (group: UiGroup) => (v: Num): UiNumber => ({ store: 'uiValues', ...v, kind: 'number', group, label: `uv.v.${v.id}` as Key });
const width = num('width'), size = num('size'), text = num('text');
const color = (id: string, token: string, mark: string, screen: UiScreen = 'chat'): UiColor => ({ kind: 'color', group: 'color', id, label: `uv.v.${id}` as Key, token, mark, screen });

/** The bubbles of the sample that are long enough to reach the maximum width (renderer/example/sample.ts). */
const LONG_BUBBLES = '.bub.ai:has(ul), .bub.me[data-src="ex-long"]';
const PANEL_MARK = '.side-panel, #chat-ins';

/** Every value, in the order of the editor's list. */
export const UI_VALUES: readonly UiValue[] = [
  width({ id: 'chatMax', unit: 'px', min: 480, max: 1600, step: 20, def: 720, token: '--read-max', css: one('--read-max', 'px'), screen: 'chat', mark: LONG_BUBBLES }),
  width({ id: 'chatShare', unit: '%', min: 60, max: 100, step: 1, def: 78, token: '--read-share', css: one('--read-share', '%'), screen: 'chat', mark: LONG_BUBBLES }),
  width({ id: 'cardMax', unit: 'px', min: 400, max: 960, step: 20, def: 560, token: '--card-max', css: one('--card-max', 'px'), screen: 'chat', mark: '.attach, .hand' }),
  width({ id: 'sideW', unit: 'px', min: PANELS.side.min, max: PANELS.side.max, step: 4, def: PANELS.side.def, token: '--sidebar-w', store: 'side', screen: 'chat', mark: '.side-panel' }),
  width({ id: 'insW', unit: 'px', min: PANELS.ins.min, max: 620, step: 4, def: PANELS.ins.def, token: '--inspector-w', store: 'ins', screen: 'chat', mark: '#chat-ins' }),
  width({ id: 'setMax', unit: 'px', min: 560, max: 1040, step: 20, def: 680, token: '--settings-max', css: one('--settings-max', 'px'), screen: 'settings', mark: '.pane' }),
  size({ id: 'ctl', unit: 'px', min: 24, max: 40, step: 1, def: 28, token: '--control-md', css: (n) => [['--control-sm', px(n - 4)], ['--control-md', px(n)], ['--control-lg', px(n + 4)]], screen: 'chat', mark: '.dec .btns .btn' }),
  size({ id: 'row', unit: 'px', min: 4, max: 20, step: 1, def: 10, token: '--row-pad', css: one('--row-pad', 'px'), screen: 'worker', mark: '.li.wrow' }),
  size({ id: 'space', unit: '%', min: 70, max: 150, step: 5, def: 100, token: '--space-*', css: (n) => SPACE_STEPS.map((s) => [`--space-${s}`, px(s * n / 100)]), screen: 'chat', mark: '' }),
  size({ id: 'radius', unit: '%', min: 0, max: 150, step: 10, def: 100, token: '--radius-*', css: (n) => Object.entries(RADIUS_STEPS).map(([k, r]) => [`--radius-${k}`, px(r * n / 100)]), screen: 'chat', mark: '' }),
  text({ id: 'font', unit: 'px', min: FONT_SIZE_MIN, max: FONT_SIZE_MAX, step: 1, def: FONT_SIZE_DEFAULT, token: '--ui-font-size', store: 'fontSize', screen: 'chat', mark: LONG_BUBBLES }),
  text({ id: 'lh', unit: '', min: 1.2, max: 2, step: 0.05, def: 1.5, token: '--lh-body', css: one('--lh-body', ''), screen: 'chat', mark: LONG_BUBBLES }),
  text({ id: 'lhCode', unit: '', min: 1.2, max: 2, step: 0.05, def: 1.5, token: '--lh-code', css: one('--lh-code', ''), screen: 'chat', mark: '.code' }),
  color('canvas', '--bg-canvas', ''),
  color('panel', '--surface-panel', PANEL_MARK),
  color('card', '--surface-card', '.attach, .hand'),
  color('me', '--accent-fill-top', '.bub.me, .btn-primary'),
  color('ai', '--surface-raised', '.bub.ai'),
  color('text', '--text-primary', '.bub.ai'),
  color('text2', '--text-secondary', '.li .m .tx', 'worker'),
  color('accent', '--accent', '.pill[data-tone="ask"], .dtray .count'),
  color('ok', '--success', '.pill[data-tone="success"]', 'worker'),
  color('warn', '--warning', '.pill[data-tone="warning"]'),
  color('code', '--surface-code', '.code'),
];
const BY = new Map(UI_VALUES.map((v) => [v.id, v]));
export const uiValue = (id: string | undefined): UiValue | undefined => BY.get(id ?? '');
const NUMBERS = UI_VALUES.filter((v): v is UiNumber => v.kind === 'number');
const COLORS = UI_VALUES.filter((v): v is UiColor => v.kind === 'color');

/* ---------- Numbers ---------- */

/** Value id → number, only the ones that differ from the default. */
export type UiNumbers = Record<string, number>;

export const inRange = (v: UiNumber, n: number) => Number.isFinite(n) && n >= v.min && n <= v.max;
export const showNumber = (v: UiNumber, n: number) => (v.step < 1 ? n.toFixed(2) : String(n));
/** One step up or down from `n`, within the range. */
export const stepNumber = (v: UiNumber, n: number, by: number) => Math.max(v.min, Math.min(v.max, Number((n + by * v.step).toFixed(2))));
/** A number as typed, or null when it is none or out of range. */
export function readNumber(v: UiNumber, typed: string): number | null {
  const s = typed.trim(), n = Number(s);
  return s !== '' && inRange(v, n) ? Number(n.toFixed(2)) : null;
}

/** The stored numbers: known ones in their range that differ from the default of this version of the app. */
export function cleanUiValues(v: unknown): UiNumbers {
  const out: UiNumbers = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const d of NUMBERS) {
    const n = Object.hasOwn(v, d.id) ? (v as Record<string, unknown>)[d.id] : undefined;
    if (d.store === 'uiValues' && typeof n === 'number' && inRange(d, n) && n !== d.def) out[d.id] = n;
  }
  return out;
}

/** The style sheet of the numbers over tokens.css; empty when none differs. */
export function uiValuesCss(n: UiNumbers | undefined): string {
  const vars = NUMBERS.flatMap((v) => (v.css && n?.[v.id] !== undefined ? v.css(n[v.id]) : []));
  return vars.length ? `:root {\n${vars.map(([k, x]) => `  ${k}: ${x};`).join('\n')}\n}\n` : '';
}

/** The width a chat bubble really gets in `room` px, when that is less than its maximum; else 0. */
export function reachedWidth(d: UiDraft, room: number): number {
  const w = Math.round(room * numberOf(d, 'chatShare') / 100);
  return room > 0 && w < numberOf(d, 'chatMax') ? w : 0;
}

/* ---------- What is being edited ---------- */

export type LookColors = Record<string, string>;
/** The values that differ from the default: numbers by id (all four stores), colours by look and id. */
export interface UiDraft { numbers: UiNumbers; colors: Record<Look, LookColors> }
export const LOOKS: readonly Look[] = ['dark', 'light'];
export const emptyDraft = (): UiDraft => ({ numbers: {}, colors: { dark: {}, light: {} } });
export const copyDraft = (d: UiDraft): UiDraft => ({ numbers: { ...d.numbers }, colors: { dark: { ...d.colors.dark }, light: { ...d.colors.light } } });
const flat = (d: UiDraft) => [...Object.entries(d.numbers), ...LOOKS.flatMap((l) => Object.entries(d.colors[l]).map(([k, v]) => [`${l}:${k}`, v]))].map(([k, v]) => `${k}=${v}`).sort();
export const sameDraft = (a: UiDraft, b: UiDraft) => flat(a).join() === flat(b).join();
/** How many values differ from the default; a colour changed in both looks counts twice. */
export const changeCount = (d: UiDraft) => flat(d).length;
export const isChanged = (d: UiDraft, v: UiValue, look?: Look) =>
  v.kind === 'number' ? d.numbers[v.id] !== undefined : (look ? [look] : LOOKS).some((l) => d.colors[l][v.id] !== undefined);

export function numberOf(d: UiDraft, id: string): number {
  return d.numbers[id] ?? (BY.get(id) as UiNumber).def;
}
export function setNumber(d: UiDraft, v: UiNumber, n: number): UiDraft {
  const out = copyDraft(d);
  if (n === v.def) delete out.numbers[v.id]; else out.numbers[v.id] = n;
  return out;
}

/* ---------- Colours ---------- */

type Theme = ThemeDef & Adjust & { from?: string };
/** The settings the values are read from and written to. */
export interface UiSettings { theme: string; themeLight: string; themeDark: string; customThemes: CustomTheme[]; fontSize: number; uiValues: UiNumbers }
/** The theme the colours of each look are edited over. */
export type UiThemes = Record<Look, Theme>;

/** The theme used for `look`: the one in effect, else its slot's, else the built-in one of that look. */
function themeFor(s: UiSettings, systemDark: boolean, look: Look): Theme {
  const of = (id: string): Theme => findTheme(id, s.customThemes);
  const now = of(pickThemeId(s, systemDark));
  if (lookOf(now.type) === look) return now;
  const slot = of(look === 'dark' ? s.themeDark : s.themeLight);
  return lookOf(slot.type) === look ? slot : of(look);
}
/** The theme a marked copy was made from. One whose source is gone is a theme of its own: nothing else has its colours. */
function sourceOf(c: Theme, custom: readonly CustomTheme[]): Theme {
  if (!c.from) return c;
  const look = lookOf(c.type), src: Theme = findTheme(c.from, custom);
  return src.id === c.from && lookOf(src.type) === look ? src : c;
}
export function uiThemes(s: UiSettings, systemDark: boolean): UiThemes {
  const of = (l: Look) => sourceOf(themeFor(s, systemDark, l), s.customThemes);
  return { dark: of('dark'), light: of('light') };
}

const tokenOf = (v: UiColor) => v.token.slice(2);
/** The hand edits one colour makes: the user's bubble is a gradient, its lower end a little darker. */
const editsOf = (v: UiColor, hex: string): [string, string][] =>
  v.id === 'me' ? [['accent-fill-top', hex], ['accent-fill-bottom', mix(hex, '#000000', 0.16)]] : [[tokenOf(v), hex]];

/** A theme with colours of the editor over it, as the app draws it. */
export function drawn(def: Theme, colors: LookColors): Resolved {
  const edits = COLORS.flatMap((v) => (isHex(colors[v.id]) ? editsOf(v, colors[v.id]) : []));
  return resolveTheme(def, { ...def, edits: { ...def.edits, ...Object.fromEntries(edits) } });
}
const shown = (r: Resolved, v: UiColor) => (SURFACE_EDITS.includes(tokenOf(v)) ? surfaceValue(r, tokenOf(v)) : tokenValue(r, tokenOf(v)));

/** A colour in effect, as #rrggbb or #rrggbbaa. */
export const colorOf = (def: Theme, colors: LookColors, v: UiColor) => colors[v.id] ?? shown(drawn(def, colors), v);
/** The colour without its own change; the other changes may move it (the accent and what is made from it). */
export function defaultColor(def: Theme, colors: LookColors, v: UiColor): string {
  const rest = { ...colors };
  delete rest[v.id];
  return shown(drawn(def, rest), v);
}
export function setColor(d: UiDraft, look: Look, def: Theme, v: UiColor, hex: string): UiDraft {
  const out = copyDraft(d), c = hex.trim().toLowerCase();
  if (c === defaultColor(def, d.colors[look], v)) delete out.colors[look][v.id]; else out.colors[look][v.id] = c;
  return out;
}
export function dropValue(d: UiDraft, v: UiValue, look: Look): UiDraft {
  const out = copyDraft(d);
  delete (v.kind === 'number' ? out.numbers : out.colors[look])[v.id];
  return out;
}

/* ---------- Contrast ---------- */

const READABLE = 4.5;
/** The texts checked and what each stands on. */
function textPairs(r: Resolved): Record<string, [text: string, on: string][]> {
  const canvas = tokenValue(r, 'bg-canvas');
  const on = [canvas, ...['surface-panel', 'surface-card', 'surface-raised'].map((t) => over(surfaceValue(r, t), canvas))];
  const of = (t: string) => on.map((bg): [string, string] => [tokenValue(r, t), bg]);
  return { text: of('text-primary'), text2: of('text-secondary'), me: [[r.values['text-on-accent'] ?? '#ffffff', tokenValue(r, 'accent-fill-top')]] };
}
const worst = (l: [string, string][]) => Math.min(...l.map(([a, b]) => contrast(a, b)));
const ratios = (r: Resolved) => Object.fromEntries(Object.entries(textPairs(r)).map(([id, l]) => [id, worst(l)]));

/** Value id → contrast ratio, for text the changes made unreadable; one the theme itself has that low is not theirs. */
export function lowContrast(def: Theme, colors: LookColors): Record<string, number> {
  if (!Object.keys(colors).length) return {};
  const was = ratios(drawn(def, {})), now = ratios(drawn(def, colors));
  return Object.fromEntries(Object.entries(now).filter(([id, n]) => n < READABLE && n < was[id] - 0.01));
}
export const lowCount = (themes: UiThemes, d: UiDraft) => LOOKS.reduce((n, l) => n + Object.keys(lowContrast(themes[l], d.colors[l])).length, 0);

/** The draft with a low-contrast colour moved until it reads; its default when no shade of it does. */
export function fixLow(d: UiDraft, look: Look, def: Theme, id: string): UiDraft {
  const v = BY.get(id) as UiColor, colors = d.colors[look], pairs = textPairs(drawn(def, colors))[id];
  if (id === 'me') {
    for (let t = 0.02; t <= 1; t += 0.02) { const c = mix(pairs[0][1], '#000000', t); if (contrast(pairs[0][0], c) >= READABLE) return setColor(d, look, def, v, c); }
    return dropValue(d, v, look);
  }
  const hard = [...pairs].sort((a, b) => contrast(a[0], a[1]) - contrast(b[0], b[1]));
  const c = hard.reduce((x, [, bg]) => lift(x, bg, READABLE), pairs[0][0]);
  return worst(hard.map(([, bg]) => [c, bg])) >= READABLE ? setColor(d, look, def, v, c) : dropValue(d, v, look);
}

/* ---------- Stored ↔ edited ---------- */

/** The colours changed in the theme used for a look: the edits of a marked copy that its source does not have. */
function storedColors(used: Theme, src: Theme): LookColors {
  if (used === src || !used.from) return {};
  return Object.fromEntries(COLORS.map((v) => [v.id, used.edits?.[tokenOf(v)] ?? '', src.edits?.[tokenOf(v)]] as const)
    .filter(([, hex, was]) => isHex(hex) && hex !== was).map(([id, hex]) => [id, hex]));
}

/** What the app uses now, from the settings and the stored panel widths. */
export function readDraft(s: UiSettings, systemDark: boolean, w: Widths): UiDraft {
  const themes = uiThemes(s, systemDark), numbers: UiNumbers = {};
  for (const v of NUMBERS) {
    const n = v.store === 'uiValues' ? s.uiValues?.[v.id] : v.store === 'fontSize' ? s.fontSize : w[v.store];
    if (n !== undefined && n !== v.def) numbers[v.id] = n;
  }
  const colors = (l: Look) => storedColors(themeFor(s, systemDark, l), themes[l]);
  return { numbers, colors: { dark: colors('dark'), light: colors('light') } };
}
export const draftWidths = (d: UiDraft): Widths => ({ side: numberOf(d, 'sideW'), ins: numberOf(d, 'insW') });

/** A draft as another process sent it: known values only, numbers in range or as they are in `now`. */
export function cleanDraft(v: unknown, now: UiDraft): UiDraft {
  const out = emptyDraft(), x = (v ?? {}) as Partial<UiDraft>;
  for (const d of NUMBERS) { const n = x.numbers?.[d.id]; if (typeof n === 'number' && n !== d.def && (inRange(d, n) || n === now.numbers[d.id])) out.numbers[d.id] = n; }
  for (const l of LOOKS) for (const c of COLORS) { const h = x.colors?.[l]?.[c.id]; if (isHex(h)) out.colors[l][c.id] = h.trim().toLowerCase(); }
  return out;
}

export type UiPatch = Pick<UiSettings, 'theme' | 'themeLight' | 'themeDark' | 'customThemes' | 'fontSize' | 'uiValues'>;
const lookPatch = (s: UiSettings): UiPatch => ({ theme: s.theme, themeLight: s.themeLight, themeDark: s.themeDark, customThemes: s.customThemes, fontSize: s.fontSize, uiValues: s.uiValues });
/** Wherever theme `a` is used, `b` is. */
const swap = (p: UiPatch, a: string, b: string): UiPatch => ({ ...p, theme: p.theme === a ? b : p.theme, themeLight: p.themeLight === a ? b : p.themeLight, themeDark: p.themeDark === a ? b : p.themeDark });

/**
 * The settings that put a draft in use, or `full` when it needs one more custom theme than there may be. Changed
 * colours go into the marked copy of the theme they were made over, which takes its place wherever that is used.
 */
export function applyPatch(s: UiSettings, systemDark: boolean, d: UiDraft, rand?: () => number): UiPatch | 'full' {
  const uiValues = cleanUiValues(d.numbers);
  let p: UiPatch = { ...lookPatch(s), fontSize: numberOf(d, 'font'), uiValues };
  for (const look of LOOKS) {
    const used = themeFor(s, systemDark, look), src = sourceOf(used, s.customThemes), colors = d.colors[look];
    if (!Object.keys(colors).length) { p = swap(p, used.id, src.id); continue; }
    const had = used !== src ? (used as CustomTheme) : p.customThemes.find((c) => c.from === src.id);
    const taken = p.customThemes.filter((c) => c.id !== had?.id);
    const edits = { ...src.edits, ...Object.fromEntries(COLORS.flatMap((v) => (colors[v.id] ? editsOf(v, colors[v.id]) : []))) };
    const { keys, flat: depth } = src;
    const c: CustomTheme = {
      id: had?.id ?? newCustomId(taken.map((x) => x.id), rand), name: had?.name ?? freeName(`${src.name} · UI`, taken.map((x) => x.name)),
      type: src.type, colors: src.colors, syntax: src.syntax ?? {}, edits, off: [...(src.off ?? [])], file: '',
      ...(keys ? { keys } : {}), ...(depth ? { flat: depth } : {}), from: src.id,
    };
    const list = putCustom(p.customThemes, c);
    if (!list) return 'full';
    p = swap({ ...p, customThemes: list }, used.id, c.id);
    // The built-in theme stands in for a slot of the other look; that slot then holds the copy.
    if (![p.theme, p.themeLight, p.themeDark].includes(c.id)) p = look === 'dark' ? { ...p, themeDark: c.id } : { ...p, themeLight: c.id };
  }
  return p;
}

/**
 * The settings with every value at its default: no custom theme is deleted, the marked copies only go out of use. One
 * whose source is gone, and a theme of the user's own whose text cannot be read, give way to the built-in one of their look.
 */
export function resetPatch(s: UiSettings): UiPatch {
  let p: UiPatch = { ...lookPatch(s), fontSize: FONT_SIZE_DEFAULT, uiValues: {} };
  const copies = s.customThemes.filter((c) => c.from);
  for (const c of copies) p = swap(p, c.id, sourceOf(c, s.customThemes).id);
  for (const c of copies) if (sourceOf(c, s.customThemes) === c) p = swap(p, c.id, lookOf(c.type));
  for (const c of s.customThemes) if (contrastIssues(resolveTheme(c, c)).some((i) => i.token === 'text-primary')) p = swap(p, c.id, lookOf(c.type));
  return p;
}
export { MAX_CUSTOM_THEMES };

/** How long a change that made text unreadable stays when nobody keeps it. */
export const TRIAL_MS = 15_000;

/* ---------- Undo ---------- */

/** A change in use: what was there before it and what it made. `trial`: it goes back unless kept. */
export interface Change<T> { by: 'apply' | 'reset'; was: T; made: T; trial: boolean }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What undoing a change leaves; a part changed again since then stays as it `is`. */
export const undone = <T extends object>(c: Change<T>, is: T): T =>
  Object.fromEntries(Object.entries(is).map(([k, v]) => [k, same(v, c.made[k as keyof T]) ? c.was[k as keyof T] : v])) as T;

/**
 * The change to undo after one more. Over a change on trial, undoing goes back to before both: nobody kept that one.
 * A reset pressed again with nothing left to reset is still undone as the first.
 */
export function nextChange<T extends object>(last: Change<T> | null, by: Change<T>['by'], was: T, made: T, trial: boolean): Change<T> {
  if (last?.by === 'reset' && by === 'reset' && same(was, made)) return last;
  return { by, was: last?.trial ? undone(last, was) : was, made, trial };
}

/** Whether a draft goes on trial: it has unreadable text and its colours are not the ones already kept. */
export const needsTrial = (themes: UiThemes, d: UiDraft, now: UiDraft, onTrial: boolean) =>
  lowCount(themes, d) > 0 && (onTrial || !sameDraft({ ...d, numbers: {} }, { ...now, numbers: {} }));

/** A draft begun over `from` when `to` is in use instead: what was edited stays, the rest follows. */
export function rebase(d: UiDraft, from: UiDraft, to: UiDraft): UiDraft {
  const of = <V>(x: Record<string, V>, a: Record<string, V>, b: Record<string, V>): Record<string, V> =>
    Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(b)])].map((k) => [k, x[k] === a[k] ? b[k] : x[k]] as const).filter(([, v]) => v !== undefined));
  return { numbers: of(d.numbers, from.numbers, to.numbers), colors: { dark: of(d.colors.dark, from.colors.dark, to.colors.dark), light: of(d.colors.light, from.colors.light, to.colors.light) } };
}

/** What the main process tells the windows after it changed the values; `trial`: it goes back unless kept. */
export interface UiNews { kind: 'apply' | 'reset' | 'revert'; patch: UiPatch; trial: boolean }

/* ---------- Search and the recovery key ---------- */

/** Whether a value matches what is typed: any part of its texts (label, group, token, value). */
export const uiMatches = (query: string, texts: readonly string[]) => {
  const q = query.trim().toLowerCase();
  return !q || texts.some((x) => x.toLowerCase().includes(q));
};

/** A key press in Electron's names, as the close key's (closeKey.ts). */
interface KeyPress { type?: string; key: string; code: string; shift: boolean; control: boolean; meta: boolean; alt: boolean; repeat?: boolean }
/**
 * Ctrl+Alt+0 (⌥⌘0 on macOS) sets every value back, whatever the page looks like. On Windows AltGr counts as Ctrl+Alt,
 * and on some layouts AltGr+0 types a character (`}` in German): the key of the digit row counts only when it types 0.
 * `eat`: the auto-repeat of the held key.
 */
export function uiResetKey(i: KeyPress, platform: string): 'reset' | 'eat' | 'pass' {
  if ((i.type ?? 'keyDown') !== 'keyDown' || i.shift || !i.alt) return 'pass';
  const mac = platform === 'darwin';
  if (mac ? !i.meta || i.control : !i.control || i.meta) return 'pass';
  const zero = i.code === 'Numpad0' || (i.code === 'Digit0' && (mac || i.key === '0' || i.key === 'Process'));
  return !zero ? 'pass' : i.repeat ? 'eat' : 'reset';
}
