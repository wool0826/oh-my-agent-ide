// The move of the memory files into topics (T-0670), on a folder shaped like one the app wrote for a month, with made-up text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { forgetEntry, initMemory, memoryDigest, memorySync, memoryTold, repoMemory, revisePreference, saveEntry, syncMemory, workerMemoryDigest, writeMemory } from '../src/main/memory';
import { memoryTexts, readMemoryText } from '../src/main/memoryFiles';
import { commitAll, syncRepo } from '../src/main/memorySync';
import { paths } from '../src/main/paths';
import { loadSettings } from '../src/main/settings';
import { MOVED_FILE, afterPull, lostEntries, planMove } from '../src/shared/memoryMove';
import { fileEntries } from '../src/shared/memoryEdit';
import { ruleFile, type MemText } from '../src/shared/memoryTopics';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-memmove-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [] }));

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const day = (i: number) => `2026-11-${String((i % 28) + 1).padStart(2, '0')}`;
const lesson = (i: number, s: string) => `- ${s} _(${day(i)}, source: T-0${100 + i} W-0${i % 9} lesson)_`;
const said = (i: number, s: string) => `- ${s} _(${day(i)})_`;

const PREFS = [
  said(1, 'Run at most three Workers at a time.'),
  said(2, 'Buttons on every screen show an icon only.'),
  said(3, 'Write reports in Korean, with little text.'),
  said(4, 'Merge finished work without asking.'),
  said(5, 'Check pages in a headless browser with its own profile.'),
  said(6, 'Use pnpm in new projects.\n  Not in ones that have npm already.'),
  said(7, 'Mock-ups are drawn on the real screen.'),
  said(8, 'Ask before every deploy on Fridays.'),
  said(9, 'The rule to ask before every deploy on Fridays is withdrawn.'),
];
const APP = [
  said(1, 'The parser module is frozen until March.'),
  ...Array.from({ length: 8 }, (_, i) => lesson(i, `Lesson ${i}: the e2e flow number ${i} needs its own port and profile.`)),
  ...Array.from({ length: 4 }, (_, i) => lesson(i + 9, `Lesson ${i}: icons of panel ${i} are drawn with tokens.`)),
  ...Array.from({ length: 4 }, (_, i) => lesson(i + 13, `Lesson ${i}: store number ${i} keeps its keys in lower case.`)),
  lesson(18, 'Never delete the shared folder of node modules.'),
  lesson(19, 'esbuild needs the banner for a build of the main process.'),
];
const LIB = [said(3, 'Public names never change.'), lesson(4, 'The zip reader counts from the end of the file.')];

const OLD: Record<string, string> = {
  // An editor on Windows left one of them with CRLF.
  'preferences.md': `# Preferences and principles\n\nWhat every agent should know.\n\n${PREFS.join('\n')}\n`.replace(/\n/g, '\r\n'),
  'repos/app.md': `# app repository\n\n${APP.join('\n')}\n`,
  'repos/lib.md': `# lib repository\n\n${LIB.join('\n')}\n`,
  'notes.md': '# Notes\n\n- A loose note. _(2026-11-02)_\n',
  'bots/news.md': '# news\n\n- Ran twice. _(2026-11-02)_\n',
  'decisions/2026-11.md': '# Decisions 2026-11\n\n- Dispatcher: Which colour? → blue _(2026-11-03)_\n',
  'tasks/2026-11.md': '# Tasks 2026-11\n\n- T-0101 done. _(2026-11-03)_\n',
};

/** The data folder started over with the old files in it, under git as the app keeps them. */
async function profile(files: Record<string, string> | null = OLD, memoryRemote = '') {
  const root = paths().memory;
  assert.ok(root.startsWith(tmp), 'never outside the temp folder');
  // What the test before left to git ends first.
  loadSettings().memoryRemote = '';
  if (fs.existsSync(root)) await syncMemory();
  for (const dir of [root, paths().backups]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  fs.rmSync(paths().memoryMoving, { force: true });
  loadSettings().memoryRemote = memoryRemote;
  if (files) seed(root, files);
  return root;
}
function seed(root: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  git(root, 'init', '-q', '-b', 'master');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'Start memory');
}
const snapshot = () => Object.fromEntries([...memoryTexts().map((f) => f.rel), MOVED_FILE].map((rel) => [rel, readMemoryText(rel)]));
/** What the files say, whatever line ends they have. */
const oldTexts = (): MemText[] => Object.entries(OLD).map(([rel, text]) => ({ rel, text }));
const entries = (rel: string) => fileEntries(readMemoryText(rel)).map((e) => e.text);
const everyRule = () => memoryTexts().filter((f) => ruleFile(f.rel)).flatMap((f) => fileEntries(f.text).map((e) => e.text)).sort();

