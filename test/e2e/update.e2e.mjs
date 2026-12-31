// End-to-end flows: the in-app update rows in Settings (decision 212). Fake mode never reaches the network:
// OMA_FAKE_UPDATE makes a version count as downloaded and checked.
// From main (T-0491): OMA_FAKE_MAIN=<commits>[:fail] makes main that far ahead, and a build finish (or fail) at once.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const task = (state, title) => state.tasks.find((x) => x.title === title);
const DEC = '#chat-tray .dec';
const answer = (val) => `${DEC} [data-action="answer"][data-val="${val}"]`;
const fakeReady = { settings: { updateCheck: true, maxWorkers: 1 }, env: { OMA_FAKE_UPDATE: '9.9.9' } };

flow('a downloaded update shows in Settings and its restart waits while Workers or queued tasks are working', fakeReady, async (app) => {
  // The chip in the strip names it and restarts into it while nothing works; the gear's dot is for a failed check only.
  const CHIP = "document.getElementById('upd-btn')";
  await app.until(`!${CHIP}.hidden && ${CHIP}.innerText === 'v9.9.9' && ${CHIP}.dataset.action === 'update-apply'`, 'the update chip, ready to restart');
  assert.equal(await app.evaluate("document.querySelector('.side-foot [data-action=\"open-settings\"]').classList.contains('has-update')"), false);
  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="about"]');
  await app.until("document.getElementById('upd-st')?.innerText === '9.9.9 ready'", 'the ready row');
  await app.until("/^v\\d+\\.\\d+\\.\\d+$/.test(document.getElementById('set-ver-v').innerText)", 'the running version');
  assert.equal(await app.evaluate("document.getElementById('set-upd').checked"), true);
  assert.equal(await app.evaluate("document.getElementById('upd-apply').disabled"), false);
  assert.equal(await app.evaluate("!!document.getElementById('upd-wait')"), false);
  // Downloaded here, so no "Get" link beside the version.
  assert.equal(await app.evaluate("document.getElementById('ver-upd').innerText"), '');

  // One Worker waits for an answer and the second task is queued behind it (one slot): the restart waits and says for what.
  await app.say('@fake task - First\n@@fake permission npm run one\n@@fake result One.\n@fake task - Second\n@@fake result Two.');
  await app.until(`!!document.querySelector('${DEC}')`, "the first task's permission card");
  assert.equal(task(await app.state(), 'Second').status, 'queued');
  // Settings stayed open: the row follows the work as it changes.
  await app.until("document.getElementById('upd-wait')?.innerText === 'Workers running 1 · Tasks queued 1'", 'what the restart waits for');
  assert.equal(await app.evaluate("document.getElementById('upd-apply').disabled"), true);
  // The chip leads to these rows instead.
  assert.equal(await app.evaluate(`${CHIP}.dataset.action + ' ' + ${CHIP}.dataset.v`), 'open-settings about');
  // The main process refuses it too.
  assert.equal(await app.evaluate("return await window.ide.call('update:apply');"), false);

  // With the setting off the rows go.
  await app.click('#set-upd');
  await app.until(`!document.getElementById('upd-st') && ${CHIP}.hidden`, 'no status row and no chip with the setting off');
});

flow('a check that failed shows as failed with its reason, and Check again clears it once the check answers', { settings: { updateCheck: true }, env: { OMA_FAKE_CHECK_FAILS: '2' } }, async (app) => {
  const CHIP = "document.getElementById('upd-btn')";
  await app.until(`!${CHIP}.hidden && ${CHIP}.dataset.tone === 'danger' && ${CHIP}.getAttribute('aria-label') === 'Check failed · GitHub 404'`, 'the chip says the check failed');
  await app.click('#upd-btn');
  await app.until("document.getElementById('upd-st')?.innerText === 'Check failed · GitHub 404'", 'the failed row');
  assert.match(await app.evaluate("document.getElementById('upd-st').dataset.tip"), /^GitHub said 404 \(/);
  assert.equal(await app.evaluate("document.getElementById('upd-check').getAttribute('aria-label')"), 'Check again');
  // The second check fails too: the row stays failed.
  await app.click('#upd-check');
  await app.until("return (await window.ide.call('e2e:updateChecks')) === 2", 'the second check');
  await app.until("document.getElementById('upd-st')?.innerText === 'Check failed · GitHub 404'", 'still failed after a second failed check');
  // The third answers: nothing of the failure stays.
  await app.click('#upd-check');
  await app.until("document.getElementById('upd-st')?.innerText === 'Up to date'", 'up to date once the check answered');
  await app.until(`${CHIP}.hidden && !document.getElementById('upd-check')`, 'no chip and no Check again');
});

const openUpdates = async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="about"]');
};

