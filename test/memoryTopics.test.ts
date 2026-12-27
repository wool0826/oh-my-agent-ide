// Which file a memory entry goes to, and the index of the files prompts do not hold (T-0670).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INDEX_MAX, TOPICS_MAX, autoTopic, coreFile, customMax, headOf, isCore, memoryIndex, placeEntry, ruleFile, topicFile, topicHead, topicSlug,
  type MemText, type PlaceAsk,
} from '../src/shared/memoryTopics';

const file = (rel: string, about: string | null, ...entries: string[]): MemText => ({ rel, text: `# ${rel}\n${about ? `> ${about}\n` : ''}\n${entries.map((e) => `- ${e}\n`).join('')}` });
const ask = (a: Partial<PlaceAsk>): PlaceAsk => ({ scope: 'repo', text: 'Some fact', topics: [], room: true, ...a });

test('memoryTopics: a path names its scope, repository and topic', () => {
  assert.deepEqual(ruleFile('preferences.md'), { scope: 'preference', repo: null, topic: null });
  assert.deepEqual(ruleFile('preferences/ui.md'), { scope: 'preference', repo: null, topic: 'ui' });
  assert.deepEqual(ruleFile('repos/my.app.md'), { scope: 'repo', repo: 'my.app', topic: null });
  assert.deepEqual(ruleFile('repos/my.app/tests.md'), { scope: 'repo', repo: 'my.app', topic: 'tests' });
  for (const rel of ['notes.md', 'tasks/2026-11.md', 'bots/a.md', 'repos/a/b/c.md']) assert.equal(ruleFile(rel), null, rel);
  assert.equal(coreFile('repo', 'My App'), 'repos/My-App.md');
  assert.equal(topicFile('repo', 'My App', 'ui'), 'repos/My-App/ui.md');
  for (const name of ['.', '..', '.git', '.GIT.']) assert.equal(coreFile('repo', name), 'repos/misc.md', name);
  assert.equal(topicFile('repo', '.github', 'ui'), 'repos/.github/ui.md');
  assert.deepEqual([isCore('repos/a.md'), isCore('repos/a/ui.md'), isCore('notes.md')], [true, false, false]);
});

test('memoryTopics: a standing rule stays in the core, a rule about one kind of work goes to its topic', () => {
  const pref = (s: string) => autoTopic('preference', s, false);
  assert.equal(pref('Run at most three Workers at a time.'), null);
  assert.equal(pref('Merge finished work without asking when all tests pass.'), null, 'merging is a standing rule, whatever words come with it');
  assert.equal(pref('Never delete a screen without approval.'), null);
  assert.equal(pref('Buttons show an icon only.'), 'ui');
  assert.equal(pref('보고서는 한국어로 짧게 쓴다.'), 'reports');
  assert.equal(pref('Use a headless browser with its own profile.'), 'testing');
});

test("memoryTopics: what the user said of a repository stays in its core, a Worker's lesson goes to a topic", () => {
  assert.equal(autoTopic('repo', 'Every e2e flow runs before a PR.', false), null);
  assert.equal(autoTopic('repo', 'Every e2e flow needs its own port.', true), 'tests');
  assert.equal(autoTopic('repo', 'The parser drops a trailing comma.', true), 'code');
  assert.equal(autoTopic('repo', 'Never delete the shared worktree folder.', true), null, 'what cannot be undone is always read');
});

test('memoryTopics: with the core full an entry goes to a topic, so it is never refused by itself', () => {
  assert.equal(autoTopic('preference', 'Run at most three Workers.', false, false), 'general');
  assert.equal(autoTopic('repo', 'Merge only when the tests pass.', false, false), 'tests');
  assert.equal(autoTopic('repo', 'Said by the user.', false, false), 'general');
});

test('memoryTopics: always means the core, and is refused when the core is full', () => {
  assert.deepEqual(placeEntry(ask({ always: true, topic: 'ui' })), { topic: null });
  assert.deepEqual(placeEntry(ask({ always: true, room: false })), { refused: 'full' });
});

