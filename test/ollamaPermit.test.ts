import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPermit, effectivePermit, permitPasses, runsChecks, safeShell, unsurePermit } from '../src/shared/ollamaPermit';

const bash = (command: string) => ({ command });

test('ollamaPermit: a stored or passed value is one of ask, safe and all, else null', () => {
  assert.deepEqual(['ask', 'safe', 'all', 'bypass', undefined, 3].map(cleanPermit), ['ask', 'safe', 'all', null, null, null]);
});

test('ollamaPermit: the task\'s choice wins over the account\'s, and ask is the default', () => {
  assert.equal(effectivePermit('all', 'safe'), 'all');
  assert.equal(effectivePermit(undefined, 'safe'), 'safe');
  assert.equal(effectivePermit(null, undefined), 'ask');
  assert.equal(effectivePermit('junk', 'junk'), 'ask');
});

test('ollamaPermit: ask lets nothing through without a card', () => {
  assert.equal(permitPasses('ask', 'Bash', bash('git status')), false);
  assert.equal(permitPasses('ask', 'WebSearch', {}), false);
});

test('ollamaPermit: safe lets reads and read-only shell lines through', () => {
  for (const cmd of ['git status', 'git log --oneline -5 | head', 'ls src && cat package.json', 'rg foo src', 'gh pr view 12']) {
    assert.equal(permitPasses('safe', 'Bash', bash(cmd)), true, cmd);
  }
  assert.equal(permitPasses('safe', 'PowerShell', bash('Get-ChildItem src | Select-Object -First 5')), true);
  assert.equal(permitPasses('safe', 'WebSearch', { query: 'x' }), true);
});

test('ollamaPermit: safe lets a project\'s tests, lint and build through', () => {
  for (const cmd of ['npm test', 'npm run lint', 'npm run typecheck && npm run build', 'pnpm test:unit', 'yarn lint', 'npx tsc --noEmit', 'node --test dist/a.mjs', 'pytest -q', 'python -m pytest tests', 'go test ./...', 'cargo check', 'dotnet test']) {
    assert.equal(permitPasses('safe', 'Bash', bash(cmd)), true, cmd);
  }
});

test('ollamaPermit: safe still asks for writes, other programs, downloads and lines it cannot read', () => {
  for (const cmd of ['rm -rf dist', 'git push origin main', 'git commit -m x', 'npm install', 'npm run deploy', 'npx -y cowsay hi', 'npx create-app x', 'git status > out.txt', 'curl https://x.y', 'npm test; rm -rf .', 'bash -c "$X"']) {
    assert.equal(permitPasses('safe', 'Bash', bash(cmd)), false, cmd);
  }
  for (const cmd of ['npx eslint --fix src', 'npx prettier --write .', 'cargo fmt', 'go build -o /usr/local/bin/x', 'go test -exec ./run.sh', 'pytest -p evil', 'npx jest --config=../x.js', 'tsc --outDir /tmp/x', 'eslint --fix-dry-run src']) {
    assert.equal(permitPasses('safe', 'Bash', bash(cmd)), false, cmd);
  }
  // A read outside the session's folders reaches the app only because Claude Code asks about it: it still asks.
  assert.equal(permitPasses('safe', 'Read', { file_path: '/home/u/.ssh/id_rsa' }), false);
  assert.equal(permitPasses('safe', 'WebFetch', { url: 'https://x.y/?q=secret' }), false);
  assert.equal(permitPasses('safe', 'Write', { file_path: '/home/u/.bashrc' }), false);
  assert.equal(permitPasses('safe', 'mcp__bot-x__send', {}), false);
});

test('ollamaPermit: all lets every call through but questions, plan reviews and always-ask rules', () => {
  assert.equal(permitPasses('all', 'Bash', bash('rm -rf dist')), true);
  assert.equal(permitPasses('all', 'WebFetch', { url: 'https://x.y' }), true);
  assert.equal(permitPasses('all', 'AskUserQuestion', {}), false);
  assert.equal(permitPasses('all', 'ExitPlanMode', {}), false);
  assert.equal(permitPasses('all', 'Bash', bash('git push --force'), true), false);
  assert.equal(permitPasses('safe', 'Bash', bash('git status'), true), false);
});

test('ollamaPermit: on a Claude account only a call auto mode was unsure about passes, with that card off (T-0717)', () => {
  assert.equal(unsurePermit('unsure', false), 'all');
  assert.equal(unsurePermit('unsure', true), 'ask');
  for (const c of ['rule', 'blocked', 'cc', 'noAuto'] as const) assert.equal(unsurePermit(c, false), 'ask', c);
  assert.equal(permitPasses(unsurePermit('unsure', false), 'AskUserQuestion', {}), false);
});

test('ollamaPermit: a check command is named by its program and subcommand only', () => {
  assert.equal(runsChecks({ prog: 'go', name: 'go', args: ['run', 'main.go'] }), false);
  assert.equal(runsChecks({ prog: 'cargo', name: 'cargo', args: ['test'] }), true);
  assert.equal(runsChecks({ prog: 'npm', name: 'npm', args: ['lint'] }), false);
  assert.equal(safeShell('npm test', 'Read'), false);
});
