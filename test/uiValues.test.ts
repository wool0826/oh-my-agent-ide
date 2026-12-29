import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contrast, parseColor } from '../src/shared/contrast';
import { cleanCustomThemes, type CustomTheme } from '../src/shared/customThemes';
import { PANELS } from '../src/shared/panelWidth';
import { SURFACE_EDITS, findTheme, paletteCss, paletteVars, resolveTheme, surfaceValue } from '../src/shared/themes';
import { RADIUS_STEPS, SPACE_STEPS, UI_VALUES, applyPatch, changeCount, cleanDraft, cleanUiValues, colorOf, copyDraft, defaultColor, drawn, dropValue, emptyDraft, fixLow, needsTrial, nextChange, rebase, undone, lowContrast, numberOf, reachedWidth, readDraft, readNumber, resetPatch, sameDraft, setColor, setNumber, stepNumber, uiResetKey, uiThemes, uiValue, uiValuesCss, type UiColor, type UiDraft, type UiNumber, type UiSettings } from '../src/shared/uiValues';

const css = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'tokens.css'), 'utf8').replace(/\r/g, '');
const block = (sel: string) => { const i = css.indexOf(sel); return css.slice(i, css.indexOf('\n}', i)); };
const token = (name: string, b = css) => new RegExp(`${name}:\\s*([^;]+);`).exec(b)?.[1].trim();
const LOOK_CSS = { dark: block(':root, [data-theme="dark"] {'), light: block('[data-theme="light"] {') };

const settings = (p: Partial<UiSettings> = {}): UiSettings => ({ theme: 'dark', themeLight: 'light', themeDark: 'dark', customThemes: [], fontSize: 13, uiValues: {}, ...p });
const WIDTHS = { side: PANELS.side.def, ins: PANELS.ins.def };
const num = (id: string) => uiValue(id) as UiNumber;
const col = (id: string) => uiValue(id) as UiColor;
const dark = findTheme('dark');
const draft = (p: { numbers?: Record<string, number>; dark?: Record<string, string>; light?: Record<string, string> }): UiDraft => ({ numbers: p.numbers ?? {}, colors: { dark: p.dark ?? {}, light: p.light ?? {} } });
let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const put = (s: UiSettings, d: UiDraft): UiSettings => { const p = applyPatch(s, true, d, rand); assert.notEqual(p, 'full'); return { ...s, ...(p as object) }; };
const own = (id: string, p: Partial<CustomTheme> = {}): CustomTheme => ({ id, name: id, type: 'dark', colors: {}, syntax: {}, edits: {}, off: [], file: '', ...p });

test('ui values: 24 values, each id and token once', () => {
  assert.equal(UI_VALUES.length, 24);
  assert.equal(new Set(UI_VALUES.map((v) => v.id)).size, 24);
  assert.equal(new Set(UI_VALUES.map((v) => v.token)).size, 24);
});

test('ui values: each default is the one tokens.css has and is within its range', () => {
  for (const v of UI_VALUES) {
    if (v.kind !== 'number') continue;
    assert.ok(v.def >= v.min && v.def <= v.max, v.id);
    if (!v.token.endsWith('*')) assert.equal(token(v.token), `${v.def}${v.unit}`, v.id);
    for (const [t, x] of v.css?.(v.def) ?? []) assert.equal(x, token(t), t);
  }
});

test('ui values: the spacing and corner scales cover every step of tokens.css', () => {
  assert.deepEqual([...css.matchAll(/--space-(\d+): \d/g)].map((m) => Number(m[1])).filter(Boolean), SPACE_STEPS);
  assert.deepEqual([...css.matchAll(/--radius-(\w+):/g)].map((m) => m[1]).filter((x) => x !== 'full'), Object.keys(RADIUS_STEPS));
});

