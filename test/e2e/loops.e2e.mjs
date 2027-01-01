// End-to-end flows for loops (T-0686): a loop saved in the state file goes round by itself, from the step's own turn
// to the tasks it makes, and ends at its limit. Its card in the sidebar, its rail button and its start card (T-0687).
// Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const NOW = new Date().toISOString();
const STEP = '@fake task - Look around\n@@fake result Looked around.';
const LOOP = JSON.stringify({
  version: 1, workers: [], counters: { task: 0, worker: 0 }, tasks: [],
  repos: [{ name: 'demo', url: 'https://github.com/o/demo', path: os.tmpdir(), description: '', defaultBranch: 'main', addedAt: NOW }],
  automations: [{
    id: 'loop-1', title: 'Look around', prompt: STEP, trigger: { kind: 'round' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: NOW,
    loop: { repo: 'demo', steps: [STEP], limits: { rounds: 2 }, state: 'running', why: null, step: 0, turn: 'due', tries: 0, rounds: [{ n: 1, startedAt: NOW, endedAt: null }], cards: [] },
  }],
});

flow('a loop starts its next round when the tasks of the last one are over, and ends at its limit', { files: { 'data/state.json': LOOP } }, async (app) => {
  await app.until("window.ide.call('state').then((s) => s.loops[0]?.state === 'ended')", 'the loop over');
  const s = await app.state();
  const [l] = s.loops;
  assert.equal(l.why, 'rounds');
  assert.deepEqual(l.rounds.map((r) => r.tasks.length), [1, 1]);
  assert.deepEqual(s.tasks.map((t) => [t.loop?.round, t.status]).sort(), [[1, 'done'], [2, 'done']]);
  // Each round's message is in the chat once, and a loop is not one of the automations the user edits.
  assert.equal(s.chat.filter((c) => c.kind === 'user').length, 2);
  assert.deepEqual(s.automations, []);
});

/** What the app saved. */
const readState = (app) => fs.readFileSync(path.join(app.home, 'data', 'state.json'), 'utf8');

// ---- The start card

const LONG = '@fake task - Look around\n@@fake wait 60000';
const repo = (name) => ({ name, url: `https://github.com/o/${name}`, path: os.tmpdir(), description: '', defaultBranch: 'main', addedAt: NOW });
const decision = (id, o) => ({ id, source: 'dispatcher', workerId: null, taskId: null, title: 'Which look?', detail: '', code: null, questionKey: null, options: [{ label: 'Cards' }, { label: 'Lines' }], status: 'pending', answer: null, createdAt: NOW, ...o });
const startCard = (id, title, limits, step, name = 'demo') => decision(id, { title: 'Repeat this?', options: [{ label: 'Start' }, { label: 'Cancel' }], userOnly: true, loopStart: { title, repo: name, steps: [step], limits } });
const loop = (id, title, o, name = 'demo') => ({
  id, title, prompt: LONG, trigger: { kind: 'round' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: NOW,
  loop: { repo: name, steps: [LONG], limits: { rounds: 3 }, state: 'running', why: null, step: 0, turn: 'due', tries: 0, rounds: [{ n: 1, startedAt: NOW, endedAt: null }], cards: [], ...o },
});
const saved = (o) => JSON.stringify({ version: 1, workers: [], counters: { task: 0, worker: 0 }, tasks: [], repos: [repo('demo'), repo('other')], ...o });

const START = '#chat-tray .lp-start [data-val="Start"]';
const CARD = '#side-sec-loop .lp';
const blocked = `document.querySelector('${START}')?.getAttribute('aria-disabled') === 'true'`;
const field = (k) => `#chat-tray input[data-loop-card][data-k="${k}"]`;
const type = (app, k, v) => app.evaluate(`const el = document.querySelector('${field(k)}'); el.focus(); el.value = '${v}'; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);

flow('a start card without a limit starts nothing until one is set; then its loop goes round with that limit', { files: { 'data/state.json': saved({ decisions: [startCard('d-1', 'Look around', {}, STEP)] }) } }, async (app) => {
  await app.until(blocked, 'Start blocked with no limit');
  assert.deepEqual(await app.evaluate(`return ['rounds', 'until', 'usd'].map((k) => document.querySelector(\`#chat-tray input[data-k="\${k}"]\`).value);`), ['–', '', '–'], 'no limit filled in');
  await app.click(START);
  await app.until("document.querySelector('.toast')?.innerText.includes('at least one limit')", 'the reason said');
  assert.deepEqual((await app.state()).loops, []);
  // An end time that cannot be read blocks it as well, other limits or not.
  await type(app, 'until', 'soon');
  await type(app, 'rounds', '1');
  await app.until("window.ide.call('state').then((s) => s.decisions[0].loopStart.bad === 'soon' && s.decisions[0].loopStart.limits.rounds === 1)", 'both fields kept');
  assert.equal(await app.evaluate(`return ${blocked};`), true);
  await type(app, 'until', '');
  await app.until(`!(${blocked})`, 'Start free');
  await app.click(START);
  await app.until("window.ide.call('state').then((s) => s.loops[0]?.state === 'ended')", 'the loop over after its one round');
  const [l] = (await app.state()).loops;
  assert.deepEqual([l.title, l.limits, l.why], ['Look around', { rounds: 1 }, 'rounds']);
  await app.until(`document.querySelector('${CARD} .lp-old')`, 'its round on the card');
  assert.match(await app.evaluate(`return document.querySelector('${CARD}').innerText;`), /Round 1[\s\S]*1 task/);
});

flow('words written with Start start nothing: the option is marked, and the Dispatcher gets both (T-0682)', { files: { 'data/state.json': saved({ decisions: [startCard('d-1', 'Look around', { rounds: 1 }, STEP)] }) } }, async (app) => {
  const words = '#chat-tray [data-opinion="d-1"]';
  await app.until(`document.querySelector('${words}') && !(${blocked})`, 'the card, its field and Start free');
  await app.evaluate(`const el = document.querySelector('${words}'); el.focus(); el.value = 'only the first half'; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await app.click(START);
  await app.until(`document.querySelector('${START}')?.matches('.picked[aria-pressed="true"]')`, 'Start marked');
  assert.deepEqual((await app.state()).loops, []);
  await app.click('#chat-tray .lp-start [data-action="answer-custom"]');
  await app.until("window.ide.call('state').then((s) => s.decisions.find((d) => d.id === 'd-1')?.status !== 'pending')", 'the card answered');
  assert.deepEqual((await app.state()).loops, [], 'no loop started');
});

flow('limits named in the chat are on the start card, which keeps its changes over a restart and asks for the repository picked', { own: true, files: { 'data/state.json': saved({ decisions: [startCard('d-1', 'Look around', { rounds: 2, usd: 50 }, LONG)] }) } }, async (app) => {
  await app.until(`document.querySelector('${field('usd')}')?.value === '50' && document.querySelector('${field('rounds')}').value === '2'`, 'both limits filled in');
  await app.click('#chat-tray [data-loop-card][data-k="rounds"] ~ [data-step="1"]');
  await app.click('#chat-tray [data-action="loop-repo"]');
  await app.click('[role="option"]:not([aria-selected="true"])');
  await app.until("window.ide.call('state').then((s) => s.decisions[0].loopStart.repo === 'other' && s.decisions[0].loopStart.limits.rounds === 3)", 'the changes kept');
  await waitFor(() => /"rounds": ?3/.test(readState(app)), 'the changes on disk');
  await app.restart();
  await app.until(`document.querySelector('${field('rounds')}')?.value === '3' && document.querySelector('#chat-tray [data-action="loop-repo"]').innerText.includes('other')`, 'the card as it was left');
  await app.click(START);
  await app.until(`document.querySelector('${CARD}')?.innerText.includes('1/3')`, 'the loop on its card');
  assert.deepEqual((await app.state()).loops.map((l) => [l.repo, l.limits]), [['other', { rounds: 3, usd: 50 }]]);
});

// ---- The card in the sidebar

flow('a running loop is paused, resumed and stopped from its card, whose task is not listed again below; a pause outlasts a restart', { own: true, files: { 'data/state.json': saved({ automations: [loop('l-1', 'Improve demo', {})] }) } }, async (app) => {
  await app.until(`document.querySelector('${CARD} [data-action="open-worker"]')`, 'its task on the card');
  assert.equal(await app.evaluate("return document.querySelector('#side-sec-run');"), null, 'not in Running too');
  assert.equal(await app.evaluate("return document.querySelector('#side-tabs [data-v=\"loop\"] .n')?.textContent;"), '1', 'the round on the rail');
  // Stop asks when: "after this round" is taken back by Resume, "now" ends it.
  await app.click(`${CARD} [data-action="loop-stop"]`);
  await app.click('#ctxmenu [data-action="loop-stop-at"][data-v="after"]');
  await app.until(`document.querySelector('${CARD} .lp-ph').textContent === 'Stop after this round'`, 'the stop after the round on the card');
  await app.click(`${CARD} [data-action="loop-resume"]`);
  await app.until(`document.querySelector('${CARD} [data-action="loop-pause"]')`, 'the stop taken back');
  await app.click(`${CARD} [data-action="loop-pause"]`);
  await app.until(`document.querySelector('${CARD} [data-action="loop-resume"]') && document.querySelector('${CARD} .lp-ph').textContent === 'Paused'`, 'the card paused');
  await waitFor(() => /"state": ?"paused"/.test(readState(app)), 'the pause on disk');
  await app.restart();
  await app.until(`document.querySelector('${CARD} [data-action="loop-resume"]')`, 'still paused after the restart');
  // The paused task ends as soon as it goes on, and the next round starts.
  await app.click(`${CARD} [data-action="loop-resume"]`);
  await app.until(`document.querySelector('${CARD} .lp-cur > b')?.textContent === 'Round 2' && document.querySelector('${CARD} [data-action="open-worker"]')`, 'the next round and its task');
  await app.click(`${CARD} [data-action="loop-stop"]`);
  await app.click('#ctxmenu [data-action="loop-stop-at"][data-v="now"]');
  await app.until("window.ide.call('state').then((s) => s.loops[0].state === 'ended' && s.loops[0].why === 'user')", 'the loop over');
  // Repeating it asks again, with no limit filled in; putting its card away leaves none.
  await app.until(`document.querySelector('${CARD} [data-action="loop-again"]')`, 'the card of a loop that is over');
  await app.click(`${CARD} [data-action="loop-again"]`);
  await app.until(blocked, 'a new start card with no limit');
  await app.click(`${CARD} [data-action="loop-hide"]`);
  await app.until(`!document.querySelector('${CARD}')`, 'the card put away');
});

const PICKS = saved({
  automations: [
    loop('l-1', 'Improve demo', { rounds: [{ n: 1, startedAt: NOW, endedAt: NOW }, { n: 2, startedAt: NOW, endedAt: null }], cards: [{ id: 'd-1', round: 1, title: 'Which look?' }] }),
    loop('l-2', 'Tidy other', { state: 'paused', why: 'error', turn: 'done', ask: 'd-2' }, 'other'),
    loop('l-3', 'Older one', { state: 'ended', why: 'usd', turn: 'done', endedAt: NOW }, 'gone'),
  ],
  decisions: [decision('d-1', {}), decision('d-2', { title: 'Go on?', options: [{ label: 'Go on' }, { label: 'Stop the loop' }] })],
});

flow('loops of several repositories each have a card: picks wait beside the running round and open their decision, a problem is red, one that is over says why', { files: { 'data/state.json': PICKS } }, async (app) => {
  await app.until(`document.querySelectorAll('${CARD}').length === 3 && document.querySelector('${CARD}[data-loop="l-1"] [data-action="open-worker"]')`, 'three cards, the first with its task');
  const seen = await app.evaluate(`return Object.fromEntries([...document.querySelectorAll('${CARD}')].map((c) => [c.dataset.loop, { tone: c.querySelector('.lp-ic').className.match(/k-(\\w+)/)[1], pick: c.querySelector('.lp-pick')?.dataset.id ?? null, repo: c.querySelector('.rg-h small').textContent, words: c.querySelector('.lp-ph').textContent }]));`);
  assert.deepEqual([seen['l-1'].tone, seen['l-1'].pick, seen['l-1'].repo], ['run', 'd-1', 'demo'], 'it goes on while a pick waits');
  assert.deepEqual(seen['l-2'], { tone: 'err', pick: 'd-2', repo: 'other', words: 'Problem' });
  assert.equal(seen['l-3'].tone, 'done');
  assert.equal(await app.evaluate("return document.querySelector('#side-tabs [data-v=\"loop\"] .lp-ic').classList.contains('k-err');"), true, 'the rail in the colour of the one with the problem');
  // From another view, the chip goes to the card, which says where it comes from.
  await app.evaluate("document.querySelector('#views [data-v=\"memory\"], [data-action=\"view\"][data-v=\"memory\"]')?.click(); return 1;");
  await app.click(`${CARD}[data-loop="l-1"] .lp-pick`);
  await app.until("document.activeElement?.id === 'dec-d-1' && document.querySelector('#dec-d-1 .lp-who')?.innerText.trim() === 'Improve demo · Round 1'", 'the decision focused, with its loop and round');
  // A narrow window has the rail alone; its button opens the panel at the loops.
  await app.size(900, 700);
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the panel folded');
  await app.click('#side-tabs [data-v="loop"]');
  await app.until(`return (() => { const r = document.querySelector('${CARD}').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 100; })()`, 'the loops open from the rail');
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${CARD}')].filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.dataset.loop);`), [], 'nothing sticks out of a card');
});
