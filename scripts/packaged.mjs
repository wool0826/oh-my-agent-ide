// Where electron-builder left the packaged app in a release folder: its resources and its executable. Used by
// scripts/check-pack.mjs and by the e2e harness when it runs flows against the packaged app (OMA_E2E_APP).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const product = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).productName;

/** The architecture electron-builder names in an output folder ("mac-arm64", "win-unpacked"): x64 when it names none. */
export function folderArch(dir) {
  return /-(arm64|ia32|armv7l|universal)(?:-unpacked)?$/.exec(dir)?.[1] ?? 'x64';
}

/** Each packaged app in `release` (macOS: release/mac*\/<name>.app; elsewhere: release/*-unpacked), with its arch. */
export function packagedApps(release = path.join(root, 'release'), platform = process.platform) {
  if (!fs.existsSync(release)) return [];
  if (platform === 'darwin') {
    return fs.readdirSync(release).filter((d) => d.startsWith('mac'))
      .map((d) => ({ c: path.join(release, d, `${product}.app`, 'Contents'), arch: folderArch(d) }))
      .filter(({ c }) => fs.existsSync(c))
      .map(({ c, arch }) => ({ res: path.join(c, 'Resources'), exe: path.join(c, 'MacOS', product), arch }));
  }
  const exe = platform === 'win32' ? `${product}.exe` : product.toLowerCase().replaceAll(' ', '-');
  return fs.readdirSync(release).filter((d) => d.endsWith('-unpacked'))
    .map((d) => ({ res: path.join(release, d, 'resources'), exe: path.join(release, d, exe), arch: folderArch(d) }));
}
