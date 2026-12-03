import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CUSTOM_THEMES, cleanCustomTheme, cleanCustomThemes, fixEdits, freeName, newCustomId, originCounts, putCustom, usePatch, withoutTheme, type CustomTheme } from '../src/shared/customThemes';
import { THEME_TOKENS, contrastIssues, resolveTheme, type ThemeDef } from '../src/shared/themes';
import { fromHsva, toHsva } from '../src/shared/contrast';

const custom = (id: string, type: CustomTheme['type'] = 'dark'): CustomTheme => ({ id, name: id, type, colors: {}, syntax: {}, edits: {}, off: [], file: '' });

test('customThemes: a stored theme keeps only what the app reads', () => {
  const c = cleanCustomTheme({
    id: 'c-abc123', name: '  Night\n  Owl ', type: 'sepia', file: 'C:\\x\\night.json',
    colors: { 'editor.background': '#011627', 'minimap.background': '#000', __proto__: '#fff', foreground: 'red' },
    syntax: { keyword: '#C792EA', bogus: '#000' }, edits: { accent: '#ff0000', nope: '#000' }, off: ['code', 'nope'],
  });
  assert.deepEqual(c, {
    id: 'c-abc123', name: 'Night Owl', type: 'dark', file: 'night.json', colors: { 'editor.background': '#011627' },
    syntax: { keyword: '#c792ea' }, edits: { accent: '#ff0000' }, off: ['code'],
  });
});

test('customThemes: an entry with a bad id is dropped, and the list keeps unique ids up to the limit', () => {
  assert.equal(cleanCustomTheme({ id: 'dark', name: 'x' }), null);
  assert.equal(cleanCustomTheme({ id: 'c-<b>', name: 'x' }), null);
  const many = Array.from({ length: MAX_CUSTOM_THEMES + 5 }, (_, i) => custom(`c-${i}`));
  assert.equal(cleanCustomThemes([custom('c-1'), custom('c-1'), ...many]).length, MAX_CUSTOM_THEMES);
  assert.deepEqual(cleanCustomThemes('x'), []);
});

test('customThemes: a new id and a new name differ from the ones taken', () => {
  let n = 0;
  const rand = () => [0, 0, 0.5][n++];
  assert.equal(newCustomId(['c-000000'], rand), 'c-' + Math.floor(0.5 * 36 ** 6).toString(36));
  assert.equal(freeName('Ocean', ['Ocean', 'Ocean 2']), 'Ocean 3');
  assert.equal(freeName('  ', []), 'Custom');
});

test('customThemes: deleting the theme in use falls back to the base theme of its look', () => {
  const s = { theme: 'c-a', themeLight: 'c-b', themeDark: 'c-a', customThemes: [custom('c-a', 'hc-light'), custom('c-b', 'light')] };
  assert.deepEqual(withoutTheme(s, 'c-a'), { customThemes: [custom('c-b', 'light')], theme: 'light', themeLight: 'c-b', themeDark: 'dark' });
});

test('customThemes: saving replaces a theme of the same id or adds one, never past the limit', () => {
  const list = [custom('c-a'), custom('c-b')];
  assert.equal(putCustom(list, { ...custom('c-a'), name: 'New' })![0].name, 'New');
  assert.equal(putCustom(list, custom('c-c'))!.length, 3);
  const full = Array.from({ length: MAX_CUSTOM_THEMES }, (_, i) => custom(`c-${i}`));
  assert.equal(putCustom(full, custom('c-x')), null);
});

test('customThemes: applying sets the one theme, or under system the slot of its look', () => {
  assert.deepEqual(usePatch({ theme: 'dark' }, custom('c-a', 'light')), { theme: 'c-a' });
  assert.deepEqual(usePatch({ theme: 'system' }, custom('c-a', 'hc-light')), { themeLight: 'c-a' });
  assert.deepEqual(usePatch({ theme: 'system' }, custom('c-a', 'dark')), { themeDark: 'c-a' });
});

test('customThemes: the sources add up to every token, and a fix leaves no unreadable text', () => {
  const def: ThemeDef = { id: 'x', name: 'x', type: 'dark', colors: { 'editor.background': '#202020', 'editor.foreground': '#303030', 'terminal.ansiRed': '#300000' }, syntax: {} };
  const r = resolveTheme(def);
  const n = originCounts(r);
  assert.equal(n.file + n.derived + n.base + n.edit, THEME_TOKENS.length);
  assert.ok(contrastIssues(r).length > 0);
  const edits = fixEdits(def, {});
  assert.deepEqual(contrastIssues(resolveTheme(def, { edits })), []);
  const only = fixEdits(def, {}, (t) => t === 'ansi-red');
  assert.deepEqual(Object.keys(only), ['ansi-red']);
});

test('contrast: a colour goes to hue, saturation, value and alpha and back unchanged', () => {
  for (const c of ['#ff0000', '#00ff00', '#0000ff', '#123456', '#fafafa', '#000000', '#3794ff80']) assert.equal(fromHsva(toHsva(c)), c);
  assert.deepEqual(toHsva('#ff0000'), { h: 0, s: 1, v: 1, a: 1 });
  assert.equal(fromHsva({ h: 120, s: 1, v: 1, a: 1 }), '#00ff00');
});
