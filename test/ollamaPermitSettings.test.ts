import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSettings, saveSettings } from '../src/main/settings';

// An Ollama account's permission setting as settings.json holds it after a restart (T-0403).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-permit-'));
process.env.OMA_DATA_DIR = tmp;
const file = path.join(tmp, 'settings.json');
const server = { url: 'http://gpu:11434', models: [{ id: 'qwen3-coder:30b', ctx: 65536 }], version: '0.40.0', checkedAt: null };
fs.writeFileSync(file, JSON.stringify({
  accounts: [
    { id: 'o1', label: 'GPU', provider: 'ollama', kind: 'login', ollama: server, ollamaPermit: 'safe' },
    { id: 'o2', label: 'Box', provider: 'ollama', kind: 'login', ollama: server, ollamaPermit: 'bypass' },
    { id: 'c1', label: 'Team', provider: 'claude', kind: 'token', tokenEnc: 'enc:x', ollamaPermit: 'all' },
  ],
}));

test('ollamaPermit: an Ollama account keeps its permission setting through a load and a save', () => {
  const s = loadSettings();
  assert.deepEqual(s.accounts.map((a) => a.ollamaPermit), ['safe', undefined, undefined]);
  saveSettings();
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { accounts: { id: string; ollamaPermit?: string }[] };
  assert.deepEqual(saved.accounts.map((a) => [a.id, a.ollamaPermit]), [['o1', 'safe'], ['o2', undefined], ['c1', undefined]]);
});
