// Which paths the window may show in the file manager (T-0230): only files the user attached, in a composer or in a
// sent message. Anything else the window names is refused, so a page cannot open an arbitrary path on the computer.
import { isLocalPath } from './shots';

/** Most paths a list keeps: the oldest go first. */
export const ATTACH_KEEP = 500;

/** A path as compared with the attached ones: one kind of separator, no trailing one; case counts only on Linux. */
export function attachKey(p: string, platform: string): string {
  let s = String(p ?? '').trim();
  if (platform === 'win32') s = s.replace(/\//g, '\\');
  s = s.replace(/(?<=[^:\\/])[\\/]+$/, '');
  return platform === 'linux' ? s : s.toLowerCase();
}

/** `p` is one of the attached paths: absolute, without "..", and the same file as one of `known`. */
export function isKnownAttachment(p: unknown, known: readonly string[], platform: string): boolean {
  if (typeof p !== 'string' || !p || !isLocalPath(p.trim())) return false;
  const k = attachKey(p, platform);
  return known.some((a) => attachKey(a, platform) === k);
}

/** `list` with `paths` added once each (absolute ones only), keeping the newest `ATTACH_KEEP`. */
export function keepAttached(list: readonly string[], paths: readonly unknown[], platform: string): string[] {
  const out = [...list];
  const have = new Set(out.map((a) => attachKey(a, platform)));
  for (const p of paths) {
    if (typeof p !== 'string' || !isLocalPath(p.trim())) continue;
    const k = attachKey(p, platform);
    if (have.has(k)) continue;
    have.add(k);
    out.push(p.trim());
  }
  return out.length > ATTACH_KEEP ? out.slice(out.length - ATTACH_KEEP) : out;
}
