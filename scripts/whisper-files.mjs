// What voice input's engine is made of on disk (T-0202, T-0213): whisper.cpp's server and, on Windows, the DLLs it
// loads, as scripts/build-whisper.mjs leaves them in vendor/whisper and the app ships them in resources/whisper.
// Used by build-whisper.mjs (--if-missing), the packaging hook (after-pack.mjs) and check-pack.mjs.
import fs from 'node:fs';
import path from 'node:path';

/** The server's program file name on a system. */
export const engineBin = (platform) => (platform === 'win32' ? 'whisper-server.exe' : 'whisper-server');

/**
 * Every file the engine needs in its folder. On Windows the CPU backend is a DLL loaded at run time
 * (GGML_BACKEND_DL); the Vulkan one is there only when the build had the Vulkan SDK, so it is not required.
 */
export function engineFiles(platform) {
  const bin = engineBin(platform);
  return platform === 'win32' ? [bin, 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'VERSION'] : [bin, 'VERSION'];
}

/** What is wrong with the engine folder `dir`: each file that is not there, and a program that may not run. */
export function engineProblems(dir, platform, fsx = fs) {
  const out = [];
  for (const f of engineFiles(platform)) {
    if (!fsx.existsSync(path.join(dir, f))) out.push(`missing: ${path.join(dir, f)}`);
  }
  const bin = path.join(dir, engineBin(platform));
  if (platform !== 'win32' && fsx.existsSync(bin) && !(fsx.statSync(bin).mode & 0o111)) out.push(`not executable: ${bin}`);
  return out;
}
