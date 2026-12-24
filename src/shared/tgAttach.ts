// Files that go to the phone with a message (T-0492): a result's FILE: lines, a decision card's local image refs and
// the Dispatcher's notify_user attachments. Images go as photos (one album), the rest as documents, within Telegram's
// limits and the app's caps; only files in the Workers' own folders, and never one whose name says it holds secrets.
import type { Say } from './askWhy';
import { isLocalPath } from './shots';
import { clip, esc } from './tgMessage';

/** Photos in one message: one album, Telegram's own most. */
export const ATTACH_PHOTOS_MAX = 10;
/** Documents in one message. */
export const ATTACH_DOCS_MAX = 5;
/** A photo larger than this is made smaller first (Telegram takes up to 10 MB). */
export const PHOTO_BYTES_MAX = 10 * 1024 * 1024;
/** A document larger than this is not sent (Telegram's bot upload limit). */
export const DOC_BYTES_MAX = 50 * 1024 * 1024;
/** All of one message's files together. */
export const ATTACH_BYTES_MAX = 50 * 1024 * 1024;
/** The longer side of a photo made smaller; Telegram shows no more than this. */
export const PHOTO_SIDE_MAX = 2560;
/** Telegram's photo limits: width and height together, and the longer side over the shorter. */
const PHOTO_SUM_MAX = 10_000;
const PHOTO_RATIO_MAX = 20;
const CAPTION_MAX = 1024;

/** Images Telegram shows as a photo; any other image (GIF, WebP, BMP) goes as a document as it is. */
const PHOTO = /\.(png|jpe?g|jfif)$/i;

export const baseName = (p: string) => p.trim().split(/[\\/]/).pop() ?? '';

const SECRET_DIRS = new Set(['.git', '.ssh', '.aws', '.gnupg', '.docker', '.kube', '.claude', '.codex', '.azure', '.config']);

/**
 * A file whose name says it holds keys or passwords: env files, private keys, key stores, credential and secret files,
 * and the rc files that keep tokens. Never sent, whatever folder it is in.
 */
export function isSecretName(p: string): boolean {
  // Folders that hold keys and tokens (a clone's .git/config can carry one in its remote's address).
  if (p.toLowerCase().split(/[\\/]/).some((d) => SECRET_DIRS.has(d.replace(/[. ]+$/, '')))) return true;
  // Windows drops a trailing dot or space when it opens a file: "server.pem." is server.pem.
  const n = baseName(p).toLowerCase().replace(/[. ]+$/, '');
  if (/^\.env($|\.)/.test(n) || /\.env$/.test(n)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)/.test(n)) return true;
  if (/\.(pem|key|p12|pfx|jks|keystore|kdbx|ovpn|ppk|asc|gpg)$/.test(n)) return true;
  if (/^\.(npmrc|pypirc|netrc|pgpass|git-credentials|htpasswd)$/.test(n)) return true;
  if (/(^|[._-])(credentials?|secrets?|passwords?)([._-]|$)/.test(n)) return true;
  if (/^(auth|tokens?|oauth[\w-]*)\.json$/.test(n)) return true;
  return n === 'settings.local.json';
}

/** Whether `p` is `root` or inside it; Windows paths compare without case. */
export function insideRoot(p: string, root: string, win: boolean): boolean {
  const norm = (s: string) => { const x = s.replace(/\\/g, '/').replace(/\/+$/, ''); return win ? x.toLowerCase() : x; };
  const a = norm(p), r = norm(root);
  return !!r && (a === r || a.startsWith(`${r}/`));
}

/** One file named for the message: as reported, where it really is (links followed), and its size. */
export interface AttachCandidate { path: string; real: string; size: number }
export type AttachKind = 'photo' | 'doc';
export interface AttachFile { path: string; name: string; kind: AttachKind; size: number }
/**
 * Why a file does not go. `missing` (not there, or not a file) is found on disk before the plan, and `failed` (not
 * read, or an upload Telegram did not take) only when the files go (main/remote).
 */
export type SkipWhy = 'remote' | 'outside' | 'secret' | 'empty' | 'tooBig' | 'tooMany' | 'missing' | 'failed';
export interface Skipped { path: string; why: SkipWhy }
export interface AttachPlan { photos: AttachFile[]; docs: AttachFile[]; skipped: Skipped[] }
/** What a message's files come to: those that go, and those left out with the reason. */
export interface AttachPick { files: AttachFile[]; skipped: Skipped[] }

/**
 * Which of a message's files go, as what, in report order. A path that is not on this computer's disks, or that
 * leads (also through a link) outside `roots`, does not; nor a secret's name, an empty file, a document over 50 MB,
 * or what goes past the caps. A photo over 10 MB still goes, made smaller first (photoFit).
 */
