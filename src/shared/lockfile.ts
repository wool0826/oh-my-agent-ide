// What a package-lock.json installs (T-0659): two checkouts whose lock files differ only in the project's own name and
// version have the same packages, so one can use the other's node_modules.

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** An object without the project's own name and version. */
function nameless(o: Json): Json {
  const { name: _name, version: _version, ...rest } = o;
  return rest;
}

/**
 * The part of a lock file that decides what is installed, as text to compare or hash: all of it but the root project's
 * own name and version (at the top and in `packages[""]`). A file that is no JSON object is compared by its text.
 */
export function lockContent(text: string): string {
  const plain = text.replace(/\r\n/g, '\n');
  let lock: unknown;
  try { lock = JSON.parse(plain); } catch { return plain; }
  if (!isObject(lock)) return plain;
  const out = nameless(lock);
  if (isObject(out.packages) && isObject(out.packages[''])) out.packages = { ...out.packages, '': nameless(out.packages['']) };
  return JSON.stringify(out);
}
