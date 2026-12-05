import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EvItem } from '../src/shared/chatEvents';
import { chipSplit } from '../src/shared/workPane';

const ev = (id: string, k?: string, kind = 'event'): EvItem => ({ id, ts: '2026-12-04T10:00:00Z', kind, ...(k ? { ev: { k } as EvItem['ev'] } : {}) });

test('workPane: a chip takes the calm events; failures and errors stay rows', () => {
  const { calm, need } = chipSplit([ev('a', 'merged'), ev('b', 'failed'), ev('c', 'started'), ev('d', undefined, 'error')]);
  assert.deepEqual(calm.map((c) => c.id), ['a', 'c']);
  assert.deepEqual(need.map((c) => c.id), ['b', 'd']);
});

test('workPane: the start of a new conversation stays a row in the thread', () => {
  const { calm, need } = chipSplit([ev('a', 'merged'), ev('b', 'cleared')]);
  assert.deepEqual([calm.map((c) => c.id), need.map((c) => c.id)], [['a'], ['b']]);
});
