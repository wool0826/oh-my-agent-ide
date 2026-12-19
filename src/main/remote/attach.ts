// The files a message to the phone carries (T-0492): found on disk and checked against shared/tgAttach.ts when the
// news is told, read and fitted to Telegram's photo limits only when it goes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeImage } from 'electron';
import { paths } from '../paths';
import { log } from '../log';
import { isLocalPath } from '../../shared/shots';
import { DOC_BYTES_MAX, PHOTO_BYTES_MAX, attachPlan, photoFit, type AttachCandidate, type AttachFile } from '../../shared/tgAttach';
import type { UploadFile } from './telegramApi';

/**
 * The Workers' own folders: the worktrees, the workspaces, and Claude Code's scratchpads under the temp folder (where
 * screenshots go). Each also as its real path, so a temp folder behind a link (/var → /private/var) still matches.
 */
export function attachRoots(): string[] {
  const p = paths();
  const tmp = [path.join(os.tmpdir(), 'claude'), ...(process.platform === 'win32' ? [] : ['/tmp/claude', '/private/tmp/claude'])];
  const roots = [p.worktrees, p.workspaces, ...tmp];
  const real = roots.map((r) => { try { return fs.realpathSync(r); } catch { return null; } }).filter((r): r is string => !!r);
  return [...new Set([...roots, ...real])];
}

/** Which of `files` go with a message, as what; the rest are left out with a line in the log. */
export function planAttachments(files: readonly string[]): AttachFile[] {
  if (!files.length) return [];
  const cands: AttachCandidate[] = [];
  for (const raw of files) {
    const f = raw.trim();
    // Not on this computer's disks: not even looked at, so no network share is opened.
    if (!isLocalPath(f)) { cands.push({ path: f, real: f, size: 0 }); continue; }
    try {
      const real = fs.realpathSync(f);
      const st = fs.statSync(real);
      if (st.isFile()) cands.push({ path: f, real, size: st.size });
    } catch { /* gone: nothing to send */ }
  }
  const plan = attachPlan(cands, attachRoots(), process.platform === 'win32');
  if (plan.skipped.length) log.info('telegram files left out', plan.skipped.map((s) => `${path.basename(s.path)} (${s.why})`).join(', '));
  return [...plan.photos, ...plan.docs];
}

/**
 * The files read for sending: a photo over Telegram's limits made smaller as JPEG, one that cannot be a photo sent as
 * a document. A file that cannot be read now is left out.
 */
export async function loadAttachments(files: readonly AttachFile[]): Promise<UploadFile[]> {
  const out: UploadFile[] = [];
  for (const f of files) {
    let bytes: Uint8Array;
    try { bytes = await fs.promises.readFile(f.path); } catch { continue; }
    if (f.kind === 'doc') { if (bytes.byteLength <= DOC_BYTES_MAX) out.push({ name: f.name, kind: 'doc', bytes }); continue; }
    const img = nativeImage.createFromBuffer(Buffer.from(bytes));
    const { width, height } = img.isEmpty() ? { width: 0, height: 0 } : img.getSize();
    const fit = photoFit(width, height, bytes.byteLength);
    if (fit === 'keep') { out.push({ name: f.name, kind: 'photo', bytes }); continue; }
    if (fit !== 'doc') {
      const jpg = img.resize({ width: fit.w, height: fit.h, quality: 'good' }).toJPEG(85);
      if (jpg.byteLength && jpg.byteLength <= PHOTO_BYTES_MAX) { out.push({ name: f.name.replace(/\.[^.]+$/, '') + '.jpg', kind: 'photo', bytes: jpg }); continue; }
    }
    if (bytes.byteLength <= DOC_BYTES_MAX) out.push({ name: f.name, kind: 'doc', bytes });
  }
  return out;
}