test('memoryMove: every entry from before is in a file of its scope after, once and word for word', async () => {
  await profile();
  await initMemory();
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
  assert.deepEqual(lostEntries(oldTexts(), memoryTexts().map((f) => ({ rel: f.rel, text: readMemoryText(f.rel) }))), []);
  // The others are as they were, byte for byte.
  for (const rel of ['notes.md', 'bots/news.md', 'decisions/2026-11.md', 'tasks/2026-11.md']) assert.equal(readMemoryText(rel), OLD[rel], rel);
});

test('memoryMove: standing rules and what the user said of a repository stay in the core, the rest is by topic', async () => {
  await profile();
  await initMemory();
  assert.deepEqual(entries('preferences.md'), [PREFS[0], PREFS[3], PREFS[5], PREFS[7], PREFS[8]]);
  assert.deepEqual(entries('preferences/ui.md'), [PREFS[1], PREFS[6]]);
  assert.deepEqual(entries('preferences/reports.md'), [PREFS[2]]);
  assert.deepEqual(entries('preferences/testing.md'), [PREFS[4]]);
  assert.deepEqual(entries('repos/app.md'), [APP[0], APP.at(-2)]);
  assert.deepEqual(['tests', 'ui', 'code', 'build'].map((x) => entries(`repos/app/${x}.md`).length), [8, 4, 4, 1]);
  assert.match(readMemoryText('preferences.md'), /^# Preferences and principles\r\n\r\nWhat every agent should know\.\r\n/);
});

test('memoryMove: the files are copied to data/backups first, and the move is one commit', async () => {
  const root = await profile();
  await initMemory();
  const dir = paths().backups;
  const copies = fs.readdirSync(dir);
  assert.deepEqual(copies.map((x) => x.replace(/-\d{4}-\d{2}-\d{2}T.*$/, '')).sort(), ['memory-notes', 'memory-preferences', 'memory-repos-app', 'memory-repos-lib']);
  assert.equal(fs.readFileSync(path.join(dir, copies.find((x) => x.startsWith('memory-preferences'))!), 'utf8'), OLD['preferences.md']);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'Move memory entries into topic files');
  assert.equal(git(root, 'status', '--porcelain'), '');
});

test('memoryMove: a second start changes nothing and makes no second copy', async () => {
  const root = await profile();
  await initMemory();
  const one = snapshot();
  const head = git(root, 'rev-parse', 'HEAD');
  const copies = fs.readdirSync(paths().backups);
  await initMemory();
  await syncMemory();
  assert.deepEqual(snapshot(), one);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(fs.readdirSync(paths().backups), copies);
});

test('memoryMove: a move cut off after the topic files goes on at the next start, with no entry twice', async () => {
  const root = await profile();
  const plan = planMove(oldTexts(), '', String);
  assert.ok(plan.topics.length > 4);
  // Cut off: some topic files are written, the core files are still whole and the list is not there.
  for (const f of plan.topics.slice(0, 3)) {
    fs.mkdirSync(path.dirname(path.join(root, f.rel)), { recursive: true });
    fs.writeFileSync(path.join(root, f.rel), f.text);
  }
  await initMemory();
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
});

test('memoryMove: a move cut off between the core files still lists what had gone', async () => {
  await profile();
  await initMemory();
  const whole = readMemoryText(MOVED_FILE);
  const root = await profile();
  const plan = planMove(oldTexts(), '', (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12));
  fs.writeFileSync(paths().memoryMoving, JSON.stringify({ keep: [], moved: plan.moved, copied: true }));
  for (const f of [...plan.topics, plan.cores[0]]) {
    fs.mkdirSync(path.dirname(path.join(root, f.rel)), { recursive: true });
    fs.writeFileSync(path.join(root, f.rel), f.text);
  }
  await initMemory();
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
  assert.deepEqual(readMemoryText(MOVED_FILE).split('\n').sort(), whole.split('\n').sort());
  assert.equal(fs.existsSync(paths().memoryMoving), false);
});

test('memoryMove: a file that cannot be written does not stop the start, and the move ends at the next one', async () => {
  const root = await profile();
  const core = path.join(root, 'repos/lib.md');
  fs.chmodSync(core, 0o444);
  await initMemory();
  assert.equal(readMemoryText(MOVED_FILE), '');
  fs.chmodSync(core, 0o666);
  await initMemory();
  assert.ok(readMemoryText(MOVED_FILE));
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
});

