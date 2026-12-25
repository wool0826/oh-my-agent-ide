// The after-merge script (shared/afterMerge.ts, main/afterMerge.ts): what counts as the approved thing, which merges
// run it, and that only a press in the window turns it on. The scripts here are throwaway ones in a temp profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AM_FILES_MAX, AM_LIMIT_DEFAULT, AM_SEEN_MAX, amChange, amCounted, amDecide, amEnded, amLimit, amOffered, amSaid, amSeen, amState, amToday,
  cmdDiff, filesChanged, mergeKey, namedCandidates, namedPaths,
} from '../src/shared/afterMerge';
import { handOver } from '../src/shared/shell';
import { store } from '../src/main/store';
import { afterMerge, readNamed } from '../src/main/afterMerge';
import { mintPress } from '../src/main/userPress';
import { addScript, updateScript } from '../src/main/scripts';
import type { AfterMerge, ChatItem, Repo } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-aftermerge-'));
process.env.OMA_DATA_DIR = tmp;
const home = path.join(tmp, 'home');
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home, language: 'en', claudeRules: false, claudeMemory: false, accounts: [] }));

const base: AfterMerge = { scriptId: 's1', name: 'Deploy', cmd: 'node scripts/deploy.mjs', folder: 'shop', cwd: '/r/shop', files: [], limit: 5, approvedAt: '2026-12-24T01:00:00.000Z', seen: [] };
const noon = new Date(2026, 11, 24, 12);
const m = (key: string) => ({ repo: 'shop', task: 'T-0001', pr: key, key });

test('after-merge: the paths a command names are its words that could be files, and the file behind npm or make', () => {
  assert.deepEqual(namedPaths('node scripts/deploy.mjs --env=prod.env "out dir"'), ['node', 'scripts/deploy.mjs', 'prod.env', 'out', 'dir']);
  assert.deepEqual(namedPaths('npm run deploy'), ['npm', 'run', 'deploy', 'package.json']);
  assert.deepEqual(namedPaths('cd tools && make ship'), ['cd', 'tools', 'make', 'ship', 'Makefile']);
  // A variable, a glob, a home path and a URL are not paths that can be read.
  assert.deepEqual(namedPaths('sh $HOME/x.sh ~/y.sh dist/*.js https://example.com/a.sh'), ['sh']);
  assert.equal(namedPaths(Array.from({ length: 90 }, (_, i) => `f${i}`).join(' ')).length, AM_FILES_MAX);
});

test('after-merge: a named file that changed, went or appeared is a change, in the folder or in the merged branch', () => {
  const was = [{ path: 'a', tree: 'h1', merged: 'b1' }, { path: 'b', tree: null, merged: null }, { path: 'c', tree: 'h3', merged: 'b3' }];
  assert.deepEqual(filesChanged(was, was), []);
  assert.deepEqual(filesChanged(was, [{ path: 'a', tree: 'h2', merged: 'b1' }, was[1], was[2]]), ['a']);
  assert.deepEqual(filesChanged(was, [was[0], was[1], { path: 'c', tree: 'h3', merged: 'b9' }]), ['c']);
  assert.deepEqual(filesChanged(was, [was[0], { path: 'b', tree: 'new', merged: null }]), ['b', 'c']);
});

test('after-merge: the approval holds only for the same script, command text and folder', () => {
  const s = { cmd: base.cmd, repo: 'shop' };
  assert.equal(amChange(base, s, '/r/shop'), null);
  assert.equal(amChange(base, null), 'gone');
  assert.equal(amChange(base, { ...s, cmd: `${base.cmd} ` }), 'cmd');
  assert.equal(amChange(base, { ...s, repo: 'api' }), 'folder');
  assert.equal(amChange(base, s, '/moved/shop'), 'folder');
  assert.equal(amChange({ ...base, changed: { at: 'x', files: ['scripts/deploy.mjs'] } }, s), 'files');
  assert.equal(amState(base, s), 'set');
  assert.equal(amState({ ...base, paused: { at: 'x', code: 1 } }, s), 'paused');
  assert.equal(amState({ ...base, paused: { at: 'x', code: 1 } }, { ...s, cmd: 'rm -rf .' }), 'changed');
});

