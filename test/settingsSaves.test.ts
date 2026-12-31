import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SettingsSaves } from '../src/shared/settingsSaves';
import { StateSender } from '../src/shared/stateSync';
import type { AppState } from '../src/shared/types';

const state = (settings: object) => ({ settings, repos: [] }) as unknown as AppState;
const old = state({ theme: 'dark', fontSize: 13 });

test('settingsSaves: a state from before a save keeps what is being saved, and its other settings', () => {
  const s = new SettingsSaves();
  s.begin({ theme: 'ocean' });
  const got = s.over(old, 4);
  assert.deepEqual(got.settings, { theme: 'ocean', fontSize: 13 });
  assert.equal(got.repos, old.repos);
  assert.equal(old.settings.theme, 'dark', 'the state that came is not changed');
});

test('settingsSaves: after the answer an older state is still covered, and the first newer one counts as it is', () => {
  const s = new SettingsSaves();
  s.saved(s.begin({ theme: 'ocean' }), 5);
  assert.equal(s.over(old, 5).settings.theme, 'ocean');
  const newer = state({ theme: 'sand' });
  assert.equal(s.over(newer, 6), newer);
  assert.equal(s.over(old, 7), old, 'the save is over');
});

test('settingsSaves: of two saves under way the later value counts, and each ends on its own', () => {
  const s = new SettingsSaves();
  const a = s.begin({ theme: 'ocean', fontSize: 15 });
  s.begin({ theme: 'sand' });
  assert.deepEqual(s.over(old, 1).settings, { theme: 'sand', fontSize: 15 });
  s.saved(a, 1);
  assert.deepEqual(s.over(old, 2).settings, { theme: 'sand', fontSize: 13 });
});

test('settingsSaves: a save that failed covers nothing', () => {
  const s = new SettingsSaves();
  s.failed(s.begin({ theme: 'ocean' }));
  assert.equal(s.over(old, 1), old);
});

test('settingsSaves: the sender tells the number of its last message', () => {
  const sender = new StateSender();
  assert.equal(sender.last, 0);
  assert.equal(sender.full(old).seq, sender.last);
  assert.equal(sender.next(old).seq, sender.last);
});
