import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armSure, endSure, settleSure } from '../src/renderer/ui/sure';

test('sure: Escape takes a showing ask back once', () => {
  let shown = true;
  armSure('memo', () => shown, () => { shown = false; });
  assert.equal(endSure(), true);
  assert.equal(shown, false);
  assert.equal(endSure(), false);
});

test('sure: an ask put back elsewhere does not take the next Escape', () => {
  let shown = true;
  let cleared = 0;
  armSure('merge', () => shown, () => { cleared++; });
  shown = false;
  assert.equal(endSure(), false);
  assert.equal(cleared, 0);
});

test('sure: a new ask takes the pending one back first', () => {
  let a = true;
  armSure('memo', () => a, () => { a = false; });
  armSure('merge', () => true, () => {});
  assert.equal(a, false);
  settleSure('merge');
});

test("sure: settling one owner leaves another owner's ask pending", () => {
  let shown = true;
  armSure('merge', () => shown, () => { shown = false; });
  settleSure('rollback');
  assert.equal(endSure(), true);
  assert.equal(shown, false);
});

test('sure: an answered ask is not taken back', () => {
  let cleared = 0;
  armSure('bot-remove', () => true, () => { cleared++; });
  settleSure('bot-remove');
  assert.equal(endSure(), false);
  assert.equal(cleared, 0);
});