test('after-merge: a merge runs once, not when something changed, it is paused or the day is used up', () => {
  assert.deepEqual(amDecide(null, m('p1'), null, noon), { do: 'skip' });
  assert.deepEqual(amDecide(base, m('p1'), null, noon), { do: 'run' });
  assert.deepEqual(amDecide(amSeen(base, 'p1'), m('p1'), null, noon), { do: 'skip' });
  assert.deepEqual(amDecide(base, m('p1'), 'cmd', noon), { do: 'notRun', why: 'changed', say: true });
  assert.deepEqual(amDecide({ ...base, paused: { at: 'x', code: 1 } }, m('p1'), null, noon), { do: 'notRun', why: 'paused', say: true });
  // A change comes first: a paused script that also changed needs the approval, not a resume.
  assert.equal((amDecide({ ...base, paused: { at: 'x', code: 1 } }, m('p1'), 'files', noon) as { why: string }).why, 'changed');
  let a = base;
  for (let i = 0; i < 5; i++) a = amCounted(a, noon);
  assert.equal(amToday(a, noon), 5);
  assert.deepEqual(amDecide(a, m('p1'), null, noon), { do: 'notRun', why: 'limit', say: true });
  // The next day starts at none.
  const next = new Date(2026, 11, 25, 0, 5);
  assert.equal(amToday(a, next), 0);
  assert.deepEqual(amDecide(a, m('p1'), null, next), { do: 'run' });
});

test('after-merge: a row of merges that do not run leaves one block for each cause, the limit one for each day', () => {
  const said = { ...base, said: amSaid('changed', noon) };
  assert.deepEqual(amDecide(said, m('p2'), 'cmd', noon), { do: 'notRun', why: 'changed', say: false });
  assert.deepEqual(amDecide({ ...said, paused: { at: 'x', code: 1 } }, m('p2'), null, noon), { do: 'notRun', why: 'paused', say: true });
  const full = { ...base, runs: { day: '2026-12-24', n: 5 }, said: amSaid('limit', noon) };
  assert.equal((amDecide(full, m('p2'), null, noon) as { say: boolean }).say, false);
  assert.notEqual(amSaid('limit', noon), amSaid('limit', new Date(2026, 11, 25, 12)));
});

test('after-merge: the limit is one of three, and the merges remembered are the last fifty', () => {
  assert.deepEqual([3, 5, 10, 99, 0, 'x', undefined].map(amLimit), [3, 5, 10, AM_LIMIT_DEFAULT, AM_LIMIT_DEFAULT, AM_LIMIT_DEFAULT, AM_LIMIT_DEFAULT]);
  let a = base;
  for (let i = 0; i < AM_SEEN_MAX + 5; i++) a = amSeen(a, `p${i}`);
  assert.equal(a.seen.length, AM_SEEN_MAX);
  assert.equal(a.seen.at(-1), `p${AM_SEEN_MAX + 4}`);
  assert.equal(mergeKey({ pr: 'https://x/pull/1', task: 'T-1' }), 'https://x/pull/1');
  assert.equal(mergeKey({ task: 'T-1', commit: 'abc' }), 'local:T-1:abc');
});

test('after-merge: the first failure pauses it, a run that was stopped does not', () => {
  assert.equal(amEnded(base, { code: 0, stopped: false }, 't').paused, undefined);
  assert.deepEqual(amEnded(base, { code: 2, stopped: false }, 't', 'pr').paused, { at: 't', code: 2, pr: 'pr' });
  assert.deepEqual(amEnded(base, { code: null, stopped: true }, 't'), { ...base, last: { at: 't', code: null, stopped: true } });
});

test('after-merge: the app\'s own repository has no such setting, a local-only one has', () => {
  assert.equal(amOffered({ url: 'https://github.com/wool0826/oh-my-agent-ide.git' }), false);
  assert.equal(amOffered({ url: 'https://github.com/someone/shop.git' }), true);
  assert.equal(amOffered({ url: '', local: true }), true);
});

test('after-merge: a changed command shows the approved lines that went and the new ones in their place', () => {
  assert.deepEqual(cmdDiff('a\nb\nc', 'a\nB\nB2\nc'), [
    { text: 'a', mark: '' }, { text: 'b', mark: 'del' }, { text: 'B', mark: 'add' }, { text: 'B2', mark: 'add' }, { text: 'c', mark: '' },
  ]);
  assert.deepEqual(cmdDiff('a', 'a'), [{ text: 'a', mark: '' }]);
});

