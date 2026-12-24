import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampWidth, DRAWER_BELOW, fitWidths, INS_RAIL_W, keyWidth, MAIN_MIN, maxWidth, narrowLayout, PANELS, parseWidth, RAIL_BELOW, RAIL_W, revealInPanel } from '../src/shared/panelWidth';

const wide = { winW: 1600, sideMin: false, insMin: false };
const def = { side: PANELS.side.def, ins: PANELS.ins.def };

test('parseWidth: a stored number is kept within limits; anything else is the default', () => {
  assert.equal(parseWidth('side', '300'), 300);
  assert.equal(parseWidth('side', '300.6'), 301);
  assert.equal(parseWidth('side', '20'), PANELS.side.min);
  assert.equal(parseWidth('side', '9999'), PANELS.side.max);
  // The right sidebar has no maximum of its own (T-0563): the window narrows it (fitWidths).
  assert.equal(parseWidth('ins', '1440'), 1440);
  for (const raw of [null, undefined, '', 'wide', 'NaN']) {
    assert.equal(parseWidth('side', raw), PANELS.side.def, String(raw));
    assert.equal(parseWidth('ins', raw), PANELS.ins.def, String(raw));
  }
});

test('fitWidths: a wide window shows the chosen widths', () => {
  assert.deepEqual(fitWidths({ side: 320, ins: 400 }, wide), { side: 320, ins: 400 });
  assert.deepEqual(fitWidths({ side: 10, ins: 5000 }, { ...wide, winW: 2000 }), { side: PANELS.side.min, ins: 2000 - RAIL_W - PANELS.side.min - MAIN_MIN });
});

test('fitWidths: a narrow window narrows the right sidebar first, then the left, never below their minimums', () => {
  // Just above the width where the right sidebar becomes a drawer.
  const l = { winW: 1200, sideMin: false, insMin: false };
  assert.deepEqual(fitWidths({ side: 300, ins: 500 }, l), { side: 300, ins: 1200 - RAIL_W - 300 - MAIN_MIN });
  assert.deepEqual(fitWidths({ side: 480, ins: 640 }, l), { side: 1200 - RAIL_W - PANELS.ins.min - MAIN_MIN, ins: PANELS.ins.min });
  // Smaller than both minimums and the main area: the panels stop at their minimums.
  assert.deepEqual(fitWidths({ side: 480, ins: 640 }, { ...l, winW: 600 }), { side: PANELS.side.min, ins: PANELS.ins.min });
  const shown = fitWidths(def, l);
  assert.ok(l.winW - RAIL_W - shown.side - shown.ins >= MAIN_MIN);
});

test('fitWidths: a collapsed panel gives its room to the other and keeps its own width', () => {
  const l = { winW: 1000, sideMin: true, insMin: false };
  assert.deepEqual(fitWidths({ side: 480, ins: 640 }, l), { side: 480, ins: 1000 - RAIL_W - MAIN_MIN });
  assert.deepEqual(fitWidths({ side: 480, ins: 640 }, { ...l, sideMin: false, insMin: true }), { side: 1000 - RAIL_W - MAIN_MIN, ins: 640 });
});

test('fitWidths and maxWidth leave the rail of the right sidebar its column, open or put away', () => {
  const l = { winW: 1300, sideMin: false, insMin: false, insRail: true };
  assert.deepEqual(fitWidths({ side: 300, ins: 500 }, l), { side: 300, ins: 1300 - RAIL_W - 300 - INS_RAIL_W - MAIN_MIN });
  assert.equal(maxWidth('side', def, { ...l, insMin: true }), Math.min(PANELS.side.max, 1300 - RAIL_W - INS_RAIL_W - MAIN_MIN));
  assert.equal(maxWidth('ins', def, l), 1300 - RAIL_W - def.side - INS_RAIL_W - MAIN_MIN);
});

test('maxWidth: the right sidebar and the viewer go as wide as the window lets them beside a 480 px main area (T-0563)', () => {
  const at = (winW: number) => ({ winW, sideMin: false, insMin: false, insRail: true });
  assert.deepEqual([1440, 1920, 2560].map((w) => maxWidth('ins', def, at(w))), [620, 1100, 1740]);
  // The left sidebar keeps its own maximum on a wide window, and gives way to the main area on a small one.
  assert.deepEqual([1440, 1920, 2560].map((w) => maxWidth('side', def, at(w))), [480, 480, 480]);
  assert.equal(maxWidth('side', def, at(1200)), 1200 - RAIL_W - def.ins - INS_RAIL_W - 480);
  // A width dragged out on a wide window: on a smaller one it is narrowed, and the main area keeps its 480.
  for (const w of [1140, 1200, 1440, 1920]) {
    const s = fitWidths({ side: def.side, ins: 1740 }, at(w));
    assert.equal(w - 2 * RAIL_W - s.side - s.ins, 480, String(w));
  }
});

