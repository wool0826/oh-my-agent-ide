import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAUDE_COMPACT_RESERVE, COMPACT_MIN_GROWTH, WORKER_COMPACT_DEFAULT, WORKER_COMPACT_SIZES, WORKER_TASK_COMPACT, cleanWorkerCompact, kTokens, modelWindow, workerCompactAt, workerWindow } from '../src/shared/context';
import { cleanSettings, defaultSettings, typedValue } from '../src/shared/settingsTable';

const pc = { platform: 'win32', home: 'D:/oma' };

test('context: the sizes on offer hold 256K exactly, the default, and end at what a 1M window allows', () => {
  assert.deepEqual(WORKER_COMPACT_SIZES.map(kTokens), ['150K', '175K', '256K', '400K', '600K', '967K']);
  assert.ok(WORKER_COMPACT_SIZES.includes(256_000));
  assert.equal(WORKER_COMPACT_DEFAULT, 175_000);
  assert.equal(workerWindow(WORKER_COMPACT_SIZES[WORKER_COMPACT_SIZES.length - 1], 'claude'), 1_000_000);
});

test('context: the lowest size leaves room above the compaction before a task and above a freshly compacted Worker', () => {
  assert.ok(WORKER_COMPACT_SIZES[0] > WORKER_TASK_COMPACT + COMPACT_MIN_GROWTH);
  assert.ok(WORKER_COMPACT_SIZES[0] >= 68_000 * 2);
});

test('context: a stored size is put on the nearest one on offer, and one that cannot be read on the default', () => {
  assert.deepEqual([1, 100_000, 256_000, '256000', 260_000, 5_000_000].map(cleanWorkerCompact), [150_000, 150_000, 256_000, 256_000, 256_000, 967_000]);
  assert.deepEqual([undefined, null, '', 'big', NaN, Infinity, 0, -5, {}].map(cleanWorkerCompact), Array(9).fill(WORKER_COMPACT_DEFAULT));
});

test('context: the setting is cleaned with the others, and a picked segment is read as its number', () => {
  const s = defaultSettings(pc);
  assert.equal(s.workerCompactAt, WORKER_COMPACT_DEFAULT);
  assert.equal(cleanSettings({ ...s, workerCompactAt: 9e9 }, pc).workerCompactAt, 967_000);
  assert.equal(typedValue('workerCompactAt', '256000', s, 'win32'), 256_000);
});

test('context: a Claude Worker is compacted at the picked size, or at what its model allows when that is less', () => {
  for (const picked of WORKER_COMPACT_SIZES) assert.equal(workerCompactAt({ picked, provider: 'claude' }), picked);
  assert.equal(workerCompactAt({ picked: 256_000, provider: 'claude', modelWindow: 200_000 }), 200_000 - CLAUDE_COMPACT_RESERVE);
  assert.equal(workerCompactAt({ picked: 150_000, provider: 'claude', modelWindow: 200_000 }), 150_000);
});

test('context: a Worker at work shows the limit of the process it runs in, not a size picked since', () => {
  assert.equal(workerCompactAt({ picked: 400_000, provider: 'claude', running: 208_000 }), 175_000);
  assert.equal(workerCompactAt({ picked: 400_000, provider: 'claude', running: 208_000, modelWindow: 200_000 }), 167_000);
});

test("context: a model's own window is known once it was smaller than asked for, and stands when less is asked for", () => {
  assert.equal(modelWindow(null, 208_000, 208_000), null);
  assert.equal(modelWindow(null, 200_000, 208_000), 200_000);
  assert.equal(modelWindow(200_000, 183_000, 183_000), 200_000);
  assert.equal(modelWindow(200_000, 208_000, 208_000), null, 'another model runs now');
});

test('context: an Ollama Worker keeps the default size or its smaller context, whatever is picked', () => {
  const at = (ctx: number | null) => workerCompactAt({ picked: 600_000, provider: 'ollama', ctx });
  assert.equal(workerWindow(600_000, 'ollama'), WORKER_COMPACT_DEFAULT + CLAUDE_COMPACT_RESERVE);
  assert.deepEqual([at(1_000_000), at(131_072)], [175_000, 131_072 - CLAUDE_COMPACT_RESERVE]);
});

test('context: no limit is named where none holds: Codex, and an Ollama model with a small or unknown context', () => {
  assert.equal(workerCompactAt({ picked: 256_000, provider: 'chatgpt' }), null);
  for (const ctx of [32_768, 64_000, 99_999, null]) assert.equal(workerCompactAt({ picked: 256_000, provider: 'ollama', ctx }), null);
});