test('after-merge: the hand-over says the app ran it after the merge, not the user', () => {
  const text = handOver({ cmd: 'echo ok', repo: 'shop', code: 0, ms: 1000, out: 'ok\n', lines: 1, script: 'Deploy', merge: { repo: 'shop', task: 'T-0001', pr: 'https://x/pull/7', n: 1, limit: 5 } });
  assert.match(text, /after-merge script "Deploy" of shop/);
  assert.match(text, /PR https:\/\/x\/pull\/7 of T-0001/);
  assert.doesNotMatch(text, /The user ran/);
});

// ---- main: a local repository with throwaway scripts ----

const repoDir = path.join(tmp, 'shop');
const git = (...args: string[]) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim();
const logFile = path.join(tmp, 'runs.log');
const press = () => mintPress();
const blocks = (): ChatItem[] => store.data.chat.filter((c) => c.shell?.merge);
const record = () => store.data.afterMerge?.shop;
let n = 0;
const merge = () => ({ repo: 'shop', task: 'T-0001', key: `local:T-0001:${++n}` });
let scriptId = '';

function setUp() {
  fs.mkdirSync(repoDir, { recursive: true });
  // Appends "start" and, a moment later, "end": two runs at once would interleave.
  fs.writeFileSync(path.join(repoDir, 'step.mjs'), `import fs from 'node:fs';\nconst f = ${JSON.stringify(logFile)};\nfs.appendFileSync(f, 'start\\n');\nawait new Promise((r) => setTimeout(r, 300));\nfs.appendFileSync(f, 'end\\n');\n`);
  fs.writeFileSync(path.join(repoDir, 'fail.mjs'), 'process.exit(3);\n');
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'core.autocrlf', 'false');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  const repo: Repo = { name: 'shop', url: '', path: repoDir, description: '', defaultBranch: git('branch', '--show-current'), addedAt: new Date().toISOString(), local: true };
  store.load();
  store.data.repos.push(repo);
  scriptId = addScript({ name: 'Step', cmd: 'node step.mjs', repo: 'shop' });
}
const show = () => { const s = store.data.scripts!.find((x) => x.id === scriptId)!; return { cmd: s.cmd, folder: s.repo }; };
const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n') : []);

test('after-merge: nothing but a press made for the window approves, resumes, sets the limit or turns it off', async () => {
  setUp();
  for (const forged of [undefined, null, true, {}, { at: Date.now() }, Object.freeze({ at: Date.now() }), JSON.parse(JSON.stringify(mintPress()))]) {
    await assert.rejects(afterMerge.approve(forged, 'shop', scriptId, show(), 5), /Only the user/);
    assert.throws(() => afterMerge.resume(forged, 'shop'), /Only the user/);
    assert.throws(() => afterMerge.setLimit(forged, 'shop', 10), /Only the user/);
    assert.throws(() => afterMerge.off(forged, 'shop'), /Only the user/);
  }
  assert.equal(record(), undefined);
  // Off until approved: a merge does nothing.
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), []);
  assert.equal(blocks().length, 0);
});

test('after-merge: the approval is for what the window showed, and is a copy with the named files', async () => {
  await assert.rejects(afterMerge.approve(press(), 'shop', scriptId, { cmd: 'node other.mjs', folder: 'shop' }, 5), /script changed/);
  await assert.rejects(afterMerge.approve(press(), 'shop', scriptId, { cmd: 'node step.mjs', folder: '' }, 5), /script changed/);
  await assert.rejects(afterMerge.approve(press(), 'nope', scriptId, show(), 5), /No after-merge script/);
  await afterMerge.approve(press(), 'shop', scriptId, show(), 3);
  const a = record()!;
  assert.equal(a.cmd, 'node step.mjs');
  assert.equal(a.limit, 3);
  const f = a.files.find((x) => x.path === 'step.mjs')!;
  assert.match(f.tree!, /^[0-9a-f]{64}$/);
  assert.equal(f.merged, git('rev-parse', 'HEAD:step.mjs'));
});

test('after-merge: a merge runs the script once, with the merge on its block; the same merge again does nothing', async () => {
  const one = merge();
  afterMerge.onMerge(one);
  afterMerge.onMerge(one);
  await afterMerge.idle();
  afterMerge.onMerge(one);
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end']);
  const b = blocks();
  assert.equal(b.length, 1);
  assert.deepEqual(b[0].shell!.merge, { repo: 'shop', task: 'T-0001', n: 1, limit: 3 });
  assert.equal(b[0].shell!.code, 0);
  assert.equal(b[0].shell!.script, 'Step');
  assert.ok(record()!.seen.includes(one.key));
  assert.equal(record()!.last?.code, 0);
  // Seen late after a restart: the key was written to disk before the run, so it is known on the next start.
  store.flush();
  store.load();
  afterMerge.onMerge(one);
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end']);
});

