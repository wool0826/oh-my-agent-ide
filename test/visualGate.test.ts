import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffScreens, intentScreens, visualRelevant, visualVerdict } from '../src/shared/visualGate';

test('visualGate: a PR is checked when its files can move the look', () => {
  assert.equal(visualRelevant(['src/renderer/styles.css']), true);
  assert.equal(visualRelevant(['src/renderer/ui/chat.ts']), true);
  assert.equal(visualRelevant(['src/shared/i18n/chat.ts']), true);
  assert.equal(visualRelevant(['test/e2e/visual/chat-dark.png']), true);
  assert.equal(visualRelevant(['src/main/prmonitor.ts', 'src/shared/prMerge.ts', 'docs/decisions/T-1.md', 'test/x.test.ts']), false);
  assert.equal(visualRelevant([]), false);
});

test('visualGate: the screens a PR means to change are those whose baselines it changed', () => {
  assert.deepEqual(intentScreens(['test/e2e/visual/chat-dark.png', 'test/e2e/visual/chat-light.png', 'test/e2e/visual/board-dark.png', 'src/a.css']), ['board', 'chat']);
});

test('visualGate: the screens that differ come from the pictures the check left', () => {
  assert.deepEqual(diffScreens(['chat-dark-actual.png', 'chat-dark-expected.png', 'chat-dark-diff.png', 'bots-fold-light-actual.png', 'x/board-dark-actual.png']), ['board', 'bots-fold', 'chat']);
});

test('visualGate: only a screen outside the PR\'s intent stops it', () => {
  assert.deepEqual(visualVerdict(0, [], []), { state: 'pass', screens: [], outside: [] });
  assert.deepEqual(visualVerdict(1, ['chat-dark-actual.png', 'board-light-actual.png'], ['chat']), { state: 'diff', screens: ['board', 'chat'], outside: ['board'] });
  assert.deepEqual(visualVerdict(1, ['chat-dark-actual.png'], ['chat']), { state: 'pass', screens: ['chat'], outside: [] });
});

test('visualGate: a screen that differs on the base alone too is not the PR\'s', () => {
  assert.deepEqual(visualVerdict(1, ['board-dark-actual.png', 'menu-dark-actual.png'], [], ['board-light-actual.png']), { state: 'diff', screens: ['board', 'menu'], outside: ['menu'] });
  assert.deepEqual(visualVerdict(1, ['board-dark-actual.png'], [], ['board-dark-actual.png']), { state: 'pass', screens: ['board'], outside: [] });
});

test('visualGate: a check that failed before comparing says nothing of the look and does not stop the PR', () => {
  assert.deepEqual(visualVerdict(1, [], ['chat']), { state: 'error', screens: [], outside: [] });
  assert.deepEqual(visualVerdict(null, [], []), { state: 'error', screens: [], outside: [] });
});
