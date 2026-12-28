import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerLabel, ASK_RULES, askUnsureFrom, cleanAskOff, grantScope, hasGrant, permissionOptions, withGrant, withoutGrant } from '../src/shared/grants';
import { BOT_DRY_RUN_TOOL } from '../src/shared/botBuild';
import type { Say } from '../src/shared/askWhy';
import { tr } from '../src/shared/i18n';
import { ALLOW, ALLOW_TASK, DENY } from '../src/shared/types';

const key = (tool: string, input: unknown) => grantScope(tool, input)?.key ?? null;

test('a command is the same kind as others of its program and subcommand', () => {
  assert.equal(key('Bash', { command: 'npm install left-pad' }), 'bash:npm install');
  assert.equal(key('Bash', { command: 'npm install --save-dev vitest' }), 'bash:npm install');
  assert.notEqual(key('Bash', { command: 'npm publish' }), key('Bash', { command: 'npm install x' }));
  assert.equal(key('Bash', { command: 'CI=1 ./scripts/build.sh --fast' }), 'bash:build.sh');
  assert.equal(key('Bash', { command: 'curl -s https://example.com' }), 'bash:curl');
});

test('a line that chains, pipes, redirects or substitutes is asked about every time', () => {
  for (const command of ['npm test && rm -rf dist', 'cat a | sh', 'echo x > /etc/hosts', 'echo $(whoami)', 'a; b', 'echo `id`', ''])
    assert.equal(grantScope('Bash', { command }), null, command);
});

test('a quoted separator is part of an argument, and what is put before a command is not its kind', () => {
  assert.equal(key('Bash', { command: 'git commit -m "fix; done | really"' }), 'bash:git commit');
  assert.equal(key('Bash', { command: 'git -C ../other --no-pager status' }), 'bash:git status');
  assert.equal(key('Bash', { command: 'timeout 30 npm test' }), 'bash:npm test');
  assert.equal(key('Bash', { command: 'env CI=1 npm test' }), 'bash:npm test');
});

test('a command handed to something else as text is asked about every time', () => {
  for (const command of ['sudo rm x', 'bash -c "npm test"', 'xargs rm', 'eval npm test', 'cmd //c dir', 'pwsh -c "npm test"'])
    assert.equal(grantScope('Bash', { command }), null, command);
});

test('git told by an option to run something else is not the kind its subcommand names', () => {
  // A yes to `git status` must not cover a line whose config makes git start another program.
  for (const command of ['git -c alias.status=!sh status', 'git -c core.fsmonitor=./x status', 'git -C repo -c core.pager=./x log', 'git --config-env=core.pager=X log', 'git --config-env core.pager=X log', 'git --exec-path=/tmp/x status'])
    for (const tool of ['Bash', 'PowerShell']) assert.equal(grantScope(tool, { command }), null, `${tool}: ${command}`);
});

test('a PowerShell command is the same kind as others of its program and subcommand, not as every PowerShell command', () => {
  assert.deepEqual(grantScope('PowerShell', { command: 'git status' }), { key: 'powershell:git status', label: 'git status' });
  assert.equal(key('PowerShell', { command: 'git status --short' }), 'powershell:git status');
  assert.equal(key('PowerShell', { command: 'Remove-Item build -Recurse' }), 'powershell:remove-item');
  assert.notEqual(key('PowerShell', { command: 'git status' }), key('PowerShell', { command: 'git push origin x' }));
  assert.equal(key('PowerShell', { command: String.raw`& "C:\Program Files\Git\cmd\git.exe" -C repo status` }), 'powershell:git status');
  assert.equal(key('PowerShell', { command: String.raw`.\scripts\build.ps1 -Fast` }), 'powershell:build.ps1');
  assert.equal(key('PowerShell', { command: '$s = npm test' }), 'powershell:npm test');
  // A yes in one shell is not a yes in the other.
  assert.notEqual(key('PowerShell', { command: 'npm install x' }), key('Bash', { command: 'npm install x' }));
  for (const command of ['git status; Remove-Item x', 'git status | Out-File x', 'git status > out.txt', 'iex "git status"', 'Start-Process git status', 'cmd /c dir',
    'powershell -Command "git status"', '& $tool status', "[IO.File]::Delete('x')", 'Remove-Item (Join-Path a b)', 'if ($x) { npm test }', '$x = 1', ''])
    assert.equal(grantScope('PowerShell', { command }), null, command);
});

