import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadlineClock, deadlineFrom, deadlineLeft, deadlineNote, defaultAnswer, dueDeadlines, nextDeadline } from '../src/shared/decisionDeadline';
import { decisionNews, newsMessage } from '../src/shared/remoteNotice';
import { shownAnswer } from '../src/shared/remoteDecision';
import type { Decision, DecisionDeadline, DecisionOption, DecisionPart } from '../src/shared/types';

const NOW = Date.parse('2026-12-19T10:00:00Z');
const opts = (rec?: string): DecisionOption[] => ['Split', 'Keep'].map((label) => (label === rec ? { label, recommended: true } : { label }));
const card = (o: { options?: DecisionOption[]; userOnly?: boolean; parts?: DecisionPart[]; deadline?: DecisionDeadline | null; script?: Decision['script'] } = {}) =>
  ({ options: o.options ?? opts('Split'), userOnly: o.userOnly ?? false, ...(o.parts ? { parts: o.parts } : {}), ...(o.deadline !== undefined ? { deadline: o.deadline } : {}), ...(o.script ? { script: o.script } : {}) });
const got = (r: ReturnType<typeof deadlineFrom>) => ('deadline' in r ? r.deadline : 'error' in r ? r.error : 'keep');

test('decision deadline: minutes or a time give the deadline, the recommended option by default', () => {
  assert.equal(got(deadlineFrom({}, card(), NOW)), 'keep');
  assert.deepEqual(got(deadlineFrom({ deadline_minutes: 30 }, card(), NOW)), { at: '2026-12-19T10:30:00.000Z', option: null });
  assert.deepEqual(got(deadlineFrom({ deadline_at: '2026-12-19T20:00:00+09:00', default_option: 'Keep' }, card(), NOW)), { at: '2026-12-19T11:00:00.000Z', option: 'Keep' });
  assert.deepEqual(got(deadlineFrom({ deadline_minutes: 5, default_option: 'Recommended' }, card(), NOW)), { at: '2026-12-19T10:05:00.000Z', option: null });
});

test('decision deadline: never on a card only the user may decide, nor on a run_script card', () => {
  assert.match(got(deadlineFrom({ deadline_minutes: 30 }, card({ userOnly: true }), NOW)) as string, /needs_user false/);
  assert.match(got(deadlineFrom({ deadline_minutes: 30 }, { options: opts('Split') }, NOW)) as string, /needs_user false/);
  assert.match(got(deadlineFrom({ deadline_minutes: 30 }, card({ script: { id: 's', name: 'deploy', repo: '', cmd: 'x' } }), NOW)) as string, /run_script/);
});

test('decision deadline: a bad time or a default it cannot settle with is refused', () => {
  assert.match(got(deadlineFrom({ deadline_minutes: 0 }, card(), NOW)) as string, /1 to 10080/);
  assert.match(got(deadlineFrom({ deadline_minutes: 5, deadline_at: '2026-12-20T00:00:00Z' }, card(), NOW)) as string, /not both/);
  assert.match(got(deadlineFrom({ deadline_at: '2026-12-19T09:00:00Z' }, card(), NOW)) as string, /past/);
  assert.match(got(deadlineFrom({ deadline_at: 'tomorrow' }, card(), NOW)) as string, /ISO 8601/);
  assert.match(got(deadlineFrom({ deadline_minutes: 5 }, card({ options: opts() }), NOW)) as string, /no recommended option/);
  assert.match(got(deadlineFrom({ deadline_minutes: 5, default_option: 'Merge' }, card(), NOW)) as string, /one of the options: Split, Keep/);
  assert.match(got(deadlineFrom({ default_option: 'Keep' }, card(), NOW)) as string, /goes with deadline_minutes/);
});

test('decision deadline: update_decision keeps the time when only the default changes', () => {
  const deadline = { at: '2026-12-19T11:00:00.000Z', option: null };
  assert.deepEqual(got(deadlineFrom({ default_option: 'Keep' }, card({ deadline }), NOW)), { at: deadline.at, option: 'Keep' });
  assert.deepEqual(got(deadlineFrom({ deadline_minutes: 10 }, card({ deadline: { at: deadline.at, option: 'Keep' } }), NOW)), { at: '2026-12-19T10:10:00.000Z', option: null });
});