flow('with main as the source, Update builds it and the install waits until the Worker is done', { settings: { updateCheck: true, maxWorkers: 1 }, env: { OMA_FAKE_MAIN: '12' } }, async (app) => {
  // A Worker waits for an answer: the install has to wait for it.
  await app.say('@fake task - First\n@@fake permission npm run one\n@@fake result One.');
  await app.until(`!!document.querySelector('${DEC}')`, "the task's permission card");
  await openUpdates(app);
  await app.until("!!document.querySelector('[data-segc=\"set-usrc\"][data-v=\"release\"][aria-checked=\"true\"]')", 'the source row, on releases');
  assert.equal(await app.evaluate("document.getElementById('upd-st').innerText"), 'Up to date');
  await app.click('[data-segc="set-usrc"][data-v="main"]');
  await app.until("document.getElementById('upd-st')?.innerText === 'main · 12 commits'", 'how far main is ahead');
  await app.until("return (await window.ide.call('state')).settings.updateSource === 'main'", 'the source saved');
  await app.click('#upd-build');
  await app.until("document.getElementById('upd-st')?.innerText === '1.0.999 · installs after work'", 'the build ready and waiting');
  assert.equal(await app.evaluate("document.getElementById('upd-wait').innerText"), 'Workers running 1');
  assert.equal(await app.evaluate("return await window.ide.call('e2e:updateApplied');"), null);
  // The Worker's turn ends: the update installs by itself.
  await app.click('[data-action="close-settings"]').catch(() => {});
  await app.click(answer('allow'));
  await app.until("return (await window.ide.call('e2e:updateApplied')) === '1.0.999'", 'the update installed once the Worker was done');
});

flow('a main build that fails leaves the version as it is, with its log and Update to try again', { settings: { updateCheck: true, updateSource: 'main', updateSourcePicked: true }, env: { OMA_FAKE_MAIN: '3:fail' } }, async (app) => {
  // The strip's chip says how far main is and opens the update's rows.
  await app.until("document.getElementById('upd-btn')?.innerText === 'main +3'", 'the update chip');
  await app.click('#upd-btn');
  await app.until("document.getElementById('upd-st')?.innerText === 'main · 3 commits'", 'how far main is ahead');
  await app.click('#upd-build');
  await app.until("document.getElementById('upd-st')?.innerText === 'Build failed · Package'", 'the failed step');
  assert.equal(await app.evaluate("document.getElementById('upd-btn').dataset.tone"), 'danger');
  await app.click('[data-action="update-log"]');
  await app.until("return (await window.ide.call('e2e:opened')).some(([k]) => k === 'update:log')", 'the build log opened');
  assert.equal(await app.evaluate("document.getElementById('upd-build').disabled"), false);
  assert.equal(await app.evaluate("return await window.ide.call('e2e:updateApplied');"), null);
});

flow('a second launch from the installer makes the running app quit cleanly, so the next start finds no crash', { own: true }, async (app) => {
  await app.say('@fake say Before the update.');
  await app.until("document.querySelector('#chat-thread')?.innerText.includes('Before the update.')", 'the reply');
  const marker = path.join(app.home, 'data', 'running.json');
  assert.equal(fs.existsSync(marker), true);
  await app.once(['--quit-for-update'], { beside: true });
  await waitFor(() => !fs.existsSync(marker), 'the running app quit and removed its marker');
  await app.restart();
  assert.equal(await app.evaluate("return await window.ide.call('crash:lastRun');"), null);
  await app.until("document.querySelector('#chat-thread')?.innerText.includes('Before the update.')", 'the chat kept');
});
