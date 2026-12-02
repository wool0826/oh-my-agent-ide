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

/**
 * What building the engine from source needs that this computer lacks, each as "what: how to get it"
 * (scripts/build-whisper.mjs asks before it downloads anything). `has(cmd, args)` says whether a program runs.
 * Windows' compiler is left to cmake, which names the Visual Studio it looks for.
 */
export function buildToolProblems(platform, has) {
  const out = [];
  if (!has('tar', ['--version'])) out.push(`tar: ${platform === 'win32' ? 'tar.exe is part of Windows 10 1803 and later, in System32: put that folder on PATH' : 'install it with your package manager'}`);
  if (!has('cmake', ['--version'])) {
    const get = platform === 'darwin' ? 'brew install cmake' : platform === 'win32' ? 'winget install Kitware.CMake' : 'your package manager, for example sudo apt install cmake';
    out.push(`cmake: ${get} (or https://cmake.org/download/), then open a new terminal`);
  }
  if (platform === 'darwin') {
    if (!has('xcode-select', ['-p'])) out.push("a C++ compiler (Xcode's command line tools): xcode-select --install");
  } else if (platform !== 'win32' && !has('c++', ['--version'])) {
    out.push('a C++ compiler (g++ or clang): your package manager, for example sudo apt install build-essential');
  }
  return out;
}

/** The message a build without its tools ends with: what is being built, what is missing and how to get each. */
export function buildToolsMessage(version, problems) {
  return [
    `Voice input's engine (${version}) is built from source here, and the build needs what this computer does not have:`,
    ...problems.map((p) => `  - ${p}`),
    'Install it and run the command again.',
  ].join('\n');
}
