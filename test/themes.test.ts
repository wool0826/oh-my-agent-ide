import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASE, BUILTIN_THEMES, DERIVED_FROM, THEME_TOKENS, VS_KEYS, contrastIssues, findTheme, fixContrast, paletteCss, otherLook, paletteVars, pickThemeId, resolveTheme, tokenValue, type ThemeDef } from '../src/shared/themes';
import { contrast } from '../src/shared/contrast';

const css = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'tokens.css'), 'utf8').replace(/\r/g, '');
const block = (sel: string) => { const i = css.indexOf(sel); return css.slice(i, css.indexOf('\n}', i)); };
const vars = (b: string) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const REF = vars(block(':root {\n  --ref'));
const LOOKS = { dark: vars(block(':root, [data-theme="dark"] {')), light: vars(block('[data-theme="light"] {')) };
/** A token's colour in tokens.css, following var(--…) to its primitive. */
function cssValue(look: 'dark' | 'light', t: string): string | undefined {
  let v: string | undefined = LOOKS[look][t];
  for (let n = 0; v && n < 5; n++) {
    const m = /^var\(--([a-z0-9-]+)\)$/.exec(v);
    if (!m) break;
    v = LOOKS[look][m[1]] ?? REF[m[1]];
  }
  return v;
}

test('themes: the base values are the ones tokens.css has', () => {
  for (const look of ['dark', 'light'] as const) {
    for (const [t, v] of Object.entries(BASE[look])) assert.equal(cssValue(look, t), v, `${t} in ${look}`);
  }
});

test('themes: every token a theme sets is a token of both base themes', () => {
  for (const t of THEME_TOKENS) for (const look of ['dark', 'light'] as const) assert.ok(LOOKS[look][t] !== undefined, `--${t} in ${look}`);
});

test('themes: every token another is worked out from has a base value', () => {
  for (const t of DERIVED_FROM) for (const look of ['dark', 'light'] as const) assert.ok(BASE[look][t], `${t} in BASE.${look}`);
});

test('themes: Dark and Light set nothing over tokens.css', () => {
  for (const id of ['dark', 'light']) {
    const r = resolveTheme(findTheme(id));
    assert.deepEqual(r.values, {});
    assert.equal(paletteCss(r), '');
  }
});

test('themes: every built-in theme keeps its text readable', () => {
  for (const d of BUILTIN_THEMES) assert.deepEqual(contrastIssues(resolveTheme(d)), [], d.id);
});

test('themes: a VS Code colour id maps onto its token and the file key is kept', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: { 'editor.background': '#202020', 'terminal.ansiRed': '#FF5555' } });
  assert.equal(r.values['bg-canvas'], '#202020');
  assert.equal(r.origin['bg-canvas'], 'file');
  assert.equal(r.key['bg-canvas'], 'editor.background');
  assert.equal(r.values['ansi-red'], '#ff5555');
  assert.equal(r.key['ansi-red'], 'terminal.ansiRed');
});

test('themes: tokens worked out from a file value are derived, the rest stay the base', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: { 'editor.background': '#202020' } });
  assert.equal(r.origin['surface-panel-solid'], 'derived');
  assert.equal(r.origin['term-bg'], 'derived');
  assert.equal(r.origin['text-primary'], 'base');
  assert.equal(r.values['text-primary'], undefined);
  assert.equal(tokenValue(r, 'text-primary'), BASE.dark['text-primary']);
  // A bright ANSI colour follows its plain one.
  const t = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: { 'terminal.ansiBlue': '#0000ff' } });
  assert.equal(t.origin['ansi-bright-blue'], 'derived');
});

test('themes: a see-through canvas is drawn opaque over the base canvas', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'light', colors: { 'editor.background': '#00000000' } });
  assert.equal(r.values['bg-canvas'], BASE.light['bg-canvas']);
});

test('themes: oma.<token> comes before the VS Code ids', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: { focusBorder: '#ff0000', 'oma.accent': '#00ff00' } });
  assert.equal(r.values.accent, '#00ff00');
  assert.equal(r.key.accent, 'oma.accent');
});

test('themes: syntax colours come from tokenColors', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: {}, syntax: { comment: '#6a9955' } });
  assert.equal(r.values['syn-com'], '#6a9955');
  assert.equal(r.key['syn-com'], 'tokenColors.comment');
});

