import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeReport, parseFakeScript, withoutFakeScript } from '../src/shared/fakeScript';

test('steps are read in order from the @fake lines of a message', () => {
  const steps = parseFakeScript([
    'Task: fix the tax', '@fake say Read C:\\notes\\a.md', '@fake lines Looking at\\nthe cart','  @fake permission npm install left-pad',
    '@fake ask Split the PR? | Split | Keep as one', '@fake write notes/a.md hello\\nworld', '@fake commit Fix tax',
    '@fake wait 20', '@fake pr https://github.com/o/r/pull/7', '@fake result Rounded once.', 'not a step',
  ].join('\n'));
  assert.deepEqual(steps, [
    { do: 'say', text: 'Read C:\\notes\\a.md' },
    { do: 'say', text: 'Looking at\nthe cart' },
    { do: 'permission', command: 'npm install left-pad' },
    { do: 'ask', question: 'Split the PR?', options: ['Split', 'Keep as one'] },
    { do: 'write', file: 'notes/a.md', content: 'hello\nworld' },
    { do: 'commit', message: 'Fix tax' },
    { do: 'wait', ms: 20 },
    { do: 'pr', url: 'https://github.com/o/r/pull/7' },
    { do: 'result', text: 'Rounded once.' },
  ]);
  assert.equal(fakeReport(steps), 'PR: https://github.com/o/r/pull/7\nRESULT: Rounded once.');
});

test('a task step carries its Worker script from the @@fake lines under it', () => {
  const steps = parseFakeScript('@fake task demo Rename in the API\n@@fake permission git push\n@@fake result Renamed.\n@fake task - Write the notes\n@fake say Two tasks made');
  assert.deepEqual(steps, [
    { do: 'task', repo: 'demo', title: 'Rename in the API', prompt: '@fake permission git push\n@fake result Renamed.' },
    { do: 'task', repo: null, title: 'Write the notes', prompt: '' },
    { do: 'say', text: 'Two tasks made' },
  ]);
});

test('an until step names the file it waits for, spaces and all', () => {
  assert.deepEqual(parseFakeScript('@fake until C:\\a folder\\ask.go\n@fake until'), [{ do: 'until', file: 'C:\\a folder\\ask.go' }]);
});

test('a task step may name skills', () => {
  assert.deepEqual(parseFakeScript('@fake task demo skills=a,b Do it\n@fake task - skills=c Write'), [
    { do: 'task', repo: 'demo', title: 'Do it', prompt: '', skills: ['a', 'b'] },
    { do: 'task', repo: null, title: 'Write', prompt: '', skills: ['c'] },
  ]);
});

test('a task step may name the account it runs on, last of its options', () => {
  assert.deepEqual(parseFakeScript('@fake task - skills=a account=TEAM-A Write'), [
    { do: 'task', repo: null, title: 'Write', prompt: '', skills: ['a'], account: 'TEAM-A' },
  ]);
});

test('a fake task takes a topic label, "_" for its spaces', () => {
  assert.deepEqual(parseFakeScript('@fake task demo topic=Today_view Build it'), [
    { do: 'task', repo: 'demo', title: 'Build it', prompt: '', topic: 'Today view' },
  ]);
});

test('what cannot be read is skipped, not guessed', () => {
  assert.deepEqual(parseFakeScript('@fake dance now\n@fake ask Only one option | A\n@fake permission\n@@fake result orphan\nplain text'), []);
  assert.equal(fakeReport([]), '');
});

test('a blocked or failed turn says so', () => {
  assert.equal(fakeReport(parseFakeScript('@fake blocked Needs the API key')), 'BLOCKED: Needs the API key');
  assert.deepEqual(parseFakeScript('@fake fail boom'), [{ do: 'fail', message: 'boom' }]);
});

test('a Worker script can declare its plan and mark steps done', () => {
  assert.deepEqual(parseFakeScript('@fake steps Read the code | Write tests |  | Open the PR\n@fake step 1\n@fake step 0\n@fake steps'), [
    { do: 'steps', steps: ['Read the code', 'Write tests', 'Open the PR'] },
    { do: 'step', n: 1 },
  ]);
});

