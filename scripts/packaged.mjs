// Where electron-builder left the packaged app in a release folder: its resources and its executable. Used by
// scripts/check-pack.mjs and by the e2e harness when it runs flows against the packaged app (OMA_E2E_APP).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const product = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).productName;

/** Each packaged app in `release` (macOS: release/mac*\/<name>.app; elsewhere: release/*-unpacked). */
export function packagedApps(release = path.join(root, 'release'), platform = process.platform) {
  if (!fs.existsSync(release)) return [];
  if (platform === 'darwin') {
    return fs.readdirSync(release).filter((d) => d.startsWith('mac')).map((d) => path.join(release, d, `${product}.app`, 'Contents'))
      .filter((c) => fs.existsSync(c))
      .map((c) => ({ res: path.join(c, 'Resources'), exe: path.join(c, 'MacOS', product) }));
  }
  const exe = platform === 'win32' ? `${product}.exe` : product.toLowerCase().replaceAll(' ', '-');
  return fs.readdirSync(release).filter((d) => d.endsWith('-unpacked')).map((d) => path.join(release, d))
    .map((d) => ({ res: path.join(d, 'resources'), exe: path.join(d, exe) }));
}
