import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { checkPackDir, importPack, listPacks, packFile, packsDir, removePack } from '../src/main/mascots';
import { mascotUrl } from '../src/shared/mascot';

process.env.OMA_MASCOT_BUILTIN = path.resolve('assets/mascot/placeholder');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-mascot-'));
const none = () => null;

/** A copy of the built-in pack under another id, with `edit` applied to its manifest. */
function pack(name: string, edit: (m: Record<string, unknown>) => void = () => {}) {
  const dir = path.join(scratch, name);
  fs.cpSync(process.env.OMA_MASCOT_BUILTIN!, dir, { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'mascot.json'), 'utf8'));
  m.id = name;
  m.name = name;
  edit(m);
  fs.writeFileSync(path.join(dir, 'mascot.json'), JSON.stringify(m));
  return dir;
}
const zipOf = (dir: string, name: string, prefix = '') => {
  const files: Record<string, Uint8Array> = {};
  for (const f of fs.readdirSync(dir)) files[`${prefix}${f}`] = new Uint8Array(fs.readFileSync(path.join(dir, f)));
  const out = path.join(scratch, name);
  fs.writeFileSync(out, zipSync(files));
  return out;
};

test('mascots: the built-in pack passes every check', () => {
  const r = checkPackDir(process.env.OMA_MASCOT_BUILTIN!, none);
  assert.ok(r.manifest, JSON.stringify(r.issues));
  assert.deepEqual(r.issues, []);
  assert.equal(listPacks()[0]!.id, 'placeholder');
  assert.equal(listPacks()[0]!.builtin, true);
});

test('mascots: a folder imports by its mascot.json and is listed', () => {
  const r = importPack(path.join(pack('moss'), 'mascot.json'), false, none);
  assert.deepEqual(r, { ok: true, id: 'moss' });
  assert.ok(fs.existsSync(path.join(packsDir(), 'moss', 'sheet.png')));
  assert.ok(listPacks().some((p) => p.id === 'moss'));
  assert.deepEqual(fs.readdirSync(packsDir()).filter((x) => x.startsWith('.')), [], 'no scratch folder left');
});

test('mascots: an id already there is replaced only when asked', () => {
  const dir = pack('fern');
  assert.deepEqual(importPack(dir, false, none), { ok: true, id: 'fern' });
  assert.deepEqual(importPack(dir, false, none), { ok: false, exists: 'fern' });
  assert.deepEqual(importPack(dir, true, none), { ok: true, id: 'fern' });
});

test('mascots: a zip imports, with or without a top folder', () => {
  const dir = pack('reed');
  assert.deepEqual(importPack(zipOf(dir, 'reed.zip'), false, none), { ok: true, id: 'reed' });
  assert.deepEqual(importPack(zipOf(dir, 'reed2.zip', 'reed/'), true, none), { ok: true, id: 'reed' });
});

test('mascots: a zip entry leaving the pack is refused', () => {
  const out = path.join(scratch, 'evil.zip');
  fs.writeFileSync(out, zipSync({ 'mascot.json': new Uint8Array(2), '../evil.txt': new Uint8Array(1) }));
  const r = importPack(out, false, none);
  assert.deepEqual(r, { ok: false, issues: [{ code: 'zip', file: '../evil.txt' }] });
});

test('mascots: a pack without a licence or with a blank frame is refused', () => {
  const dir = pack('bare');
  fs.rmSync(path.join(dir, 'LICENSE.txt'));
  const r = importPack(dir, false, none);
  assert.ok(!r.ok && 'issues' in r && r.issues.some((i) => i.code === 'license'));
  const blank = () => ({ w: 1024, h: 1152, px: new Uint8Array(1024 * 1152 * 4) });
  const r2 = importPack(pack('blank'), false, blank);
  assert.ok(!r2.ok && 'issues' in r2 && r2.issues[0]!.code === 'blank');
});

test('mascots: the built-in id cannot be taken', () => {
  const dir = pack('mine', (m) => { m.id = 'placeholder'; });
  const r = importPack(dir, false, none);
  assert.ok(!r.ok && 'issues' in r && r.issues[0]!.code === 'reserved');
});

test('mascots: only files the manifest names are served', () => {
  importPack(pack('sedge'), false, none);
  assert.equal(packFile(mascotUrl('sedge', 'sheet.png', 1)), path.join(packsDir(), 'sedge', 'sheet.png'));
  assert.equal(packFile(mascotUrl('sedge', 'LICENSE.txt', 1)), null);
  assert.equal(packFile('oma-mascot://sedge/../settings.json'), null);
  assert.equal(packFile(mascotUrl('placeholder', 'sheet.png', 1)), path.join(process.env.OMA_MASCOT_BUILTIN!, 'sheet.png'));
});

test('mascots: an imported pack can be removed, the built-in one cannot', () => {
  importPack(pack('rush'), false, none);
  assert.equal(removePack('rush'), true);
  assert.ok(!listPacks().some((p) => p.id === 'rush'));
  assert.equal(removePack('placeholder'), false);
  assert.equal(removePack('../x'), false);
});

const leftovers = () => fs.readdirSync(packsDir()).filter((x) => x.startsWith('.'));

test('mascots: a refused import leaves no scratch folder', () => {
  importPack(pack('nolic', (m) => { m.license = ''; }), false, none);
  importPack(path.join(scratch, 'nowhere.zip'), false, none);
  assert.deepEqual(leftovers(), []);
});

test('mascots: a zip with back slashes (Compress-Archive) imports', () => {
  const dir = pack('slash');
  const files: Record<string, Uint8Array> = {};
  for (const f of fs.readdirSync(dir)) files[`slash${'\\'}${f}`] = new Uint8Array(fs.readFileSync(path.join(dir, f)));
  const out = path.join(scratch, 'slash.zip');
  fs.writeFileSync(out, zipSync(files));
  assert.deepEqual(importPack(out, false, none), { ok: true, id: 'slash' });
});

test('mascots: a zip over the file count is refused before inflating', () => {
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < 205; i++) files[`f${i}.txt`] = new Uint8Array(1);
  const out = path.join(scratch, 'many.zip');
  fs.writeFileSync(out, zipSync(files));
  const r = importPack(out, false, none);
  assert.ok(!r.ok && 'issues' in r && r.issues[0]!.code === 'tooMany');
});

test('mascots: replacing a pack gives it a new rev', async () => {
  const dir = pack('bulrush');
  importPack(dir, false, none);
  const rev = listPacks().find((p) => p.id === 'bulrush')!.rev;
  await new Promise((r) => setTimeout(r, 5));
  importPack(dir, true, none);
  assert.ok(listPacks().find((p) => p.id === 'bulrush')!.rev > rev);
  assert.deepEqual(leftovers(), []);
});

test('mascots: hidden files in a picked folder are not copied', () => {
  const dir = pack('hidden');
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, '.git', 'big'), Buffer.alloc(21 * 1048576));
  assert.deepEqual(importPack(dir, false, none), { ok: true, id: 'hidden' });
  assert.ok(!fs.existsSync(path.join(packsDir(), 'hidden', '.git')));
});

test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
