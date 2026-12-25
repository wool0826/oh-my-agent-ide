import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DISPATCHER_DRAFT, Drafts, Kept, parseDraft } from '../src/shared/drafts';
import { menuPlace } from '../src/shared/menu';

const none = { text: '', files: [], reply: null };

test('a draft waits for its own Worker', () => {
  const d = new Drafts<string>();
  d.put('W-01', { text: 'for one', files: ['a.png'], reply: 'quote' });
  assert.deepEqual(d.take('W-02'), none);
  assert.deepEqual(d.take('W-01'), { text: 'for one', files: ['a.png'], reply: 'quote' });
  // Handed to the composer: not kept twice.
  assert.deepEqual(d.take('W-01'), none);
});

test('an empty composer leaves no draft', () => {
  const d = new Drafts<string>();
  d.put('W-01', { text: 'x', files: [], reply: null });
  d.put('W-01', { text: '  \n', files: [], reply: null });
  assert.equal(d.has('W-01'), false);
  d.put('W-01', { text: '', files: ['a.png'], reply: null });
  assert.equal(d.has('W-01'), true);
});

test('the kept files are a copy', () => {
  const d = new Drafts<string>();
  const files = ['a.png'];
  d.put('W-01', { text: '', files, reply: null });
  files.push('b.png');
  assert.deepEqual(d.take('W-01').files, ['a.png']);
});

test('a message that went while another Worker was open leaves its draft', () => {
  const d = new Drafts<string>();
  d.put('W-01', { text: 'sent text', files: ['a.png', 'b.png'], reply: 'quote' });
  d.sent('W-01', 'sent text', ['a.png'], 'quote');
  // A file added after the send stays.
  assert.deepEqual(d.take('W-01'), { text: '', files: ['b.png'], reply: null });
  d.put('W-01', { text: 'sent text', files: [], reply: null });
  d.sent('W-01', 'sent text', [], null);
  assert.equal(d.has('W-01'), false);
  // Text changed after the send is a new draft.
  d.put('W-01', { text: 'sent text and more', files: [], reply: null });
  d.sent('W-01', 'sent text', [], null);
  assert.equal(d.take('W-01').text, 'sent text and more');
});

test('drafts: a Worker keeps its "@" chips, and those that went leave the draft', () => {
  const d = new Drafts<string>();
  const a = { kind: 'repo' as const, id: 'app', label: 'app' };
  const b = { kind: 'task' as const, id: 'T-0001', label: 'T-0001', title: 'x' };
  d.put('W-01', { text: '', files: [], reply: null, mentions: [a] });
  assert.deepEqual(d.take('W-01').mentions, [a]);
  d.put('W-01', { text: 'hi', files: [], reply: null, mentions: [a, b] });
  d.sent('W-01', 'hi', [], null, [{ ...a }]);
  assert.deepEqual(d.take('W-01').mentions, [b]);
});

test('drafts: "@" chips alone are a draft, are kept for the next start and read back', () => {
  const d = new Drafts<string>();
  const m = { kind: 'file' as const, id: 'src/a.ts', label: 'a.ts', repo: 'app' };
  const saved = d.saved({ 'W-01': { text: '', files: [], reply: null, mentions: [m] } });
  assert.deepEqual(saved, { 'W-01': { text: '', files: [], reply: null, mentions: [m] } });
  d.load({ 'W-01': { text: '', files: [], mentions: [m, { kind: 'bad', id: 'x', label: 'x' }, 'x'] } }, () => true, () => null);
  assert.deepEqual(d.take('W-01').mentions, [m]);
});

test('drafts of Workers that are gone are dropped', () => {
  const d = new Drafts<string>();
  d.put('W-01', { text: 'a', files: [], reply: null });
  d.put('W-02', { text: 'b', files: [], reply: null });
  d.keep((id) => id === 'W-02');
  assert.equal(d.has('W-01'), false);
  assert.equal(d.has('W-02'), true);
});

test('a context menu opens at the pointer and stays inside the window', () => {
  assert.deepEqual(menuPlace(100, 100, 180, 70, 1000, 700), { left: 100, top: 100 });
  assert.deepEqual(menuPlace(950, 690, 180, 70, 1000, 700), { left: 812, top: 622 });
  // Bigger than the window: the top left wins.
  assert.deepEqual(menuPlace(50, 50, 400, 300, 300, 200), { left: 8, top: 8 });
});

test('drafts: what is kept for the next start has the composers on screen too, without the empty ones', () => {
  const d = new Drafts<string>();
  d.put('W-01', { text: 'for one', files: [], reply: null });
  d.put('W-02', { text: 'for two', files: [], reply: null });
  const saved = d.saved({ 'W-02': none, [DISPATCHER_DRAFT]: { text: 'to the Dispatcher', files: ['a.png'], reply: null } });
  assert.deepEqual(saved, { 'W-01': { text: 'for one', files: [], reply: null }, [DISPATCHER_DRAFT]: { text: 'to the Dispatcher', files: ['a.png'], reply: null } });
  // Saving takes nothing away from the drafts held.
  assert.equal(d.has('W-02'), true);
});

test('drafts: the next start gets back the drafts of the Workers still there', () => {
  const d = new Drafts<string>();
  d.load({ 'W-01': { text: 'one', files: ['a', 3], reply: 'q' }, 'W-09': { text: 'gone', files: [] }, 'W-02': { files: [] } }, (id) => id !== 'W-09', (r) => (typeof r === 'string' ? r : null));
  assert.deepEqual(d.take('W-01'), { text: 'one', files: ['a'], reply: 'q' });
  assert.equal(d.has('W-09'), false);
  assert.equal(d.has('W-02'), false);
  assert.equal(parseDraft('text', () => null), null);
});

test('drafts: any field keeps its own by key, handed back once', () => {
  const k = new Kept<string>((s) => !s.trim());
  k.put('note', 'half a note');
  assert.equal(k.take('script'), null);
  assert.equal(k.peek('note'), 'half a note');
  assert.equal(k.take('note'), 'half a note');
  assert.equal(k.take('note'), null);
});

test('drafts: a blank one leaves nothing, also over a kept one', () => {
  const k = new Kept<{ text: string; base: string }>((d) => d.text === d.base);
  k.put('app.md', { text: 'edited', base: 'read' });
  assert.equal(k.has('app.md'), true);
  k.put('app.md', { text: 'edited', base: 'edited' });
  assert.equal(k.has('app.md'), false);
});

test('drafts: what is dropped, or whose owner is gone, is not handed back', () => {
  const k = new Kept<string>((s) => !s);
  for (const id of ['a', 'b', 'c']) k.put(id, id);
  k.drop('a');
  k.keep((id) => id !== 'b');
  assert.deepEqual(['a', 'b', 'c'].map((id) => k.take(id)), [null, null, 'c']);
});

test('drafts: without a copy the object itself is kept, with one a copy', () => {
  const form = { name: 'x' };
  const same = new Kept<{ name: string }>((d) => !d.name);
  same.put('new', form);
  assert.equal(same.take('new'), form);
  const copied = new Kept<{ name: string }>((d) => !d.name, (d) => ({ ...d }));
  copied.put('new', form);
  form.name = 'y';
  assert.deepEqual(copied.take('new'), { name: 'x' });
});
