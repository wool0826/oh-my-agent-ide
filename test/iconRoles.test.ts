import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ICONS, iconBox } from '../src/shared/icons';
import { ICON_ALIAS, VIEW_ICON } from '../src/shared/iconRoles';

test('icon roles: the toolbar tabs draw the icon of their view', () => {
  const html = fs.readFileSync('src/renderer/index.html', 'utf8');
  const tabs = [...html.matchAll(/<button role="tab" data-v="([a-z]+)"[^>]*><svg class="sym vic" aria-hidden="true"><use href="#([a-z0-9-]+)"/g)];
  // Monitor has no tab: it opens from the top bar's chip.
  assert.deepEqual(tabs.map((m) => m[1]), ['chat', 'worker', 'bots', 'repo', 'memory', 'board']);
  for (const m of tabs) assert.equal(m[2], VIEW_ICON[m[1] as keyof typeof VIEW_ICON], m[1]);
});

test('icon roles: every view icon and every alias target is a shape of its own', () => {
  for (const id of [...Object.values(VIEW_ICON), ...Object.values(ICON_ALIAS)]) {
    assert.ok(ICONS[id], id);
    assert.ok(!ICON_ALIAS[id], `${id} is itself an alias`);
  }
});

test('icon roles: no two ids draw the same shape unless one is an alias', () => {
  const seen = new Map<string, string>();
  const twins: string[] = [];
  for (const [id, i] of Object.entries(ICONS)) {
    if (ICON_ALIAS[id]) continue;
    const key = `${iconBox(i)}|${i.body}`;
    if (seen.has(key)) twins.push(`${seen.get(key)} = ${id}`);
    else seen.set(key, id);
  }
  assert.deepEqual(twins, []);
});

test('icon roles: one meaning an icon: Board, Memory and sleep no longer borrow another feature\'s icon', () => {
  const html = fs.readFileSync('src/renderer/index.html', 'utf8');
  assert.notEqual(VIEW_ICON.board, 's-side-q');
  assert.notEqual(VIEW_ICON.memory, 's-mark');
  assert.match(html, /id="sleep-btn"[^>]*><svg aria-hidden="true"><use href="#s-power"\/>/);
});