test('after-merge: two merges close together run one after the other', async () => {
  fs.rmSync(logFile, { force: true });
  afterMerge.onMerge(merge());
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end', 'start', 'end']);
  assert.equal(amToday(record()!, new Date()), 3);
});

test('after-merge: at the daily limit it does not run and says so once; only the user raises the limit', async () => {
  fs.rmSync(logFile, { force: true });
  const before = blocks().length;
  afterMerge.onMerge(merge());
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), []);
  const b = blocks().slice(before);
  assert.equal(b.length, 1);
  assert.equal(b[0].shell!.merge!.notRun, 'limit');
  assert.equal(b[0].shell!.running, false);
  afterMerge.setLimit(press(), 'shop', 10);
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end']);
});

test('after-merge: an edit of the script does not carry the approval over, even back to a text that looks the same', async () => {
  fs.rmSync(logFile, { force: true });
  const before = blocks().length;
  updateScript(scriptId, { name: 'Step', cmd: 'node step.mjs && node fail.mjs', repo: 'shop' });
  afterMerge.onMerge(merge());
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), []);
  assert.deepEqual(blocks().slice(before).map((c) => c.shell!.merge!.notRun), ['changed']);
  // The block shows what was approved, not the new text.
  assert.equal(blocks().at(-1)!.shell!.cmd, 'node step.mjs');
  assert.equal(amState(record()!, store.data.scripts!.find((x) => x.id === scriptId)), 'changed');
  // Another script with the approved text is not the approved one.
  const twin = addScript({ name: 'Twin', cmd: 'node step.mjs', repo: 'shop' });
  assert.equal(record()!.scriptId, scriptId);
  assert.notEqual(twin, scriptId);
  updateScript(scriptId, { name: 'Step', cmd: 'node step.mjs', repo: 'shop' });
});

test('after-merge: a named file that a merge changed stops it, in the folder or only in the merged branch', async () => {
  fs.rmSync(logFile, { force: true });
  await afterMerge.approve(press(), 'shop', scriptId, show(), 10);
  const file = path.join(repoDir, 'step.mjs');
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, `${text}// more\n`);
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), []);
  assert.deepEqual(record()!.changed?.files, ['step.mjs']);
  assert.equal(blocks().at(-1)!.shell!.merge!.notRun, 'changed');
  // Put back and approved again, it runs.
  fs.writeFileSync(file, text);
  await afterMerge.approve(press(), 'shop', scriptId, show(), 10);
  assert.equal(record()!.changed, undefined);
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end']);
  // Merged, with the folder still as approved (a checkout that was not updated): the branch differs.
  fs.writeFileSync(file, `${text}// again
`);
  git('commit', '-q', '-am', 'again');
  fs.writeFileSync(file, text);
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.deepEqual(lines(), ['start', 'end']);
  assert.deepEqual(record()!.changed?.files, ['step.mjs']);
  git('checkout', '-q', '--', 'step.mjs');
});

test('after-merge: a name with no extension is checked as the files it may start', async () => {
  assert.deepEqual(namedCandidates('scripts/deploy').slice(0, 2), ['scripts/deploy.js', 'scripts/deploy.mjs']);
  assert.ok(namedCandidates('.\\deploy').includes('.\\deploy.cmd'));
  assert.deepEqual(namedCandidates('step.mjs'), []);
  const repo = store.repo('shop')!;
  const was = await readNamed('node step', repoDir, repo);
  assert.deepEqual(was.map((f) => f.path), ['node', 'step', 'step.mjs']);
  assert.ok(was[2].tree && was[2].merged);
  const file = path.join(repoDir, 'step.mjs');
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, `${text}// more
`);
  assert.deepEqual(filesChanged(was, await readNamed('node step', repoDir, repo)), ['step.mjs']);
  fs.writeFileSync(file, text);
  // One that appears later is a change too.
  fs.writeFileSync(path.join(repoDir, 'step.cmd'), 'echo ok');
  assert.deepEqual(filesChanged(was, await readNamed('node step', repoDir, repo)), ['step.cmd']);
  fs.rmSync(path.join(repoDir, 'step.cmd'));
});

