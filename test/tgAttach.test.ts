import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTACH_PHOTOS_MAX, DOC_BYTES_MAX, PHOTO_BYTES_MAX, attachPlan, isSecretName, mediaGroup, photoFit, refImages, type AttachCandidate } from '../src/shared/tgAttach';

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
