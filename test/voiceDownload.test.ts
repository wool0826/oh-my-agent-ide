import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fetchFile, type FileSpec } from '../src/main/voice/download';

const BODY = crypto.randomBytes(200_000);
const SHA = crypto.createHash('sha256').update(BODY).digest('hex');

/** A file server that honours Range unless told not to, and can drop the connection halfway. */
async function serve(o: { ranges?: boolean; cutAt?: number } = {}) {
  const asked: (string | undefined)[] = [];
  const srv = http.createServer((req, res) => {
    asked.push(req.headers.range);
    const m = /bytes=(\d+)-/.exec(req.headers.range ?? '');
    const from = o.ranges !== false && m ? Number(m[1]) : 0;
    res.writeHead(from ? 206 : 200, { 'content-length': BODY.length - from });
    if (o.cutAt && !from) { res.write(BODY.subarray(0, o.cutAt)); setTimeout(() => res.destroy(), 20); return; }
    res.end(BODY.subarray(from));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/m.bin`;
  return { url, asked, close: () => new Promise((r) => srv.close(r)) };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'oma-dl-'));
const run = (spec: FileSpec, dir: string, signal = new AbortController().signal, seen: number[] = []) =>
  fetchFile(spec, dir, { fetch: (u, init) => fetch(u, init), signal, onBytes: (n) => seen.push(n) });

test('voice download: the file is written whole, checked, and renamed from its part', async () => {
  const s = await serve();
  const dir = tmp();
  const seen: number[] = [];
  const out = await run({ file: 'm.bin', url: s.url, bytes: BODY.length, sha256: SHA }, dir, undefined, seen);
  assert.equal(out, path.join(dir, 'm.bin'));
  assert.deepEqual(fs.readFileSync(out), BODY);
  assert.equal(fs.existsSync(`${out}.part`), false);
  assert.equal(seen.at(-1), BODY.length);
  await s.close();
});

test('voice download: a dropped connection keeps the part, and the next try asks only for the rest', async () => {
  const s = await serve({ cutAt: 80_000 });
  const dir = tmp();
  const spec = { file: 'm.bin', url: s.url, bytes: BODY.length, sha256: SHA };
  await assert.rejects(run(spec, dir));
  const part = fs.statSync(path.join(dir, 'm.bin.part')).size;
  assert.ok(part > 0 && part < BODY.length, `part is ${part} bytes`);
  await run(spec, dir);
  assert.equal(s.asked.at(-1), `bytes=${part}-`);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'm.bin')), BODY);
  await s.close();
});

test('voice download: a server that ignores the range sends it all again, and the file is still right', async () => {
  const s = await serve({ ranges: false });
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'm.bin.part'), BODY.subarray(0, 1000));
  await run({ file: 'm.bin', url: s.url, bytes: BODY.length, sha256: SHA }, dir);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'm.bin')), BODY);
  await s.close();
});

test('voice download: a file that does not match its checksum is thrown away', async () => {
  const s = await serve();
  const dir = tmp();
  await assert.rejects(run({ file: 'm.bin', url: s.url, bytes: BODY.length, sha256: '0'.repeat(64) }, dir), /checksum/);
  assert.deepEqual(fs.readdirSync(dir), []);
  await s.close();
});

test('voice download: a file already there at its size is not fetched again', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'm.bin'), BODY);
  const out = await run({ file: 'm.bin', url: 'http://127.0.0.1:9/never', bytes: BODY.length, sha256: SHA }, dir);
  assert.equal(out, path.join(dir, 'm.bin'));
});

test('voice download: a file that cannot be written ends with its error instead of waiting for ever (T-0608)', { timeout: 10_000 }, async () => {
  const dir = tmp();
  // A folder of the part's name: opening it for writing fails, and its stream has closed before the first bytes come.
  fs.mkdirSync(path.join(dir, 'm.bin.part'));
  let letGo = false;
  const body = new ReadableStream<Uint8Array>({ async start(c) { await new Promise((r) => setTimeout(r, 60)); c.enqueue(BODY); }, cancel() { letGo = true; } });
  const spec = { file: 'm.bin', url: 'http://x/m.bin', bytes: BODY.length, sha256: SHA };
  await assert.rejects(fetchFile(spec, dir, { fetch: async () => new Response(body), signal: new AbortController().signal, onBytes: () => {} }), { code: /^E(ISDIR|PERM|ACCES)$/ });
  assert.ok(letGo, 'the connection is let go');
});

test('voice download: a cancelled download stops and keeps what it has', async () => {
  const s = await serve({ cutAt: 50_000 });
  const dir = tmp();
  const ac = new AbortController();
  const p = run({ file: 'm.bin', url: s.url, bytes: BODY.length, sha256: SHA }, dir, ac.signal, []);
  ac.abort();
  await assert.rejects(p);
  assert.equal(fs.existsSync(path.join(dir, 'm.bin')), false);
  await s.close();
});
