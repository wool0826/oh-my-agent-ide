import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editNote, editSummary, editText } from '../src/shared/summaryEdit';
import { applyNotes, cleanNotes, dayDigest, dayKey, noteFor, topicSig, type DayNotes } from '../src/shared/today';
import type { Task } from '../src/shared/types';

const now = new Date(2026, 11, 19, 15);
const at = (h: number) => new Date(2026, 11, 19, h).toISOString();
const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'One', prompt: '', kind: 'code', repo: 'r', workerId: 'W-1', status: 'done', branch: null, prUrl: null, prState: null,
  summary: 'Work on branch agent/t-0001 to merge into main', files: [], createdAt: at(9), updatedAt: at(11), finishedAt: at(11),
  reviewSyncedAt: null, seenCommentIds: [], topic: 'Viewer', ...over,
});
const ok = <T extends object>(r: T | { error: string }): T => { assert.ok(!('error' in r), JSON.stringify(r)); return r as T; };

test('summaryEdit: a finished task\'s summary is replaced, the text before kept, and undone back', () => {
  const x = task({});
  const e = ok(editSummary(x, 'Merged into main', at(12)));
  assert.equal(e.summary, 'Merged into main');
  assert.deepEqual(e.edits, [{ was: 'Work on branch agent/t-0001 to merge into main', at: at(12) }]);
  const y = { ...x, summary: e.summary, summaryEdits: e.edits };
  const e2 = ok(editSummary({ ...y }, 'Merged into main as abc123', at(13)));
  assert.equal(e2.edits?.length, 2);
  const u = ok(editSummary({ ...y, summary: e2.summary, summaryEdits: e2.edits }, null, at(14)));
  assert.equal(u.summary, 'Merged into main');
  const u2 = ok(editSummary({ ...y, summary: u.summary, summaryEdits: u.edits }, null, at(14)));
  assert.equal(u2.summary, 'Work on branch agent/t-0001 to merge into main');
  assert.equal(u2.edits, undefined);
});

test('summaryEdit: a task still at work, nothing to undo or the same text is refused', () => {
  assert.match((editSummary(task({ status: 'running' }), 'x', at(12)) as { error: string }).error, /running/);
  assert.match((editSummary(task({}), null, at(12)) as { error: string }).error, /no edit to undo/);
  assert.ok('error' in editSummary(task({}), 'Work on branch agent/t-0001 to merge into main', at(12)));
  assert.ok('summary' in editSummary(task({ status: 'pr_open' }), 'x', at(12)));
});

test('summaryEdit: the text is one line, not empty and not past the summary length', () => {
  assert.deepEqual(editText('  Merged\n into  main '), { text: 'Merged into main' });
  assert.ok('error' in editText('  '));
  assert.ok('error' in editText('x'.repeat(401)));
});

test('summaryEdit: a topic\'s Today summary is edited, shown, kept by a pass that was not forced, and undone', () => {
  const tasks = [task({})];
  const d = dayDigest(tasks, dayKey(now), now);
  const t = d.topics[0];
  const written: DayNotes = { [t.key]: { sig: topicSig(t), text: 'T-1 is on its branch to merge.', at: at(12) } };
  const e = ok(editNote(d, written, 'viewer', 'T-1 merged into main.', at(13)));
  assert.equal(noteFor(t, e.notes)?.text, 'T-1 merged into main.');
  assert.deepEqual(noteFor(t, e.notes)?.edits, [{ was: 'T-1 is on its branch to merge.', at: at(13) }]);
  // Saved and read back with its edits.
  assert.deepEqual(cleanNotes({ [d.day]: e.notes }, now)[d.day], e.notes);
  const answer = { topics: [{ key: t.key, text: 'Written again.' }] };
  assert.equal(applyNotes(e.notes, [t], answer, at(14))[t.key].text, 'T-1 merged into main.');
  assert.equal(applyNotes(e.notes, [t], answer, at(14), true)[t.key].text, 'Written again.');
  const u = ok(editNote(d, e.notes, 'Viewer', null, at(15)));
  assert.equal(u.notes[t.key].text, 'T-1 is on its branch to merge.');
  assert.equal(u.notes[t.key].edits, undefined);
});

test('summaryEdit: a topic with no summary yet gets one, undone to none; an unknown topic names the day\'s topics', () => {
  const d = dayDigest([task({})], dayKey(now), now);
  const e = ok(editNote(d, {}, 'Viewer', 'Merged.', at(13)));
  const u = ok(editNote(d, e.notes, 'Viewer', null, at(14)));
  assert.deepEqual(u.notes, {});
  assert.match((editNote(d, {}, 'Mascot', 'x', at(13)) as { error: string }).error, /No topic "Mascot".*Viewer/);
});

test('summaryEdit: an edited Today summary is written again once its tasks change; badly formed edits are dropped when read', () => {
  const tasks = [task({})];
  const d = dayDigest(tasks, dayKey(now), now);
  const t = d.topics[0];
  const e = ok(editNote(d, {}, 'Viewer', 'Merged.', at(13)));
  // T-1 got a new result: another signature, so the pass writes it again.
  const changed = dayDigest([task({ summary: 'Merged as abc123' })], dayKey(now), now).topics[0];
  assert.equal(applyNotes(e.notes, [changed], { topics: [{ key: t.key, text: 'New.' }] }, at(14))[t.key].text, 'New.');
  const read = cleanNotes({ [d.day]: { [t.key]: { sig: 's', text: 'x', at: at(13), edits: [{ was: 'a', at: at(12) }, { was: 1, at: at(12) }, 'no'] } } }, now)[d.day][t.key];
  assert.deepEqual(read.edits, [{ was: 'a', at: at(12) }]);
  assert.equal(cleanNotes({ [d.day]: { [t.key]: { sig: 's', text: 'x', at: at(13), edits: [] } } }, now)[d.day][t.key].edits, undefined);
});

test('summaryEdit: a labelled topic wins over a task titled the same; a task with none is found by its id in any case', () => {
  const d = dayDigest([task({ id: 'T-7', title: 'Viewer', topic: null }), task({ id: 'T-8', title: 'Other' })], dayKey(now), now);
  assert.equal(ok(editNote(d, {}, 'viewer', 'x', at(13))).name, 'Viewer');
  assert.ok(Object.keys(ok(editNote(d, {}, 'viewer', 'x', at(13))).notes)[0].startsWith('t:'));
  assert.deepEqual(Object.keys(ok(editNote(d, {}, 't-7', 'x', at(13))).notes), ['x:T-7']);
});
