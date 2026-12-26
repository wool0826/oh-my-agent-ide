// What lies over the window: which layer is on top, and what Back and Forward do with the open ones (shared/layers.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navLayers, openLayers, type Layer, type LayerKind } from '../src/shared/layers';

const layer = (name: string, kind: LayerKind, open = true): Layer => ({ name, kind, open: () => open, close: () => {} });
const names = (ls: Layer[]) => ls.map((l) => l.name);
const step = (ls: Layer[], dir: 'back' | 'forward') => {
  const r = navLayers(ls, dir);
  return { hanging: names(r.hanging), cover: r.cover?.name ?? null, go: r.go };
};

test('layers: the top one is first, whatever order the files loaded in', () => {
  const all = [
    layer('settings', 'sheet'), layer('list', 'menu'), layer('find', 'bar'), layer('palette', 'palette'), layer('dialog', 'dialog'),
    layer('resources', 'popup'), layer('usage', 'float'), layer('settings-ask', 'ask'),
  ];
  const order = ['palette', 'list', 'resources', 'dialog', 'usage', 'settings-ask', 'settings', 'find'];
  assert.deepEqual(names(openLayers(all)), order);
  assert.deepEqual(names(openLayers([...all].reverse())), order);
});

test('layers: two of one kind go by name', () => {
  assert.deepEqual(names(openLayers([layer('menu', 'menu'), layer('colour', 'menu'), layer('list', 'menu')])), ['colour', 'list', 'menu']);
});

test('layers: a closed one does not count', () => {
  assert.deepEqual(openLayers([layer('dialog', 'dialog', false)]), []);
  assert.deepEqual(names(openLayers([layer('palette', 'palette', false), layer('find', 'bar')])), ['find']);
});

test('layers: a menu over a dialog, and the colour picker over Settings, are what closes first (T-0636)', () => {
  assert.equal(openLayers([layer('dialog', 'dialog'), layer('menu', 'menu')])[0].name, 'menu');
  assert.equal(openLayers([layer('settings', 'sheet'), layer('colour', 'menu')])[0].name, 'colour');
});

test('layers: Back and Forward close what hangs on the screen, and the screen moves', () => {
  const open = [layer('away', 'popup'), layer('usage', 'float'), layer('list', 'menu')];
  for (const dir of ['back', 'forward'] as const) assert.deepEqual(step(open, dir), { hanging: ['list', 'away', 'usage'], cover: null, go: true });
});

test('layers: Back closes only the top layer that covers the screen; Forward waits for it', () => {
  const open = [layer('settings', 'sheet'), layer('settings-ask', 'ask'), layer('list', 'menu')];
  assert.deepEqual(step(open, 'back'), { hanging: ['list'], cover: 'settings-ask', go: false });
  assert.deepEqual(step(open, 'forward'), { hanging: ['list'], cover: null, go: false });
  assert.deepEqual(step([layer('dialog', 'dialog'), layer('palette', 'palette')], 'back'), { hanging: [], cover: 'palette', go: false });
});

test('layers: the find bar stays with its screen on Back and Forward', () => {
  assert.deepEqual(step([layer('find', 'bar')], 'back'), { hanging: [], cover: null, go: true });
});
