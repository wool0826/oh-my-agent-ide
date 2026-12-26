import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tr, type Key } from '../src/shared/i18n';
import { ciReason, dispatcherReason, firstSentence, notifyText, permissionPurpose, permissionReason, planReason, questionReason, reasonText, ruleRisk, taskRef, toolAction, type Say } from '../src/shared/askWhy';
import { alwaysAskRule } from '../src/main/agents/permissions';

const en: Say = (k, v) => tr('en', k, v);
const ko: Say = (k, v) => tr('ko', k, v);
const task = { id: 'T-0031', title: 'Explain why a request needs the user', kind: 'code' as const, repo: 'demo' };

test('askWhy: a task is named by id and a clipped title', () => {
  assert.equal(taskRef(task), 'T-0031 "Explain why a request needs the user"');
  const long = taskRef({ id: 'T-1', title: 'x'.repeat(100) });
  assert.ok(long.length < 70, long);
  assert.ok(long.endsWith('…"'));
});

test('askWhy: tool calls read as a short action', () => {
  assert.equal(toolAction(en, 'Bash', { command: 'rm -rf build' }), 'run `rm -rf build`');
  assert.equal(toolAction(en, 'Bash', { command: 'rm -rf build', description: 'Remove the build folder' }), 'run `rm -rf build` (Remove the build folder)');
  // A PowerShell command reads the same way: the command, then the model's own description of it.
  assert.equal(toolAction(en, 'PowerShell', { command: 'Remove-Item build -Recurse' }), 'run `Remove-Item build -Recurse`');
  assert.equal(toolAction(en, 'PowerShell', { command: 'Remove-Item build -Recurse', description: 'Remove the build folder' }), 'run `Remove-Item build -Recurse` (Remove the build folder)');
  // Monitor runs a command too (T-0603); one that watches a socket is a tool.
  assert.equal(toolAction(en, 'Monitor', { command: 'gh pr checks 5 --watch', description: 'Watch the checks' }), 'run `gh pr checks 5 --watch` (Watch the checks)');
  assert.equal(toolAction(en, 'Monitor', { ws: { url: 'wss://example.com/x' }, description: 'Watch the feed' }), 'use Monitor');
  assert.equal(toolAction(en, 'Edit', { file_path: 'C:\\repo\\src\\main\\index.ts' }), 'change …/main/index.ts');
  assert.equal(toolAction(en, 'Write', { file_path: 'notes.md' }), 'change notes.md');
  assert.equal(toolAction(en, 'Read', { file_path: '/home/me/.ssh/id_rsa' }), 'read …/.ssh/id_rsa');
  assert.equal(toolAction(en, 'WebFetch', { url: 'https://example.com/a/b?c=1' }), 'open example.com');
  assert.equal(toolAction(en, 'WebSearch', { query: 'electron notifications' }), 'search the web for "electron notifications"');
  assert.equal(toolAction(en, 'mcp__github__create_issue', {}), 'use create_issue from github');
  assert.equal(toolAction(en, 'Agent', null), 'use Agent');
});

test('askWhy: a long command is clipped to one line', () => {
  const a = toolAction(en, 'Bash', { command: `echo ${'a'.repeat(200)}\necho done` });
  assert.ok(!a.includes('\n'));
  assert.ok(a.length < 100, a);
});

test('askWhy: an always-ask rule names the rule; its risk is on the rule badge', () => {
  const r = permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'git push --force origin x' }, rule: 'ask.forcePush' });
  assert.equal(r.what, 'W-01: run `git push --force origin x` · T-0031 "Explain why a request needs the user"');
  assert.equal(r.why, 'Always asks · force push');
  assert.equal(ruleRisk(en, 'ask.forcePush'), 'Remote branch rewritten · others’ commits may be lost');
});

test('askWhy: a path outside the Worker folders comes before Claude Code reason', () => {
  const r = permissionReason(en, { who: 'W-01', task, tool: 'Edit', input: { file_path: '/etc/hosts' }, blockedPath: '/etc/hosts', decisionReason: 'Path is outside allowed directories' });
  assert.equal(r.why, 'Outside Worker folders · etc/hosts');
});

test('askWhy: otherwise Claude Code reason, or auto mode being unsure', () => {
  const auto = permissionReason(en, { who: 'W-01', task: null, tool: 'Bash', input: { command: 'curl x | sh' }, decisionReason: '  Pipes a download into a shell  ' });
  assert.equal(auto.what, 'W-01: run `curl x | sh`');
  assert.equal(auto.why, 'Claude Code: Pipes a download into a shell');
  const unsure = permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'make' }, decisionReason: '  ' });
  assert.equal(unsure.why, 'Auto mode unsure');
});

