import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_STEPS, buildProblem, builderArgs, extraInstallers, feedFrom, needsInstall, served } from '../src/shared/selfBuild';

const YML = `version: 1.0.477
files:
  - url: OhMyAgentIDE-Setup-1.0.477.exe
    sha512: RMJ6tCgiMYRtY84G7LoPy6Z/k0Q9tZTarZuuYtjHxi/sFJ424QwriiqA1mE/ydLjkj9z74LtY1XVuuvpB73PwA==
    size: 267213237
path: OhMyAgentIDE-Setup-1.0.477.exe
sha512: RMJ6tCgiMYRtY84G7LoPy6Z/k0Q9tZTarZuuYtjHxi/sFJ424QwriiqA1mE/ydLjkj9z74LtY1XVuuvpB73PwA==
releaseDate: '2026-12-19T01:26:57.050Z'
`;

test('selfBuild: latest.yml gives the version and the installer it names', () => {
  assert.deepEqual(feedFrom(YML), { version: '1.0.477', files: ['OhMyAgentIDE-Setup-1.0.477.exe'] });
  assert.deepEqual(feedFrom(YML.replace(/\n/g, '\r\n'))?.files, ['OhMyAgentIDE-Setup-1.0.477.exe']);
  assert.equal(feedFrom('releaseDate: x\n'), null);
  assert.equal(feedFrom('version: 1.0.477\n'), null);
});

test('selfBuild: a build is used only with the version asked for, newer than the running one', () => {
  const feed = feedFrom(YML);
  assert.equal(buildProblem(feed, '1.0.477', '1.0.0'), null);
  assert.match(buildProblem(feed, '1.0.478', '1.0.0')!, /says 1\.0\.477/);
  assert.match(buildProblem(feed, '1.0.477', '1.0.477')!, /not newer/);
  assert.equal(buildProblem(null, '1.0.477', '1.0.0'), 'no latest.yml');
});

test('selfBuild: the local feed hands out latest.yml and the files it names, and nothing else', () => {
  const feed = feedFrom(YML)!;
  assert.equal(served('latest.yml', feed), true);
  assert.equal(served('OhMyAgentIDE-Setup-1.0.477.exe', feed), true);
  assert.equal(served('OhMyAgentIDE-Setup-1.0.477.exe.blockmap', feed), true);
  for (const bad of ['', 'builder-debug.yml', '../package.json', '..\\latest.yml', 'win-unpacked/OhMyAgentIDE.exe', '.env']) assert.equal(served(bad, feed), false, bad);
});

test('selfBuild: packages are installed again only when package-lock.json changed or are missing', () => {
  assert.equal(needsInstall('h1', 'h1', true), false);
  assert.equal(needsInstall('h2', 'h1', true), true);
  assert.equal(needsInstall('h1', null, true), true);
  assert.equal(needsInstall('h1', 'h1', false), true);
});

test('selfBuild: the build stamps the version and commit, and keeps the two newest installers', () => {
  assert.deepEqual(builderArgs('1.0.477', 'abc'), ['-c.extraMetadata.version=1.0.477', '-c.extraMetadata.omaCommit=abc']);
  assert.deepEqual(BUILD_STEPS, ['fetch', 'install', 'package', 'check']);
  const names = ['OhMyAgentIDE-Setup-1.0.99.exe', 'OhMyAgentIDE-Setup-1.0.477.exe', 'notes.txt', 'OhMyAgentIDE-Setup-1.0.480.exe'];
  assert.deepEqual(extraInstallers(names), ['OhMyAgentIDE-Setup-1.0.99.exe']);
  assert.deepEqual(extraInstallers(names.slice(0, 2)), []);
});