export function attachPlan(cands: readonly AttachCandidate[], roots: readonly string[], win: boolean): AttachPlan {
  const plan: AttachPlan = { photos: [], docs: [], skipped: [] };
  const seen = new Set<string>();
  let total = 0;
  for (const c of cands) {
    const skip = (why: SkipWhy) => { plan.skipped.push({ path: c.path, why }); };
    const key = win ? c.real.toLowerCase() : c.real;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isLocalPath(c.path) || !isLocalPath(c.real)) { skip('remote'); continue; }
    if (!roots.some((r) => insideRoot(c.real, r, win))) { skip('outside'); continue; }
    if (isSecretName(c.path) || isSecretName(c.real)) { skip('secret'); continue; }
    if (c.size <= 0) { skip('empty'); continue; }
    if (c.size > DOC_BYTES_MAX) { skip('tooBig'); continue; }
    const kind: AttachKind = PHOTO.test(c.real) ? 'photo' : 'doc';
    const list = kind === 'photo' ? plan.photos : plan.docs;
    if (list.length >= (kind === 'photo' ? ATTACH_PHOTOS_MAX : ATTACH_DOCS_MAX)) { skip('tooMany'); continue; }
    // A photo is counted at most as large as it is sent.
    const weight = kind === 'photo' ? Math.min(c.size, PHOTO_BYTES_MAX) : c.size;
    if (total + weight > ATTACH_BYTES_MAX) { skip('tooBig'); continue; }
    total += weight;
    list.push({ path: c.real, name: baseName(c.path) || baseName(c.real), kind, size: c.size });
  }
  return plan;
}

/** Files named in the line of what was not sent; the rest are counted. */
export const NOT_SENT_NAMES = 5;
const NOT_SENT_NAME_MAX = 40;

/**
 * The files left out, each once: those that may be named, and how many are not. A file whose name says it holds
 * secrets is never named, whatever it was left out for (one outside the Workers' folders is turned away for that
 * first), as a name such as `prod-db-password.txt` already tells something.
 */
function leftOut(skipped: readonly Skipped[]): { named: Skipped[]; secret: number } {
  const seen = new Set<string>();
  const named: Skipped[] = [];
  let secret = 0;
  for (const s of skipped) {
    if (seen.has(s.path)) continue;
    seen.add(s.path);
    if (s.why === 'secret' || isSecretName(s.path)) secret++;
    else named.push(s);
  }
  return { named, secret };
}

/**
 * The line under a message that says which of its files did not go, as Telegram HTML: each by its file name (never
 * its folder) with a short reason, the first NOT_SENT_NAMES of them and a count of the rest, so it stays one short
 * line however many there are. Files that may hold secrets are only counted. Empty when nothing was left out.
 */
export function notSentLine(say: Say, skipped: readonly Skipped[]): string {
  const { named, secret } = leftOut(skipped);
  const items = named.slice(0, NOT_SENT_NAMES).map((s) => `${clip(baseName(s.path), NOT_SENT_NAME_MAX)} (${say(`tg.nf.${s.why}`)})`);
  if (secret) items.push(`${say('tg.nf.count', { n: secret })} (${say('tg.nf.secret')})`);
  if (named.length > NOT_SENT_NAMES) items.push(say('tg.nf.more', { n: named.length - NOT_SENT_NAMES }));
  return items.length ? `📎 <i>${esc(say('tg.nf.line', { list: items.join(', ') }))}</i>` : '';
}

const WHY_EN: Record<SkipWhy, string> = {
  remote: 'not on this computer', outside: 'outside the Worker folders', secret: 'may hold secrets', empty: 'empty file',
  tooBig: 'over the 50 MB limit', tooMany: 'too many files for one message', missing: 'no such file', failed: 'upload failed or timed out',
};

/**
 * The same for the Dispatcher, in English with full paths, so it can point the user to the file on the computer.
 * `about`: what the files were of (a task id). Files that may hold secrets are counted here too: what the
 * Dispatcher reads it may repeat to the phone. Empty when nothing was left out.
 */
export function notSentNote(skipped: readonly Skipped[], about?: string): string {
  const { named, secret } = leftOut(skipped);
  const items = named.map((s) => `${s.path} (${WHY_EN[s.why]})`);
  if (secret) items.push(`${secret} file(s) held back because the name says it may hold secrets (not named here)`);
  return items.length ? `Telegram: file(s) not sent to the phone${about ? ` with ${about}` : ''}, still on this computer: ${items.join('; ')}` : '';
}

/**
 * How a photo goes: as it is, made smaller to fit (`w`×`h`), or as a document (a strip too narrow for a photo, or one
 * that cannot be read as an image).
 */
export function photoFit(w: number, h: number, bytes: number): 'keep' | 'doc' | { w: number; h: number } {
  if (!(w > 0 && h > 0)) return 'doc';
  if (Math.max(w, h) / Math.min(w, h) > PHOTO_RATIO_MAX) return 'doc';
  if (bytes <= PHOTO_BYTES_MAX && w + h <= PHOTO_SUM_MAX) return 'keep';
  const scale = Math.min(1, PHOTO_SIDE_MAX / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** sendMediaGroup's list: each file as `attach://f<i>`, a photo captioned with its file name (plain text). */
export function mediaGroup(files: readonly Pick<AttachFile, 'name' | 'kind'>[]): { type: 'photo' | 'document'; media: string; caption?: string }[] {
  return files.map((f, i) => ({
    type: f.kind === 'photo' ? 'photo' as const : 'document' as const,
    media: `attach://f${i}`,
    ...(f.kind === 'photo' && f.name ? { caption: f.name.slice(0, CAPTION_MAX) } : {}),
  }));
}

/** A decision card's refs that are images on this computer (T-0461): they go with the card as photos. */
export const refImages = (refs: readonly { url?: string; path?: string }[] | null | undefined): string[] =>
  [...new Set((refs ?? []).filter((r) => !r.url && r.path && /\.(png|jpe?g|jfif|gif|webp|bmp)$/i.test(r.path.trim())).map((r) => r.path!.trim()))];
