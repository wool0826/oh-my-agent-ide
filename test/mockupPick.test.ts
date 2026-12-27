import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partsAnswer } from '../src/shared/decisionParts';
import { type BuildAsk, buildFrom, builtFrom, mockupNote, mockupTaskOf, pickOf } from '../src/shared/mockupPick';
import type { Decision, Task } from '../src/shared/types';

const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'Usage view mock-up', prompt: '', kind: 'other', repo: 'app', workerId: 'W-1', status: 'done', branch: null,
  prUrl: null, prState: null, summary: null, files: [], createdAt: '', updatedAt: '', finishedAt: null,
  reviewSyncedAt: null, seenCommentIds: [], ...over,
});
const A = 'https://claude.ai/artifact/aaa';
const B = 'https://claude.ai/artifact/bbb';
const mock = task({
  links: [`[A](${A})`, B], files: ['C:\\ws\\T-1\\mock.html'], topic: 'Usage view', area: 'Monitor',
  scope: { target: 'the usage screen', change: 'mock-up', keep: 'other screens' },
});
const card = (over: Partial<Decision>): Decision => ({
  id: 'D-1', source: 'dispatcher', workerId: null, taskId: null, title: 'Which layout?', detail: '', code: null,
  options: [{ label: 'Bars' }, { label: 'Table' }], questionKey: null, status: 'answered', answer: 'Table',
  createdAt: '', answeredAt: '2026-12-19T10:00:00Z', mockupTask: 'T-1',
  refs: [{ url: A, option: 'Bars' }, { url: B, name: 'Table', option: 'Table' }], ...over,
});

test('mockupPick: a card is tied to the task it names, else to the newest no-code task whose report named an option\'s ref', () => {
  const other = task({ id: 'T-2', links: [`${B}?v=2`] });
  assert.equal(mockupTaskOf('t-1', [], [mock, other]), 'T-1');
  assert.equal(mockupTaskOf('T-9', [{ url: A }], [mock]), null);
  assert.equal(mockupTaskOf(null, [{ url: `${A}/`, option: 'Bars' }], [mock, other]), 'T-1');
  // The same artifact named by two tasks: the newer one made it last.
  assert.equal(mockupTaskOf(null, [{ url: B, option: 'Table' }], [mock, other]), 'T-2');
  assert.equal(mockupTaskOf(null, [{ path: 'c:/ws/T-1/mock.html', option: 'Bars' }], [mock]), 'T-1');
  assert.equal(mockupTaskOf(null, [{ url: 'https://example.com/x', option: 'Bars' }], [mock]), null);
  // A link for the whole question (a PR, a report), or one a code task named, is no mock-up.
  assert.equal(mockupTaskOf(null, [{ url: A }], [mock]), null);
  assert.equal(mockupTaskOf(null, [{ url: A, option: 'Bars' }], [{ ...mock, kind: 'code' }]), null);
  assert.equal(mockupTaskOf(undefined, [], [mock]), null);
});

test('mockupPick: the pick is the option the answer names, with the refs given for it', () => {
  assert.deepEqual(pickOf(card({})), [{ option: 'Table', refs: [{ url: B, name: 'Table', option: 'Table' }] }]);
  assert.deepEqual(pickOf(card({ answer: 'go with bars please' })), [{ option: 'Bars', refs: [{ url: A, option: 'Bars' }] }]);
  assert.deepEqual(pickOf(card({ answer: 'neither' })), []);
  // A ref's option written in another case still belongs to the option.
  assert.deepEqual(pickOf(card({ refs: [{ url: B, option: 'table' }] })), [{ option: 'Table', refs: [{ url: B, option: 'table' }] }]);
  const parts = card({ options: [], refs: [], parts: [
    { key: 'L1', question: 'Layout', options: [{ label: 'Bars' }, { label: 'Table' }], answer: 'Bars', refs: [{ url: A, option: 'Bars' }] },
    { key: 'L2', question: 'Period', options: [{ label: 'Day' }, { label: 'Week' }], answer: null },
  ] });
  assert.deepEqual(pickOf(parts), [{ option: 'Bars', refs: [{ url: A, option: 'Bars' }] }]);
});

test('mockupPick: the answer to a mock-up card tells the Dispatcher the task, the pick and its link', () => {
  const note = mockupNote(card({}), 'Table', [mock]);
  assert.match(note, /^Mock-up task: T-1 "Usage view mock-up"\. Chosen: "Table" \(Table https:\/\/claude\.ai\/artifact\/bbb\)\./);
  assert.match(note, /mockup_task_id: T-1/);
  assert.equal(mockupNote(card({ mockupTask: null }), 'Table', [mock]), '');
  assert.equal(mockupNote(card({ source: 'question' }), 'Table', [mock]), '');
  assert.match(mockupNote(card({}), 'later', [mock]), /^Mock-up task: T-1 "Usage view mock-up"\. For the code task/);
});

