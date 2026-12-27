// Files that hold secrets by their name or folder (T-0689): no preview reads one, wherever it is shown
// (filePreview.ts previewHow, main/previews.ts). The file is still listed and opens as any other.
import { holdsToken } from './diagnostics';
import { fileExt } from './fileExt';

/** Names tools keep secrets under, whatever the extension. */
const NAMES = /^(?:\.env(?:\..+)?|.+\.env|env\.local|\.npmrc|\.yarnrc(?:\.yml)?|\.?_?netrc|\.pgpass|\.pypirc|\.git-credentials|\.htpasswd|\.dockercfg|\.vault-token|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?(?:\..+)?|credentials?|secrets?|passwords?|passwd|shadow)$/i;
/** Extensions of keys, certificates with keys and password stores. */
const EXTS = new Set(['pem', 'key', 'p8', 'p12', 'pfx', 'ppk', 'jks', 'keystore', 'kdb', 'kdbx', 'asc', 'gpg', 'ovpn', 'tfvars', 'tfstate']);
/** Folders tools keep their keys in. */
const DIRS = new Set(['.ssh', '.aws', '.azure', '.gnupg', '.kube', '.docker', '.password-store']);
/** Files that hold values rather than prose or code: here a word in the name is enough. */
const DATA = new Set(['json', 'jsonc', 'json5', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'txt', 'text', 'csv', 'tsv', 'xml', 'properties', 'bak', 'log']);
const WORD = /(?:^|-)(?:secrets?|credentials?|creds|passwords?|passwd|(?:api|access|private|root|ssh)-?keys?|service-?accounts?|kube-?config|(?:o?auth|access|refresh|api|bot|id)-?tokens?)(?=-|$)|(?:^|-)token(?:-(?:prod|production|dev|staging|stage|test|live|local))?$|^(?:tokens|o?auth|keys)$/;
/** Scripts and code: only one named for nothing else (`secrets.py`), as `secretFiles.ts` is about such things. */
const CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'mts', 'tsx', 'jsx', 'py', 'rb', 'php', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'psd1', 'bat', 'cmd', 'go', 'rs', 'java', 'kt', 'cs', 'swift', 'sql', 'lua', 'pl', 'r']);
const CODE_NAME = /^(?:secrets?|credentials?|creds|passwords?)$/;

/** Whether the file is one that keeps secrets: an environment file, a key, a credentials file, or in a key folder. */
export function isSecretFile(p: string): boolean {
  const parts = p.trim().split(/[\\/]/).filter(Boolean);
  // Windows drops a trailing dot or space when it opens a file: "server.pem." is server.pem.
  const name = (parts.pop() ?? '').replace(/[. ]+$/, '');
  if (parts.some((d) => DIRS.has(d.toLowerCase()))) return true;
  const ext = fileExt(name);
  if (NAMES.test(name) || EXTS.has(ext)) return true;
  if (!DATA.has(ext) && !CODE.has(ext)) return false;
  // clientSecret.prod_1 → client-secret-prod-1
  const stem = name.slice(0, -(ext.length + 1)).replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^\p{L}\d]+/gu, '-');
  return (DATA.has(ext) ? WORD : CODE_NAME).test(stem);
}

/** Text that holds a private key or a known kind of token, whatever its file is called. */
export const holdsSecret = (text: string) => /-----BEGIN [A-Z ]*PRIVATE KEY/.test(text) || holdsToken(text);
