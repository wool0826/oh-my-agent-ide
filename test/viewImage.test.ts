import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { viewImage } from '../src/main/previews';

// home/ws/T-1/page.html shows images from home/ws (T-0564); home/out is outside it.
function tree() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-img-'));
  const ws = path.join(home, 'ws'), t1 = path.join(ws, 'T-1'), out = path.join(home, 'out');
  for (const d of [path.join(t1, 'img'), path.join(ws, 'shots'), out]) fs.mkdirSync(d, { recursive: true });
  const page = path.join(t1, 'page.html');
  fs.writeFileSync(page, '<img src="img/a.png">');
  for (const f of [path.join(t1, 'img', 'a.png'), path.join(ws, 'shots', 'b.webp'), path.join(out, 'secret.png')]) fs.writeFileSync(f, 'px');
  fs.writeFileSync(path.join(t1, 'img', 'notes.txt'), 'text');
  fs.writeFileSync(path.join(t1, 'img', 'notes.png.txt'), 'text');
  return { home, ws, t1, out, page, done: () => fs.rmSync(home, { recursive: true, force: true }) };
}

test('viewImage: a reported page shows an image in its folder or the one above, with its type', async () => {
  const t = tree();
  try {
    assert.deepEqual(await viewImage(path.join(t.t1, 'img', 'a.png'), [t.page], t.home), { file: fs.realpathSync(path.join(t.t1, 'img', 'a.png')), type: 'image/png', size: 2 });
    assert.equal((await viewImage(path.join(t.ws, 'shots', 'b.webp'), [t.page], t.home))?.type, 'image/webp');
  } finally { t.done(); }
});

test('viewImage: refuses an image outside the folders, of no reported page, gone, or not an image', async () => {
  const t = tree();
  try {
    assert.equal(await viewImage(path.join(t.out, 'secret.png'), [t.page], t.home), null);
    assert.equal(await viewImage(path.join(t.t1, 'img', 'a.png'), [], t.home), null);
    assert.equal(await viewImage(path.join(t.t1, 'img', 'gone.png'), [t.page], t.home), null);
    assert.equal(await viewImage(path.join(t.t1, 'img', 'notes.txt'), [t.page], t.home), null);
    assert.equal(await viewImage(path.join(t.t1, 'img', 'notes.png.txt'), [t.page], t.home), null);
    assert.equal(await viewImage('img/a.png', [t.page], t.home), null);
    // A relative page name grants no folder.
    assert.equal(await viewImage(path.join(t.t1, 'img', 'a.png'), [path.relative(process.cwd(), t.page)], t.home), null);
  } finally { t.done(); }
});

test('viewImage: refuses a path that climbs out with ..', async () => {
  const t = tree();
  try {
    assert.equal(await viewImage(path.join(t.t1, 'img', '..', '..', '..', 'out', 'secret.png'), [t.page], t.home), null);
    assert.equal(await viewImage(`${t.t1}${path.sep}..${path.sep}shots${path.sep}b.webp`, [t.page], t.home), null);
  } finally { t.done(); }
});

test('viewImage: refuses an image reached by a link that leads out of the folders', async () => {
  const t = tree();
  try {
    // A folder link (a junction on Windows needs no rights) and a file link named as an image.
    fs.symlinkSync(t.out, path.join(t.t1, 'img', 'linked'), 'junction');
    assert.equal(await viewImage(path.join(t.t1, 'img', 'linked', 'secret.png'), [t.page], t.home), null);
    let fileLink = true;
    try { fs.symlinkSync(path.join(t.t1, 'img', 'notes.txt'), path.join(t.t1, 'img', 'n.png'), 'file'); } catch { fileLink = false; }
    if (fileLink) assert.equal(await viewImage(path.join(t.t1, 'img', 'n.png'), [t.page], t.home), null);
  } finally { t.done(); }
});

test('viewImage: a page in the home shows nothing, so it cannot reach the whole home', async () => {
  const t = tree();
  try {
    const page = path.join(t.home, 'r.html');
    fs.writeFileSync(page, 'x');
    assert.equal(await viewImage(path.join(t.out, 'secret.png'), [page], t.home), null);
  } finally { t.done(); }
});