test('after-merge: a file named in another case is the one git has, so a merge that changes only the branch is seen (T-0606)', { skip: process.platform === 'linux' }, async () => {
  const repo = store.repo('shop')!;
  const file = path.join(repoDir, 'scripts', 'Deploy.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '// one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'Deploy');
  const names = ['node Scripts/deploy.js', 'node scripts/deploy', 'cd SCRIPTS'];
  const was = await Promise.all(names.map((c) => readNamed(c, repoDir, repo)));
  // Merged, with the checkout still as it was: only the branch says that the file changed.
  fs.writeFileSync(file, '// two\n');
  git('commit', '-q', '-am', 'Deploy changes');
  fs.writeFileSync(file, '// one\n');
  const now = await Promise.all(names.map((c) => readNamed(c, repoDir, repo)));
  assert.deepEqual(was.map((w, i) => filesChanged(w, now[i]!)), [['Scripts/deploy.js'], ['scripts/deploy.js'], ['SCRIPTS']]);
  git('checkout', '-q', '--', 'scripts/Deploy.js');
  // A file git does not have is only the folder's.
  fs.writeFileSync(path.join(repoDir, 'local.js'), '');
  const own = (await readNamed('node local.js', repoDir, repo)).find((f) => f.path === 'local.js')!;
  assert.ok(own.tree && own.merged === null);
  fs.rmSync(path.join(repoDir, 'local.js'));
});

test('after-merge: a merged branch that cannot be fetched is not approved over, and a merge then does not run', async () => {
  fs.rmSync(logFile, { force: true });
  const repo = store.repo('shop')!;
  await afterMerge.approve(press(), 'shop', scriptId, show(), 10);
  // The repository now has a remote that does not answer.
  git('remote', 'add', 'origin', path.join(tmp, 'no-such-remote'));
  git('update-ref', `refs/remotes/origin/${repo.defaultBranch}`, 'HEAD');
  repo.local = false;
  repo.url = 'https://github.com/o/shop';
  try {
    afterMerge.onMerge(merge());
    await afterMerge.idle();
    assert.deepEqual(lines(), []);
    assert.equal(record()!.changed?.why, 'unread');
    assert.equal(blocks().at(-1)!.shell!.merge!.notRun, 'changed');
    assert.equal(amState(record()!, store.data.scripts!.find((x) => x.id === scriptId)), 'changed');
    await assert.rejects(afterMerge.approve(press(), 'shop', scriptId, show(), 10), /could not be fetched/);
    assert.equal(record()!.changed?.why, 'unread');
  } finally {
    repo.local = true;
    repo.url = '';
    git('remote', 'remove', 'origin');
  }
  await afterMerge.approve(press(), 'shop', scriptId, show(), 10);
  assert.equal(record()!.changed, undefined);
});

test('after-merge: a script edited while the files are read does not run', async () => {
  fs.rmSync(logFile, { force: true });
  await afterMerge.approve(press(), 'shop', scriptId, show(), 10);
  afterMerge.onMerge(merge());
  // The merge is reading the files now.
  const s = store.data.scripts!.find((x) => x.id === scriptId)!;
  const cmd = s.cmd;
  s.cmd = 'node fail.mjs';
  await afterMerge.idle();
  s.cmd = cmd;
  assert.deepEqual(lines(), []);
  assert.equal(blocks().at(-1)!.shell!.merge!.notRun, 'changed');
});

test('after-merge: the first failure pauses it until the user resumes', async () => {
  fs.rmSync(logFile, { force: true });
  const failing = addScript({ name: 'Fail', cmd: 'node fail.mjs', repo: 'shop' });
  await afterMerge.approve(press(), 'shop', failing, { cmd: 'node fail.mjs', folder: 'shop' }, 10);
  const before = blocks().length;
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  assert.equal(blocks().at(-1)!.shell!.code, 3);
  assert.equal(record()!.paused?.code, 3);
  afterMerge.onMerge(merge());
  afterMerge.onMerge(merge());
  await afterMerge.idle();
  // The failed run, then one "not run" block for the two merges after it.
  assert.deepEqual(blocks().slice(before).map((c) => c.shell!.merge!.notRun ?? 'ran'), ['ran', 'paused']);
  assert.throws(() => afterMerge.resume({ at: 1 }, 'shop'), /Only the user/);
  assert.ok(record()!.paused);
  afterMerge.resume(press(), 'shop');
  assert.equal(record()!.paused, undefined);
  afterMerge.off(press(), 'shop');
  assert.equal(record(), undefined);
});