test('mockupPick: create_task from a mock-up carries the pick and fills the fields left out', () => {
  const ask: BuildAsk & { kind: 'code' } = { prompt: 'Build the usage view.', kind: 'code' };
  const a = buildFrom(ask, mock, [card({})]);
  assert.ok(!('error' in a));
  assert.equal(a.prompt, `Build the usage view.\n\nMock-up: T-1 "Usage view mock-up"\nChosen option: Table\nBuild from: ${B}`);
  assert.equal(a.repo, 'app');
  assert.equal(a.topic, 'Usage view');
  assert.equal(a.area, 'Monitor');
  assert.deepEqual(a.scope, { target: 'the usage screen', change: 'Table', keep: 'other screens' });
  assert.equal(a.kind, 'code');
  // What the Dispatcher gave wins, and a prompt that already names the pick is left as it is.
  const own = buildFrom({ prompt: `Build T-1's Table option: ${B}`, repo: 'web', topic: 'Usage', scope: { target: 'x' } }, mock, [card({})]);
  assert.ok(!('error' in own));
  assert.equal(own.prompt, `Build T-1's Table option: ${B}`);
  assert.equal(own.repo, 'web');
  assert.equal(own.topic, 'Usage');
  assert.deepEqual(own.scope, { target: 'x' });
});

test('mockupPick: a question answered in words picks no option, and the words go into the task with the picks (T-0629)', () => {
  const parts = [
    { key: 'L1', question: 'Layout', options: [{ label: 'Bars' }, { label: 'Table' }], answer: 'Bars', refs: [{ url: A, option: 'Bars' }] },
    { key: 'L2', question: 'Period', options: [{ label: 'A' }, { label: 'B' }], answer: 'Neither, make it a list' },
  ];
  const d = card({ options: [], refs: [], parts, answer: partsAnswer(parts) });
  assert.deepEqual(pickOf(d).map((p) => p.option), ['Bars']);
  const built = buildFrom({ prompt: 'Build it.' } as BuildAsk, mock, [d]);
  assert.ok(!('error' in built));
  assert.equal(built.prompt, `Build it.\n\nMock-up: T-1 "Usage view mock-up"\nChosen option: Bars\nThe user's answer: L1 Layout: Bars L2 Period: (no option picked) The user's own words: Neither, make it a list\nBuild from: ${A}`);
  assert.equal(built.scope?.change, 'L1 Layout: Bars L2 Period: (no option picked) The user\'s own words: Neither, make it a list');
  // The note on the summary goes along the same way.
  const picked = [parts[0], { ...parts[1], answer: 'B' }];
  const noted = buildFrom({ prompt: 'Build it.' } as BuildAsk, mock, [card({ options: [], refs: [], parts: picked, answer: partsAnswer(picked, 'Dark only') })]);
  assert.match((noted as BuildAsk).prompt, /Chosen option: Bars, B\nThe user's answer: .* Note: Dark only\n/);
});

test('mockupPick: with no card the mock-up\'s links go along; an open card refuses; the newest answer counts', () => {
  const none = buildFrom({ prompt: 'Build it.' }, mock, []);
  assert.ok(!('error' in none));
  assert.equal(none.prompt, `Build it.\n\nMock-up: T-1 "Usage view mock-up"\nMock-up links: ${A} ${B}`);
  const open = buildFrom({ prompt: 'Build it.' }, mock, [card({ id: 'D-2', status: 'pending', answer: null, answeredAt: null })]);
  assert.deepEqual(open, { error: 'The decision card D-2 on mock-up T-1 is not answered yet: wait for its "[Decision answer]", or leave out mockup_task_id.' });
  const later = card({ id: 'D-3', answer: 'Bars', answeredAt: '2026-12-19T11:00:00Z' });
  const two = buildFrom({ prompt: 'Build it.' }, mock, [later, card({})]);
  assert.ok(!('error' in two));
  assert.match(two.prompt, /Chosen option: Bars\nBuild from: https:\/\/claude\.ai\/artifact\/aaa$/);
  // An answer that names no option goes as it was, with every mock-up link.
  const free = buildFrom({ prompt: 'Build it.' }, mock, [card({ answer: 'mix both' })]);
  assert.ok(!('error' in free));
  assert.equal(free.prompt, `Build it.\n\nMock-up: T-1 "Usage view mock-up"\nThe user's answer: mix both\nMock-up links: ${A} ${B}`);
  // Another task's id that starts the same is not the mock-up's.
  const near = buildFrom({ prompt: `After T-12, build ${B} Table` }, mock, [card({})]);
  assert.ok(!('error' in near));
  assert.match(near.prompt, /\n\nMock-up: T-1 /);
});

test('mockupPick: the mock-up links to the newest task built from it that still stands', () => {
  const b1 = task({ id: 'T-2', kind: 'code', mockupOf: 'T-1', status: 'done' });
  const b2 = task({ id: 'T-3', kind: 'code', mockupOf: 'T-1', status: 'failed' });
  assert.equal(builtFrom('T-1', [mock, b1, b2])?.id, 'T-2');
  assert.equal(builtFrom('T-1', [mock, { ...b1, prState: 'CLOSED' }]), null);
  assert.equal(builtFrom('T-1', [mock, b2]), null);
  assert.equal(builtFrom('T-2', [mock, b1]), null);
});
