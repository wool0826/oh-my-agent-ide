import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artifactSwitch, needsArtifacts, UNUSED_TOOLS, workerDisallowedTools } from '../src/shared/workerTools';

test('workerTools: PowerShell is left out only on Windows with Git Bash', () => {
  assert.deepEqual(workerDisallowedTools('win32', true), [...UNUSED_TOOLS, 'PowerShell']);
  assert.deepEqual(workerDisallowedTools('win32', false), UNUSED_TOOLS);
  assert.deepEqual(workerDisallowedTools('darwin', true), UNUSED_TOOLS);
});

test('workerTools: a task wants the Artifact tools only when it speaks of artifacts or publishing', () => {
  const task = (title: string, prompt = '') => ({ title, prompt });
  assert.equal(needsArtifacts(task('Proposals: cut AI token usage', 'Publish it as an artifact and put its URL on a LINK: line')), true);
  assert.equal(needsArtifacts(task('Reply on https://claude.ai/artifact/abc')), true);
  assert.equal(needsArtifacts(task('보고서 아티팩트로 게시')), true);
  assert.equal(needsArtifacts(task('Fix the merge queue', 'Run the tests and open a PR')), false);
  assert.equal(needsArtifacts(task('Store artifactsDir')), false);
  assert.equal(needsArtifacts(null), false);
});

test('workerTools: mock-ups, reports and research keep the Artifact tools even when they do not name them (T-0540)', () => {
  const other = (title: string, prompt = '') => ({ title, prompt, kind: 'other' as const });
  for (const t of [other('시안: 설정 화면 세 가지', 'Two or three options in the app\'s real look'), other('Mock up the new Inspector'),
    other('Token usage report'), other('Research Tauri for Windows')]) {
    assert.equal(needsArtifacts(t), true, t.title);
  }
  assert.equal(needsArtifacts({ title: 'Build the picked Inspector option', prompt: 'Build it', kind: 'code', mockupOf: 'T-0520' }), true);
  assert.equal(needsArtifacts({ title: 'Fix the merge queue', prompt: 'Open a PR', kind: 'code', mockupOf: null }), false);
});

test('workerTools: the Artifact setting turns on at once, and off only right after a compaction', () => {
  assert.equal(artifactSwitch({ running: false, wanted: true, compacted: false }), true);
  assert.equal(artifactSwitch({ running: true, wanted: false, compacted: false }), false);
  assert.equal(artifactSwitch({ running: true, wanted: false, compacted: true }), true);
  assert.equal(artifactSwitch({ running: true, wanted: true, compacted: true }), false);
});
