import crypto from 'node:crypto';
import fs from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { rangeReply, resumeFrom } from '../../shared/voiceModel';

/** The fetch a download uses: Electron's `net.fetch` in the app (system proxy), Node's in the tests. */
export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export interface FileSpec { file: string; url: string; bytes: number; sha256: string }

const sizeOf = async (p: string) => fs.promises.stat(p).then((s) => s.size, () => 0);

/**
 * One file into `dir`: written to `<file>.part` (kept on a cancel or a dropped connection, so the next try goes on from
 * it), checked against its size and SHA-256, and only then renamed to its name. A file already there at its size is
 * taken as it is. `onBytes` gets the bytes of this file on disk so far.
 */
export async function fetchFile(spec: FileSpec, dir: string, o: { fetch: Fetch; signal: AbortSignal; onBytes: (n: number) => void }): Promise<string> {
  await fs.promises.mkdir(dir, { recursive: true });
  const dest = path.join(dir, spec.file);
  const part = `${dest}.part`;
  if ((await sizeOf(dest)) === spec.bytes) return dest;
  let from = resumeFrom(await sizeOf(part), spec.bytes);
  const res = await o.fetch(spec.url, { headers: from ? { Range: `bytes=${from}-` } : {}, signal: o.signal });
  const how = rangeReply(res.status, from);
  if (how === 'fail' || !res.body) throw new Error(`download: HTTP ${res.status}`);
  if (how === 'restart') from = 0;

  const hash = crypto.createHash('sha256');
  if (from) for await (const c of fs.createReadStream(part, { end: from - 1 })) hash.update(c as Buffer);
  const out = fs.createWriteStream(part, { flags: from ? 'a' : 'w' });
  // A write that fails (disk full) is thrown below (`out.errored`), never left as an unhandled 'error' on the stream.
  out.on('error', () => {});
  let got = from;
  o.onBytes(got);
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (out.errored) throw out.errored;
      hash.update(value);
      got += value.length;
      if (!out.write(value)) await once(out, 'drain');
      o.onBytes(got);
    }
  } finally {
    // After a failed write the rest of the answer is not wanted: its connection is let go.
    reader.cancel().catch(() => {});
    // 'close' comes after the last write is flushed, or after a failed stream is torn down. A stream that failed while
    // the next bytes were on their way has closed by now, and 'close' does not come again (T-0608).
    if (!out.closed) await new Promise<void>((resolve) => { out.once('close', () => resolve()); out.end(); });
  }
  if (out.errored) throw out.errored;
  if (got !== spec.bytes || hash.digest('hex') !== spec.sha256) {
    await fs.promises.rm(part, { force: true });
    throw new Error('download: checksum');
  }
  await fs.promises.rename(part, dest);
  return dest;
}
