import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tr } from '../src/shared/i18n';
import { ATTACH_PHOTOS_MAX, DOC_BYTES_MAX, PHOTO_BYTES_MAX, attachPlan, isSecretName, mediaGroup, notSentLine, notSentNote, photoFit, refImages, type AttachCandidate, type Skipped } from '../src/shared/tgAttach';

const ROOTS = ['C:\\oma\\worktrees', 'C:\\Users\\u\\AppData\\Local\\Temp\\claude'];
const at = (p: string, size = 1000, real = p): AttachCandidate => ({ path: p, real, size });

test('tgAttach: images go as photos and reports as documents; files outside the Workers\' folders do not go', () => {
  const plan = attachPlan([
    at('C:\\oma\\worktrees\\repo\\W-1\\shots\\home-after.png'),
    at('C:\\Users\\u\\AppData\\Local\\Temp\\claude\\x\\scratchpad\\home-before.JPG'),
    at('c:/OMA/worktrees/repo/W-1/report.md'),
    at('C:\\oma\\worktrees\\repo\\W-1\\anim.gif'),
    at('C:\\Users\\u\\Documents\\taxes.pdf'),
    at('C:\\oma\\worktrees\\repo\\W-1\\link.png', 1000, 'C:\\Users\\u\\Pictures\\private.png'),
    at('\\\\host\\share\\x.png'),
    at('C:\\oma\\worktrees\\repo\\W-1\\..\\..\\..\\Users\\u\\a.png'),
    at('C:\\oma\\worktrees\\repo\\W-1\\shots\\home-after.png'),
  ], ROOTS, true);
  assert.deepEqual(plan.photos.map((f) => f.name), ['home-after.png', 'home-before.JPG']);
  assert.deepEqual(plan.docs.map((f) => f.name), ['report.md', 'anim.gif']);
  assert.deepEqual(plan.skipped.map((s) => s.why), ['outside', 'outside', 'remote', 'remote']);
  // On a Mac or Linux the case of a folder counts.
  assert.equal(attachPlan([at('/Users/u/OMA/worktrees/a.png')], ['/Users/u/oma/worktrees'], false).photos.length, 0);
});

test('tgAttach: no file whose name says it holds secrets goes, even inside a worktree', () => {
  for (const n of ['.env', '.env.local', 'prod.env', 'id_rsa', 'id_ed25519.pub', 'server.pem', 'app.key', 'store.p12', '.npmrc', '.git-credentials', 'credentials.json', 'aws_credentials', 'client-secret.json', 'settings.local.json']) {
    assert.equal(isSecretName(`C:\\oma\\worktrees\\r\\${n}`), true, n);
  }
  for (const n of ['server.pem.', '.env ', 'auth.json', '.git\\config', '.ssh\\known_hosts', '.claude\\settings.json']) assert.equal(isSecretName(`C:\\oma\\worktrees\\r\\${n}`), true, n);
  for (const n of ['report.md', 'home-after.png', 'tokens.css', 'keyboard.md', 'environment.md']) assert.equal(isSecretName(n), false, n);
  const plan = attachPlan([at('C:\\oma\\worktrees\\r\\.env'), at('C:\\oma\\worktrees\\r\\shot.png', 1000, 'C:\\oma\\worktrees\\r\\secrets.png')], ROOTS, true);
  assert.equal(plan.photos.length + plan.docs.length, 0);
  assert.deepEqual(plan.skipped.map((s) => s.why), ['secret', 'secret']);
});

test('tgAttach: size and count caps per message', () => {
  const w = (n: string, size: number) => at(`C:\\oma\\worktrees\\r\\${n}`, size);
  const plan = attachPlan([
    w('empty.md', 0), w('huge.zip', DOC_BYTES_MAX + 1), w('big.png', 30 * 1024 * 1024),
    ...Array.from({ length: ATTACH_PHOTOS_MAX + 1 }, (_, i) => w(`s${i}.png`, 100)),
    w('a.html', 20 * 1024 * 1024), w('b.html', 25 * 1024 * 1024),
  ], ROOTS, true);
  assert.equal(plan.photos.length, ATTACH_PHOTOS_MAX);
  // A big photo counts as the 10 MB it is sent as; the second large report would pass the 50 MB together.
  assert.equal(plan.photos[0]!.name, 'big.png');
  assert.deepEqual(plan.docs.map((f) => f.name), ['a.html']);
  assert.deepEqual(plan.skipped.map((s) => `${s.path.split('\\').pop()}:${s.why}`), ['empty.md:empty', 'huge.zip:tooBig', 's9.png:tooMany', 's10.png:tooMany', 'b.html:tooBig']);
});

