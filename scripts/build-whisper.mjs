// Builds whisper.cpp's server for voice input (T-0202) into vendor/whisper/, which the installer ships as
// resources/whisper (package.json extraResources). Run by CI and the release workflow before electron-builder, and by
// `npm run dist*` with --if-missing (nothing to do when vendor/whisper has this tag already). Packaging fails without
// it (scripts/after-pack.mjs, T-0213); `npm start` runs without it, and voice input then says its engine is missing (or
// set OMA_WHISPER_BIN to a server you have).
//   node scripts/build-whisper.mjs [--if-missing]
//   node scripts/build-whisper.mjs --pack <folder>    vendor/whisper as the tar.gz a release carries (release.yml)
//   node scripts/build-whisper.mjs --pin <release>    writes that release's hashes into scripts/whisper-prebuilt.json
// With --if-missing the engine a release was built with is downloaded first, when scripts/whisper-prebuilt.json pins
// one for this whisper.cpp tag and this system (its sha256 is checked; T-0218): no cmake or compiler is needed then.
// Anything wrong with it, and it is built from source as before.
// The build needs tar, cmake and a C++ compiler (MSVC on Windows, Xcode's clang on macOS), and says which one is missing and how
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
import { PREBUILT_SYSTEMS, buildToolProblems, buildToolsMessage, engineBin, engineProblems, prebuiltFor, prebuiltName } from './whisper-files.mjs';

/** The whisper.cpp release the app is built and tested with, and the sha256 of GitHub's source archive of it. */
const TAG = 'v1.9.6';
const SRC_SHA256 = '7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445';
const version = `whisper.cpp ${TAG}`;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'vendor', 'whisper');
const work = path.join(os.tmpdir(), `oma-whisper-${TAG}`);
const win = process.platform === 'win32';
const exe = engineBin(process.platform);

const pinsFile = path.join(root, 'scripts', 'whisper-prebuilt.json');

const run = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: work });
};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** The value after a flag: null without the flag, '' when nothing (or another flag) follows it. */
const arg = (flag) => { const i = process.argv.indexOf(flag); const v = process.argv[i + 1] ?? ''; return i < 0 ? null : v.startsWith('--') ? '' : v; };
/** A download gives up after this long, so a stalled one ends in the source build, not in waiting for good. */
const DOWNLOAD_MS = 120_000;
const tmpDir = (what) => fs.mkdtempSync(path.join(os.tmpdir(), `oma-whisper-${what}-`));
/** The tag a folder's VERSION names. */
const versionIn = (dir) => { try { return fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(); } catch { return ''; } };
const filesIn = (dir) => fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
/** vendor/whisper has this tag's engine, whole. */
const have = () => versionIn(out) === version && !engineProblems(out, process.platform).length;

// --pack: what was built here, as one file of a release. tar works in a folder of its own, on names without a drive
// letter (GNU tar reads "C:" as a host).
const packTo = arg('--pack');
if (packTo !== null) {
  if (!packTo) throw new Error('--pack needs a folder');
  if (!have()) throw new Error(`${version} is not in ${path.relative(root, out)}: build it first`);
  const dir = tmpDir('pack');
  const files = filesIn(out);
  for (const f of files) fs.copyFileSync(path.join(out, f), path.join(dir, f));
  const name = prebuiltName(TAG, process.platform, process.arch);
  execFileSync('tar', ['-czf', name, ...files], { stdio: 'inherit', cwd: dir });
  const dest = path.join(path.resolve(packTo), name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(dir, name), dest);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${path.relative(root, dest)}: ${files.join(', ')}\nsha256 ${sha256(fs.readFileSync(dest))}`);
  process.exit(0);
}

// --pin: the hashes of a published release's engines, for every system the release builds. All or nothing.
const pinTo = arg('--pin');
if (pinTo !== null) {
  if (!/^[\w.-]+$/.test(pinTo)) throw new Error('--pin needs a release tag, for example v0.9.2');
  const { repo } = JSON.parse(fs.readFileSync(pinsFile, 'utf8'));
  const sums = {};
  for (const sys of PREBUILT_SYSTEMS) {
    const [platform, arch] = sys.split('-');
    const url = `https://github.com/${repo}/releases/download/${pinTo}/${prebuiltName(TAG, platform, arch)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    sums[sys] = sha256(Buffer.from(await r.arrayBuffer()));
    console.log(`${sys} ${sums[sys]}`);
  }
  fs.writeFileSync(pinsFile, `${JSON.stringify({ tag: TAG, repo, release: pinTo, sha256: sums }, null, 2)}\n`);
  console.log(`${path.relative(root, pinsFile)} pins ${version} of ${pinTo}: commit it.`);
  process.exit(0);
}

/** The engine a release was built with, into vendor/whisper. False when none is pinned for this system or it is not usable. */
async function fetchBuilt() {
  let pins = null;
  try { pins = JSON.parse(fs.readFileSync(pinsFile, 'utf8')); } catch { /* no pins: built from source */ }
  const pre = prebuiltFor(pins, TAG, process.platform, process.arch, process.env.OMA_WHISPER_PREBUILT ?? '');
  if (!pre) return false;
  const dir = tmpDir('built');
  try {
    console.log(`${version} for ${process.platform}-${process.arch}: ${pre.url}`);
    const r = await fetch(pre.url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const sum = sha256(buf);
    if (sum !== pre.sha256) throw new Error(`its sha256 is ${sum}, pinned is ${pre.sha256}`);
    fs.writeFileSync(path.join(dir, 'built.tar.gz'), buf);
    execFileSync('tar', ['-xzf', 'built.tar.gz'], { stdio: 'inherit', cwd: dir });
    fs.rmSync(path.join(dir, 'built.tar.gz'));
    if (versionIn(dir) !== version) throw new Error(`it is ${versionIn(dir) || 'not named'}, not ${version}`);
    if (!win && fs.existsSync(path.join(dir, exe))) fs.chmodSync(path.join(dir, exe), 0o755);
    const bad = engineProblems(dir, process.platform);
    if (bad.length) throw new Error(bad.join('; '));
    // It starts on this computer: prints its options and exits.
    execFileSync(path.join(dir, exe), ['--help'], { stdio: 'ignore', cwd: dir });
    const files = filesIn(dir);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(out, f));
    console.log(`${version} → ${path.relative(root, out)} (downloaded): ${files.join(', ')}`);
    return true;
  } catch (e) {
    console.warn(`The built ${version} could not be used (${e instanceof Error ? e.message : e}): building it from source.`);
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--if-missing')) {
  if (have()) {
    console.log(`${version} is in ${path.relative(root, out)} already`);
    process.exit(0);
  }
  if (await fetchBuilt()) process.exit(0);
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