test('decision deadline: a card settles with its option, or a several-question card with its recommendations', () => {
  assert.deepEqual(defaultAnswer(card({ deadline: { at: '', option: null } })), { answer: 'Split' });
  assert.deepEqual(defaultAnswer(card({ deadline: { at: '', option: 'Keep' } })), { answer: 'Keep' });
  assert.equal(defaultAnswer(card({ deadline: { at: '', option: 'Gone' } })), null);
  const parts: DecisionPart[] = [
    { key: 'L1', question: 'Name?', options: [{ label: 'A', recommended: true }, { label: 'B' }], answer: null },
    { key: 'L2', question: 'Size?', options: [{ label: 'S' }, { label: 'M' }], answer: 'M' },
  ];
  const r = defaultAnswer(card({ options: [], parts, deadline: { at: '', option: null } }))!;
  assert.deepEqual(r.parts!.map((p) => p.answer), ['A', 'M']);
  assert.match(r.answer, /^L1 Name\?: A\nL2 Size\?: M$/);
  assert.match(got(deadlineFrom({ deadline_minutes: 5, default_option: 'A' }, card({ options: [], parts }), NOW)) as string, /recommendations only/);
  const unsure = [parts[0]!, { ...parts[1]!, answer: null }];
  assert.equal(defaultAnswer(card({ options: [], parts: unsure, deadline: { at: '', option: null } })), null);
  assert.match(got(deadlineFrom({ deadline_minutes: 5 }, card({ options: [], parts: unsure }), NOW)) as string, /Every question needs a recommended option/);
});

test('decision deadline: the due cards, the next one, and the Dispatcher\'s note', () => {
  const d = (id: string, at: string, status: Decision['status'] = 'pending', hit = false) => ({ id, status, deadline: { at, option: null, hit } });
  const list = [d('a', '2026-12-19T10:05:00Z'), d('b', '2026-12-19T09:00:00Z'), d('c', '2026-12-19T09:30:00Z', 'answered'), d('e', '2026-12-19T09:10:00Z', 'pending', true), { id: 'f', status: 'pending' as const }];
  assert.deepEqual(dueDeadlines(list, NOW).map((x) => x.id), ['b']);
  assert.deepEqual(dueDeadlines(list, NOW + 3600_000).map((x) => x.id), ['b', 'a']);
  assert.equal(nextDeadline(list), Date.parse('2026-12-19T09:00:00Z'));
  assert.equal(nextDeadline([]), null);
  assert.match(deadlineNote('Split  the PR?', 'Split', false), /^\[Decision answer\] Question: Split the PR\?\nAnswer: Split \(auto: deadline\. .*not the user's own answer\.\)$/);
});

test('decision deadline: the time left is a terse label', () => {
  const at = (min: number) => new Date(NOW + min * 60_000 - 1).toISOString();
  assert.deepEqual(deadlineLeft(at(12), NOW), { key: 'dec.ddl.m', n: 12 });
  assert.deepEqual(deadlineLeft(at(-5), NOW), { key: 'dec.ddl.m', n: 0 });
  assert.deepEqual(deadlineLeft(at(90), NOW), { key: 'dec.ddl.hm', n: 1, m: 30 });
  assert.deepEqual(deadlineLeft(at(120), NOW), { key: 'dec.ddl.h', n: 2 });
  assert.deepEqual(deadlineLeft(at(20 * 60), NOW), { key: 'dec.ddl.h', n: 20 });
  assert.deepEqual(deadlineLeft(at(3 * 1440), NOW), { key: 'dec.ddl.d', n: 3 });
  const local = new Date(2026, 11, 19, 14, 5).getTime();
  assert.equal(deadlineClock(new Date(local).toISOString(), local - 3600_000), '14:05');
  assert.equal(deadlineClock(new Date(local + 86_400_000).toISOString(), local), '12/20 14:05');
});

test('decision deadline: the phone message shows it, and the answer it settled with is marked', () => {
  const say = ((k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`) as never;
  const at = new Date(NOW + 30 * 60_000).toISOString();
  const base = { id: 'd1', source: 'dispatcher' as const, workerId: null, title: 'Split?', detail: '', options: opts('Split'), code: null };
  const n = decisionNews({ ...base, deadline: { at, option: null } });
  assert.deepEqual(n.type === 'decision' && n.deadline, { at, option: 'Split' });
  // The message formats against the real clock, so expect what the same clock gives (HH:MM today, M/D HH:MM otherwise).
  const time = deadlineClock(at, Date.now());
  assert.ok(newsMessage(say, n, 'summary').text.includes(`tg.d.deadline{&quot;time&quot;:&quot;${time}&quot;,&quot;opt&quot;:&quot;Split&quot;}`));
  assert.equal((decisionNews({ ...base, deadline: { at, option: null, hit: true } }) as { deadline?: unknown }).deadline, undefined);
  assert.equal(shownAnswer(say, { source: 'dispatcher', deadline: { at, option: null, hit: true } }, 'Split'), 'Split · dec.ddl.auto');
  assert.equal(shownAnswer(say, { source: 'dispatcher' }, 'Split'), 'Split');
});

test('decision deadline: a loop\'s start card takes none', () => {
  assert.match(String(got(deadlineFrom({ deadline_minutes: 10 }, { ...card(), loopStart: { title: 'Improve it', repo: 'demo', steps: ['Improve it'], limits: { rounds: 3 } } }, NOW))), /own press only/);
});
