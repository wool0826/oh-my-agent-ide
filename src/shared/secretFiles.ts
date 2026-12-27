// Files that hold secrets by their name or folder (T-0689): no preview reads one, wherever it is shown
// (filePreview.ts previewHow, main/previews.ts). The file is still listed and opens as any other.
import { fileExt } from './fileExt';

/** Names tools keep secrets under, whatever the extension. */
const NAMES = /^(?:\.env(?:\..+)?|.+\.env|env\.local|\.npmrc|\.yarnrc(?:\.yml)?|\.?_?netrc|\.pgpass|\.pypirc|\.git-credentials|\.htpasswd|\.dockercfg|\.vault-token|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?(?:\..+)?|credentials?|secrets?|passwords?|passwd|shadow)$/i;
/** Extensions of keys, certificates with keys and password stores. */
const EXTS = new Set(['pem', 'key', 'p8', 'p12', 'pfx', 'ppk', 'jks', 'keystore', 'kdb', 'kdbx', 'asc', 'gpg', 'ovpn', 'tfvars', 'tfstate']);
/** Folders tools keep their keys in. */
const DIRS = new Set(['.ssh', '.aws', '.azure', '.gnupg', '.kube', '.docker', '.password-store']);
/** Files that hold values rather than prose or code: here a word in the name is enough. */
const DATA = new Set(['json', 'jsonc', 'json5', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'txt', 'text', 'csv', 'tsv', 'xml', 'properties', 'bak', 'log']);
const WORD = /(?:^|-)(?:secrets?|credentials?|creds|passwords?|passwd|api-?keys?|private-?keys?|service-?accounts?|(?:auth|access|refresh|api|bot|id)-?tokens?)(?=-|$)|^(?:tokens?|auth|keys)$/;

/** Whether the file is one that keeps secrets: an environment file, a key, a credentials file, or in a key folder. */
export function isSecretFile(p: string): boolean {
  const parts = p.trim().split(/[\\/]/).filter(Boolean);
  const name = parts.pop() ?? '';
  if (parts.some((d) => DIRS.has(d.toLowerCase()))) return true;
  const ext = fileExt(name);
  if (NAMES.test(name) || EXTS.has(ext)) return true;
  if (!DATA.has(ext)) return false;
  // clientSecret.prod_1 → client-secret-prod-1
  const stem = name.slice(0, -(ext.length + 1)).replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^\p{L}\d]+/gu, '-');
  return WORD.test(stem);
}

/** Text that holds a private key, whatever its file is called. */
export const holdsPrivateKey = (text: string) => /-----BEGIN [A-Z ]*PRIVATE KEY/.test(text);
