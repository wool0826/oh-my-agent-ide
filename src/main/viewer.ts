// Reading a document for the viewer (T-0267): only a .md or .html file a task reported, and for an HTML file the
// images beside it, as data: URIs. The rules are in shared/viewer.ts.

import fs from 'node:fs/promises';
import path from 'node:path';
import { store } from './store';
import {
  IMAGE_MAX_BYTES, IMAGES_MAX_BYTES, VIEWER_MAX_BYTES, blockedCounts, frameDoc, imageMime, knownFile, localImages,
  viewerKind, withImages, type ViewerKind,
} from '../shared/viewer';

export type ViewerRead =
  | { ok: true; kind: ViewerKind; text: string; frame?: string; blocked?: { scripts: number; requests: number } }
  | { ok: false; why: 'kind' | 'unknown' | 'missing' | 'big' };

const win = process.platform === 'win32';

/** Whether `child` is `dir` or below it, after both are resolved. */
function below(child: string, dir: string) {
  const rel = path.relative(dir, child);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The images an HTML file shows from its own folder, read within the size caps; one outside it is never read. */
async function images(html: string, dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let total = 0;
  for (const ref of localImages(html)) {
    let rel = ref.split(/[?#]/)[0];
    try { rel = decodeURI(rel); } catch { /* as written */ }
    try {
      const real = await fs.realpath(path.resolve(dir, rel));
      if (!below(real, dir)) continue;
      const st = await fs.stat(real);
      if (!st.isFile() || st.size > IMAGE_MAX_BYTES || total + st.size > IMAGES_MAX_BYTES) continue;
      total += st.size;
      out[ref] = `data:${imageMime(real)};base64,${(await fs.readFile(real)).toString('base64')}`;
    } catch { /* missing: the frame shows it broken */ }
  }
  return out;
}

/** A reported .md or .html file's text; for HTML also the sandboxed frame's document and what it blocks. */
export async function readViewerDoc(p: unknown): Promise<ViewerRead> {
  const file = typeof p === 'string' ? p : '';
  const kind = viewerKind(file);
  if (!kind) return { ok: false, why: 'kind' };
  const reported = (Array.isArray(store.data.tasks) ? store.data.tasks : []).flatMap((t) => (Array.isArray(t.files) ? t.files : []));
  if (!path.isAbsolute(file) || !knownFile(file, reported, win)) return { ok: false, why: 'unknown' };
  let real: string;
  try {
    real = await fs.realpath(file);
    const st = await fs.stat(real);
    if (!st.isFile()) return { ok: false, why: 'missing' };
    if (st.size > VIEWER_MAX_BYTES) return { ok: false, why: 'big' };
  } catch { return { ok: false, why: 'missing' }; }
  // A link to some other kind of file is not read through a reported name.
  if (viewerKind(real) !== kind) return { ok: false, why: 'kind' };
  const text = await fs.readFile(real, 'utf8');
  if (kind === 'md') return { ok: true, kind, text };
  const dir = await fs.realpath(path.dirname(real));
  return { ok: true, kind, text, frame: frameDoc(withImages(text, await images(text, dir))), blocked: blockedCounts(text) };
}