test('ui values: the default colours of both looks are the ones tokens.css has', () => {
  for (const look of ['dark', 'light'] as const) {
    for (const v of UI_VALUES) {
      if (v.kind !== 'color') continue;
      const raw = token(v.token, LOOK_CSS[look])!, ref = /^var\((--[\w-]+)\)$/.exec(raw);
      const want = parseColor(ref ? token(ref[1])! : raw)!, got = parseColor(colorOf(findTheme(look), {}, v))!;
      assert.deepEqual([got.r, got.g, got.b], [want.r, want.g, want.b], `${v.id} in ${look}`);
      // Two hex digits of alpha are steps of 1/255.
      assert.ok(Math.abs(got.a - want.a) < 1 / 255, `${v.id} in ${look}: alpha`);
    }
  }
});

test('ui values: nothing is stored or drawn for the defaults', () => {
  assert.deepEqual(cleanUiValues({}), {});
  assert.equal(uiValuesCss({}), '');
  assert.equal(changeCount(readDraft(settings(), true, WIDTHS)), 0);
});

test('ui values: a stored value that is unknown, out of range or no number is dropped', () => {
  assert.deepEqual(cleanUiValues({ chatMax: 900, chatShare: 101, cardMax: 'wide', row: NaN, ghost: 3, font: 15, sideW: 300, canvas: '#123456', __proto__: { ctl: 30 } }), { chatMax: 900 });
  for (const bad of [null, undefined, 'x', 3, [900]]) assert.deepEqual(cleanUiValues(bad), {});
});

test('ui values: a stored value equal to the default is dropped, so it follows a later default', () => {
  assert.deepEqual(cleanUiValues({ chatMax: 720, row: 12 }), { row: 12 });
  // After an update with another default, only the value the user changed is still set.
  assert.equal(uiValuesCss(cleanUiValues({ row: 12 })), ':root {\n  --row-pad: 12px;\n}\n');
});

test('ui values: the scales and the button height set their whole family', () => {
  assert.match(uiValuesCss({ space: 150 }), /--space-2: 3px;[^]*--space-48: 72px;/);
  assert.match(uiValuesCss({ radius: 0 }), /--radius-xs: 0px;/);
  assert.match(uiValuesCss({ ctl: 32 }), /--control-sm: 28px;\n {2}--control-md: 32px;\n {2}--control-lg: 36px;/);
});

test('ui values: a typed number counts only within the range', () => {
  assert.equal(readNumber(num('chatMax'), ' 1600 '), 1600);
  for (const s of ['1601', '479', '', 'abc', 'Infinity']) assert.equal(readNumber(num('chatMax'), s), null, s);
  assert.equal(readNumber(num('lh'), '1.65'), 1.65);
});

test('ui values: a step stays in the range and has no rounding tail', () => {
  assert.equal(stepNumber(num('chatMax'), 1600, 1), 1600);
  assert.equal(stepNumber(num('lh'), 1.5, 1), 1.55);
  assert.equal(stepNumber(num('row'), 4, -1), 4);
});

test('ui values: the real width shows only when the maximum cannot be reached', () => {
  const d = setNumber(emptyDraft(), num('chatMax'), 1600);
  assert.equal(reachedWidth(d, 1000), 780);
  assert.equal(reachedWidth(d, 2400), 0);
  assert.equal(reachedWidth(d, 0), 0);
});

test('ui values: text size and panel widths are read from where they are stored', () => {
  const d = readDraft(settings({ fontSize: 15, uiValues: { chatMax: 900 } }), true, { side: 300, ins: 700 });
  assert.deepEqual(d.numbers, { chatMax: 900, sideW: 300, insW: 700, font: 15 });
  const p = put(settings(), d);
  assert.equal(p.fontSize, 15);
  assert.deepEqual(p.uiValues, { chatMax: 900 });
});

