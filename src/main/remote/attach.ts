// The files a message to the phone carries (T-0492): found on disk and checked against shared/tgAttach.ts when the
// news is told, read and fitted to Telegram's photo limits only when it goes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeImage } from 'electron';
import { paths } from '../paths';
import { log } from '../log';
import { isLocalPath } from '../../shared/shots';
import { ATTACH_BYTES_MAX, DOC_BYTES_MAX, PHOTO_BYTES_MAX, attachPlan, photoFit, type AttachCandidate, type AttachFile, type AttachPick, type Skipped } from '../../shared/tgAttach';
import type { UploadFile } from './telegramApi';

/**
 * The Workers' own folders: the worktrees, the workspaces, and Claude Code's scratchpads under the temp folder (where
 * screenshots go). Each also as its real path, so a temp folder behind a link (/var → /private/var) still matches.
 */
export function attachRoots(): string[] {
  const p = paths();
  const tmp = [path.join(os.tmpdir(), 'claude'), ...(process.platform === 'win32' ? [] : ['/tmp/claude', '/private/tmp/claude'])];
  const roots = [p.worktrees, p.workspaces, ...tmp];
  const real = roots.map((r) => { try { return fs.realpathSync.native(r); } catch { return null; } }).filter((r): r is string => !!r);
  return [...new Set([...roots, ...real])];
}

/**
 * Which of `files` go with a message, as what; the rest are left out, each with its reason (the message says so,
 * T-0573) and a line in the log.
 */
export function planAttachments(files: readonly string[]): AttachPick {
  if (!files.length) return { files: [], skipped: [] };
  const cands: AttachCandidate[] = [];
  const missing: Skipped[] = [];
  for (const raw of files) {
    const f = raw.trim();
    // Not on this computer's disks: not even looked at, so no network share is opened.
    if (!isLocalPath(f)) { cands.push({ path: f, real: f, size: 0 }); continue; }
    try {
      // The native call gives the name as the disk has it (no trailing dot or space, no 8.3 short name), so the
      // secret check sees the file that would be read.
      const real = fs.realpathSync.native(f);
      const st = fs.statSync(real);
      if (st.isFile()) cands.push({ path: f, real, size: st.size });
      else missing.push({ path: f, why: 'missing' });
    } catch { missing.push({ path: f, why: 'missing' }); }
  }
  const plan = attachPlan(cands, attachRoots(), process.platform === 'win32');
  const skipped = [...plan.skipped, ...missing];
  if (skipped.length) log.info('telegram files left out', skipped.map((s) => `${path.basename(s.path)} (${s.why})`).join(', '));
  return { files: [...plan.photos, ...plan.docs], skipped };
}

/**
 * The files read for sending: a photo over Telegram's limits made smaller as JPEG, one that cannot be a photo sent as
 * a document. A file that cannot be read now is left out.
 */
export async function loadAttachments(files: readonly AttachFile[]): Promise<UploadFile[]> {
  const out: UploadFile[] = [];
  // The cap again on what is really sent: a photo that has to go as a document counts at its own size.
  let total = 0;
  const add = (u: UploadFile) => { if (total + u.bytes.byteLength > ATTACH_BYTES_MAX) return; total += u.bytes.byteLength; out.push(u); };
  for (const f of files) {
    let bytes: Uint8Array;
    try { bytes = await fs.promises.readFile(f.path); } catch { continue; }
    const doc = () => { if (bytes.byteLength <= DOC_BYTES_MAX) add({ path: f.path, name: f.name, kind: 'doc', bytes }); };
    if (f.kind === 'doc') { doc(); continue; }
    const img = nativeImage.createFromBuffer(Buffer.from(bytes));
    const { width, height } = img.isEmpty() ? { width: 0, height: 0 } : img.getSize();
    const fit = photoFit(width, height, bytes.byteLength);
    if (fit === 'keep') { add({ path: f.path, name: f.name, kind: 'photo', bytes }); continue; }
    if (fit !== 'doc') {
      const jpg = img.resize({ width: fit.w, height: fit.h, quality: 'good' }).toJPEG(85);
      if (jpg.byteLength && jpg.byteLength <= PHOTO_BYTES_MAX) { add({ path: f.path, name: f.name.replace(/\.[^.]+$/, '') + '.jpg', kind: 'photo', bytes: jpg }); continue; }
    }
    doc();
  }
  return out;
}
