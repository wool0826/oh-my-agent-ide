// recall opens memory files and searches, the same for the Dispatcher and Workers on both providers (T-0670).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { RECALL_FILES_MAX, RECALL_SCHEMA, RECALL_SHAPE, recall } from '../src/main/agents/recall';
import { workerCodexTools } from '../src/main/agents/workerTools';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-recall-'));
process.env.OMA_DATA_DIR = tmp;
const home = path.join(tmp, 'home');
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home, language: 'en', accounts: [] }));
const put = (rel: string, text: string) => {
  const f = path.join(home, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
put('memory/preferences/ui.md', '# Preferences: ui\n> Screens. Read before one.\n\n- Icons only. _(2026-12-01)_\n');
put('memory/repos/app/tests.md', '# app: tests\n> Checks. Read before tests.\n\n- Own port for each flow. _(2026-12-01)_\n');
put('memory/tasks/2026-12.md', '# Tasks\n\n- T-0001 drew the icons. _(2026-12-01)_\n');
put('memory/.moved.md', '# Moved entries\n\n- preferences.md abc\n');
put('secret.md', 'not memory');

test('recall: opens the files the index names, several at once, and a line number from a search does not matter', () => {
  const r = recall({ files: ['preferences/ui.md', 'repos/app/tests.md:4'] }, [], 8);
  assert.match(r, /^preferences\/ui\.md:\n# Preferences: ui\n> Screens[\s\S]*- Icons only\./);
  assert.match(r, /\n\nrepos\/app\/tests\.md:\n[\s\S]*Own port for each flow/);
});

test('recall: a folder lists its files with what they hold', () => {
  assert.equal(recall({ files: ['repos/app/'] }, [], 8), 'Files in repos/app/:\n- repos/app/tests.md: Checks. Read before tests.');
  const all = recall({ files: ['/'] }, [], 8);
  assert.match(all, /preferences\/ui\.md/);
  assert.doesNotMatch(all, /tasks|\.moved/);
});

test('recall: nothing outside the memory folder, hidden in it or kept as a record is opened', () => {
  for (const f of ['../secret.md', 'preferences/../../secret.md', path.join(home, 'secret.md'), '.moved.md', '.git/config.md', 'repos/none.md']) {
    const r = recall({ files: [f] }, [], 8);
    assert.match(r, /no such/, f);
    assert.doesNotMatch(r, /not memory|abc/, f);
  }
  assert.match(recall({ files: ['tasks/2026-12.md'] }, [], 8), /Search them with query/);
});

test('recall: a search still works alone and with files, and neither is asked for again', () => {
  assert.match(recall({ query: 'icons' }, [], 8), /\[ide\] preferences\/ui\.md:4 - Icons only/);
  assert.match(recall({ files: ['repos/app/tests.md'], query: 'icons' }, [], 8), /Own port[\s\S]*\[ide\] /);
  assert.match(recall({ query: 'zebra' }, [], 8), /Nothing relevant/);
  assert.match(recall({}, [], 8), /Give files to open, or a query/);
});

test('recall: Claude Code and Codex Workers get the same tool', async () => {
  assert.deepEqual(Object.keys(RECALL_SHAPE), Object.keys(RECALL_SCHEMA.properties));
  assert.equal(z.object(RECALL_SHAPE).safeParse({ files: Array(RECALL_FILES_MAX + 1).fill('a.md') }).success, false);
  const codex = workerCodexTools(null, () => '', () => '').find((x) => x.name === 'recall')!;
  assert.equal(codex.inputSchema, RECALL_SCHEMA);
  assert.match(String(await codex.run({ files: ['preferences/ui.md'] })), /Icons only/);
});
