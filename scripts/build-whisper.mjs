// Builds whisper.cpp's server for voice input (T-0202) into vendor/whisper/, which the installer ships as
// resources/whisper (package.json extraResources). Run by the release workflow before electron-builder; a checkout
// without it still runs, voice input then says its engine is missing (or set OMA_WHISPER_BIN to a server you have).
//   node scripts/build-whisper.mjs
// Needs tar, cmake and a C++ compiler (MSVC on Windows, Xcode's clang on macOS); Windows also builds the Vulkan backend
// when VULKAN_SDK is set.
//  - macOS: one static program with Metal (the shader library embedded), for the Mac's own architecture.
//  - Windows: the program and its DLLs; the CPU backend and the Vulkan one are loaded at run time (GGML_BACKEND_DL),
//    so a PC without a Vulkan driver still runs on the CPU.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The whisper.cpp release the app is built and tested with. */
const TAG = 'v1.9.6';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'vendor', 'whisper');
const work = path.join(os.tmpdir(), `oma-whisper-${TAG}`);
const win = process.platform === 'win32';
const exe = win ? 'whisper-server.exe' : 'whisper-server';

const run = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: work });
};

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const res = await fetch(`https://github.com/ggml-org/whisper.cpp/archive/refs/tags/${TAG}.tar.gz`);
if (!res.ok) throw new Error(`whisper.cpp ${TAG}: HTTP ${res.status}`);
fs.writeFileSync(path.join(work, 'src.tar.gz'), Buffer.from(await res.arrayBuffer()));
run('tar', ['-xzf', 'src.tar.gz']);
const src = path.join(work, `whisper.cpp-${TAG.slice(1)}`);

const flags = [
  '-DCMAKE_BUILD_TYPE=Release', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON', '-DWHISPER_BUILD_SERVER=ON',
  '-DWHISPER_SDL2=OFF', '-DWHISPER_CURL=OFF', '-DGGML_NATIVE=OFF',
];
if (process.platform === 'darwin') {
  flags.push('-DBUILD_SHARED_LIBS=OFF', '-DGGML_METAL=ON', '-DGGML_METAL_EMBED_LIBRARY=ON', '-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0');
} else if (win) {
  // Every x64 CPU of the last ten years has AVX2 and FMA; Vulkan when its SDK is there (the release workflow installs it).
  flags.push('-DBUILD_SHARED_LIBS=ON', '-DGGML_BACKEND_DL=ON', '-DGGML_AVX=ON', '-DGGML_AVX2=ON', '-DGGML_FMA=ON', '-DGGML_F16C=ON');
  if (process.env.VULKAN_SDK) flags.push('-DGGML_VULKAN=ON');
  else console.warn('VULKAN_SDK is not set: the server is built for the CPU only.');
} else {
  flags.push('-DBUILD_SHARED_LIBS=OFF');
}
run('cmake', ['-S', src, '-B', 'build', ...flags]);
run('cmake', ['--build', 'build', '--config', 'Release', '--target', 'whisper-server', '--parallel']);

// Multi-config generators (Visual Studio) put the files under bin/Release.
const bin = [path.join(work, 'build', 'bin', 'Release'), path.join(work, 'build', 'bin')].find((d) => fs.existsSync(path.join(d, exe)));
if (!bin) throw new Error(`${exe} was not built`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(bin).filter((f) => f === exe || (win && f.endsWith('.dll')));
for (const f of files) fs.copyFileSync(path.join(bin, f), path.join(out, f));
if (!win) fs.chmodSync(path.join(out, exe), 0o755);
fs.writeFileSync(path.join(out, 'VERSION'), `whisper.cpp ${TAG}\n`);

// It starts: prints its options and exits.
execFileSync(path.join(out, exe), ['--help'], { stdio: 'ignore', cwd: out });
console.log(`whisper.cpp ${TAG} → ${path.relative(root, out)}: ${files.join(', ')}`);
