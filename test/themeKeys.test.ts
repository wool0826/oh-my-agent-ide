import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contrast, parseColor } from '../src/shared/contrast';
import { cleanCustomTheme, fixEdits, fromKeys } from '../src/shared/customThemes';
import { BORDERS, SEE_SURFACES, SHEENS, cleanFlat, cleanKeys, depthOf, depthVars, keyType, keysFrom, shadow, type Flat, type ThemeKeys } from '../src/shared/themeKeys';
import { BASE, THEME_TOKENS, contrastIssues, findTheme, paletteCss, paletteVars, resolveTheme, tokenValue, type ThemeDef } from '../src/shared/themes';

const css = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'tokens.css'), 'utf8').replace(/\r/g, '');
const block = (sel: string) => { const i = css.indexOf(sel); return css.slice(i, css.indexOf('\n}', i)); };
const vars = (b: string) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const LOOKS = { dark: vars(block(':root, [data-theme="dark"] {')), light: vars(block('[data-theme="light"] {')) };
const rgba = (c: string, a: number) => { const p = parseColor(c)!; return `rgba(${p.r}, ${p.g}, ${p.b}, ${String(a).replace(/^0\./, '.')})`; };

const HARBOR: ThemeKeys = { bg: '#1b1f27', fg: '#e6e9ef', accent: '#4c9aff', contrast: 50, step: 50 };
const PAPER: ThemeKeys = { bg: '#f4f1ea', fg: '#2b2a27', accent: '#b5562a', contrast: 50, step: 50 };
const def = (k: ThemeKeys): ThemeDef => ({ id: 'k', name: 'k', ...fromKeys(k) });
const keyed = (k: ThemeKeys, flat?: Flat, edits?: Record<string, string>) => resolveTheme(def(k), { keys: k, flat, edits });

test('themeKeys: the depth tables are the ones tokens.css has', () => {
  for (const look of ['dark', 'light'] as const) {
    for (let n = 1; n <= 5; n++) assert.equal(shadow(look, n), LOOKS[look][`shadow-${n}`], `shadow-${n} in ${look}`);
    for (const [t, c, a] of [...SEE_SURFACES[look], ...BORDERS[look]]) assert.equal(LOOKS[look][t], rgba(c, a), `${t} in ${look}`);
    for (const [t, a] of SHEENS[look]) assert.equal(LOOKS[look][t], rgba('#ffffff', a), `${t} in ${look}`);
  }
});

test('themeKeys: a key-colour theme takes its look from its background', () => {
  assert.equal(keyType(HARBOR), 'dark');
  assert.equal(keyType(PAPER), 'light');
});

test('themeKeys: the key colours are their tokens and every other colour is made from them', () => {
  for (const k of [HARBOR, PAPER]) {
    const r = keyed(k);
    assert.equal(tokenValue(r, 'bg-canvas'), k.bg);
    assert.equal(tokenValue(r, 'text-primary'), k.fg);
    assert.equal(tokenValue(r, 'accent'), k.accent);
    assert.deepEqual(['bg-canvas', 'text-primary', 'accent'].map((t) => r.origin[t]), ['key', 'key', 'key']);
    const left = THEME_TOKENS.filter((t) => r.origin[t] !== 'key' && r.origin[t] !== 'auto');
    assert.deepEqual(left, [], 'tokens left at the base');
  }
});

test('themeKeys: a key-colour theme keeps its text readable', () => {
  const samples: ThemeKeys[] = [HARBOR, PAPER, { ...HARBOR, bg: '#2a0d3a', fg: '#f0e6ff', accent: '#ff5fa2' }, { ...PAPER, bg: '#ffffff', fg: '#000000', accent: '#ffd400' },
    { ...HARBOR, contrast: 0 }, { ...PAPER, contrast: 100, step: 100 }];
  for (const k of samples) assert.deepEqual(contrastIssues(keyed(k)), [], JSON.stringify(k));
});

test('themeKeys: more contrast puts the second text further from the background', () => {
  const at = (contrastN: number) => contrast(tokenValue(keyed({ ...HARBOR, contrast: contrastN }), 'text-secondary'), HARBOR.bg);
  assert.ok(at(100) > at(50) && at(50) > at(0));
});

test('themeKeys: more surface spacing lifts the panels further and the see-through surfaces too', () => {
  const gap = (step: number) => contrast(tokenValue(keyed({ ...HARBOR, step }), 'surface-card-solid'), HARBOR.bg);
  assert.ok(gap(100) > gap(50) && gap(50) > gap(0));
  assert.deepEqual(keyed(HARBOR).see, {});
  assert.equal(keyed({ ...HARBOR, step: 100 }).see['surface-panel'], rgba('#ffffff', 0.083));
  assert.equal(keyed({ ...HARBOR, step: 100 }).see['surface-track'], rgba('#ffffff', 0.105), 'the fill of buttons and dropdowns');
});

