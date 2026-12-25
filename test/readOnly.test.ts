import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOnlyGate, shellReadOnly } from '../src/shared/readOnly';

const ok = (cmd: string, tool = 'Bash') => shellReadOnly(cmd, tool) === null;

test('readOnly: tools that read, ask or report pass; tools that write and tools nobody listed are refused', () => {
  for (const t of ['Read', 'Glob', 'Grep', 'WebFetch', 'TodoWrite', 'AskUserQuestion', 'Task', 'mcp__oma__tell_dispatcher', 'mcp__oma__step_done']) assert.equal(readOnlyGate(t, {}, null), null, t);
  for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Monitor', 'Artifact', 'mcp__oma__bot_dry_run', 'mcp__oma__propose_bot', 'mcp__github__create_issue', 'mcp__claude_ai_Docs__write', 'SomeNewTool']) {
    assert.match(readOnlyGate(t, {}, null)!.deny, /report only/, t);
  }
});

test('readOnly: a bot server\'s tool passes only when it is on and its server marks it read-only', () => {
  const read = new Map([['sentry', new Set(['list_issues'])]]);
  assert.equal(readOnlyGate('mcp__bot-sentry__list_issues', {}, read), null);
  assert.match(readOnlyGate('mcp__bot-sentry__resolve_issue', {}, read)!.deny, /not a read-only tool of this bot/);
  assert.ok(readOnlyGate('mcp__bot-sentry__list_issues', {}, null));
});

test('readOnly: shell lines that only read pass, in bash and PowerShell', () => {
  for (const c of [
    'git status', 'git log --oneline -5', 'git diff origin/main...HEAD -- src', 'git -C ../repo show HEAD:README.md', 'git branch -a', 'git branch --contains abc',
    'git tag --list "v1*"', 'git remote -v', 'git config --get user.name', 'git stash list',
    'gh pr view 12 --json title', 'gh pr checks 12', 'gh run view 5 --log-failed', 'gh issue list --label bug', 'gh api repos/o/r/pulls', 'gh search prs "fix"', 'gh repo view', 'sort -u a.txt', 'uniq -c a.txt', 'rg -n --hidden foo',
    'ls -la src | grep ts | wc -l', 'cat a.txt && head -3 b.txt', 'rg "TODO" src', 'find . -name "*.ts"', 'git log 2>&1 | head', 'grep x a.txt > /dev/null', 'cd src; ls',
  ]) assert.ok(ok(c), c);
  for (const c of ['Get-ChildItem -Recurse | Select-String foo', 'Get-Content a.txt | Select-Object -First 5', 'git status; gh pr list']) assert.ok(ok(c, 'PowerShell'), c);
});

test('readOnly: git and gh writes are refused', () => {
  for (const c of [
    'git commit -m x', 'git add .', 'git push origin HEAD', 'git fetch origin', 'git switch -c b', 'git checkout -- a.txt', 'git reset --hard', 'git stash',
    'git branch new-branch', 'git branch -D old', 'git tag v1', 'git remote add x url', 'git config user.name x', 'git diff --output=patch.txt', 'git grep -O foo',
    'gh pr create --fill', 'gh pr merge 3', 'gh pr comment 3 -b hi', 'gh issue close 4', 'gh api -X POST repos/o/r/issues', 'gh api repos/o/r/issues -f title=x',
    'gh api -iX DELETE repos/o/r/git/refs/heads/x', 'gh api -if title=x repos/o/r/issues', 'gh api $O repos/o/r/issues', 'gh api --$O repos/o/r/issues',
    'gh api graphql -F query=@q.graphql', 'gh run download 5', 'gh repo clone o/r', 'gh label create x',
    "git -c core.pager='rm -rf x' log", 'git --exec-path=/x log', 'git -c diff.external=x diff',
  ]) assert.ok(!ok(c), c);
});

test('readOnly: shell writes, unknown programs and lines it cannot read are refused', () => {
  for (const c of [
    'echo hi > a.txt', 'cat a >> b', 'ls | tee out.txt', 'rm -rf dist', 'mkdir x', 'touch a', 'sed -i s/a/b/ f', 'npm install', 'npm test', 'node -e "1"',
    'find . -name x -delete', 'find . -exec rm {} ;', 'sort -o out.txt in.txt',
    'sort -uo out.txt in.txt', 'sort --compress-program=x a', 'rg --pre ./run.sh foo', 'rg --hostname-bin=x foo', 'uniq in.txt out.txt', 'file -C -m magic', 'date -s 12:00', 'sudo ls', 'xargs cat', 'ls $(rm -rf x)', 'bash -c "git push"', 'curl https://x', 'xargs rm', '',
  ]) assert.ok(!ok(c), c);
  for (const c of ['Set-Content a.txt x', 'Remove-Item a', 'Get-ChildItem | ForEach-Object { Remove-Item $_ }', 'Out-File a.txt', "iex 'git push'"]) assert.ok(!ok(c, 'PowerShell'), c);
  assert.match(readOnlyGate('Bash', { command: 'git commit -m x' }, null)!.deny, /git commit -m is not a read-only command/);
  assert.equal(readOnlyGate('Bash', { command: 'git status' }, null), null);
});
