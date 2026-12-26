import test from 'node:test';
import assert from 'node:assert/strict';
import { capsHtml, dlgHeadHtml, menuHeadHtml, menuRowHtml, popCloses, SURE_MS, toastLife, toastSpot, TOAST_ACTION_MS, TOAST_MS } from '../src/shared/popup';

test('popup: a shortcut is drawn as one cap per key', () => {
  assert.equal(capsHtml('Ctrl+Shift+E'), '<kbd class="kc"><b>Ctrl</b><b>Shift</b><b>E</b></kbd>');
  assert.equal(capsHtml('Esc'), '<kbd class="kc"><b>Esc</b></kbd>');
  assert.equal(capsHtml(''), '');
});

test('popup: a menu row puts the icon first, then the label, the tag, the quiet text and the keys', () => {
  const html = menuRowHtml({ label: 'Open <here>', icon: '<svg class="mi"></svg>', action: 'open', attrs: ' data-id="W-1"', tag: '<small class="mtag">Default</small>', sub: 'main', key: 'Ctrl+O', close: true });
  assert.equal(html, '<button type="button" class="menu-item" role="menuitem" data-action="open" data-id="W-1" data-close>'
    + '<svg class="mi"></svg><span>Open &lt;here&gt;</span><small class="mtag">Default</small><small>main</small><kbd class="kc"><b>Ctrl</b><b>O</b></kbd></button>');
});

test('popup: a row that can be the chosen one says so for its role and ends with the tick', () => {
  const tick = '<svg class="tick"></svg>';
  assert.match(menuRowHtml({ label: 'Dark', role: 'option', checked: true, tick }), /role="option" aria-selected="true".*<span>Dark<\/span><svg class="tick"><\/svg><\/button>$/);
  assert.match(menuRowHtml({ label: 'Team', role: 'menuitemradio', checked: false, tick }), /role="menuitemradio" aria-checked="false"/);
  assert.doesNotMatch(menuRowHtml({ label: 'Rename', tick }), /tick|aria-checked|aria-selected/);
});

test('popup: a dangerous or unavailable row is marked on the button', () => {
  assert.match(menuRowHtml({ label: 'Remove', danger: true }), /class="menu-item is-danger"/);
  assert.match(menuRowHtml({ label: 'Move up', disabled: true }), / disabled>/);
});

test('popup: a menu header is a quiet label over its value', () => {
  assert.equal(menuHeadHtml('Spent & used', '<b>$1.20</b>'), '<div class="menu-hd"><small>Spent &amp; used</small><b>$1.20</b></div>');
});

test('popup: a dialog header names its title and keeps the tools and the close button at the far end', () => {
  assert.equal(dlgHeadHtml({ id: 't', title: 'Remove "A"?', lead: '<i></i>' }), '<header class="pp-hd"><i></i><h2 id="t">Remove &quot;A&quot;?</h2></header>');
  // A dialog with a header of its own look (the shot viewer, C19) adds a class and keeps the parts.
  assert.equal(dlgHeadHtml({ id: 't', title: 'a.png', cls: 'shot-bar' }), '<header class="pp-hd shot-bar"><h2 id="t">a.png</h2></header>');
  assert.equal(dlgHeadHtml({ id: 't', title: 'shot.png', meta: '2 / 3', tools: '<a></a>', close: '<b></b>', mono: true }),
    '<header class="pp-hd"><h2 id="t" class="mono">shot.png</h2><small>2 / 3</small><span class="gap"></span><a></a><b></b></header>');
});

test('popup: a press outside closes, a press inside or on the owner does not', () => {
  assert.equal(popCloses({ type: 'pointerdown', inside: false, onOwner: false }), true);
  assert.equal(popCloses({ type: 'pointerdown', inside: true, onOwner: false }), false);
  assert.equal(popCloses({ type: 'pointerdown', inside: false, onOwner: true }), false);
});

test('popup: a scroll closes only when it moves the owner, and a resize closes all but a popup that follows its owner', () => {
  assert.equal(popCloses({ type: 'scroll', inside: false, movesOwner: true }), true);
  assert.equal(popCloses({ type: 'scroll', inside: true, movesOwner: true }), false);
  assert.equal(popCloses({ type: 'scroll', inside: false, movesOwner: false }), false);
  assert.equal(popCloses({ type: 'resize' }), true);
  assert.equal(popCloses({ type: 'resize', follows: false }), true);
  assert.equal(popCloses({ type: 'resize', follows: true }), false);
});

test('popup: an error toast stays, one with an action lasts longer than a plain one', () => {
  assert.equal(toastLife(true, false), 0);
  assert.equal(toastLife(true, true), 0);
  assert.equal(toastLife(false, false), TOAST_MS);
  // A two-step button waits as long as an Undo toast, on every screen (C2).
  assert.equal(SURE_MS, TOAST_ACTION_MS);
  assert.equal(toastLife(false, true), TOAST_ACTION_MS);
  assert.ok(TOAST_ACTION_MS > TOAST_MS);
});

test('popup: toasts stand a gap above the composer, centred on its column', () => {
  assert.deepEqual(toastSpot({ w: 1200, h: 800 }, { top: 700, left: 300, right: 900 }, null, 12, 840), { bottom: 112, left: 600, width: 840 });
});

test('popup: toasts stand above an open decisions tray, not over its buttons', () => {
  assert.deepEqual(toastSpot({ w: 1200, h: 800 }, { top: 700, left: 300, right: 900 }, { top: 420, left: 300, right: 900 }, 12, 840), { bottom: 392, left: 600, width: 840 });
});

test('popup: without a composer in sight the toasts keep the place the stylesheet gives them', () => {
  assert.equal(toastSpot({ w: 1200, h: 800 }, null, null, 12, 840), null);
});

test('popup: toasts over a composer near the edge of the window are only as wide as keeps them inside it', () => {
  assert.equal(toastSpot({ w: 1200, h: 800 }, { top: 700, left: 800, right: 1180 }, null, 12, 840)?.width, 396);
});