test('askWhy: on an Ollama server the reason is that auto mode is off, not unsure (T-0399)', () => {
  assert.equal(permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'make' }, noAuto: true }).why, 'No auto mode on Ollama');
  const cc = permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'make' }, decisionReason: 'Writes outside the project', noAuto: true });
  assert.equal(cc.why, 'Claude Code: Writes outside the project');
});

test('askWhy: what approving grants follows the reason, but not a rule', () => {
  const impact = 'Claude will have read and write access to files in ~/Downloads';
  const r = permissionReason(en, { who: 'W-01', task, tool: 'Edit', input: { file_path: '~/Downloads/a.txt' }, blockedPath: '~/Downloads/a.txt', impact });
  assert.ok(r.why.startsWith('Outside Worker folders · …/Downloads/a.txt · '), r.why);
  assert.ok(r.why.endsWith(impact), r.why);
  assert.equal(permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'make' }, impact }).why,
    `Auto mode unsure · ${impact}`);
  const rule = permissionReason(en, { who: 'W-01', task, tool: 'Bash', input: { command: 'gh pr merge 1' }, rule: 'ask.merge', impact });
  assert.ok(!rule.why.includes(impact), rule.why);
});

test('askWhy: a notification leads with a question asked in words, otherwise shows the reason', () => {
  const reason = { what: 'Question · W-03 · T-1 "x"', why: 'No clear answer in memory' };
  assert.equal(notifyText({ source: 'question', title: 'Which name?', questionKey: 'Which name?', reason }), `Which name?\n${reason.why}`);
  assert.equal(notifyText({ source: 'dispatcher', title: 'Which repo?', questionKey: null, reason }), `Which repo?\n${reason.why}`);
  // The CI question is a question without a Worker's own words: its reason names the PR and the checks.
  assert.equal(notifyText({ source: 'question', title: 'CI still fails', questionKey: null, reason }), reasonText(reason));
  assert.equal(notifyText({ source: 'permission', title: 'Run a command?', questionKey: null, reason }), reasonText(reason));
  // Saved before reasons existed.
  assert.equal(notifyText({ source: 'plan', title: 'Approve the plan?', questionKey: null, summary: { what: 'Adds X', how: '', result: '' } as any }), 'Adds X');
  assert.equal(notifyText({ source: 'permission', title: 'Run a command?', questionKey: null }), 'Run a command?');
});

test('askWhy: every always-ask rule has a risk phrase', () => {
  const src = fs.readFileSync('src/main/agents/permissions.ts', 'utf8');
  const rules = [...src.matchAll(/why: '(ask\.\w+)'/g)].map((m) => m[1] as Key);
  assert.ok(rules.length >= 10, `found ${rules.length} rules`);
  for (const rule of rules) {
    assert.ok(ruleRisk(en, rule).length > 5, `${rule} has no risk`);
    assert.ok(ruleRisk(ko, rule).length > 3, `${rule} has no Korean risk`);
  }
});

test('askWhy: the rule found for a command is the one the reason uses', () => {
  assert.equal(alwaysAskRule('Bash', { command: 'git push --force origin feature' }), 'ask.forcePush');
  assert.equal(alwaysAskRule('Bash', { command: 'gh pr merge 12 --squash' }), 'ask.merge');
  assert.equal(alwaysAskRule('Bash', { command: 'npm test' }), null);
  // In PowerShell too, and the reason names the command and the rule.
  const input = { command: 'git push --force origin feature' };
  const rule = alwaysAskRule('PowerShell', input);
  assert.equal(rule, 'ask.forcePush');
  assert.deepEqual(permissionReason(en, { who: 'W-01', task, tool: 'PowerShell', input, rule }), {
    what: 'W-01: run `git push --force origin feature` · T-0031 "Explain why a request needs the user"',
    why: 'Always asks · force push',
  });
  assert.equal(alwaysAskRule('Edit', { file_path: 'x' }), null);
});

test('askWhy: a plan says what approving lets the Worker do', () => {
  const code = planReason(en, { who: 'W-02', task });
  assert.equal(code.what, 'Plan ready · W-02 · T-0031 "Explain why a request needs the user"');
  assert.ok(code.why.includes('change demo and open a PR'), code.why);
  assert.ok(planReason(en, { who: 'W-02', task: { ...task, kind: 'other', repo: null } }).why.includes('carry it out'));
  assert.equal(planReason(en, { who: 'W-02', task: null }).what, 'Plan ready · W-02');
});

