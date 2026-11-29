// electron-builder's afterPack hook (package.json build.afterPack): no app is packaged without voice input's engine.
// electron-builder skips an extraResources folder that is not there without a word, so a build from a checkout without
// vendor/whisper made an installer whose voice input could never start (T-0213).
import path from 'node:path';
import { engineProblems } from './whisper-files.mjs';

/** The packaged app's resources folder (macOS: inside the .app bundle). */
export function resourcesDir(ctx) {
  return ctx.electronPlatformName === 'darwin'
    ? path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(ctx.appOutDir, 'resources');
}

export default async function afterPack(ctx) {
  const bad = engineProblems(path.join(resourcesDir(ctx), 'whisper'), ctx.electronPlatformName);
  if (bad.length) throw new Error(`voice engine not packaged: ${bad.join('; ')}. Build it with: node scripts/build-whisper.mjs`);
}
