import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CanUseTool, PermissionMode } from '@anthropic-ai/claude-agent-sdk';
import { AgentSession } from '../src/main/agents/session';

// Settings live in a temp folder: a Claude account and an Ollama server. No Claude Code process is started.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-mode-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [
    { id: 'c1', label: 'Claude', kind: 'login', plan: 'team' },
    { id: 'o1', label: 'GPU box', kind: 'login', plan: 'team', provider: 'ollama', tokenEnc: '', ollama: { url: 'http://gpu:11434', models: [{ id: 'qwen3-coder:30b', ctx: 262144 }], version: '0.40.0', checkedAt: null } },
  ],
}));

const approve: CanUseTool = async (_name, input) => ({ behavior: 'allow', updatedInput: input, updatedPermissions: [{ type: 'setMode', mode: 'auto', destination: 'session' }] });

function session(accountId: string, model: string, permissionMode?: PermissionMode) {
  return new AgentSession({ label: 'S', model, cwd: tmp, systemAppend: '', accountId, resume: null, canUseTool: approve, permissionMode }, {});
}

async function answer(s: AgentSession) {
  return s.options().canUseTool!('ExitPlanMode', {}, { signal: new AbortController().signal, toolUseID: 't1' } as Parameters<CanUseTool>[2]);
}

/** The modes a live session was switched to. */
function live(s: AgentSession) {
  const modes: string[] = [];
  (s as unknown as { q: unknown }).q = { setPermissionMode: async (m: string) => { modes.push(m); } };
  return modes;
}

test('session mode: an Ollama session runs auto as acceptEdits with auto mode off, so its tool calls reach the app (T-0399)', async () => {
  const s = session('o1', 'qwen3-coder:30b');
  const o = s.options();
  assert.equal(o.permissionMode, 'acceptEdits');
  assert.equal((o.settings as Record<string, unknown>).disableAutoMode, 'disable');
  const r = await answer(s);
  assert.deepEqual((r as { updatedPermissions?: unknown[] }).updatedPermissions, [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]);
});

test('session mode: a plan-first Ollama session stays in plan mode, without auto mode under it', () => {
  const o = session('o1', 'qwen3-coder:30b', 'plan').options();
  assert.equal(o.permissionMode, 'plan');
  assert.equal((o.settings as Record<string, unknown>).disableAutoMode, 'disable');
});

test('session mode: a Claude session keeps auto mode and its safety check', async () => {
  const s = session('c1', 'claude-opus-5-5');
  const o = s.options();
  assert.equal(o.permissionMode, 'auto');
  assert.equal('disableAutoMode' in (o.settings as object), false);
  const r = await answer(s);
  assert.deepEqual((r as { updatedPermissions?: unknown[] }).updatedPermissions, [{ type: 'setMode', mode: 'auto', destination: 'session' }]);
});

test('session mode: switching a live session to auto switches an Ollama one to acceptEdits and a Claude one to auto', async () => {
  const o = session('o1', 'qwen3-coder:30b', 'plan');
  const om = live(o);
  await o.setMode('auto');
  assert.deepEqual(om, ['acceptEdits']);
  assert.equal(o.cfg.permissionMode, 'auto', 'the session keeps the mode it was asked for');
  const c = session('c1', 'claude-opus-5-5', 'plan');
  const cm = live(c);
  await c.setMode('auto');
  assert.deepEqual(cm, ['auto']);
});

test('session mode: the mode follows the account the session runs on now, as after a move', () => {
  const s = session('c1', 'claude-opus-5-5');
  assert.equal(s.options().permissionMode, 'auto');
  s.cfg.accountId = 'o1';
  assert.equal(s.options().permissionMode, 'acceptEdits');
  assert.equal((s.options().settings as Record<string, unknown>).disableAutoMode, 'disable');
});
