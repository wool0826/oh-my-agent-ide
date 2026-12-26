import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tr } from '../src/shared/i18n';
import type { Say } from '../src/shared/askWhy';
import { BRIEF_KEEP, briefLine, briefText, cardBrief, descParts, repeatsLine, lastWords, needsGuess, tidyBrief, withGuess, dispatcherBrief, permissionBrief, riskyBrief, shellBrief } from '../src/shared/brief';
import { alwaysAskRule } from '../src/main/agents/permissions';

const en: Say = (k, v) => tr('en', k, v);
const ko: Say = (k, v) => tr('ko', k, v);
const kinds = (b: { tags?: { kind: string }[] }) => (b.tags ?? []).map((x) => x.kind);

test('brief: a line keeps the first sentence without Markdown or its full stop', () => {
  assert.equal(briefLine('**Remove** the `split` mode. Then keep the rest.'), 'Remove the split mode');
  assert.equal(briefLine('  one\n  line  '), 'one line');
  assert.equal(briefLine(null), '');
});

test('brief: a field is kept whole as plain text, with every sentence of its first paragraph', () => {
  assert.equal(briefText('**Two** sentences here. And `one` more.\n\nNot this.'), 'Two sentences here. And one more');
  const long = 'y'.repeat(100);
  const b = tidyBrief({ what: long, why: 'Needed now. Then more.', risk: '', out: 'o'.repeat(100), tags: [{ kind: 'rule', label: 'r'.repeat(80) }] });
  assert.deepEqual([b.what, b.why, b.out], [long, 'Needed now. Then more', 'o'.repeat(100)]);
  assert.ok(b.tags![0].label!.length <= 32);
});

test('brief: only a runaway field is cut, at BRIEF_KEEP with an ellipsis', () => {
  const b = tidyBrief({ what: 'x'.repeat(2000), why: '', risk: '' });
  assert.equal(b.what.length, BRIEF_KEEP);
  assert.ok(b.what.endsWith('…'));
});

test('brief: git and PowerShell commands read as plain words with their risk class', () => {
  assert.deepEqual(shellBrief(ko, 'Bash', { command: 'git status --short' }), { what: '변경 파일 확인', tags: ['read'], known: true });
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'npm install --no-audit --no-fund' }), { what: 'Install dependencies', tags: ['network', 'write'], known: true });
  const rm = shellBrief(ko, 'PowerShell', { command: 'Remove-Item -Recurse -Force .\\dist, .\\node_modules\\.cache' });
  assert.equal(rm.what, 'dist · node_modules/.cache 삭제');
  assert.deepEqual(rm.tags, ['delete']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'gh api -X DELETE repos/o/r/git/refs/heads/x' }).tags, ['delete', 'network']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git push origin --delete agent/t-1' }).tags, ['delete', 'network']);
});

test('brief: a here-document written with cat is a file write, its body not read', () => {
  const b = shellBrief(en, 'Bash', { command: "cat > \"$TEMP/x/perm.py\" <<'PYEOF'\nimport os\nos.remove('a')\nPYEOF" });
  assert.equal(b.what, 'Write x/perm.py');
  assert.deepEqual(b.tags, ['write']);
});

test('brief: a > inside quotes is no write, a redirect on any line or without a space is', () => {
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git commit -m "a > b"' }).tags, ['write']);
  assert.equal(shellBrief(en, 'Bash', { command: 'git commit -m "a > b"' }).what, 'Commit changes');
  assert.deepEqual(shellBrief(en, 'Bash', { command: "git log --format='%h > %s'" }).tags, ['read']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git status 2>&1' }).tags, ['read']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'ls>out.txt' }).tags, ['write']);
  assert.equal(shellBrief(en, 'Bash', { command: 'cd src\necho hi > ../d.txt' }).what, 'Write ../d.txt');
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'cd src\ngit diff > ../d.patch' }).tags, ['write']);
});

