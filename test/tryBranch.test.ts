import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAppRepo, overlaps, previewEnv, previewSettings, tryRef } from '../src/shared/tryBranch';

const app = { name: 'oh-my-agent-ide', url: 'https://github.com/wool0826/oh-my-agent-ide.git' };
const other = { name: 'web', url: 'https://github.com/o/web' };
const task = (o: Partial<Parameters<typeof tryRef>[0]> = {}) => ({ kind: 'code' as const, repo: 'oh-my-agent-ide', branch: 'agent/t-1', prUrl: null, prState: null, ...o });

test('tryBranch: only this app\'s repository counts, by name or by remote', () => {
  assert.equal(isAppRepo(app), true);
  assert.equal(isAppRepo({ name: 'ide', url: 'git@github.com:me/oh-my-agent-ide.git' }), true);
  assert.equal(isAppRepo(other), false);
});

test('tryBranch: a task with a branch tries the branch; a merged PR tries its merge commit', () => {
  assert.deepEqual(tryRef(task(), [app]), { kind: 'branch', branch: 'agent/t-1' });
  assert.deepEqual(tryRef(task({ prUrl: 'https://github.com/o/oh-my-agent-ide/pull/9', prState: 'MERGED' }), [app]),
    { kind: 'merged', prUrl: 'https://github.com/o/oh-my-agent-ide/pull/9', branch: 'agent/t-1' });
});

test('tryBranch: no try for other repositories, tasks without a branch or tasks that are not code', () => {
  assert.equal(tryRef(task({ repo: 'web' }), [app, other]), null);
  assert.equal(tryRef(task({ branch: null }), [app]), null);
  assert.equal(tryRef(task({ kind: 'other' }), [app]), null);
  assert.equal(tryRef(task(), []), null);
});

test('tryBranch: the preview keeps the look and none of the accounts, tokens or the bot', () => {
  const real = { language: 'ko', theme: 'light', fontSize: 15, home: '/real', accounts: [{ id: 'a' }], telegramTokenEnc: 'x', jiraTokenEnc: 'y', telegram: { bot: 1 }, background: true };
  const s = previewSettings(real, '/try/home');
  assert.equal(s.language, 'ko');
  assert.equal(s.theme, 'light');
  assert.equal(s.fontSize, 15);
  assert.equal(s.home, '/try/home');
  assert.deepEqual(s.accounts, []);
  assert.equal(s.background, false);
  for (const k of ['telegramTokenEnc', 'jiraTokenEnc', 'telegram']) assert.equal(k in s, false, k);
});

test('tryBranch: the preview runs fake agents on its own folders, without test, data or sign-in variables', () => {
  const base = {
    PATH: '/bin', OMA_DATA_DIR: '/real', OMA_HOME: '/h', ELECTRON_RUN_AS_NODE: '1', NODE_TEST_CONTEXT: 'child', OMA_E2E_GH: 'g',
    GH_TOKEN: 'a', GITHUB_TOKEN: 'b', ANTHROPIC_API_KEY: 'c', CLAUDE_CODE_OAUTH_TOKEN: 'd', OPENAI_API_KEY: 'e', CODEX_HOME: 'f', GH_CONFIG_DIR: '/real/gh',
  };
  const env = previewEnv(base, { data: '/try/data', gh: '/try/gh', claude: '/try/claude' }, 'T-1');
  assert.deepEqual(env, { PATH: '/bin', OMA_DATA_DIR: '/try/data', OMA_FAKE_AGENT: '1', OMA_PREVIEW: 'T-1', GH_CONFIG_DIR: '/try/gh', CLAUDE_CONFIG_DIR: '/try/claude' });
});

test('tryBranch: a preview folder that is or holds the real data overlaps it', () => {
  assert.equal(overlaps('C:\\Users\\me\\AppData\\oma', 'c:/users/me/appdata/oma/'), true);
  assert.equal(overlaps('/home/me/x/data/try', '/home/me/x/data'), true);
  assert.equal(overlaps('/home/me', '/home/me/x/data'), true);
  assert.equal(overlaps('/home/me/x/worktrees/r/.try/T-1/data', '/home/me/x/data'), false);
  assert.equal(overlaps('/home/me/x/data2', '/home/me/x/data'), false);
});