test('themeKeys: no flatness changes nothing, so the built-in themes stay as tokens.css draws them', () => {
  assert.equal(paletteCss(resolveTheme(findTheme('dark'), { flat: { all: 0, own: {} } })), '');
});

test('themeKeys: full flatness takes away gradients and shadows and thins the lines', () => {
  const r = resolveTheme(findTheme('dark'), { flat: { all: 100, own: {} } });
  const solid = BASE.dark['accent-solid'];
  assert.equal(r.values['accent-fill-top'], solid);
  assert.equal(r.values['accent-fill-bottom'], solid);
  for (let n = 1; n <= 5; n++) assert.equal(r.vars[`shadow-${n}`], 'none');
  assert.equal(parseColor(r.values['accent-glow'])!.a, 0);
  assert.equal(r.see['surface-sheen-color'], rgba('#ffffff', 0));
  assert.ok(Math.abs(parseColor(r.values['border-subtle'])!.a - 0.09 * 0.35) <= 1 / 255);
});

test('themeKeys: a part set on its own overrides the flatness for all', () => {
  assert.deepEqual(depthOf({ all: 100, own: { line: 0 } }), { grad: 0, shadow: 0, line: 1 });
  const r = resolveTheme(findTheme('dark'), { flat: { all: 100, own: { shadow: 0 } } });
  assert.equal(r.vars['shadow-1'], undefined);
  assert.equal(r.values['accent-fill-top'], BASE.dark['accent-solid']);
});

test('themeKeys: a hand edit stays under flatness', () => {
  const r = keyed(HARBOR, { all: 100, own: {} }, { 'border-subtle': '#ff0000' });
  assert.equal(r.values['border-subtle'], '#ff0000');
  assert.equal(r.origin['border-default'], 'auto');
});

test('themeKeys: a kept see-through value stays under surface spacing and flatness', () => {
  const out = depthVars('dark', { all: 60, own: {} }, 90, () => undefined, (t) => t === 'surface-panel' || t === 'surface-sheen-color');
  assert.equal(out.see['surface-panel'], undefined);
  assert.equal(out.see['surface-sheen-color'], undefined);
  assert.ok(out.see['surface-card'] && out.see['bg-wash-color']);
});

test('themeKeys: the see-through values go into a block transparency reduction leaves out', () => {
  const r = keyed({ ...HARBOR, step: 80 }, { all: 40, own: {} });
  const s = paletteCss(r);
  const at = s.indexOf('@media (prefers-reduced-transparency: no-preference)');
  assert.ok(at > 0);
  assert.ok(s.indexOf('--surface-panel:') > at);
  assert.ok(s.indexOf('--shadow-1:') < at);
  assert.ok(paletteVars(r).some(([n]) => n === '--surface-panel'));
  const hc = resolveTheme(findTheme('hc-dark'), { flat: { all: 40, own: {} } });
  assert.ok(!paletteCss(hc).includes('prefers-reduced-transparency'));
});

test('themeKeys: stored keys and flatness are checked and kept in range', () => {
  assert.equal(cleanKeys({ bg: 'red', fg: '#fff', accent: '#00f' }), undefined);
  assert.deepEqual(cleanKeys({ bg: '#FFF', fg: '#000000', accent: '#0000ff80', contrast: 140, step: -3 }), { bg: '#ffffff', fg: '#000000', accent: '#0000ff', contrast: 100, step: 0 });
  assert.equal(cleanFlat({ all: 0, own: {} }), undefined);
  assert.deepEqual(cleanFlat({ all: 30.4, own: { grad: 200, shadow: 'x', nope: 1 } }), { all: 30, own: { grad: 100 } });
});

test('themeKeys: a stored key-colour theme gets its colours and its type from its keys', () => {
  const c = cleanCustomTheme({ id: 'c-abc', name: 'Paper', type: 'dark', colors: { 'oma.accent': '#ff0000' }, keys: PAPER, flat: { all: 20 } })!;
  assert.equal(c.type, 'light');
  assert.equal(c.colors['oma.accent'], PAPER.accent);
  assert.deepEqual(c.keys, PAPER);
  assert.deepEqual(c.flat, { all: 20, own: {} });
});

test('themeKeys: contrast fixing keeps the keys and the flatness', () => {
  const k = { ...HARBOR, fg: '#30343c' };
  const edits = fixEdits(def(k), { keys: k, flat: { all: 50, own: {} } });
  assert.deepEqual(contrastIssues(keyed(k, { all: 50, own: {} }, edits)), []);
});

test('themeKeys: keys start from the colours a theme has in effect', () => {
  const r = resolveTheme(findTheme('dark'));
  assert.deepEqual(keysFrom((t) => tokenValue(r, t)), { bg: BASE.dark['bg-canvas'], fg: BASE.dark['text-primary'], accent: BASE.dark.accent, contrast: 50, step: 50 });
});
