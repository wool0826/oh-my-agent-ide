import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Showing an attached file in its folder (T-0230), against a store in a temp folder.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-attach-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en' }));

const { registerAttachments, revealAttachment, stageAttachments, isAttached } = await import('../src/main/attachments');

const file = (name: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, 'x'); return f; };

test('attachments: a sent file is shown in its folder', () => {
  const f = file('sent.txt');
  registerAttachments([f]);
  const shown: string[] = [];
  revealAttachment(f, (p) => shown.push(p));
  assert.deepEqual(shown, [f]);
});

test('attachments: a path that was never attached is refused and nothing opens', () => {
  const f = file('other.txt');
  const shown: string[] = [];
  assert.throws(() => revealAttachment(f, (p) => shown.push(p)), /Not an attached file/);
  assert.throws(() => revealAttachment(path.join(tmp, 'x', '..', 'other.txt'), (p) => shown.push(p)), /Not an attached file/);
  assert.deepEqual(shown, []);
});

test('attachments: a file in a composer may be shown, but agents get no read rights to it', () => {
  const f = file('draft.txt');
  stageAttachments('chat', [f]);
  const shown: string[] = [];
  revealAttachment(f, (p) => shown.push(p));
  assert.deepEqual(shown, [f]);
  assert.equal(isAttached(f), false);
});

test('attachments: a file taken off the composer is refused again', () => {
  const f = file('taken-off.txt');
  stageAttachments('ws', [f]);
  stageAttachments('ws', []);
  assert.throws(() => revealAttachment(f, () => assert.fail('nothing opens')), /Not an attached file/);
});

test('attachments: an attached file that is gone says so', () => {
  const f = file('gone.txt');
  stageAttachments('chat', [f]);
  fs.rmSync(f);
  assert.throws(() => revealAttachment(f, () => assert.fail('nothing opens')), /File not found/);
});