test('themes: a hand edit wins and a group kept at the base ignores the file', () => {
  const def: ThemeDef = { id: 'x', name: 'x', type: 'dark', colors: { 'editor.background': '#202020', foreground: '#eeeeee' } };
  const r = resolveTheme(def, { edits: { 'text-primary': '#ffffff' }, off: ['surface'] });
  assert.equal(r.values['text-primary'], '#ffffff');
  assert.equal(r.origin['text-primary'], 'edit');
  assert.equal(r.origin['bg-canvas'], 'base');
  assert.equal(r.values['bg-canvas'], undefined);
});

test('themes: high contrast makes the surfaces opaque and the lines strong', () => {
  const vars = Object.fromEntries(paletteVars(resolveTheme(findTheme('hc-dark'))));
  assert.equal(vars['--surface-panel'], 'var(--surface-panel-solid)');
  assert.equal(vars['--surface-overlay'], 'var(--surface-overlay-solid)');
  assert.equal(vars['--blur-panel'], 'none');
  assert.equal(vars['--border-strong'], '#6fc3df');
  assert.equal(vars['--border-default'], 'var(--border-strong)');
});

test('themes: the palette is one rule on <html data-palette>', () => {
  const s = paletteCss(resolveTheme(findTheme('dark-modern')));
  assert.match(s, /^:root\[data-palette\] \{\n/);
  assert.match(s, /--bg-canvas: #1f1f1f;/);
  assert.match(s, /--term-bg: #181818;/);
});

test('themes: unreadable text is found, and its fix reads', () => {
  const r = resolveTheme({ id: 'x', name: 'x', type: 'dark', colors: { 'editor.background': '#202020', 'editorLineNumber.foreground': '#303030' } });
  const issues = contrastIssues(r);
  assert.deepEqual(issues.map((i) => i.token), ['text-tertiary']);
  assert.ok(contrast(fixContrast(r, issues[0]), tokenValue(r, 'bg-canvas')) >= 3);
});

test('themes: the base theme\'s own colours are never flagged', () => {
  // Light's bright cyan is below 3:1 on white, but a theme that leaves the terminal alone is not to blame.
  assert.deepEqual(contrastIssues(resolveTheme({ id: 'x', name: 'x', type: 'light', colors: { foreground: '#111111' } })), []);
});

test('themes: the VS Code ids read are the workbench ones', () => {
  for (const k of ['editor.background', 'sideBar.background', 'foreground', 'focusBorder', 'button.background', 'terminal.ansiBrightWhite', 'terminal.background']) assert.ok(VS_KEYS.has(k), k);
  assert.ok(![...VS_KEYS].some((k) => k.startsWith('@') || k.startsWith('oma.')));
});

test('themes: system follows the OS with a theme for each', () => {
  const s = { theme: 'system', themeLight: 'sand', themeDark: 'ocean' };
  assert.equal(pickThemeId(s, true), 'ocean');
  assert.equal(pickThemeId(s, false), 'sand');
  assert.equal(pickThemeId({ ...s, theme: 'dusk' }, false), 'dusk');
});

test('themes: a theme that is gone falls back to Dark', () => {
  assert.equal(findTheme('nope').id, 'dark');
  assert.equal(findTheme('c-1', [{ id: 'c-1', name: 'Mine', type: 'light', colors: {} }]).name, 'Mine');
});

test('themes: the palette switch goes to the other look, the theme its slot holds, else the built-in one', () => {
  const st = { theme: 'dark', themeLight: 'light', themeDark: 'dark' };
  assert.deepEqual(otherLook(st, true), { theme: 'light', look: 'light' });
  assert.deepEqual(otherLook({ ...st, theme: 'light' }, true), { theme: 'dark', look: 'dark' });
  // Matching the OS: from the look in effect now.
  assert.deepEqual(otherLook({ ...st, theme: 'system' }, false), { theme: 'dark', look: 'dark' });
  // A custom light theme in the slot is the one chosen; a slot whose theme is gone or of the wrong look gives the built-in.
  const mine = { id: 'c-mine', name: 'Mine', type: 'light' as const, colors: {} };
  assert.deepEqual(otherLook({ ...st, themeLight: 'c-mine' }, true, [mine]), { theme: 'c-mine', look: 'light' });
  assert.deepEqual(otherLook({ ...st, themeLight: 'c-gone' }, true, [mine]), { theme: 'light', look: 'light' });
});