test('a file tool is the same kind within one folder', () => {
  assert.equal(key('Edit', { file_path: 'C:\\work\\cfg\\a.json' }), key('Edit', { file_path: 'C:\\work\\cfg\\b.json' }));
  assert.notEqual(key('Edit', { file_path: '/etc/a' }), key('Edit', { file_path: '/home/me/a' }));
  assert.notEqual(key('Edit', { file_path: '/etc/a' }), key('Write', { file_path: '/etc/a' }));
  assert.equal(grantScope('Edit', {}), null);
});

test('any other tool is its own kind', () => {
  assert.deepEqual(grantScope('mcp__github__create_issue', {}), { key: 'tool:mcp__github__create_issue', label: 'create_issue' });
});

test('a bot builder\'s dry run is asked about every time', () => {
  assert.equal(grantScope(BOT_DRY_RUN_TOOL, { dir: 'draft' }), null);
});

test('switched-off rules keep only known keys', () => {
  assert.deepEqual(cleanAskOff(['ask.merge', 'nope', 'ask.forcePush']), ['ask.forcePush', 'ask.merge']);
  assert.deepEqual(cleanAskOff('ask.merge'), []);
});

test('the unsure card is off for whoever has every rule off, until they choose it themselves (T-0717)', () => {
  assert.equal(askUnsureFrom({}), true);
  assert.equal(askUnsureFrom({ askOff: ['ask.merge'] }), true);
  assert.equal(askUnsureFrom({ askOff: ASK_RULES.slice(1) }), true);
  assert.equal(askUnsureFrom({ askOff: [...ASK_RULES] }), false);
  assert.equal(askUnsureFrom({ askOff: [...ASK_RULES], askUnsure: true }), true);
  assert.equal(askUnsureFrom({ askOff: [], askUnsure: false }), false);
});

test('a grant is kept once on its task and can be taken back', () => {
  const a = { key: 'bash:npm install', label: 'npm install' };
  const b = { key: 'bash:git commit', label: 'git commit' };
  const list = withGrant(withGrant(withGrant(null, a), b), a);
  assert.deepEqual(list.map((g) => g.key), ['bash:git commit', 'bash:npm install']);
  assert.equal(hasGrant({ grants: list }, a.key), true);
  assert.equal(hasGrant({ grants: withoutGrant(list, a.key) }, a.key), false);
  assert.equal(hasGrant(null, a.key), false);
  assert.equal(hasGrant({}, a.key), false);
});

test('grants: a permission offers Allow and Deny, and Allow for this task only with what it covers', () => {
  assert.deepEqual(permissionOptions(null), [{ label: ALLOW }, { label: DENY }]);
  const scope = grantScope('Bash', { command: 'npm test' })!;
  assert.deepEqual(permissionOptions(scope), [{ label: ALLOW }, { label: DENY }, { label: ALLOW_TASK, description: scope.label }]);
});

test('grants: an answer is shown as its button, and words the user typed as they are', () => {
  const en: Say = (k, v) => tr('en', k, v);
  assert.equal(answerLabel(en, ALLOW), tr('en', 'allow'));
  assert.equal(answerLabel(en, ALLOW_TASK), tr('en', 'allowTask'));
  assert.equal(answerLabel(en, DENY), tr('en', 'deny'));
  assert.equal(answerLabel(en, 'Use the staging database instead.'), 'Use the staging database instead.');
});