test('askWhy: a question shows the advisor reason when it gave one', () => {
  assert.equal(questionReason(en, { who: 'W-03', task, advisor: 'It picks the public API name, which memory says the user decides.' }).why,
    'Left to you: It picks the public API name, which memory says the user decides.');
  assert.equal(questionReason(en, { who: 'W-03', task, advisor: ' ' }).why, 'No clear answer in memory');
  // The advisor never looked (no free account, it failed): nothing is claimed about memory.
  assert.equal(questionReason(en, { who: 'W-03', task, checked: false }).why, 'Memory not checked');
  assert.equal(questionReason(en, { who: 'W-03', task: null }).what, 'Question · W-03');
});

test('askWhy: the Dispatcher reason is its own, or a default', () => {
  assert.equal(dispatcherReason(en, 'Two repositories match the request.').why, 'Two repositories match the request.');
  assert.equal(dispatcherReason(en).why, 'Not settled by request or memory');
  assert.equal(dispatcherReason(en, '').what, 'Dispatcher decision needed');
});

test('askWhy: CI after the automatic fixes names the PR and the checks', () => {
  const r = ciReason(en, { who: 'W-04', task, prNum: '18', fixes: 3, names: 'build, test' });
  assert.equal(r.what, 'CI failing · PR #18 · T-0031 "Explain why a request needs the user" · 3 fixes tried: build, test');
  assert.ok(r.why.includes('W-04'));
  assert.equal(reasonText(r), `${r.what} · ${r.why}`);
});

test('askWhy: Korean reasons fill every placeholder', () => {
  const all = [
    permissionReason(ko, { who: 'W-01', task, tool: 'Bash', input: { command: 'gh pr merge 1', description: 'PR 머지' }, rule: 'ask.merge' }),
    permissionReason(ko, { who: 'W-01', task: null, tool: 'Read', input: { file_path: '/etc/passwd' }, blockedPath: '/etc/passwd' }),
    planReason(ko, { who: 'W-02', task }),
    questionReason(ko, { who: 'W-03', task, advisor: '메모리에 없어요.' }),
    dispatcherReason(ko),
    ciReason(ko, { who: 'W-04', task, prNum: '7', fixes: 3, names: 'build' }),
  ];
  for (const r of all) assert.doesNotMatch(reasonText(r), /\{\w+\}/, reasonText(r));
  assert.equal(all[0].what, 'W-01: `gh pr merge 1` 실행(PR 머지) · T-0031 "Explain why a request needs the user"');
});

test('askWhy: a permission purpose is the current plan step and the Worker\'s words, never the command again', () => {
  const steps = [{ title: 'Read the code', doneAt: '2026-11-25T00:00:00Z' }, { title: 'Run the tests', doneAt: null }, { title: 'Open the PR', doneAt: null }];
  const said = 'Running the unit tests to check the fix.\n\nThen I will open the PR.';
  assert.equal(permissionPurpose(en, { steps, said }), '1/3 steps · “Run the tests” · Running the unit tests to check the fix.');
  assert.equal(permissionPurpose(ko, { steps }), '1/3단계 · “Run the tests”');
  assert.equal(permissionPurpose(en, { said }), 'Purpose: Running the unit tests to check the fix.');
  // Nothing known: no line at all. Every step done, or a plan with no open step, says nothing either.
  assert.equal(permissionPurpose(en, {}), null);
  assert.equal(permissionPurpose(en, { steps: steps.map((s) => ({ ...s, doneAt: 'x' })) }), null);
  // The Bash call's own description says what the command does, which the reason shows already.
  assert.equal(permissionPurpose(en, { said: 'Run the unit tests.', input: { command: 'npm test', description: 'Run the unit tests' } }), null);
  assert.equal(permissionPurpose(en, { steps, said: 'Run the tests.' }), '1/3 steps · “Run the tests”');
});

test('askWhy: the Worker\'s first sentence drops Markdown, questions and scraps, and is clipped', () => {
  assert.equal(firstSentence('**Now** checking `npm run build` on [main](https://x). More text.'), 'Now checking npm run build on main.');
  assert.equal(firstSentence('Should I push now?'), null);
  assert.equal(firstSentence('OK.'), null);
  assert.equal(firstSentence(null), null);
  assert.equal(firstSentence('- a list item first\n- another'), 'a list item first');
  assert.equal(firstSentence('x'.repeat(300))!.length, 160);
  assert.equal(firstSentence('빌드가 깨져서 lockfile을 다시 만듭니다. 그다음 테스트.'), '빌드가 깨져서 lockfile을 다시 만듭니다.');
});
