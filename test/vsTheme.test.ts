import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEME_FILE_MAX, exportVsTheme, parseVsTheme, stripJsonc, vsType } from '../src/shared/vsTheme';
import { resolveTheme } from '../src/shared/themes';

const ok = (text: string, file = '') => {
  const p = parseVsTheme(text, file);
  assert.ok(p.ok, JSON.stringify(p));
  return p;
};

test('vsTheme: comments and trailing commas are taken out, strings are left alone', () => {
  const s = stripJsonc('{\n  // a line\n  "a": "x // not a comment", /* block */\n  "b": ["/* kept */", 1,],\n  "c": "say \\"hi\\" //",\n}');
  assert.deepEqual(JSON.parse(s), { a: 'x // not a comment', b: ['/* kept */', 1], c: 'say "hi" //' });
});

test('vsTheme: a VS Code theme with comments reads its colours, type and syntax', () => {
  const p = ok(`{
    // My theme
    "name": "Night Owl",
    "type": "dark",
    "colors": { "editor.background": "#011627", "foreground": "#D6DEEB", "terminal.ansiRed": "#EF5350", },
    "tokenColors": [
      { "scope": ["comment", "punctuation.definition.comment"], "settings": { "foreground": "#637777", "fontStyle": "italic" } },
      { "scope": "keyword, storage.type", "settings": { "foreground": "#C792EA" } },
      { "scope": "string", "settings": { "foreground": "#ECC48D" } },
    ],
  }`);
  assert.equal(p.def.name, 'Night Owl');
  assert.equal(p.def.type, 'dark');
  assert.deepEqual(p.def.colors, { 'editor.background': '#011627', foreground: '#d6deeb', 'terminal.ansiRed': '#ef5350' });
  assert.deepEqual(p.def.syntax, { comment: '#637777', keyword: '#c792ea', string: '#ecc48d' });
  assert.equal(p.read, 6);
  assert.equal(resolveTheme({ id: 'c', ...p.def }).values['bg-canvas'], '#011627');
});

test('vsTheme: keys the app does not use and colours that are not hex are ignored and counted', () => {
  const p = ok('{"colors":{"editor.background":"#111","minimap.background":"#222","foreground":"red","oma.nope":"#333","oma.accent":"#44aaff"},"semanticTokenColors":{},"include":"./base.json"}');
  assert.deepEqual(p.def.colors, { 'editor.background': '#111', 'oma.accent': '#44aaff' });
  assert.equal(p.ignored, 5);
});

test('vsTheme: a key like __proto__ never reaches the theme', () => {
  const p = ok('{"colors":{"__proto__":"#ffffff","constructor":"#000000","editor.background":"#101010"}}');
  assert.deepEqual(Object.keys(p.def.colors), ['editor.background']);
  assert.equal(Object.getPrototypeOf(p.def.colors), Object.prototype);
});

test('vsTheme: VS Code type names map onto the four kinds, and a missing one follows the background', () => {
  assert.equal(vsType('vs-dark'), 'dark');
  assert.equal(vsType('vs'), 'light');
  assert.equal(vsType('hc-black'), 'hc-dark');
  assert.equal(vsType('hc'), 'hc-dark');
  assert.equal(vsType('hcLight'), 'hc-light');
  assert.equal(vsType('sepia'), undefined);
  assert.equal(ok('{"colors":{"editor.background":"#fafafa"}}').def.type, 'light');
  assert.equal(ok('{"colors":{"editor.background":"#101010"}}').def.type, 'dark');
});

test('vsTheme: a file that is too big, not JSON or not a theme says which', () => {
  assert.deepEqual(parseVsTheme(' '.repeat(THEME_FILE_MAX + 1)), { ok: false, error: 'size' });
  assert.deepEqual(parseVsTheme('{"colors": {'), { ok: false, error: 'json' });
  assert.deepEqual(parseVsTheme('[1,2]'), { ok: false, error: 'format' });
  assert.deepEqual(parseVsTheme('{"name":"x","version":"1.0"}'), { ok: false, error: 'format' });
  assert.deepEqual(parseVsTheme('{"colors":{"minimap.background":"#000"}}'), { ok: false, error: 'format' });
});

test('vsTheme: the name comes from the file when the theme has none, and is kept short', () => {
  assert.equal(ok('{"colors":{"foreground":"#eee"}}', 'C:\\themes\\tokyo-night-color-theme.json').def.name, 'tokyo-night');
  assert.equal(ok(`{"name":"${'x'.repeat(200)}","colors":{"foreground":"#eee"}}`).def.name.length, 60);
});

test('vsTheme: an exported theme reads back the same, hand edits included', () => {
  const def = { name: 'Mine', type: 'hc-light' as const, colors: { 'editor.background': '#ffffff', focusBorder: '#0f4a85' }, syntax: { keyword: '#0000ff' } };
  const text = exportVsTheme(def, { 'text-primary': '#000000', 'not-a-token': '#123456' });
  const p = ok(text);
  assert.equal(p.def.type, 'hc-light');
  assert.deepEqual(p.def.colors, { ...def.colors, 'oma.text-primary': '#000000' });
  assert.deepEqual(p.def.syntax, { keyword: '#0000ff' });
  assert.equal(JSON.parse(text).type, 'hcLight');
});