test('tgAttach: a photo over Telegram\'s limits is made smaller, a long strip goes as a document', () => {
  assert.equal(photoFit(1280, 800, 300_000), 'keep');
  assert.deepEqual(photoFit(5120, 3200, PHOTO_BYTES_MAX + 1), { w: 2560, h: 1600 });
  assert.deepEqual(photoFit(8000, 4000, 1000), { w: 2560, h: 1280 });
  assert.equal(photoFit(200, 9000, 1000), 'doc');
  assert.equal(photoFit(0, 0, 1000), 'doc');
  assert.deepEqual(mediaGroup([{ name: 'a.png', kind: 'photo' }, { name: 'b.md', kind: 'doc' }]),
    [{ type: 'photo', media: 'attach://f0', caption: 'a.png' }, { type: 'document', media: 'attach://f1' }]);
  assert.deepEqual(refImages([{ url: 'https://x/y.png' }, { path: 'C:\\r\\mock.png' }, { path: 'C:\\r\\notes.md' }, { path: 'C:\\r\\mock.png' }]), ['C:\\r\\mock.png']);
});

const en = ((k: never, v?: Record<string, string | number>) => tr('en', k, v)) as never;
const ko = ((k: never, v?: Record<string, string | number>) => tr('ko', k, v)) as never;

test('tgAttach: the line under a message names each file left out with its reason, in the user\'s language', () => {
  const skipped: Skipped[] = [
    { path: 'C:\\oma\\workspaces\\W-1\\OhMyAgentIDE-Setup-1.0.539.exe', why: 'tooBig' },
    { path: 'C:\\oma\\workspaces\\W-1\\gone.png', why: 'missing' },
    { path: 'C:\\oma\\workspaces\\W-1\\report.html', why: 'failed' },
  ];
  assert.equal(notSentLine(en, skipped), '📎 <i>Not sent: OhMyAgentIDE-Setup-1.0.539.exe (over 50 MB), gone.png (no such file), report.html (upload failed)</i>');
  assert.equal(notSentLine(ko, skipped), '📎 <i>보내지 못함: OhMyAgentIDE-Setup-1.0.539.exe (50 MB 초과), gone.png (파일 없음), report.html (전송 실패)</i>');
  assert.equal(notSentLine(en, []), '');
});

test('tgAttach: every reason a file is left out has its words in both languages', () => {
  for (const why of ['remote', 'outside', 'secret', 'empty', 'tooBig', 'tooMany', 'missing', 'failed'] as const) {
    for (const say of [en, ko]) assert.doesNotMatch(notSentLine(say, [{ path: '/w/a.bin', why }]), /tg\.nf\./, why);
  }
});

test('tgAttach: a file that may hold secrets is counted, never named, whatever it was left out for', () => {
  const skipped: Skipped[] = [
    { path: 'C:\\oma\\worktrees\\r\\.env.production', why: 'secret' },
    { path: 'C:\\Users\\u\\prod-db-password.txt', why: 'outside' },
    { path: 'C:\\Users\\u\\notes.md', why: 'outside' },
  ];
  const line = notSentLine(en, skipped);
  assert.equal(line, '📎 <i>Not sent: notes.md (outside Worker folders), 2 file(s) (may hold secrets)</i>');
  const note = notSentNote(skipped, 'T-9');
  assert.doesNotMatch(note, /\.env|password/);
  assert.match(note, /with T-9.*C:\\Users\\u\\notes\.md \(outside the Worker folders\); 2 file\(s\) held back/);
});

test('tgAttach: many files left out stay one short line, and a name cannot break the HTML', () => {
  const many: Skipped[] = Array.from({ length: 30 }, (_, i) => ({ path: `/w/${'x'.repeat(200)}-${i}.zip`, why: 'tooMany' as const }));
  const line = notSentLine(en, many);
  assert.ok(line.length < 500, String(line.length));
  assert.match(line, /, \+25 more<\/i>$/);
  assert.doesNotMatch(line, /\n/);
  assert.equal(notSentLine(en, [{ path: '/w/a<b>&.txt', why: 'empty' }, { path: '/w/a<b>&.txt', why: 'empty' }]), '📎 <i>Not sent: a&lt;b&gt;&amp;.txt (empty)</i>');
});

test('tgAttach: the Dispatcher\'s line gives the full path and the reason of each file', () => {
  assert.equal(notSentNote([{ path: 'C:\\oma\\workspaces\\W-1\\Setup.exe', why: 'tooBig' }], 'T-0567'),
    'Telegram: file(s) not sent to the phone with T-0567, still on this computer: C:\\oma\\workspaces\\W-1\\Setup.exe (over the 50 MB limit)');
  assert.equal(notSentNote([]), '');
});