test('a report body comes after the protocol lines and a blank line, as a real Worker writes it', () => {
  assert.equal(fakeReport(parseFakeScript('@fake result Published\n@fake link https://example.com/a\n@fake body 아티팩트: https://claude.ai/artifact/abc')),
    'RESULT: Published\nLINK: https://example.com/a\n\n아티팩트: https://claude.ai/artifact/abc');
});

test('fakeScript: text after " ## " is the description of a permission', () => {
  assert.deepEqual(parseFakeScript('@fake permission npm ci ## Needs packages -> installs node_modules'), [{ do: 'permission', command: 'npm ci', description: 'Needs packages -> installs node_modules' }]);
});

test('fakeScript: pspermission asks for its command as PowerShell', () => {
  assert.deepEqual(parseFakeScript('@fake pspermission Remove-Item -Recurse .\\dist'), [{ do: 'permission', command: 'Remove-Item -Recurse .\\dist', tool: 'PowerShell' }]);
});

test('fakeScript: recard is a new question and options for the last card', () => {
  assert.deepEqual(parseFakeScript('@fake recard Merge it? | Now | Later\n@fake recard Merge it?'), [{ do: 'recard', question: 'Merge it?', options: ['Now', 'Later'] }]);
});

test('fakeScript: sleep calls sleep_when_done on or off, and anything else is no step', () => {
  assert.deepEqual(parseFakeScript('@fake sleep on\n@fake sleep off\n@fake sleep maybe'), [{ do: 'sleep', on: true }, { do: 'sleep', on: false }]);
});

test('fakeScript: servers says the session\'s MCP servers and mcp calls one tool through the permission path', () => {
  assert.deepEqual(parseFakeScript('@fake board repo_settings {"changes":[]}\n@fake board\n@fake board memos [1]'), [{ do: 'board', tool: 'repo_settings', args: { changes: [] } }]);
  assert.deepEqual(parseFakeScript('@fake servers\n@fake mcp mcp__bot-demo__read_status'),[{ do: 'servers' }, { do: 'mcp', tool: 'mcp__bot-demo__read_status' }]);
});

test('fakeScript: a task message without its script keeps only its own words', () => {
  assert.equal(withoutFakeScript('Publish notes\n@fake result Published https://claude.ai/artifact/abc\n@fake link https://example.com'), 'Publish notes');
});

test('an ask line marks needs_user with "!" and the recommended option with "*"', () => {
  assert.deepEqual(parseFakeScript('@fake ask !Force push? | Yes | *No'), [{ do: 'ask', question: 'Force push?', options: ['Yes', 'No'], recommended: 'No', needsUser: true }]);
  assert.deepEqual(parseFakeScript('@fake ask Pick | A | B'), [{ do: 'ask', question: 'Pick', options: ['A', 'B'] }]);
  assert.deepEqual(parseFakeScript('@fake ask ~45 Pick | *A | B'), [{ do: 'ask', question: 'Pick', options: ['A', 'B'], recommended: 'A', deadline: 45 }]);
});

test('an ask option\'s text after " ## " is its description, the recommended mark kept on its label', () => {
  assert.deepEqual(parseFakeScript('@fake ask Which? | *A ## https://x.dev/a | B'), [
    { do: 'ask', question: 'Which?', options: ['A', 'B'], recommended: 'A', descriptions: ['https://x.dev/a', ''] },
  ]);
});

test('fake asks: a card with several questions, the starred option recommended, a question with one option dropped', () => {
  assert.deepEqual(parseFakeScript('@fake asks Audit || L3 Gap | A | *B || L4 Text | A || L5 Empty | X | Y'), [{
    do: 'asks', question: 'Audit',
    questions: [{ key: 'L3', question: 'Gap', options: ['A', 'B'], recommended: 'B' }, { key: 'L5', question: 'Empty', options: ['X', 'Y'] }],
  }]);
});