test('INS_RAIL_W and RAIL_W are the width tokens.css gives the rails of both sidebars', () => {
  const css = fs.readFileSync('src/renderer/tokens.css', 'utf8');
  const px = (name: string) => Number(new RegExp(`--${name}: ([0-9]+)px;`).exec(css)?.[1]);
  assert.equal(INS_RAIL_W, px('control-lg') + 2 * px('space-6') + px('panel-inset'));
  assert.equal(RAIL_W, INS_RAIL_W);
  assert.equal(PANELS.side.def, px('sidebar-w'));
});

test('maxWidth and clampWidth leave the main area its minimum beside the other panel', () => {
  const l = { winW: 1200, sideMin: false, insMin: false };
  assert.equal(maxWidth('side', def, l), 1200 - RAIL_W - def.ins - MAIN_MIN);
  assert.equal(maxWidth('ins', def, l), 1200 - RAIL_W - def.side - MAIN_MIN);
  assert.equal(maxWidth('side', def, wide), PANELS.side.max);
  assert.equal(maxWidth('ins', def, { ...l, insMin: true }), 1200 - RAIL_W - def.side - MAIN_MIN);
  assert.equal(maxWidth('side', def, { ...l, insMin: true }), PANELS.side.max);
  // Never below the minimum, even when the window has no room.
  assert.equal(maxWidth('side', def, { ...l, winW: 500 }), PANELS.side.min);
  assert.equal(clampWidth('side', 900, def, l), 1200 - RAIL_W - def.ins - MAIN_MIN);
  assert.equal(clampWidth('side', 50, def, l), PANELS.side.min);
  assert.equal(clampWidth('ins', 330.4, def, l), 330);
  assert.equal(clampWidth('ins', 300, def, l), PANELS.ins.min);
});

test('keyWidth: arrows move the handle, Shift moves it further, Home and End go to the limits', () => {
  assert.equal(keyWidth('side', 'ArrowRight', false, 272, def, wide), 288);
  assert.equal(keyWidth('side', 'ArrowLeft', true, 272, def, wide), 208);
  // The right sidebar's handle is on its left edge: moving it right narrows the panel.
  assert.equal(keyWidth('ins', 'ArrowRight', false, 344, def, wide), 328);
  assert.equal(keyWidth('ins', 'ArrowLeft', false, 344, def, wide), 360);
  assert.equal(keyWidth('side', 'ArrowLeft', true, PANELS.side.min, def, wide), PANELS.side.min);
  assert.equal(keyWidth('side', 'Home', false, 300, def, wide), PANELS.side.min);
  assert.equal(keyWidth('ins', 'End', false, 300, def, { ...wide, winW: 2000 }), 2000 - RAIL_W - def.side - MAIN_MIN);
  assert.equal(keyWidth('ins', 'End', false, 300, def, wide), 1600 - RAIL_W - def.side - MAIN_MIN);
  assert.equal(keyWidth('ins', 'End', false, 300, def, { winW: 1200, sideMin: false, insMin: false }), 1200 - RAIL_W - def.side - MAIN_MIN);
  assert.equal(keyWidth('side', 'Enter', false, 300, def, wide), null);
  assert.equal(keyWidth('side', 'ArrowUp', false, 300, def, wide), null);
});

test('narrowLayout: the right sidebar is a drawer below 1100, the left one a rail below 960 (I1)', () => {
  assert.deepEqual(narrowLayout(1320), { drawer: false, rail: false });
  assert.deepEqual(narrowLayout(DRAWER_BELOW), { drawer: false, rail: false });
  assert.deepEqual(narrowLayout(DRAWER_BELOW - 1), { drawer: true, rail: false });
  assert.deepEqual(narrowLayout(RAIL_BELOW - 1), { drawer: true, rail: true });
  // With the drawer, the chat keeps MAIN_MIN beside the left sidebar down to the rail width, and beside the rail below it.
  for (const winW of [RAIL_BELOW, DRAWER_BELOW - 1]) {
    const shown = fitWidths(def, { winW, sideMin: false, insMin: true });
    assert.ok(winW - RAIL_W - shown.side >= MAIN_MIN, String(winW));
  }
  // The window's minimum width (main/index.ts) still leaves the chat its minimum beside the rail.
  assert.ok(760 - RAIL_W >= MAIN_MIN);
});

test('revealInPanel: an open right sidebar shows the card a jump scrolls to and flashes', () => {
  assert.equal(revealInPanel({ insMin: false, drawer: false }), true);
});

test('revealInPanel: a closed right sidebar beside the main area is not scrolled to, so the window does not slide', () => {
  assert.equal(revealInPanel({ insMin: true, drawer: false }), false);
});

test('revealInPanel: a drawer, open or closed, keeps the highlight as before', () => {
  assert.equal(revealInPanel({ insMin: false, drawer: true }), true);
  assert.equal(revealInPanel({ insMin: true, drawer: true }), true);
});
