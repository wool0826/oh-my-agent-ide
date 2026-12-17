import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanScope, cleanScreen, needsScope, scopeCandidates, scopeLine, scopeNote, scopePrompt, type ScopeTask } from '../src/shared/requestScope';

const now = Date.parse('2026-12-17T12:00:00Z');
const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
const task = (id: string, status: ScopeTask['status'], h: number, title = id): ScopeTask =>
  ({ id, title, status, workerId: 'W-22', repo: 'oh-my-agent-ide', finishedAt: status === 'done' || status === 'pr_open' ? ago(h) : null, updatedAt: ago(h) });

test('requestScope: the 12-17 short requests need their target pinned', () => {
  for (const s of ['margin, padding 엉망', 'worker 사이드바에 안 보여', 'memory 정보 빠짐']) assert.equal(needsScope(s, []), true, s);
});

test('requestScope: a longer request that points needs it; one that says enough does not', () => {
  assert.equal(needsScope('Please look at this again, the spacing on the new chip next to the account button is off by a few pixels.', []), true);
  assert.equal(needsScope('Add a setting under General that lets the user choose how many Workers run at once, from one to eight, with the current value as default.', []), false);
  assert.equal(needsScope(`${'Rename the billing module and every caller. '.repeat(6)}Keep it.`, []), false);
});

test('requestScope: a picture always needs it, a mention never does', () => {
  assert.equal(needsScope('A long and precise description of the change wanted on the board, the queue and the history, with every size and colour named.', ['C:\\p\\shot.png']), true);
  assert.equal(needsScope('fix this\n\n[Mentioned]\n- task T-0412 "Chip memory"', []), false);
});

test('requestScope: candidates are the picture, the last result, recent tasks, then the open screen', () => {
  const tasks = [task('T-1', 'done', 30), task('T-2', 'pr_open', 1, 'Resource chip'), task('T-3', 'running', 0.5), task('T-4', 'cancelled', 0.2)];
  const list = scopeCandidates({ files: ['C:\\p\\shot.png', 'C:\\p\\notes.txt'], tasks, screen: { view: 'worker', worker: 'W-02' }, now });
  assert.deepEqual(list, [
    'attached picture: C:\\p\\shot.png',
    'last result: T-2 "Resource chip" (pr_open, W-22, oh-my-agent-ide)',
    'recent task: T-3 "T-3" (running, W-22, oh-my-agent-ide)',
    'open screen: the W-02 conversation',
  ]);
});

test('requestScope: the task a message replies to comes first, and a task that just failed is a recent one', () => {
  const tasks = [task('T-1', 'done', 1), task('T-2', 'failed', 0.5), task('T-3', 'cancelled', 0.2)];
  assert.deepEqual(scopeCandidates({ files: [], tasks, screen: null, now, reply: tasks[0] }), [
    'replied to: T-1 "T-1" (done, W-22, oh-my-agent-ide)',
    'recent task: T-2 "T-2" (failed, W-22, oh-my-agent-ide)',
  ]);
});

test('requestScope: the note is empty for a clear request or with nothing likely', () => {
  assert.equal(scopeNote({ text: 'Add a setting under General that lets the user choose how many Workers run at once, from one to eight, with the current value as default.', files: [], tasks: [task('T-2', 'done', 1)], screen: null, now }), '');
  assert.equal(scopeNote({ text: 'fix it', files: [], tasks: [], screen: null, now }), '');
  assert.match(scopeNote({ text: 'fix it', files: [], tasks: [], screen: { view: 'chat' }, now }), /^\[Request target\].*\n- open screen: the chat view$/);
});

test('requestScope: a screen from the window keeps a known view and short ids', () => {
  assert.deepEqual(cleanScreen({ view: 'repo', repo: 'demo', x: 1 }), { view: 'repo', worker: null, repo: 'demo' });
  assert.equal(cleanScreen({ view: 'nowhere' }), null);
  assert.equal(cleanScreen('chat'), null);
});

test('requestScope: a scope needs a target and reads as one line and a prompt line', () => {
  assert.equal(cleanScope({ target: '  ', change: 'x' }), null);
  const s = cleanScope({ target: 'Resource chip', change: ' its padding ', keep: 'other screens' })!;
  assert.equal(scopeLine(s, { target: 'Target', change: 'Change', keep: 'Keep' }), 'Target Resource chip · Change its padding · Keep other screens');
  assert.equal(scopeLine({ target: 'A', change: '', keep: '' }, { target: 'Target', change: 'Change', keep: 'Keep' }), 'Target A');
  assert.match(scopePrompt(s), /^Scope: Resource chip\. Change: its padding\. Leave as it is: other screens\. Add or remove screen elements only where the request asks for it\.$/);
});