test('memoryTopics: a new topic needs a description, a built-in one or one with a file does not', () => {
  assert.deepEqual(placeEntry(ask({ topic: 'Release steps' })), { refused: 'about' });
  assert.deepEqual(placeEntry(ask({ topic: 'Release steps', about: ' Versions.\n Read before a release. ' })), { topic: 'release-steps', about: 'Versions. Read before a release.' });
  assert.deepEqual(placeEntry(ask({ topic: 'release-steps', topics: ['release-steps'] })), { topic: 'release-steps' });
  const ui = placeEntry(ask({ topic: 'UI.md' }));
  assert.ok('topic' in ui && ui.topic === 'ui' && ui.about);
  assert.deepEqual(placeEntry(ask({ topic: '화면' })), { refused: 'name' });
  assert.equal(topicSlug('../../etc/passwd'), 'etc-passwd');
});

test('memoryTopics: topics do not multiply past the limit', () => {
  const own = Array.from({ length: customMax('repo') }, (_, i) => `own-${i}`);
  assert.deepEqual(placeEntry(ask({ topic: 'one-more', about: 'x', topics: own })), { refused: 'topics' });
  assert.ok('topic' in placeEntry(ask({ topic: 'tests', topics: own })), 'a built-in one has its place kept');
  assert.equal(own.length + 5, TOPICS_MAX);
});

test('memoryTopics: a new topic file says in its second line what it holds', () => {
  const head = topicHead('repo', 'app', 'tests');
  assert.match(head, /^# app: tests\n> .+ Read before .+\n\n$/);
  assert.deepEqual(headOf(head.replace(/\n/g, '\r\n')), { title: 'app: tests', about: 'Unit, e2e and browser checks. Read before writing, running or fixing tests.' });
});

test('memoryTopics: the index has a line for each file prompts do not hold, in a fixed order', () => {
  const files = [
    file('repos/app/tests.md', 'Checks. Read before tests.', 'a'), file('notes.md', null, 'Buy milk _(2026-12-01)_'), file('repos/app.md', null, 'core'),
    file('preferences/ui.md', 'Screens. Read before one.', 'b'), file('bots/x.md', null, 'c'), { rel: 'tasks/2026-11.md', text: '' }, file('repos/app/empty.md', 'Nothing yet.'),
  ];
  const index = memoryIndex(files);
  assert.deepEqual(index.slice(0, 3), ['- preferences/ui.md: Screens. Read before one.', '- repos/app/tests.md: Checks. Read before tests.', '- notes.md: notes.md · Buy milk']);
  assert.match(index[3], /^- decisions\/, tasks\/: /);
  assert.equal(index.length, 4);
  assert.deepEqual(memoryIndex([...files].reverse()), index);
});

test('memoryTopics: one more entry in a file that is there changes nothing in the index', () => {
  const one = [file('preferences/ui.md', 'Screens.', 'a')];
  assert.deepEqual(memoryIndex([file('preferences/ui.md', 'Screens.', 'a', 'b', 'c')]), memoryIndex(one));
});

test('memoryTopics: a long index folds the topics of a repository into one line and stays in its limit', () => {
  const files = Array.from({ length: 12 }, (_, r) => ['build', 'code', 'tests', 'ui'].map((t) => file(`repos/repo-${r}/${t}.md`, 'What it holds and when to read it. '.repeat(4), 'x'))).flat();
  const index = memoryIndex(files);
  assert.ok(index.join('\n').length <= INDEX_MAX);
  assert.ok(index.some((l) => /^- repos\/repo-\d+\/: build, code, tests, ui \(\.md\)/.test(l)));
  for (let r = 0; r < 12; r++) assert.ok(index.some((l) => l.startsWith(`- repos/repo-${r}/`)), `repo-${r} is named`);
});

test('memoryTopics: files that fit no index are said to be there', () => {
  const index = memoryIndex(Array.from({ length: 90 }, (_, i) => file(`hand-made-${i}.md`, 'Something. '.repeat(20), 'x')));
  assert.ok(index.join('\n').length <= INDEX_MAX);
  assert.match(index.at(-1)!, /More files: .*recall/);
});