/** Runs `fn` with one file held by another program: it is there and cannot be read. */
async function unreadable(file: string, fn: () => unknown) {
  const read = fs.readFileSync;
  fs.readFileSync = ((f: fs.PathOrFileDescriptor, ...rest: []) => {
    if (typeof f === 'string' && path.resolve(f) === path.resolve(file)) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
    return read(f, ...rest);
  }) as typeof fs.readFileSync;
  try { await fn(); } finally { fs.readFileSync = read; }
}

test('memoryMove: a file that cannot be read is never taken for an empty one', async () => {
  const kept = lesson(2, 'An e2e flow of its own.');
  const root = await profile({ ...OLD, 'repos/app/tests.md': `# app: tests\n\n${kept}\n` });
  const tests = path.join(root, 'repos/app/tests.md');
  await unreadable(tests, initMemory);
  assert.deepEqual(entries('repos/app/tests.md'), [kept], 'the move waits');
  assert.equal(readMemoryText('repos/app.md'), OLD['repos/app.md']);
  await initMemory();
  assert.equal(entries('repos/app/tests.md').length, 9);
  await unreadable(tests, () => assert.throws(() => saveEntry('repo', 'Another fact.', 'app', { topic: 'tests' }), /EBUSY/));
  assert.equal(entries('repos/app/tests.md').length, 9);
});

test('memoryMove: the move does not write over a file it does not read as a topic', async () => {
  const root = await profile();
  fs.mkdirSync(path.join(root, 'preferences'));
  // The disk holds one file for both names where it ignores case.
  const own = path.join(root, 'preferences/ui.MD');
  fs.writeFileSync(own, 'Mine.');
  await initMemory();
  assert.equal(fs.readFileSync(own, 'utf8'), 'Mine.');
  assert.deepEqual(new Set(everyRule()), new Set([...PREFS, ...APP, ...LIB]));
});

test('memoryMove: a file made by hand with an odd name is left as it is and does not stop the others', async () => {
  const odd = `# Mine\n\n${lesson(1, 'An e2e test of my own.')}\n`;
  await profile({ ...OLD, 'repos/my notes.md': odd });
  await initMemory();
  assert.equal(readMemoryText('repos/my notes.md'), odd);
  assert.equal(entries('repos/app/tests.md').length, 8);
});

test('memoryMove: a mark that a merge brought back does not take out the only copy of an entry', () => {
  const x = lesson(1, 'An e2e flow needs a port.');
  const core = { rel: 'repos/a.md', text: `# a\n\n${x}\n` };
  const { moved, topics } = planMove([core], '', String);
  assert.deepEqual(afterPull([core], moved, String), []);
  assert.deepEqual(afterPull([core, ...topics], moved, String), [{ rel: 'repos/a.md', text: '# a\n\n' }]);
  assert.deepEqual(afterPull([core, { ...topics[0], rel: 'repos/b/tests.md' }], moved, String), [], 'the same text in another repository is no copy');
});

