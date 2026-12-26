import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { imeKey } from '../src/shared/ime';

test('ime: a key is the input method\'s while it composes, and when it ends the text with key code 229', () => {
  assert.equal(imeKey({ isComposing: true, keyCode: 13 }), true);
  assert.equal(imeKey({ isComposing: false, keyCode: 229 }), true);
  assert.equal(imeKey({ isComposing: false, keyCode: 13 }), false);
  assert.equal(imeKey({}), false);
});

test('ime: the window and the quick window ask the one check, not the event', () => {
  const dir = path.resolve('src/renderer');
  const own = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
    .filter((f) => /\.isComposing|keyCode\s*[!=]==?\s*229/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(own, []);
});
