import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookmarkExcerpt, bookmarkKey, EXCERPT_MAX, filterBookmarks, findLine, groupBookmarks, lineHash, parseBookmark, toggleBookmark, userBookmarkText, type Bookmark } from '../src/shared/bookmarks';

const chat = (id: string, at: string, excerpt = `said ${id}`): Bookmark => ({ id: `b-${id}`, at, box: 'chat', chatId: id, who: 'dispatcher', excerpt });
const line = (wid: string, ts: string, text: string, at: string): Bookmark => ({ id: `b-${wid}-${ts}`, at, box: 'worker', workerId: wid, line: { ts, hash: lineHash(text) }, who: 'worker', excerpt: text });

test('bookmarks: a line\'s hash is stable and tells texts apart', () => {
  assert.equal(lineHash('Done.'), lineHash('Done.'));
  assert.notEqual(lineHash('Done.'), lineHash('Done!'));
  assert.match(lineHash(''), /^[0-9a-f]{8}$/);
});

test('bookmarks: a user message is kept by its own words, without the quote, the mentions and the files', () => {
  assert.equal(userBookmarkText('Go with option A.'), 'Go with option A.');
  assert.equal(userBookmarkText('[Reply to Dispatcher]\n> Split or keep?\n\nKeep it.'), 'Keep it.');
  assert.equal(userBookmarkText('See this\n\n[Attached files]\n- C:\\a\\shot.png'), 'See this');
  assert.equal(userBookmarkText('[Reply to W-01]\n> Done.\n\nLook\n\n[Attached files]\n- /tmp/a.png'), 'Look');
  assert.equal(userBookmarkText('See @demo\n\n[Mentioned]\n- repository demo\n\n[Attached files]\n- /tmp/a.png'), 'See @demo');
  assert.equal(userBookmarkText('\n\n[Attached files]\n- /tmp/a.png'), '');
});

test('bookmarks: the excerpt is one line, cut at the limit', () => {
  assert.equal(bookmarkExcerpt('  two\n\nlines  '), 'two lines');
  const long = bookmarkExcerpt('가'.repeat(EXCERPT_MAX + 10));
  assert.equal([...long].length, EXCERPT_MAX);
  assert.ok(long.endsWith('…'));
  assert.equal(bookmarkExcerpt('x'.repeat(EXCERPT_MAX)), 'x'.repeat(EXCERPT_MAX));
});

test('bookmarks: the same message toggles off, another one is added', () => {
  const a = chat('c1', '2026-12-01T10:00:00Z');
  const list = toggleBookmark([], a);
  assert.equal(list.length, 1);
  assert.deepEqual(toggleBookmark(list, { ...a, id: 'other id' }), []);
  assert.equal(toggleBookmark(list, chat('c2', '2026-12-01T11:00:00Z')).length, 2);
  // A Worker's line is the same line by its Worker, time and text.
  const w = line('W-01', '2026-12-01T09:00:00Z', 'Found it.', '2026-12-01T12:00:00Z');
  assert.equal(bookmarkKey(w), bookmarkKey({ ...w, at: 'later' } as Bookmark));
  assert.notEqual(bookmarkKey(w), bookmarkKey({ ...w, workerId: 'W-02' }));
});

test('bookmarks: a Worker\'s line is found by its time and text, not by its place', () => {
  const log = [
    { ts: '2026-12-01T09:00:00Z', text: 'Started.' },
    { ts: '2026-12-01T09:00:00Z', text: 'Found it.' },
    { ts: '2026-12-01T09:05:00Z', text: 'Found it.' },
  ];
  assert.equal(findLine(log, { ts: '2026-12-01T09:00:00Z', hash: lineHash('Found it.') }), 1);
  assert.equal(findLine(log, { ts: '2026-12-01T09:05:00Z', hash: lineHash('Found it.') }), 2);
  assert.equal(findLine(log, { ts: '2026-12-01T09:00:00Z', hash: lineHash('Edited.') }), -1);
});

test('bookmarks: grouped by conversation, the Dispatcher\'s first, newest first inside', () => {
  const groups = groupBookmarks([
    line('W-02', '2026-12-01T08:00:00Z', 'a', '2026-12-01T13:00:00Z'),
    chat('c1', '2026-12-01T10:00:00Z'),
    line('W-01', '2026-12-01T08:00:00Z', 'b', '2026-12-01T12:00:00Z'),
    chat('c2', '2026-12-01T11:00:00Z'),
    line('W-02', '2026-12-01T08:30:00Z', 'c', '2026-12-01T09:00:00Z'),
  ]);
  assert.deepEqual(groups.map((g) => g.key), ['chat', 'w:W-02', 'w:W-01']);
  assert.deepEqual(groups[0].items.map((b) => b.chatId), ['c2', 'c1']);
  assert.deepEqual(groups[1].items.map((b) => b.excerpt), ['a', 'c']);
  assert.equal(groups[1].workerId, 'W-02');
});

test('bookmarks: the search keeps the ones holding every word', () => {
  const list = [{ ...chat('c1', '2026-12-01T10:00:00Z', 'Release on Friday'), taskId: 'T-0211' }, line('W-06', 't', 'The port is not fixed', 'u')];
  assert.equal(filterBookmarks(list, '').length, 2);
  assert.deepEqual(filterBookmarks(list, 'friday t-0211').map((b) => b.id), ['b-c1']);
  assert.deepEqual(filterBookmarks(list, 'w-06 PORT').map((b) => b.box), ['worker']);
  assert.deepEqual(filterBookmarks(list, 'friday port'), []);
});

test('bookmarks: a record is read back only when it points somewhere', () => {
  const ok = parseBookmark({ ...line('W-01', 't', 'x', 'u'), note: 'look', extra: 1 });
  assert.deepEqual(ok, { id: 'b-W-01-t', at: 'u', box: 'worker', who: 'worker', excerpt: 'x', workerId: 'W-01', line: { ts: 't', hash: lineHash('x') }, note: 'look' });
  assert.equal(parseBookmark({ ...chat('c1', 'u'), chatId: undefined }), null);
  assert.equal(parseBookmark({ ...line('W-01', 't', 'x', 'u'), line: undefined }), null);
  assert.equal(parseBookmark({ ...chat('c1', 'u'), who: 'someone' }), null);
  assert.equal(parseBookmark('text'), null);
  assert.equal([...parseBookmark(chat('c1', 'u', 'y'.repeat(500)))!.excerpt].length, EXCERPT_MAX);
});
