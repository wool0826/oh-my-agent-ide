// VS Code colour theme files (T-0244): read one (JSON with comments, as VS Code writes them) into a theme of this app,
// and write a theme back out in the same form. Only data is read: the text goes through JSON.parse after comments and
// trailing commas are taken out, colours must be hex, and keys the app does not use are counted and dropped.
import { isDark, isHex } from './contrast';
import { isColorKey } from './customThemes';
import { SYNTAX_KEYS, THEME_TOKENS, type SyntaxKey, type ThemeDef, type ThemeType } from './themes';

/** The largest theme file read: bytes for a file (the renderer checks its size), characters for its text. VS Code's own themes are under 100 KB. */
export const THEME_FILE_MAX = 1024 * 1024;
const MAX_COLORS = 4000;
const MAX_RULES = 4000;
const MAX_NAME = 60;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TOKENS = new Set(THEME_TOKENS);

export type ParseError = 'size' | 'json' | 'format';
export type ParsedTheme =
  | { ok: true; def: Omit<ThemeDef, 'id'>; read: number; ignored: number }
  | { ok: false; error: ParseError };

/** The text with `//` and `/* *\/` comments and trailing commas taken out, strings left as they are. */
export function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (c === ',') {
      let j = i + 1;
      // A comma with only blanks or comments before the closing bracket is dropped.
      for (;;) {
        while (j < n && /\s/.test(text[j])) j++;
        if (text[j] === '/' && text[j + 1] === '/') { while (j < n && text[j] !== '\n') j++; continue; }
        if (text[j] === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
        break;
      }
      if (text[j] !== '}' && text[j] !== ']') out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** VS Code's `type` values (theme files and `uiTheme`) as a theme type; undefined for anything else. */
export function vsType(v: unknown): ThemeType | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (s === 'dark' || s === 'vs-dark') return 'dark';
  if (s === 'light' || s === 'vs') return 'light';
  if (s === 'hc' || s === 'hc-black' || s === 'hcdark' || s === 'hc-dark') return 'hc-dark';
  if (s === 'hclight' || s === 'hc-light') return 'hc-light';
  return undefined;
}

/** TextMate scopes read for each syntax colour, the most exact first. */
const SCOPES: Record<SyntaxKey, string[]> = {
  keyword: ['keyword', 'keyword.control', 'storage.type', 'storage'],
  function: ['entity.name.function', 'support.function', 'meta.function-call'],
  string: ['string', 'string.quoted'],
  number: ['constant.numeric', 'constant'],
  comment: ['comment', 'punctuation.definition.comment'],
};

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function scopesOf(v: unknown): string[] {
  const list = typeof v === 'string' ? v.split(',') : Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  return list.map((s) => s.trim()).filter(Boolean);
}

/** The five syntax colours from `tokenColors`; rules the app does not read are counted as ignored. */
function readSyntax(rules: unknown[]): { syntax: Partial<Record<SyntaxKey, string>>; read: number; ignored: number } {
  const found = new Map<string, string>();
  let ignored = 0;
  for (const r of rules.slice(0, MAX_RULES)) {
    const fg = isObj(r) && isObj(r.settings) ? r.settings.foreground : undefined;
    const scopes = isObj(r) ? scopesOf(r.scope) : [];
    if (!isHex(fg) || !scopes.length) { ignored++; continue; }
    let used = false;
    for (const s of scopes) if (!found.has(s)) { found.set(s, fg.trim().toLowerCase()); used = true; }
    if (!used) ignored++;
  }
  const syntax: Partial<Record<SyntaxKey, string>> = {};
  for (const k of SYNTAX_KEYS) {
    const s = SCOPES[k].find((x) => found.has(x));
    if (s) syntax[k] = found.get(s);
  }
  return { syntax, read: Object.keys(syntax).length, ignored };
}

/** A file name without its folder and extension, as a theme name. */
const baseName = (file: string) => file.replace(/^.*[\\/]/, '').replace(/\.(json|jsonc|txt)$/i, '').replace(/[-_.]?(color-)?theme$/i, '').trim();

/** A VS Code colour theme file as a theme of this app, or why it is not one. */
export function parseVsTheme(text: string, file = ''): ParsedTheme {
  if (text.length > THEME_FILE_MAX) return { ok: false, error: 'size' };
  let data: unknown;
  try { data = JSON.parse(stripJsonc(text.replace(/^\uFEFF/, ''))); } catch { return { ok: false, error: 'json' }; }
  if (!isObj(data)) return { ok: false, error: 'format' };
  const rules = Array.isArray(data.tokenColors) ? data.tokenColors : [];
  if (!isObj(data.colors) && !rules.length) return { ok: false, error: 'format' };

  const colors: Record<string, string> = {};
  let read = 0;
  let ignored = 0;
  const entries = isObj(data.colors) ? Object.keys(data.colors).slice(0, MAX_COLORS) : [];
  for (const k of entries) {
    const v = (data.colors as Record<string, unknown>)[k];
    if (BAD_KEYS.has(k) || !isColorKey(k) || !isHex(v)) { ignored++; continue; }
    colors[k] = v.trim().toLowerCase();
    read++;
  }
  if (isObj(data.colors)) ignored += Math.max(0, Object.keys(data.colors).length - MAX_COLORS);
  const syn = readSyntax(rules);
  read += syn.read;
  ignored += syn.ignored;
  // What the app never reads: a string tokenColors (a path), included files, semantic colours.
  for (const k of ['include', 'semanticTokenColors'] as const) if (own(data, k) && data[k] != null) ignored++;
  if (typeof data.tokenColors === 'string') ignored++;
  if (!read) return { ok: false, error: 'format' };

  const bg = colors['editor.background'] ?? colors['oma.bg-canvas'];
  const type = vsType(data.type) ?? (bg ? (isDark(bg) ? 'dark' : 'light') : 'dark');
  const named = typeof data.name === 'string' ? data.name.trim() : '';
  const name = (named || baseName(file) || 'Custom').slice(0, MAX_NAME);
  return { ok: true, def: { name, type, colors, syntax: syn.syntax }, read, ignored };
}

const VS_TYPE: Record<ThemeType, string> = { dark: 'dark', light: 'light', 'hc-dark': 'hc', 'hc-light': 'hcLight' };

/**
 * A theme as a VS Code colour theme file: its colours as they were read, the app's hand edits as `oma.<token>` (which
 * VS Code ignores and this app reads back first), and the syntax colours as tokenColors.
 */
export function exportVsTheme(def: Pick<ThemeDef, 'name' | 'type' | 'colors' | 'syntax'>, edits: Record<string, string> = {}): string {
  const colors: Record<string, string> = { ...def.colors };
  for (const [t, v] of Object.entries(edits)) if (TOKENS.has(t) && isHex(v)) colors[`oma.${t}`] = v;
  const tokenColors = SYNTAX_KEYS.filter((k) => def.syntax?.[k]).map((k) => ({ name: k, scope: SCOPES[k], settings: { foreground: def.syntax![k] } }));
  return `${JSON.stringify({ $schema: 'vscode://schemas/color-theme', name: def.name, type: VS_TYPE[def.type], colors, tokenColors }, null, 2)}\n`;
}
