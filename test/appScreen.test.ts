import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureName, cleanSnapshot, oldCaptures, screenText } from '../src/shared/appScreen';

test('appScreen: keeps only the allowed fields of the page\'s report, and only the layout keys it stores', () => {
  const s = cleanSnapshot({
    view: 'worker', worker: 'W-1', workerOpen: true, workerTab: 'changes', task: 'T-9', pair: { worker: 'W-2', tab: 'chat', left: true },
    repo: null, memory: 'repos/oma.md', decision: 'not an id!', inspectorTab: 'inbox', settings: 'remote', theme: 'dark', token: 'secret-token',
    page: { w: 1200.4, h: 800, dpr: 1.25, scrollW: 1300 },
    regions: [{ id: 'chat-ins', x: 900.123, y: 56, w: 300, h: 744 }, { x: 1 }],
    open: [{ id: 'dlg', kind: 'dlg  pub', label: 'Remove me@example.com' }],
    stored: { 'oma.insW': '320', 'oma.diffLayout': 'split', 'oma.quick.recent': '["my prompt"]', 'oma.telegram': 'x' },
  });
  assert.equal(s?.view, 'worker');
  assert.equal(s?.task, 'T-9');
  assert.deepEqual(s?.pair, { worker: 'W-2', tab: 'chat' });
  assert.equal(s?.decision, null);
  assert.equal(s?.settings, 'remote');
  assert.ok(!JSON.stringify(s).includes('secret-token'));
  assert.deepEqual(s?.page, { w: 1200.4, h: 800, dpr: 1.25, scrollW: 1300 });
  assert.deepEqual(s?.regions, [{ id: 'chat-ins', x: 900.12, y: 56, w: 300, h: 744 }]);
  assert.equal(s?.memory, 'repos/oma.md');
  // A dialog goes by its kind only: its title can hold an account.
  assert.deepEqual(s?.open, [{ id: 'dlg', kind: 'dlg pub' }]);
  for (const memory of ['C:\\Users\\me\\notes.md', '/home/me/x.md', '../x.md']) assert.equal(cleanSnapshot({ memory })?.memory, null);
  assert.deepEqual(s?.stored, { 'oma.insW': 320, 'oma.diffLayout': 'split' });
  assert.equal(cleanSnapshot(null), null);
});

test('appScreen: captures are named by time and only the newest are kept', () => {
  const at = new Date('2026-12-19T03:04:05.006Z');
  assert.equal(captureName(at), 'screen-20261219-030405-006.png');
  const names = ['screen-20261219-030405-006.png', 'screen-20261218-000000-000.png', 'screen-20261219-000000-000.png', 'notes.txt'];
  assert.deepEqual(oldCaptures(names, 2), ['screen-20261218-000000-000.png']);
});

test('appScreen: the answer gives the picture\'s path, or why there is none, then the state', () => {
  const win = { x: 0, y: 0, w: 1200, h: 800, maximized: false, fullScreen: false, minimized: true, focused: false, zoom: 1 };
  const text = screenText(null, 'the window is minimized', win, null);
  assert.match(text, /^No picture: the window is minimized\.\n/);
  assert.deepEqual(JSON.parse(text.split('\n').slice(1).join('\n')), { window: win, ui: 'the page did not answer' });
  assert.match(screenText('C:\\h\\captures\\s.png', null, win, null), /^Picture: C:\\h\\captures\\s\.png/);
});
