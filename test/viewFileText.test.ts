import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diffFile, filePreview, viewFile } from '../src/main/previews';
import { mdHtml } from '../src/shared/markdown';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-view-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const put = (name: string, body: Buffer | string) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
/** What `… > file` writes in Windows PowerShell 5.1. */
const utf16 = (s: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const known = () => true;
const textOfView = async (p: string) => { const r = await viewFile(p, known); return r.state === 'ok' ? r.text : r.state; };

test('viewFile: the first heading of a Markdown file with a byte-order mark is a heading (T-0608)', async () => {
  const text = await textOfView(put('bom.md', '\uFEFF# 제목\n본문\n'));
  assert.equal(text, '# 제목\n본문\n');
  assert.ok(mdHtml(text).startsWith('<b class="mh">제목</b>'));
});

test('viewFile: a UTF-16 file is read by its byte-order mark, either byte order (T-0608)', async () => {
  assert.equal(await textOfView(put('le.txt', utf16('빌드 성공\r\nok\r\n'))), '빌드 성공\nok\n');
  assert.equal(await textOfView(put('be.txt', utf16('빌드 성공').swap16())), '빌드 성공');
});

test('viewFile: plain UTF-8 and a file with zero bytes read as before', async () => {
  assert.equal(await textOfView(put('plain.txt', '한글\r\nb')), '한글\nb');
  assert.equal(await textOfView(put('zero.log', 'a\0b')), 'a\0b');
});

test('filePreview, diffFile: a UTF-16 file shows its lines and its patch (T-0608)', async () => {
  const p = await filePreview(put('tile.txt', utf16('첫 줄\r\n둘째 줄\r\n')), known);
  assert.deepEqual(p.state === 'ok' && p.how === 'text' && p.lines, ['첫 줄', '둘째 줄']);
  const patch = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-a\n+b\n';
  const d = await diffFile(put('x.patch', utf16(patch)), known);
  assert.deepEqual(d.state === 'ok' && d.files.map((f) => f.path), ['a.txt']);
});
