import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stylesheet } from '../scripts/stylesheet.mjs';
import { LIGHTS_FRAME_H, LIGHTS_SPAN, STRIP_H, cleanSlot, cleanTheme, lightsBox, lightsPosition, windowButtons, windowColors } from '../src/shared/theme';

const read = (p: string) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

test('an unknown stored theme is dark', () => {
  assert.equal(cleanTheme('light'), 'light');
  assert.equal(cleanTheme('system'), 'system');
  assert.equal(cleanTheme('dark'), 'dark');
  assert.equal(cleanTheme('sepia'), 'dark');
  assert.equal(cleanTheme(undefined), 'dark');
});

test('theme: built-in and custom theme ids are kept', () => {
  assert.equal(cleanTheme('dark-modern'), 'dark-modern');
  assert.equal(cleanTheme('hc-light'), 'hc-light');
  assert.equal(cleanTheme('c-1'), 'dark');
  assert.equal(cleanTheme('c-1', ['c-1']), 'c-1');
});

test('theme: a system slot is a theme, never system itself', () => {
  assert.equal(cleanSlot('system', [], 'light'), 'light');
  assert.equal(cleanSlot('nope', [], 'dark'), 'dark');
  assert.equal(cleanSlot('dark-modern', [], 'light'), 'light');
  assert.equal(cleanSlot('sand', [], 'dark'), 'dark');
  assert.equal(cleanSlot('c-abc', [{ id: 'c-abc', type: 'hc-light' }], 'light'), 'c-abc');
  assert.equal(cleanSlot('sand', [], 'light'), 'sand');
});

test('the window backdrop matches the page canvas of each look', () => {
  assert.equal(windowColors('dark').background, '#131316');
  assert.equal(windowColors('light').background, '#ececf0');
  assert.notEqual(windowColors('dark').symbol, windowColors('light').symbol);
});

test("theme: the window backdrop and caption symbols follow the theme's tokens", () => {
  assert.deepEqual(windowColors('dark', { 'bg-canvas': '#1f1f1f', 'text-secondary': '#9d9d9d' }), { background: '#1f1f1f', symbol: '#9d9d9d' });
  assert.equal(windowButtons('win32', 'dark', 1, { 'text-secondary': '#9d9d9d' }).symbolColor, '#9d9d9d');
});

test("strip: the caption buttons are as tall as the top strip", () => {
  for (const os of ['win32', 'linux']) for (const look of ['dark', 'light'] as const) assert.equal(windowButtons(os, look).height, STRIP_H, `${os}, ${look}`);
  assert.match(read('src/renderer/tokens.css'), new RegExp(`^  --toolbar-h: ${STRIP_H}px;$`, 'm'));
});

test("strip: the traffic lights sit on the strip's middle line, as far from the left edge as from the top", () => {
  const p = lightsPosition();
  assert.deepEqual(p, { x: 21, y: 21 });
  assert.equal(p.y + LIGHTS_FRAME_H / 2, STRIP_H / 2);
  // The CI Mac (macOS 26) reported 104×58 at (22, 22): the frames are 60 wide and 14 high.
  assert.deepEqual({ w: 2 * 22 + LIGHTS_SPAN, h: 2 * 22 + LIGHTS_FRAME_H }, { w: 104, h: 58 });
  assert.deepEqual(lightsBox(), { w: 102, h: STRIP_H });
});

test('strip: the traffic lights follow the page zoom, and a bad zoom keeps the usual place', () => {
  assert.deepEqual(lightsPosition(1.25), { x: 28, y: 28 });
  assert.deepEqual(lightsPosition(1.2 ** -0.5), { x: 19, y: 19 });
  for (const bad of [0, -1, Number.NaN, Infinity]) assert.deepEqual(lightsPosition(bad), lightsPosition(), String(bad));
});

test('strip: macOS reports the lights box with `true`, never a height beside the position (electron#49183)', () => {
  const main = read('src/main/index.ts');
  assert.match(main, /titleBarOverlay: mac \? true : windowButtons\(/);
  assert.match(main, /trafficLightPosition: mac \? lightsPosition\(\) : undefined/);
  // Never back to the system's own place (null), which sits against the corner in the 56 strip.
  assert.doesNotMatch(main, /setWindowButtonPosition\(null\)|hiddenInset/);
  // Before the window reports, the page keeps the box at that position clear.
  const css = stylesheet().split('\r').join('');
  assert.ok(css.includes(`--win-box-x: env(titlebar-area-x, ${lightsBox().w}px);`));
  // The margin inside the box is half of what it is taller than the lights' frames.
  assert.ok(css.includes(`(var(--win-box-h) - ${LIGHTS_FRAME_H}px) / 2`));
});

test("strip: the caption buttons take the look's colour over nothing of their own", () => {
  assert.deepEqual(windowButtons('win32', 'light'), { height: STRIP_H, color: '#00000000', symbolColor: windowColors('light').symbol });
  assert.deepEqual(windowButtons('linux', 'dark'), { height: STRIP_H, color: '#00000000', symbolColor: windowColors('dark').symbol });
});

test("strip: the window's buttons follow the page zoom, so their hover fill stays inside the strip", () => {
  // Ctrl+- once is zoom level -0.5: a factor of 1.2^-0.5.
  assert.equal(windowButtons('win32', 'dark', 1.2 ** -0.5).height, 51);
  assert.equal(windowButtons('win32', 'dark', 1.2 ** 0.5).height, 61);
  assert.equal(windowButtons('linux', 'dark', 1.25).height, 70);
  for (const bad of [0, -1, Number.NaN, Infinity]) assert.equal(windowButtons('win32', 'dark', bad).height, STRIP_H, String(bad));
});

test("strip: only the strip's two ends read the box the window reports, and the left sidebar is below the strip", () => {
  const css = stylesheet().split('\r').join('');
  const readers = css.split('\n').filter((l) => !l.trimStart().startsWith('/*') && l.includes('env(titlebar-area-'));
  assert.equal(readers.length, 2, readers.join('\n'));
  assert.ok(readers[0].startsWith('.platform-darwin:not(.fullscreen) { --win-box-x: '), readers[0]);
  // Both ends' controls sit on the reported box's middle line: the main strip and Settings' one alike.
  assert.match(readers[0], /--strip-shift: clamp\(/);
  assert.match(css, /^\.toolbar \{[^}]*padding: max\(0px, var\(--strip-shift\)\) var\(--strip-end\) max\(0px, calc\(-1 \* var\(--strip-shift\)\)\) var\(--strip-start\);/m);
  assert.match(css, /^\.stopbar \{[^}]*padding: max\(0px, var\(--strip-shift\)\) 0 max\(0px, calc\(-1 \* var\(--strip-shift\)\)\);/m);
  assert.ok(readers[1].startsWith('.platform-win32, .platform-linux { --strip-end: '), readers[1]);
  assert.match(css, /^\.sidebar \{ grid-row: 2; /m);
  assert.match(css, /^\.toolbar \{ grid-row: 1; grid-column: 1 \/ -1; /m);
  // Nothing is left of the rules that laid things out around the lights.
  assert.doesNotMatch(css, /--lights-|\.lights\b/);
});
