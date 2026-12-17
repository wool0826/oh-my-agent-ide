import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { HOME_DIR, testHomeError } from '../src/shared/testHome';
import { DEFAULTS } from '../src/main/settings';

const REAL = 'C:\\Users\\me\\oh-my-agent-ide';

test('testHome: the real home under the test runner is refused', () => {
  assert.match(testHomeError(REAL, REAL, true, true) ?? '', /real one/);
});

test('testHome: case, slashes and a trailing separator do not hide the real home', () => {
  assert.ok(testHomeError('c:/users/ME/oh-my-agent-ide/', REAL, true, true));
  assert.equal(testHomeError('c:/users/ME/oh-my-agent-ide', REAL, true, false), null);
});

test('testHome: another folder, or no test runner, is allowed', () => {
  assert.equal(testHomeError('C:\\Temp\\oma-test-1\\home', REAL, true, true), null);
  assert.equal(testHomeError(REAL, REAL, false, true), null);
});

test('testHome: unit tests run with a temp default home, not the real one', () => {
  assert.ok(process.env.OMA_HOME, 'OMA_HOME is set by test/setup.mjs');
  assert.equal(DEFAULTS.home, path.resolve(process.env.OMA_HOME!));
  assert.notEqual(path.resolve(DEFAULTS.home), path.join(os.homedir(), HOME_DIR));
});