test('memoryMove: a save never writes over a topic file, whatever case or dots the repository is named with', async () => {
  await profile(null);
  await initMemory();
  for (const name of ['.github', 'MyApp', '..']) {
    saveEntry('repo', 'First fact for the topic.', name, { topic: 'tests' });
    const r = saveEntry('repo', 'Another one, quite different.', name, { topic: 'tests' });
    assert.equal(entries(r.file).length, 2, name);
    assert.ok(memoryTold().index.some((l) => l.startsWith(`- ${r.file}: `)), `${name} is in the index`);
  }
  const other = saveEntry('repo', 'A third thing said of it.', 'myapp', { topic: 'tests' });
  assert.equal(other.file, 'repos/MyApp/tests.md');
  assert.equal(entries(other.file).length, 3);
  assert.match(workerMemoryDigest('myapp'), /repos\/MyApp\/tests\.md/);
  assert.match(readMemoryText('preferences.md'), /^# Preferences/);
});

test('memoryMove: a folder that starts empty has nothing to move, now or later', async () => {
  await profile(null);
  await initMemory();
  assert.ok(readMemoryText(MOVED_FILE));
  saveEntry('preference', 'Buttons on every screen show an icon only.', null, { always: true });
  await initMemory();
  assert.equal(entries('preferences.md').length, 1);
});

test('memoryMove: the prompts hold the core and the index, in their limits', async () => {
  await profile();
  await initMemory();
  const d = memoryDigest(), w = workerMemoryDigest('app');
  assert.ok(d.length <= 5000 && w.length <= 4000);
  for (const s of [d, w]) {
    assert.match(s, /Run at most three Workers/);
    assert.match(s, /parser module is frozen/);
    assert.match(s, /- repos\/app\/tests\.md: Unit, e2e and browser checks\. Read before/);
    assert.doesNotMatch(s, /needs its own port|icon only/);
  }
  assert.match(d, /Public names never change/);
  assert.doesNotMatch(w, /Public names never change/);
});

test('memoryMove: the index follows an edit by hand, a new topic and a file that is gone', async () => {
  const root = await profile();
  await initMemory();
  writeMemory('preferences/ui.md', readMemoryText('preferences/ui.md').replace(/^> .*$/m, '> Buttons and drawings.'));
  assert.match(memoryDigest(), /- preferences\/ui\.md: Buttons and drawings\./);
  saveEntry('repo', 'Tag first, then publish.', 'app', { topic: 'release', about: 'Release steps. Read before a release.' });
  assert.ok(memoryTold().index.includes('- repos/app/release.md: Release steps. Read before a release.'));
  fs.rmSync(path.join(root, 'repos/app/release.md'));
  forgetEntry('preference', PREFS[4]);
  assert.doesNotMatch(memoryDigest(), /release\.md|preferences\/testing\.md/, 'a file with no entry left is not in it either');
});

test('memoryMove: replace, forget, repeat and correct find an entry in whichever file it is', async () => {
  await profile();
  await initMemory();
  const r = saveEntry('preference', 'Buttons on every screen show an icon and a label.', null, { replaces: 'Buttons on every screen show an icon only.' });
  assert.deepEqual([r.file, r.replaced], ['preferences/ui.md', PREFS[1]]);
  assert.equal(saveEntry('repo', 'The banner is what esbuild needs for a build of the main process.', 'app').kept, APP.at(-1));
  const f = forgetEntry('repo', 'esbuild needs the banner for a build', 'app');
  assert.ok('removed' in f && f.file === 'repos/app/build.md');
  revisePreference('Write reports in Korean, with little text.', 'Write reports in English.');
  assert.equal(entries('preferences/reports.md').length, 1);
  assert.match(readMemoryText('preferences/reports.md'), /Write reports in English/);
  const all = repoMemory('app');
  assert.ok(all.includes('frozen until March') && all.includes('Lesson 3: store number 3'), 'a PR from the notes reads the core and the topics');
});

test('memoryMove: always puts a saved entry in the core and takes it out of its topic; a full core refuses it', async () => {
  await profile();
  await initMemory();
  const r = saveEntry('preference', 'Buttons on every screen show an icon only.', null, { always: true });
  assert.deepEqual([r.file, r.from], ['preferences.md', 'preferences/ui.md']);
  assert.equal(entries('preferences/ui.md').length, 1);
  assert.equal(saveEntry('preference', 'Long rule. '.repeat(150), null, { always: true }).refused, 'full');
  assert.equal(saveEntry('preference', 'Something quite long to say. '.repeat(50)).file, 'preferences/general.md', 'one that did not ask for it goes to a topic');
});

/** Another PC: a clone the older app appends to, which knows nothing of topics. */
function otherPc(remote: string) {
  const dir = fs.mkdtempSync(path.join(tmp, 'pc-'));
  git(dir, 'clone', '-q', remote, '.');
  const append = async (rel: string, line: string) => {
    fs.appendFileSync(path.join(dir, rel), `${line}\n`);
    await commitAll(dir, `add: ${line}`);
  };
  const sync = async () => { const r = await syncRepo(dir, remote); assert.equal(r.ok, true, r.error ?? ''); };
  return { dir, append, sync, read: (rel: string) => { try { return fs.readFileSync(path.join(dir, rel), 'utf8'); } catch { return ''; } } };
}
function bare() {
  const dir = fs.mkdtempSync(path.join(tmp, 'remote-'));
  git(dir, 'init', '-q', '--bare', '-b', 'master');
  return dir;
}

test('memoryMove: with a PC on the older app nothing is lost and moved entries do not come back', async () => {
  const remote = bare();
  const root = await profile(OLD, remote);
  git(root, 'push', '-q', remote, 'master');
  const old = otherPc(remote);
  await initMemory();
  await syncMemory();
  assert.equal(entries('repos/app/tests.md').length, 8, 'moved after the first good sync');
  // The older app saves at the end of a core file it still has whole, then syncs both ways.
  await old.append('repos/app.md', lesson(20, 'The old PC learned this.'));
  await old.append('preferences.md', said(20, 'The old PC was told this.'));
  await old.sync();
  await syncMemory();
  const all = everyRule();
  assert.equal(new Set(all).size, all.length, 'no entry twice');
  assert.deepEqual(all, [...PREFS, ...APP, ...LIB, lesson(20, 'The old PC learned this.'), said(20, 'The old PC was told this.')].sort());
  assert.equal(entries('repos/app/tests.md').length, 8);
  await old.sync();
  assert.match(old.read('repos/app/tests.md'), /needs its own port/);
  assert.match(old.read('repos/app.md'), /The old PC learned this/);
  assert.doesNotMatch(old.read('repos/app.md'), /needs its own port/);
});

test('memoryMove: what an older PC brought back is taken out also when the push after the merge failed', async () => {
  const remote = bare();
  const root = await profile(OLD, remote);
  git(root, 'push', '-q', remote, 'master');
  await initMemory();
  await syncMemory();
  // The remote has a moved entry in the core again, as a line-by-line merge leaves it, and takes no push now.
  const old = otherPc(remote);
  await old.append('repos/app.md', APP[1]);
  await old.sync();
  const hook = path.join(remote, 'hooks', 'pre-receive');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await syncMemory();
  assert.equal(memorySync().state, 'error');
  assert.ok(!entries('repos/app.md').includes(APP[1]));
  fs.rmSync(hook);
  await syncMemory();
  assert.equal(memorySync().state, 'ok');
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
});

test('memoryMove: when an old remote joins and a file is locked, the next sync ends the move and keeps the own core', async () => {
  const remote = bare();
  git(await profile(OLD), 'push', '-q', remote, 'master');
  const root = await profile(null);
  await initMemory();
  const mine = 'Buttons on every screen of mine show an icon.';
  saveEntry('preference', mine, null, { always: true });
  await syncMemory();
  loadSettings().memoryRemote = remote;
  // The core file of the old remote is locked as soon as it is there.
  const write = fs.writeFileSync;
  const lib = path.join(root, 'repos/lib.md');
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: [string]) => {
    if (typeof f === 'string' && path.resolve(f) === path.resolve(lib)) throw new Error('EBUSY: resource busy');
    return write(f, ...rest);
  }) as typeof fs.writeFileSync;
  try { await syncMemory(); } finally { fs.writeFileSync = write; }
  assert.equal(entries('repos/lib.md').length, 2);
  assert.ok(fs.existsSync(paths().memoryMoving));
  assert.equal(git(root, 'status', '--porcelain', '--', '.moving.md'), '', 'nothing of it is in the synced folder');
  await syncMemory();
  assert.equal(memorySync().state, 'ok');
  assert.equal(fs.existsSync(paths().memoryMoving), false);
  const all = everyRule();
  assert.equal(new Set(all).size, all.length, 'no entry twice');
  assert.equal(all.length, PREFS.length + APP.length + LIB.length + 1);
  assert.ok(entries('preferences.md').some((e) => e.includes(mine)), 'what this PC had in its core stays there');
});

test('memoryMove: two PCs that both move make the same files', async () => {
  const remote = bare();
  const a = await profile(OLD, remote);
  git(a, 'push', '-q', remote, 'master');
  await initMemory();
  await syncMemory();
  const one = snapshot();
  // B has the same old files and moves on its own before it meets the remote.
  await profile();
  await initMemory();
  await syncMemory();
  assert.deepEqual(snapshot(), one);
  loadSettings().memoryRemote = remote;
  await syncMemory();
  assert.deepEqual(everyRule(), [...PREFS, ...APP, ...LIB].sort());
});

test('memoryMove: an entry put back into the core by hand stays there after a pull', async () => {
  const remote = bare();
  const root = await profile(OLD, remote);
  git(root, 'push', '-q', remote, 'master');
  await initMemory();
  await syncMemory();
  writeMemory('repos/app.md', `${readMemoryText('repos/app.md')}${APP[1]}\n`);
  const other = otherPc(remote);
  await other.append('notes.md', '- From the other PC.');
  await other.sync();
  await syncMemory();
  assert.match(readMemoryText('notes.md'), /From the other PC/);
  assert.ok(entries('repos/app.md').includes(APP[1]));
});