test('brief: find -delete, a hard reset, a restore and a dropped stash are deletes', () => {
  for (const command of ['find . -name "*.log" -delete', 'find dist -exec rm -rf {} +', 'git reset --hard origin/main', 'git restore src/a.ts', 'git checkout -- .', 'git stash drop']) {
    assert.deepEqual(shellBrief(en, 'Bash', { command }).tags, ['delete'], command);
  }
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git reset HEAD~1' }).tags, ['write']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'find . -name "*.ts"' }).tags, ['read']);
});

test('brief: sed -i, tee and a saved download write files; a bare git branch only lists', () => {
  assert.deepEqual(shellBrief(en, 'Bash', { command: "sed -i 's/a/b/' src/a.ts" }), { what: 'Write src/a.ts', tags: ['write'], known: true });
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'echo hi | tee notes.md' }).tags, ['write']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'curl -o x.zip https://example.com/x.zip' }).tags, ['network', 'write']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'curl https://example.com/x' }).tags, ['network']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git branch' }).tags, ['read']);
  assert.deepEqual(shellBrief(en, 'Bash', { command: 'git branch feature' }).tags, ['write']);
});

test('brief: a command the table does not know uses Claude Code\'s description, else a warning to read it', () => {
  assert.equal(shellBrief(en, 'Bash', { command: 'frobnicate --all', description: 'Rebuild the frob index.' }).what, 'Rebuild the frob index');
  const none = shellBrief(ko, 'PowerShell', { command: 'Invoke-Frob -All' });
  assert.equal(none.what, '설명 없음 · 원문 확인');
  assert.deepEqual(none.tags, ['unknown']);
  assert.equal(none.known, false);
});

test('brief: a permission keeps its plan step on its own row, why it was asked, and an always-ask rule first as a badge', () => {
  const steps = [{ title: 'Rebase on main', doneAt: 'x' }, { title: 'Push the branch', doneAt: null }];
  const input = { command: 'git push --force origin feature' };
  const b = permissionBrief(ko, { tool: 'Bash', input, rule: alwaysAskRule('Bash', input, []), steps, asked: 'Always asked.' });
  assert.deepEqual([b.what, b.why, b.step, b.asked], ['원격에 푸시', '', '1/2 · Push the branch', 'Always asked']);
  assert.deepEqual(b.tags, [{ kind: 'rule', label: tr('ko', 'ask.forcePush'), tip: tr('ko', 'risk.forcePush') }, { kind: 'network' }]);
  assert.equal(riskyBrief(b), true);
  assert.equal(needsGuess(b), true);
});

test('brief: a two-part shell description is the why and the expected result', () => {
  const input = { command: 'npx playwright install chromium', description: 'e2e needs the Chromium build that is not installed -> downloads about 300 MB to the Playwright cache.' };
  const b = permissionBrief(en, { tool: 'Bash', input, said: 'Something else entirely.' });
  assert.deepEqual([b.why, b.out], ['e2e needs the Chromium build that is not installed', 'downloads about 300 MB to the Playwright cache']);
  assert.equal(needsGuess(b), false);
  assert.deepEqual(descParts('Why → what'), { why: 'Why', out: 'what' });
  assert.equal(descParts('Rebuild the frob index.'), null);
  // A command the table does not know is named by what it changes.
  assert.equal(shellBrief(en, 'Bash', { command: 'frob --all', description: 'The index is stale -> rebuilds the frob index' }).what, 'rebuilds the frob index');
});

test('brief: without a description the why is the Worker\'s last paragraph, two sentences at most; Codex\'s reason comes first', () => {
  const said = 'Looked at the tests.\n\nThe import order breaks the build. Fixing it in a.ts now. Then the tests. Okay?';
  const b = permissionBrief(en, { tool: 'Edit', input: { file_path: 'C:/r/src/a.ts' }, said });
  assert.equal(b.why, 'The import order breaks the build. Fixing it in a.ts now');
  assert.deepEqual(kinds(b), ['write']);
  assert.equal(riskyBrief(b), false);
  assert.equal(permissionBrief(en, { tool: 'Bash', input: { command: 'npm ci' }, said, reason: 'Needs network to install.' }).why, 'Needs network to install');
  assert.equal(lastWords('Should I go on?'), '');
  assert.equal(lastWords('ok'), '');
});

