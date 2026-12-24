import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VISUAL_MAX_MS, VISUAL_TRIES, baselineNames, diffScreens, errorDetail, intentScreens, newPictures, staleCheckDirs, unfinished, visualRelevant, visualScript, visualVerdict } from '../src/shared/visualGate';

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

test('visualGate: a screen with no baseline because it is new is not a failed check', () => {
  assert.deepEqual(newPictures(['menu-dark-new.png', 'x/menu-light-new.png', 'chat-dark-actual.png']), ['menu-dark', 'menu-light']);
  assert.deepEqual(baselineNames(['test/e2e/visual/chat-dark.png', 'test\\e2e\\visual\\bots-light.png', 'docs/shot.png', 'src/a.ts']), ['bots-light', 'chat-dark']);
  // Only new screens: it passes, and they are named apart.
  assert.deepEqual(visualVerdict(1, ['menu-dark-new.png'], [], [], ['chat-dark']), { state: 'pass', screens: [], outside: [], fresh: ['menu-dark'] });
  // A new screen beside a diff outside the intent: the diff still stops it.
  assert.deepEqual(visualVerdict(1, ['menu-dark-new.png', 'board-dark-actual.png'], [], [], ['board-dark']), { state: 'diff', screens: ['board'], outside: ['board'], fresh: ['menu-dark'] });
});

test('visualGate: a tracked baseline the run did not find is a check that could not compare, not a new screen', () => {
  // PR #536: the checkout lost three pictures in the middle of the run.
  const v = visualVerdict(1, ['bots-light-new.png', 'bots-fold-light-new.png'], [], [], ['bots-light', 'bots-fold-light', 'chat-dark']);
  assert.deepEqual(v, { state: 'error', screens: [], outside: [], lost: ['bots-fold-light', 'bots-light'] });
  assert.equal(errorDetail(v, 1), 'baseline pictures missing from the checkout: bots-fold-light, bots-light');
  assert.equal(errorDetail(visualVerdict(1, [], []), 1), 'failed before comparing');
  assert.equal(errorDetail(visualVerdict(null, [], []), null), 'did not finish');
});

test('visualGate: a run that stopped before its last screen compared only a part, whatever pictures it left', () => {
  assert.deepEqual(unfinished(['dark.started', 'dark.compared', 'x/light.started', 'menu-dark-new.png']), ['light']);
  assert.deepEqual(unfinished(['dark.started', 'dark.compared', 'light.started', 'light.compared']), []);
  // A script that leaves no marks is judged by its pictures alone.
  assert.deepEqual(unfinished(['board-dark-actual.png']), []);
  // A new screen, or a diff the PR means, in a run whose light flow died: not a pass.
  const v = visualVerdict(1, ['dark.started', 'dark.compared', 'light.started', 'menu-dark-new.png'], []);
  assert.deepEqual(v, { state: 'error', screens: [], outside: [], cut: ['light'] });
  assert.equal(errorDetail(v, 1), 'stopped before every screen was compared (light)');
  assert.equal(visualVerdict(1, ['dark.started', 'chat-dark-actual.png'], ['chat']).state, 'error');
  // Every flow reached its end: the pictures decide.
  assert.equal(visualVerdict(1, ['dark.started', 'dark.compared', 'chat-dark-actual.png'], ['chat']).state, 'pass');
  assert.deepEqual(visualVerdict(1, ['dark.started', 'dark.compared', 'menu-dark-new.png'], []).fresh, ['menu-dark']);
});

test('visualGate: a package.json that cannot be read is not "no screen check"', () => {
  assert.equal(visualScript(JSON.stringify({ scripts: { 'e2e:visual': 'node visual.js' } })), 'yes');
  assert.equal(visualScript(JSON.stringify({ scripts: { test: 'node t.js' } })), 'no');
  assert.equal(visualScript('{}'), 'no');
  // No package.json at all: a repository without npm is not checked.
  assert.equal(visualScript(null), 'no');
  assert.equal(visualScript('{ "scripts": '), 'unreadable');
  assert.equal(visualScript(''), 'unreadable');
  assert.equal(visualScript('[]'), 'unreadable');
});

test('visualGate: a starting check clears its own folders and those of ended processes, never one of another live app', () => {
  const alive = (pid: number) => pid === 200;
  const e = (name: string, ageMs = 0) => ({ name, ageMs });
  assert.deepEqual(staleCheckDirs([e('100'), e('200'), e('300')], 100, alive), ['100', '300']);
  // A worktree of a version before the folders by pid: only once no check can still run in it.
  assert.deepEqual(staleCheckDirs([e('demo-536-1798100157182', 60_000), e('demo-12-1', 2 * VISUAL_MAX_MS + 1)], 100, alive), ['demo-12-1']);
  assert.equal(VISUAL_TRIES, 2);
});
