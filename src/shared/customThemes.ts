// Custom themes kept in settings (T-0244): an imported VS Code theme, or one started from a built-in, with the hand
// edits and the groups kept at the base. Everything read back from settings.json is checked here, as an imported file is.
import { isHex } from './contrast';
import { cleanFlat, cleanKeys, keyColors, keyType, type Flat, type ThemeKeys } from './themeKeys';
import { BASE, BUILTIN_IDS, GROUPS, SURFACE_EDITS, SYNTAX_KEYS, THEME_TOKENS, THEME_TYPES, VS_KEYS, contrastIssues, fixContrast, lookOf, resolveTheme, type Adjust, type Group, type Origin, type Resolved, type SyntaxKey, type ThemeDef, type ThemeType } from './themes';

export interface CustomTheme extends ThemeDef {
  /** Token → hex: values set by hand over what the file gives. */
  edits: Record<string, string>;
  /** Groups drawn from the base theme instead of the file. */
  off: Group[];
  /** The file it came from (its name only), or '' when started from a built-in. */
  file: string;
  /** Set for a key-colour theme: its colours are made from these. */
  keys?: ThemeKeys;
  /** Depth taken away; none when unset. */
  flat?: Flat;
  /** Made by the UI value editor (shared/uiValues.ts) as a copy of this theme: the id it goes back to on a reset. */
  from?: string;
}

/** A key-colour theme's type and colours, made from its keys. */
export const fromKeys = (k: ThemeKeys): Pick<Required<ThemeDef>, 'type' | 'colors' | 'syntax'> => ({ type: keyType(k), colors: keyColors(k, BASE), syntax: {} });

export const MAX_CUSTOM_THEMES = 20;
export const MAX_THEME_NAME = 60;
const ID = /^c-[a-z0-9]{1,24}$/;
const TOKENS = new Set(THEME_TOKENS);
const EDITS = new Set([...THEME_TOKENS, ...SURFACE_EDITS]);
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Only the entries whose key passes and whose value is a hex colour, lower-cased. */
function hexMap(v: unknown, keep: (k: string) => boolean, max = 4000): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(v).slice(0, max)) {
    const c = v[k];
    if (!BAD_KEYS.has(k) && keep(k) && isHex(c)) out[k] = c.trim().toLowerCase();
  }
  return out;
}

/** A theme colour key the app reads: a VS Code workbench id or `oma.<token>`. */
export const isColorKey = (k: string) => VS_KEYS.has(k) || (k.startsWith('oma.') && TOKENS.has(k.slice(4)));

/** A theme name as stored: trimmed, one line, short; `fallback` when empty. */
export function cleanThemeName(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_THEME_NAME) : '';
  return s || fallback;
}

/** One stored custom theme, or null when it is not one. */
export function cleanCustomTheme(v: unknown): CustomTheme | null {
  if (!isObj(v) || typeof v.id !== 'string' || !ID.test(v.id)) return null;
  const type = THEME_TYPES.includes(v.type as ThemeType) ? (v.type as ThemeType) : 'dark';
  const syntax = hexMap(v.syntax, (k) => SYNTAX_KEYS.includes(k as SyntaxKey)) as Partial<Record<SyntaxKey, string>>;
  const off = Array.isArray(v.off) ? GROUPS.filter((g) => (v.off as unknown[]).includes(g)) : [];
  const file = typeof v.file === 'string' ? v.file.replace(/^.*[\\/]/, '').slice(0, 120) : '';
  const keys = cleanKeys(v.keys), flat = cleanFlat(v.flat);
  const c: CustomTheme = { id: v.id, name: cleanThemeName(v.name, v.id), type, colors: hexMap(v.colors, isColorKey), syntax, edits: hexMap(v.edits, (k) => EDITS.has(k)), off, file };
  // A key-colour theme's colours are always its keys' (a stored copy is only for an older reader).
  if (keys) Object.assign(c, fromKeys(keys), { keys });
  if (flat) c.flat = flat;
  if (typeof v.from === 'string' && v.from !== v.id && (ID.test(v.from) || BUILTIN_IDS.includes(v.from))) c.from = v.from;
  return c;
}

/** The stored list: valid entries only, ids unique, at most MAX_CUSTOM_THEMES. */
export function cleanCustomThemes(v: unknown): CustomTheme[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: CustomTheme[] = [];
  for (const x of v) {
    const c = cleanCustomTheme(x);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
    if (out.length >= MAX_CUSTOM_THEMES) break;
  }
  return out;
}

/** A new id that is not in `taken`. */
export function newCustomId(taken: readonly string[], rand: () => number = Math.random): string {
  for (;;) {
    const id = `c-${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
    if (!taken.includes(id)) return id;
  }
}

/** `name`, or `name 2`, `name 3` … so it differs from the names in `taken`. */
export function freeName(name: string, taken: readonly string[]): string {
  const base = cleanThemeName(name, 'Custom');
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) {
    const s = `${base.slice(0, MAX_THEME_NAME - String(n).length - 1)} ${n}`;
    if (!taken.includes(s)) return s;
  }
}

/** What settings become when a custom theme is deleted: whatever used it falls back to the base theme of its look. */
export function withoutTheme(s: { theme: string; themeLight: string; themeDark: string; customThemes: CustomTheme[] }, id: string) {
  const gone = s.customThemes.find((c) => c.id === id);
  const back = gone ? lookOf(gone.type) : 'dark';
  return {
    customThemes: s.customThemes.filter((c) => c.id !== id),
    theme: s.theme === id ? back : s.theme,
    themeLight: s.themeLight === id ? 'light' : s.themeLight,
    themeDark: s.themeDark === id ? 'dark' : s.themeDark,
  };
}

/** How many of the app's tokens each source gives. */
export function originCounts(r: Resolved): Record<Origin, number> {
  const n: Record<Origin, number> = { file: 0, derived: 0, base: 0, edit: 0, key: 0, auto: 0 };
  for (const t of THEME_TOKENS) n[r.origin[t] ?? 'base']++;
  return n;
}

/** The hand edits that make unreadable text readable (all of it, or the tokens `only` keeps), the others kept. */
export function fixEdits(def: ThemeDef, adj: Adjust, only: (token: string) => boolean = () => true): Record<string, string> {
  const edits = { ...adj.edits };
  // A fixed background can leave another text short, so it runs again until nothing changes.
  for (let i = 0; i < 4; i++) {
    const r = resolveTheme(def, { ...adj, edits });
    const todo = contrastIssues(r).filter((x) => only(x.token));
    if (!todo.length) break;
    for (const x of todo) edits[x.token] = fixContrast(r, x);
  }
  return edits;
}

/** The list with `c` in place of the theme of its id, or added at the end; null when the list is full. */
export function putCustom(list: readonly CustomTheme[], c: CustomTheme): CustomTheme[] | null {
  if (list.some((x) => x.id === c.id)) return list.map((x) => (x.id === c.id ? c : x));
  return list.length >= MAX_CUSTOM_THEMES ? null : [...list, c];
}

/** The settings that put a theme in effect: the one theme, or under `system` the slot of its look. */
export function usePatch(s: { theme: string }, c: Pick<ThemeDef, 'id' | 'type'>): { theme: string } | { themeLight: string } | { themeDark: string } {
  if (s.theme !== 'system') return { theme: c.id };
  return lookOf(c.type) === 'light' ? { themeLight: c.id } : { themeDark: c.id };
}