test('brief: the small model\'s guess fills the why, and the result only when the Worker gave none; both marked', () => {
  const b = permissionBrief(en, { tool: 'Bash', input: { command: 'npm ci' } });
  assert.equal(needsGuess(b), true);
  const g = withGuess({ ...b, guessing: true }, { why: 'Dependencies are missing.', out: 'Installs node_modules.' });
  assert.deepEqual([g.why, g.out, g.guessed, g.guessing], ['Dependencies are missing', 'Installs node_modules', ['why', 'out'], undefined]);
  assert.equal(needsGuess(g), false);
  const kept = withGuess({ ...b, out: 'Own result' }, { why: 'w', out: 'o' });
  assert.deepEqual([kept.out, kept.guessed], ['Own result', ['why']]);
  // No guess: the card stops waiting and shows that the Worker gave no reason.
  const none = withGuess({ ...b, guessing: true }, null);
  assert.deepEqual([none.why, none.guessing, none.guessed], ['', undefined, undefined]);
});

test('brief: a card waits for a guess only while it has no why, and keeps a guessed mark only on a field it has', () => {
  assert.equal(tidyBrief({ what: 'w', why: '', risk: '', guessing: true }).guessing, true);
  assert.equal(tidyBrief({ what: 'w', why: 'Own reason', risk: '', guessing: true }).guessing, undefined);
  assert.deepEqual(tidyBrief({ what: 'w', why: 'g', risk: '', guessed: ['why', 'out'] }).guessed, ['why']);
});

test('brief: the Dispatcher\'s fields are plain text, and what falls back to its context', () => {
  const b = dispatcherBrief({ why: 'Hard to undo', risk: 'Unsigned installers', outcome: 'A draft release', context: 'Tag 169b42b. The workflow builds two installers.' });
  assert.deepEqual(b, { what: 'Tag 169b42b', why: 'Hard to undo', risk: 'Unsigned installers', out: 'A draft release' });
  // A risk of "none" is no risk row (T-0547).
  assert.equal(dispatcherBrief({ what: 'Rename', risk: '없음' }).risk, '');
});

test('brief: an older plan card reads its summary lines, with a fixed why', () => {
  const b = cardBrief(ko, { source: 'plan', detail: '', code: 'x', reason: null, brief: null, summary: { what: 'Remove the split.', how: 'Drop paneMode.', output: 'A merged PR.', risk: 'Visual baselines change.' } });
  assert.deepEqual(b, { what: 'Remove the split', why: '계획 우선 작업 · 승인 전 변경 없음', risk: 'Visual baselines change', out: 'A merged PR' });
});

test('brief: a stored brief wins and is shown whole on the card', () => {
  const b = cardBrief(en, { source: 'dispatcher', detail: 'Long detail.', code: null, reason: { what: 'w', why: 'y' }, summary: null, brief: { what: 'q'.repeat(90), why: 'short', risk: '' } });
  assert.equal(b.what, 'q'.repeat(90));
  assert.equal(b.why, 'short');
});

test('brief: a what line that repeats the headline or the task title is left out', () => {
  assert.equal(repeatsLine('Pick the release channel.', 'Which channel?', 'pick the  release channel'), true);
  assert.equal(repeatsLine('Pick the release channel', 'Which channel?', undefined), false);
  assert.equal(repeatsLine('', ''), false);
  assert.equal(repeatsLine(undefined, 'x'), false);
});

test('brief: an always-ask rule badge carries the rule risk as its tooltip (T-0397)', () => {
  const b = permissionBrief(en, { tool: 'Bash', input: { command: 'git push --force origin x' }, rule: 'ask.forcePush' });
  assert.deepEqual(b.tags![0], { kind: 'rule', label: 'force push', tip: 'Remote branch rewritten · others’ commits may be lost' });
  assert.equal(tidyBrief(b).tags![0].tip, b.tags![0].tip);
  assert.equal(permissionBrief(en, { tool: 'Bash', input: { command: 'npm test' } }).tags!.some((x) => x.tip), false);
});
