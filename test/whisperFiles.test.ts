import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { PREBUILT_SYSTEMS, buildToolProblems, buildToolsMessage, engineBin, engineFiles, engineProblems, prebuiltFor, prebuiltName } from '../scripts/whisper-files.mjs';
import afterPack, { resourcesDir } from '../scripts/after-pack.mjs';

/** A folder of files by name, with their modes, standing in for node:fs. */
const fakeFs = (dir: string, files: Record<string, number>) => ({
  existsSync: (p: string) => path.dirname(p) === dir && path.basename(p) in files,
  statSync: (p: string) => ({ mode: files[path.basename(p)] }),
});

test('whisperFiles: the program per system, and on Windows the DLLs it loads (Vulkan optional)', () => {
  assert.equal(engineBin('win32'), 'whisper-server.exe');
  assert.equal(engineBin('darwin'), 'whisper-server');
  assert.deepEqual(engineFiles('win32'), ['whisper-server.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'VERSION']);
  assert.deepEqual(engineFiles('darwin'), ['whisper-server', 'VERSION']);
  assert.ok(!engineFiles('win32').includes('ggml-vulkan.dll'));
});

test('whisperFiles: a complete folder has no problems', () => {
  const dir = path.join('r', 'whisper');
  const win = Object.fromEntries(engineFiles('win32').map((f) => [f, 0o644]));
  assert.deepEqual(engineProblems(dir, 'win32', fakeFs(dir, win)), []);
  assert.deepEqual(engineProblems(dir, 'darwin', fakeFs(dir, { 'whisper-server': 0o755, VERSION: 0o644 })), []);
});

test('whisperFiles: an empty or missing folder names every file it lacks', () => {
  const dir = path.join('r', 'whisper');
  assert.deepEqual(engineProblems(dir, 'win32', fakeFs(dir, {})), engineFiles('win32').map((f) => `missing: ${path.join(dir, f)}`));
});

test('whisperFiles: one DLL short is named', () => {
  const dir = path.join('r', 'whisper');
  const win = Object.fromEntries(engineFiles('win32').filter((f) => f !== 'ggml-base.dll').map((f) => [f, 0o644]));
  assert.deepEqual(engineProblems(dir, 'win32', fakeFs(dir, win)), [`missing: ${path.join(dir, 'ggml-base.dll')}`]);
});

test('whisperFiles: off Windows a program without its execute bit is a problem', () => {
  const dir = path.join('r', 'whisper');
  assert.deepEqual(engineProblems(dir, 'darwin', fakeFs(dir, { 'whisper-server': 0o644, VERSION: 0o644 })), [`not executable: ${path.join(dir, 'whisper-server')}`]);
});

test('whisperFiles: a computer with every build tool has nothing to install', () => {
  for (const p of ['darwin', 'win32', 'linux']) assert.deepEqual(buildToolProblems(p, () => true), []);
});

test('whisperFiles: a Mac without cmake is told to install it with Homebrew, before anything is built', () => {
  const lacking = buildToolProblems('darwin', (cmd: string) => cmd !== 'cmake');
  assert.equal(lacking.length, 1);
  assert.match(lacking[0], /^cmake: brew install cmake/);
  const msg = buildToolsMessage('whisper.cpp v1.9.6', lacking);
  assert.match(msg, /whisper\.cpp v1\.9\.6/);
  assert.match(msg, /\n {2}- cmake: brew install cmake/);
  assert.match(msg, /run the command again/);
});

test('whisperFiles: a Mac without the command line tools is told how to get the compiler', () => {
  assert.deepEqual(buildToolProblems('darwin', (cmd: string) => cmd !== 'xcode-select'), ["a C++ compiler (Xcode's command line tools): xcode-select --install"]);
});

test('whisperFiles: Windows is asked for cmake by winget and its compiler is left to cmake', () => {
  const asked: string[] = [];
  const lacking = buildToolProblems('win32', (cmd: string) => { asked.push(cmd); return cmd !== 'cmake'; });
  assert.match(lacking.join('\n'), /^cmake: winget install Kitware\.CMake/);
  assert.deepEqual(asked, ['tar', 'cmake']);
});

test('whisperFiles: a missing tar or compiler is named as it is written, per platform', () => {
  assert.deepEqual(buildToolProblems('win32', (cmd: string) => cmd !== 'tar'), ['tar: tar.exe is part of Windows 10 1803 and later, in System32: put that folder on PATH']);
  assert.deepEqual(buildToolProblems('linux', () => false), [
    'tar: install it with your package manager',
    'cmake: your package manager, for example sudo apt install cmake (or https://cmake.org/download/), then open a new terminal',
    'a C++ compiler (g++ or clang): your package manager, for example sudo apt install build-essential',
  ]);
});

const SUM = 'c4d4a84b4fb680038cece3345a1d39194c2a05dd619a3d961d271d4cf96328b1';
const pins = { tag: 'v1.9.6', repo: 'wool0826/oh-my-agent-ide', release: 'v0.9.2', sha256: { 'win32-x64': SUM, 'darwin-arm64': SUM } };

test('whisperFiles: the engine a release was built with is one tar.gz per whisper.cpp tag and system, on that release', () => {
  assert.equal(prebuiltName('v1.9.6', 'darwin', 'arm64'), 'whisper-v1.9.6-darwin-arm64.tar.gz');
  assert.deepEqual(prebuiltFor(pins, 'v1.9.6', 'win32', 'x64'), {
    name: 'whisper-v1.9.6-win32-x64.tar.gz', sha256: SUM,
    url: 'https://github.com/wool0826/oh-my-agent-ide/releases/download/v0.9.2/whisper-v1.9.6-win32-x64.tar.gz',
  });
  assert.deepEqual(PREBUILT_SYSTEMS, Object.keys(pins.sha256));
});

test('whisperFiles: no built engine for another whisper.cpp tag, an unpinned system, a bad hash or no release', () => {
  assert.equal(prebuiltFor(pins, 'v1.9.7', 'win32', 'x64'), null);
  assert.equal(prebuiltFor(pins, 'v1.9.6', 'darwin', 'x64'), null);
  assert.equal(prebuiltFor(pins, 'v1.9.6', 'linux', 'x64'), null);
  assert.equal(prebuiltFor({ ...pins, sha256: { 'win32-x64': 'abc' } }, 'v1.9.6', 'win32', 'x64'), null);
  assert.equal(prebuiltFor({ ...pins, release: '' }, 'v1.9.6', 'win32', 'x64'), null);
  assert.equal(prebuiltFor({ ...pins, release: '../x' }, 'v1.9.6', 'win32', 'x64'), null);
  assert.equal(prebuiltFor({ ...pins, repo: 'https://elsewhere' }, 'v1.9.6', 'win32', 'x64'), null);
  assert.equal(prebuiltFor(null, 'v1.9.6', 'win32', 'x64'), null);
  assert.equal(prebuiltFor({ tag: '', repo: 'wool0826/oh-my-agent-ide', release: '', sha256: {} }, 'v1.9.6', 'win32', 'x64'), null);
});

test('whisperFiles: another address for the built engine keeps the pinned hash', () => {
  assert.deepEqual(prebuiltFor(pins, 'v1.9.6', 'win32', 'x64', 'http://mirror.test/whisper//'), { name: 'whisper-v1.9.6-win32-x64.tar.gz', sha256: SUM, url: 'http://mirror.test/whisper/whisper-v1.9.6-win32-x64.tar.gz' });
  assert.equal(prebuiltFor({ ...pins, sha256: {} }, 'v1.9.6', 'win32', 'x64', 'http://mirror.test'), null);
});

test('whisperFiles: the packaged resources folder: inside the .app on macOS, resources elsewhere', () => {
  const packager = { appInfo: { productFilename: 'Oh My Agent IDE' } };
  assert.equal(resourcesDir({ electronPlatformName: 'darwin', appOutDir: 'out', packager }), path.join('out', 'Oh My Agent IDE.app', 'Contents', 'Resources'));
  assert.equal(resourcesDir({ electronPlatformName: 'win32', appOutDir: 'out', packager }), path.join('out', 'resources'));
});

test('whisperFiles: packaging an app without the engine fails, naming what is missing and how to build it', async () => {
  const packager = { appInfo: { productFilename: 'Oh My Agent IDE' } };
  await assert.rejects(afterPack({ electronPlatformName: 'win32', appOutDir: path.join('no', 'such', 'dir'), packager }), (e: Error) => {
    assert.match(e.message, /voice engine not packaged: missing: .*whisper-server\.exe/);
    assert.match(e.message, /node scripts\/build-whisper\.mjs/);
    return true;
  });
});
