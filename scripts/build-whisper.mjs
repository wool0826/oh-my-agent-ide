// Builds whisper.cpp's server for voice input (T-0202) into vendor/whisper/, which the installer ships as
// resources/whisper (package.json extraResources). Run by CI and the release workflow before electron-builder, and by
// `npm run dist*` with --if-missing (nothing to do when vendor/whisper has this tag already). Packaging fails without
// it (scripts/after-pack.mjs, T-0213); `npm start` runs without it, and voice input then says its engine is missing (or
// set OMA_WHISPER_BIN to a server you have).
//   node scripts/build-whisper.mjs [--if-missing]
// Needs tar, cmake and a C++ compiler (MSVC on Windows, Xcode's clang on macOS), and says which one is missing and how
// to get it before it downloads anything; Windows also builds the Vulkan backend when VULKAN_SDK is set.
//  - macOS: one static program with Metal (the shader library embedded), for the Mac's own architecture.
//  - Windows: the program and its DLLs; the CPU backend and the Vulkan one are loaded at run time (GGML_BACKEND_DL),
//    so a PC without a Vulkan driver still runs on the CPU.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildToolProblems, buildToolsMessage, engineBin, engineProblems } from './whisper-files.mjs';

/** The whisper.cpp release the app is built and tested with, and the sha256 of GitHub's source archive of it. */
const TAG = 'v1.9.6';
const SRC_SHA256 = '7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445';
const version = `whisper.cpp ${TAG}`;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'vendor', 'whisper');
const work = path.join(os.tmpdir(), `oma-whisper-${TAG}`);
const win = process.platform === 'win32';
const exe = engineBin(process.platform);

const run = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: work });
};

if (process.argv.includes('--if-missing')) {
  let have = '';
  try { have = fs.readFileSync(path.join(out, 'VERSION'), 'utf8').trim(); } catch { /* not built yet */ }
  if (have === version && !engineProblems(out, process.platform).length) {
    console.log(`${version} is in ${path.relative(root, out)} already`);
    process.exit(0);
  }
}

// The tools first: without this a Mac with no cmake ends in "spawnSync cmake ENOENT", after the download (T-0218).
const lacking = buildToolProblems(process.platform, (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: 'ignore' });
  return !r.error && r.status === 0;
});
if (lacking.length) {
  console.error(buildToolsMessage(version, lacking));
  process.exit(1);
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const res = await fetch(`https://github.com/ggml-org/whisper.cpp/archive/refs/tags/${TAG}.tar.gz`);
if (!res.ok) throw new Error(`whisper.cpp ${TAG}: HTTP ${res.status}`);
const tarball = Buffer.from(await res.arrayBuffer());
const sha = crypto.createHash('sha256').update(tarball).digest('hex');
if (sha !== SRC_SHA256) throw new Error(`whisper.cpp ${TAG}: source archive sha256 ${sha}, expected ${SRC_SHA256}`);
fs.writeFileSync(path.join(work, 'src.tar.gz'), tarball);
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
fs.writeFileSync(path.join(out, 'VERSION'), `${version}\n`);

const bad = engineProblems(out, process.platform);
if (bad.length) throw new Error(`the build left out what the app needs: ${bad.join('; ')}`);
// It starts: prints its options and exits.
execFileSync(path.join(out, exe), ['--help'], { stdio: 'ignore', cwd: out });
console.log(`whisper.cpp ${TAG} → ${path.relative(root, out)}: ${files.join(', ')}`);