test('ui values: a changed colour goes into a marked copy that takes the place of its theme', () => {
  const s = put(settings(), draft({ dark: { canvas: '#101820' } }));
  assert.equal(s.customThemes.length, 1);
  const c = s.customThemes[0];
  assert.deepEqual([c.from, c.type, c.edits], ['dark', 'dark', { 'bg-canvas': '#101820' }]);
  assert.deepEqual([s.theme, s.themeDark, s.themeLight], [c.id, c.id, 'light']);
  assert.deepEqual(readDraft(s, true, WIDTHS).colors, { dark: { canvas: '#101820' }, light: {} });
  assert.match(paletteCss(resolveTheme(c, c)), /--bg-canvas: #101820;/);
});

test('ui values: applying again changes the same copy and keeps no second one', () => {
  const s = put(put(settings(), draft({ dark: { canvas: '#101820' } })), draft({ dark: { accent: '#ff8800' } }));
  assert.equal(s.customThemes.length, 1);
  assert.deepEqual(s.customThemes[0].edits, { accent: '#ff8800' });
});

test('ui values: the colours of the other look go to its slot', () => {
  const s = put(settings(), draft({ light: { canvas: '#fff8ee' } }));
  assert.equal(s.theme, 'dark');
  assert.equal(s.themeLight, s.customThemes[0].id);
  assert.deepEqual(readDraft(s, true, WIDTHS).colors.light, { canvas: '#fff8ee' });
});

test('ui values: the copy survives the clean-up of the stored settings', () => {
  const s = put(settings(), draft({ dark: { panel: '#ffffff20', code: '#112233', me: '#336699' } }));
  assert.deepEqual(cleanCustomThemes(JSON.parse(JSON.stringify(s.customThemes))), s.customThemes);
  assert.equal(cleanCustomThemes([{ ...s.customThemes[0], from: 'no-such-theme' }])[0].from, undefined);
});

test('ui values: a theme of the user is copied, never changed', () => {
  const mine = own('c-mine', { edits: { 'text-primary': '#eeeeee' } });
  const s = put(settings({ theme: 'c-mine', customThemes: [mine] }), draft({ dark: { canvas: '#101820' } }));
  assert.deepEqual(s.customThemes[0], mine);
  assert.deepEqual(s.customThemes[1].edits, { 'text-primary': '#eeeeee', 'bg-canvas': '#101820' });
  assert.deepEqual(readDraft(s, true, WIDTHS).colors.dark, { canvas: '#101820' });
});

test('ui values: no room for one more custom theme leaves the settings alone', () => {
  const full = Array.from({ length: 20 }, (_, i) => own(`c-t${i}`));
  assert.equal(applyPatch(settings({ customThemes: full }), true, draft({ dark: { canvas: '#101820' } })), 'full');
  assert.notEqual(applyPatch(settings({ customThemes: full }), true, draft({ numbers: { row: 12 } })), 'full');
});

test('ui values: taking the last colour back puts the original theme in use', () => {
  const s = put(put(settings({ theme: 'ocean' }), draft({ dark: { canvas: '#101820' } })), emptyDraft());
  assert.equal(s.theme, 'ocean');
});

test('ui values: a reset returns every value and deletes no custom theme', () => {
  const mine = own('c-mine');
  const s = put(settings({ theme: 'c-mine', customThemes: [mine], fontSize: 16 }), draft({ numbers: { chatMax: 900, font: 16 }, dark: { canvas: '#101820' }, light: { text: '#222222' } }));
  const r = resetPatch(s);
  assert.deepEqual([r.theme, r.themeDark, r.themeLight, r.fontSize, r.uiValues], ['c-mine', 'dark', 'light', 13, {}]);
  assert.deepEqual(r.customThemes, s.customThemes);
  assert.ok(sameDraft(readDraft({ ...s, ...r }, true, WIDTHS), emptyDraft()));
});

test('ui values: a reset leaves a theme whose text cannot be read, and only such a one', () => {
  const blind = own('c-blind', { edits: { 'bg-canvas': '#222222', 'text-primary': '#252525' } });
  assert.equal(resetPatch(settings({ theme: 'c-blind', customThemes: [blind] })).theme, 'dark');
  const fine = own('c-fine', { edits: { 'bg-canvas': '#222222' } });
  assert.equal(resetPatch(settings({ theme: 'c-fine', customThemes: [fine] })).theme, 'c-fine');
});

test('ui values: a copy whose source is gone goes back to the built-in theme of its look', () => {
  const c = own('c-copy', { from: 'c-gone', type: 'light' });
  assert.equal(resetPatch(settings({ theme: 'c-copy', customThemes: [c] })).theme, 'light');
});

test('ui values: a copy whose source is gone is edited as a theme of its own and keeps its colours', () => {
  const c = own('c-copy', { from: 'c-gone', colors: { 'editor.background': '#112233' }, edits: { 'text-primary': '#eeeeee' } });
  const s = settings({ theme: 'c-copy', customThemes: [c] });
  assert.deepEqual(readDraft(s, true, WIDTHS), emptyDraft());
  assert.equal(put(s, draft({ numbers: { row: 12 } })).theme, 'c-copy');
  const after = put(s, draft({ dark: { canvas: '#101820' } })), made = after.customThemes.find((x) => x.id === after.theme)!;
  assert.deepEqual(after.customThemes.find((x) => x.id === 'c-copy'), c);
  assert.equal(made.from, 'c-copy');
  assert.deepEqual([made.colors['editor.background'], made.edits['text-primary'], made.edits['bg-canvas']], ['#112233', '#eeeeee', '#101820']);
  assert.equal(put(after, emptyDraft()).theme, 'c-copy');
  assert.equal(resetPatch(after).theme, 'dark');
});

test('ui values: undoing leaves what was changed again since then', () => {
  assert.deepEqual(undone({ by: 'apply', was: { a: 1, b: 1 }, made: { a: 2, b: 2 }, trial: false }, { a: 2, b: 5 }), { a: 1, b: 5 });
});

test('ui values: a change over one on trial is undone to before both', () => {
  const first = nextChange(null, 'apply', { a: 1 }, { a: 2 }, true);
  assert.deepEqual(nextChange(first, 'apply', { a: 2 }, { a: 3 }, false), { by: 'apply', was: { a: 1 }, made: { a: 3 }, trial: false });
  assert.deepEqual(nextChange(first, 'reset', { a: 2 }, { a: 0 }, false).was, { a: 1 });
  assert.deepEqual(nextChange({ ...first, trial: false }, 'apply', { a: 2 }, { a: 3 }, false).was, { a: 2 });
});

test('ui values: a reset pressed again is undone as the first one', () => {
  const first = nextChange(null, 'reset', { a: 1 }, { a: 0 }, false);
  assert.equal(nextChange(first, 'reset', { a: 0 }, { a: 0 }, false), first);
  assert.deepEqual(nextChange(first, 'reset', { a: 4 }, { a: 0 }, false).was, { a: 4 });
});

test('ui values: unreadable text goes on trial once, a kept one does not again', () => {
  const themes = uiThemes(settings(), true), low = draft({ dark: { text: '#222222' } }), more = { ...low, numbers: { row: 12 } };
  assert.equal(needsTrial(themes, low, emptyDraft(), false), true);
  assert.equal(needsTrial(themes, more, low, false), false);
  assert.equal(needsTrial(themes, more, low, true), true);
  assert.equal(needsTrial(themes, draft({ numbers: { row: 12 } }), emptyDraft(), false), false);
});

test('ui values: a draft follows what is in use except where it was edited', () => {
  const from = draft({ numbers: { row: 12 }, dark: { text: '#222222', canvas: '#101820' } }), d = draft({ numbers: { row: 12, font: 15 }, dark: { text: '#eeeeee', canvas: '#101820' } });
  assert.deepEqual(rebase(d, from, draft({ light: { text: '#333333' } })), draft({ numbers: { font: 15 }, dark: { text: '#eeeeee' }, light: { text: '#333333' } }));
});

test('ui values: a colour equal to its default is no change', () => {
  const d = setColor(emptyDraft(), 'dark', dark, col('text'), '#F5F5F7');
  assert.equal(changeCount(d), 0);
  const e = setColor(emptyDraft(), 'dark', dark, col('text'), '#ABCDEF');
  assert.deepEqual(e.colors.dark, { text: '#abcdef' });
  assert.equal(changeCount(dropValue(e, col('text'), 'dark')), 0);
});

test('ui values: the default of a colour follows the changes it is made from', () => {
  assert.equal(defaultColor(dark, {}, col('me')), '#1570ea');
  assert.notEqual(defaultColor(dark, { accent: '#ff8800' }, col('me')), '#1570ea');
});

test('ui values: a see-through surface keeps its solid twin for reduced transparency and high contrast', () => {
  const r = drawn(dark, { panel: '#ffffff80' });
  assert.equal(surfaceValue(r, 'surface-panel'), '#ffffff80');
  assert.equal(r.values['surface-panel-solid'], '#89898b');
  assert.equal(r.values['surface-panel'], undefined);
  const hc = drawn(findTheme('hc-dark'), { panel: '#112233' });
  assert.equal(Object.fromEntries(paletteVars(hc))['--surface-panel-solid'], '#112233');
  assert.equal(SURFACE_EDITS.length, 4);
});

test('ui values: text made unreadable is named, text a theme has like that is not', () => {
  assert.deepEqual(lowContrast(dark, {}), {});
  assert.deepEqual(Object.keys(lowContrast(dark, { canvas: '#ffffff' })).sort(), ['text', 'text2']);
  assert.deepEqual(Object.keys(lowContrast(dark, { me: '#ffff00' })), ['me']);
  assert.deepEqual(lowContrast(dark, { ok: '#00ff00' }), {});
});

test('ui values: the contrast fix makes the text readable', () => {
  for (const [id, colors] of [['text', { text: '#333333' }], ['text2', { text2: '#222222' }], ['me', { me: '#88ccff' }]] as const) {
    const d = fixLow(draft({ dark: colors }), 'dark', dark, id);
    assert.equal(lowContrast(dark, d.colors.dark)[id], undefined, id);
  }
  const d = fixLow(draft({ dark: { me: '#88ccff' } }), 'dark', dark, 'me');
  assert.ok(contrast('#ffffff', d.colors.dark.me) >= 4.5);
});

test('ui values: a draft from the window is checked before it is used', () => {
  const now = draft({ numbers: { insW: 700 } });
  const d = cleanDraft({ numbers: { chatMax: 99999, row: 12, insW: 700, sideW: 9999, ghost: 1 }, colors: { dark: { canvas: 'red', text: '#FFF', ghost: '#000000' } } }, now);
  assert.deepEqual(d, draft({ numbers: { insW: 700, row: 12 }, dark: { text: '#fff' } }));
  assert.deepEqual(cleanDraft(null, now), emptyDraft());
});

test('ui values: a draft is copied, not shared', () => {
  const a = draft({ dark: { text: '#ffffff' } }), b = copyDraft(a);
  b.colors.dark.text = '#000000';
  assert.equal(a.colors.dark.text, '#ffffff');
  assert.equal(numberOf(a, 'chatMax'), 720);
});

const press = (p: object) => ({ type: 'keyDown', key: '0', code: 'Digit0', shift: false, control: true, meta: false, alt: true, ...p });
test('ui values: Ctrl+Alt+0 resets, its auto-repeat does nothing more', () => {
  assert.equal(uiResetKey(press({}), 'win32'), 'reset');
  assert.equal(uiResetKey(press({ code: 'Numpad0', key: 'Insert' }), 'linux'), 'reset');
  assert.equal(uiResetKey(press({ key: 'Process' }), 'win32'), 'reset');
  assert.equal(uiResetKey(press({ repeat: true }), 'win32'), 'eat');
  assert.equal(uiResetKey(press({ control: false, meta: true, key: 'º' }), 'darwin'), 'reset');
});

test('ui values: other keys pass, a character typed with AltGr+0 too', () => {
  assert.equal(uiResetKey(press({ key: '}' }), 'win32'), 'pass');
  for (const p of [{ alt: false }, { control: false }, { shift: true }, { meta: true }, { type: 'keyUp' }, { code: 'KeyO', key: 'o' }]) assert.equal(uiResetKey(press(p), 'win32'), 'pass', JSON.stringify(p));
  assert.equal(uiResetKey(press({}), 'darwin'), 'pass');
});
