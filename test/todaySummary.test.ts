import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../src/main/store';
import { dayNotes, fakeToday, summarizeDay } from '../src/main/today';
import { editNote } from '../src/shared/summaryEdit';
import { dayDigest, dayKey, noteFor, staleTopics } from '../src/shared/today';
import type { Task } from '../src/shared/types';

// The Today summary pass with a fake model; `meanwhile` is what happens while the model writes.
process.env.OMA_FAKE_AGENT = '1';
const now = new Date();
const day = dayKey(now);
const iso = now.toISOString();
const task = (id: string, patch: Partial<Task>): Task => ({
  id, title: `title ${id}`, prompt: '', kind: 'code', repo: 'demo', topic: 'Viewer', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: iso, updatedAt: iso, finishedAt: iso, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...patch,
});
const digest = () => dayDigest(store.data.tasks, day, new Date());

beforeEach(() => {
  store.data.tasks = [task('T-0001', { summary: 'Zoom added.' }), task('T-0002', { status: 'running', finishedAt: null })];
  store.data.today = {};
  fakeToday.asked = [];
});
afterEach(() => { fakeToday.meanwhile = null; });

const endPan = () => Object.assign(store.task('T-0002')!, { status: 'done', summary: 'Panning done.', finishedAt: iso });

test('today: a summary written while a task ended is stale, and the next pass writes it from the result (T-0608)', async () => {
  fakeToday.meanwhile = endPan;
  const first = await summarizeDay(day);
  const [topic] = digest().topics;
  assert.equal(noteFor(topic, first), null);
  assert.deepEqual(staleTopics(digest(), first).map((t) => t.key), [topic.key]);
  fakeToday.meanwhile = null;
  const next = await summarizeDay(day);
  assert.equal(fakeToday.asked.length, 2);
  assert.ok(noteFor(topic, next));
  assert.deepEqual(staleTopics(digest(), next), []);
});

test('today: a task\'s change written while its result was rewritten is written again (T-0608)', async () => {
  fakeToday.meanwhile = () => { store.task('T-0001')!.summary = 'Zoom added, and a crash fixed.'; };
  await summarizeDay(day);
  fakeToday.meanwhile = null;
  assert.deepEqual(staleTopics(digest(), dayNotes(day)).length, 1);
  assert.deepEqual(staleTopics(digest(), await summarizeDay(day)), []);
});

test('today: a pass with nothing changed meanwhile leaves nothing to write again', async () => {
  const notes = await summarizeDay(day);
  assert.deepEqual(staleTopics(digest(), notes), []);
  await summarizeDay(day);
  assert.equal(fakeToday.asked.length, 1);
});

test('today: a summary edited while the pass ran stays, also when a task ended before the edit (T-0608)', async () => {
  fakeToday.meanwhile = () => {
    endPan();
    const r = editNote(digest(), dayNotes(day), 'Viewer', 'My own words.', new Date().toISOString());
    assert.ok('notes' in r);
    store.data.today = { [day]: r.notes };
  };
  const notes = await summarizeDay(day);
  assert.equal(noteFor(digest().topics[0], notes)?.text, 'My own words.');
});
