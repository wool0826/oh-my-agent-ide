import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inFolder, midPath } from '../src/shared/pathText';

test('a long path keeps its first and last folders, with the middle left out', () => {
  assert.equal(midPath('C:\\Users\\me\\AppData\\Local\\Temp\\oma-e2e\\home'), 'C:\\Users\\…\\oma-e2e\\home');
  assert.equal(midPath('\\\\server\\share\\team\\a\\b\\home'), '\\\\server\\share\\…\\b\\home');
  assert.equal(midPath('/Users/me/Library/Application Support/OhMyAgentIDE/home'), '/Users/me/…/OhMyAgentIDE/home');
});

test('a folder inside another is written with the same separator', () => {
  assert.equal(inFolder('C:\\Users\\me\\OhMyAgentIDE', 'memory'), 'C:\\Users\\me\\OhMyAgentIDE\\memory');
  assert.equal(inFolder('D:/oma/', 'memory'), 'D:/oma/memory');
  assert.equal(inFolder('/home/me/oma', 'memory'), '/home/me/oma/memory');
});

test('a path short enough is shown whole', () => {
  assert.equal(midPath('C:\\Users\\me\\OhMyAgentIDE'), 'C:\\Users\\me\\OhMyAgentIDE');
  assert.equal(midPath('/home/me/a/b/c'), '/home/me/a/b/c');
});
