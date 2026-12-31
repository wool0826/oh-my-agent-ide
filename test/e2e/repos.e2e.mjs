// End-to-end flows: the Repositories view's own panel (T-0628). Pull requests and merges are in prs.e2e.mjs, the
// after-merge script in afterMerge.e2e.mjs.
// Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const openRepos = (app) => app.click('#views button[data-v="repo"]');
const pick = async (app, name) => {
  await app.click(`#repo-main [data-action="repo-select"][data-id="${name}"]`);
  await app.until(`document.querySelector('#repo-ins [data-action="repo-save"]')?.dataset.id === '${name}'`, `${name} in the right sidebar`);
};
/** The panel's skills and issues are read: the rows under them no longer move. */
const settled = (app) => app.until("!document.querySelector('#repo-ins [role=\"status\"]')", 'the skills and issues read');
const shown = (app) => app.evaluate("return ['repo-desc', 'repo-setup', 'repo-run', 'repo-port', 'repo-step'].map((id) => document.getElementById(id).value);");
const saved = async (app, name) => {
  const r = (await app.state()).repos.find((x) => x.name === name);
  return [r.description, r.setup ?? '', r.run ?? '', String(r.basePort ?? ''), String(r.portStep ?? '')];
};
const type = (app, id, v) => app.evaluate(`const el = document.getElementById('${id}'); el.focus(); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new InputEvent('input', { bubbles: true })); return 1;`);

flow('another repository picked shows its own settings, and Save never writes the ones of the repository before it (T-0628)', { repos: ['alpha', 'beta', 'gamma'] }, async (app) => {
  const alpha = ['The alpha app', 'npm ci', 'npm start', '4100', '100'];
  const beta = ['The beta app', 'pnpm install', 'pnpm dev', '5200', '1'];
  for (const [name, [desc, setup, run, basePort, step]] of [['alpha', alpha], ['beta', beta]]) {
    await app.evaluate(`await window.ide.call('repo:update', ${JSON.stringify(name)}, ${JSON.stringify(desc)}, ${JSON.stringify(setup)}, ${JSON.stringify(run)}, ${JSON.stringify({ basePort, portStep: Number(step) })}); return 1;`);
  }
  await openRepos(app);
  await app.until("document.querySelector('#repo-main [data-id=\"beta\"] .m span')?.textContent === 'The beta app'", 'the saved values in the list');
  await pick(app, 'alpha');
  assert.deepEqual(await shown(app), alpha);
  await pick(app, 'beta');
  assert.deepEqual(await shown(app), beta, "beta's own values");
  assert.equal(await app.evaluate("document.querySelector('#repo-ins [data-segc=\"repo-step\"][aria-checked=\"true\"]').dataset.v"), '1', "beta's own step is the one marked");
  // One with nothing set shows empty fields, not the ones before it.
  await pick(app, 'gamma');
  assert.deepEqual((await shown(app)).slice(0, 4), ['e2e', '', '', '']);

  // Text typed for one repository is not carried to the next, and Save there writes only what it shows.
  await pick(app, 'alpha');
  await type(app, 'repo-desc', 'Typed for alpha');
  await type(app, 'repo-port', '4900');
  await pick(app, 'beta');
  assert.deepEqual(await shown(app), beta);
  await type(app, 'repo-run', 'pnpm start');
  await app.click('#repo-ins [data-action="repo-save"]');
  await app.until("return (await window.ide.call('state')).repos.find((r) => r.name === 'beta').run === 'pnpm start';", "beta's new run command saved");
  assert.deepEqual(await saved(app, 'beta'), [beta[0], beta[1], 'pnpm start', beta[3], beta[4]]);
  assert.deepEqual(await saved(app, 'alpha'), alpha, 'alpha is as it was');
});

flow('commands the Dispatcher proposes are saved by the press on their card only, and the panel shows them (T-0881)', { repos: ['alpha', 'beta'] }, async (app) => {
  const card = '#chat-tray .dec';
  const ask = { changes: [{ repo: 'alpha', description: 'First', setup: 'npm ci\nnpm run build', run: 'npm start' }, { repo: 'beta', setup: `node tools/prepare.mjs ${'--with-a-long-option '.repeat(8).trim()}` }] };
  await app.say(`@fake board repo_settings ${JSON.stringify(ask)}`);
  await app.until(`!!document.querySelector('${card}')`, 'the card of the change');
  assert.deepEqual(await saved(app, 'alpha'), ['First', '', '', '', '']);
  for (const width of [900, 1280]) {
    await app.size(width);
    for (const theme of ['light', 'dark']) {
      await app.evaluate(`document.documentElement.dataset.theme = '${theme}'; return 1;`);
      const wide = await app.evaluate(`const c = document.querySelector('${card}').getBoundingClientRect(); return [document.documentElement.scrollWidth > innerWidth, c.left < 0, c.right > innerWidth, [...document.querySelectorAll('${card} button')].some((b) => b.getBoundingClientRect().right > c.right)];`);
      assert.deepEqual(wide, [false, false, false, false], `${theme} at ${width}`);
    }
  }
  // The exact commands are seen without opening anything, line by line; the chevron folds them away and back.
  const seen = () => app.evaluate(`return document.querySelector('${card}').innerText;`);
  assert.match(await seen(), /npm ci\nnpm run build[\s\S]*npm start[\s\S]*node tools\/prepare\.mjs/);
  for (const there of [false, true]) {
    await app.click(`${card} [data-fold="more"]`);
    assert.equal(/npm start/.test(await seen()), there);
  }
  await app.click(`${card} [data-action="answer"]`);
  await app.until(`!document.querySelector('${card}')`, 'the card answered');
  assert.deepEqual(await saved(app, 'alpha'), ['First', 'npm ci\nnpm run build', 'npm start', '', '']);
  await openRepos(app);
  await pick(app, 'alpha');
  assert.deepEqual((await shown(app)).slice(0, 3), ['First', 'npm ci\nnpm run build', 'npm start']);
});

flow('text typed in a repository\'s fields stays while its panel is drawn again (T-0628)', { repos: ['alpha', 'beta'] }, async (app) => {
  await openRepos(app);
  await pick(app, 'alpha');
  await type(app, 'repo-desc', 'Not saved yet');
  await app.evaluate("window.__desc = document.getElementById('repo-desc'); await window.ide.call('repo:update', 'alpha', 'Changed elsewhere', 'make', ''); return 1;");
  await app.until("document.querySelector('#repo-main [data-id=\"alpha\"] .m span').textContent === 'Changed elsewhere'", 'the list drawn again');
  assert.deepEqual(await app.evaluate("const el = document.getElementById('repo-desc'); return [el.value, el === window.__desc, document.activeElement === el];"), ['Not saved yet', true, true], 'the same field, its text and its focus');
});

flow('Cancel of the add form gives the focus back to the button that opened it (T-0653)', { repos: ['demo'] }, async (app) => {
  await app.size(1440, 900);
  await openRepos(app);
  await app.press('#repo-main [data-action="repo-add-open"]');
  await app.until("document.activeElement?.id === 'repo-add-url'", 'the form, its field focused');
  await app.press('[data-action="repo-add-cancel"]');
  await app.until("document.activeElement?.matches('#repo-main [data-action=\"repo-add-open\"]')", 'the focus on Add', undefined, 'document.activeElement?.outerHTML.slice(0, 200)');
});

flow('Escape closes the add form\'s drawer and the button opens it again (T-0628)', { repos: ['demo'] }, async (app) => {
  await app.size(900, 700);
  await openRepos(app);
  const win = "document.querySelector('#win').classList";
  const open = `!${win}.contains('ins-min') && document.activeElement?.id === 'repo-add-url'`;
  await app.until(`${win}.contains('ins-over') && ${win}.contains('ins-min')`, 'the closed drawer');
  const add = '#repo-main [data-action="repo-add-open"]';
  await app.press(add);
  await app.until(open, 'the drawer open on the form');
  await type(app, 'repo-add-url', 'https://github.com/o/next');
  await app.key('Escape', 'Escape', 27);
  await app.until(`${win}.contains('ins-min')`, 'the drawer closed');
  assert.equal(await app.evaluate(`document.querySelector('${add}').disabled`), false);
  await app.press(add);
  await app.until(open, 'the drawer open again, its field focused');
  assert.equal(await app.evaluate("document.getElementById('repo-add-url').value"), 'https://github.com/o/next', 'what was typed is still there');
});

const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const PR = 'https://github.com/o/demo/pull/7';
const seedTask = (id, more) => ({ id, title: `${id} title`, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: null, status: 'done', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: ago(30), updatedAt: ago(20), finishedAt: ago(20), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });
const TASKS_STATE = JSON.stringify({
  version: 1, counters: { task: 4, worker: 1 },
  repos: [{ name: 'demo', url: 'https://github.com/o/demo', path: os.tmpdir(), description: 'e2e', defaultBranch: 'main', addedAt: ago(90) }],
  workers: [{ id: 'W-01', title: 'T-0001 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0004'], createdAt: ago(60), lastActiveAt: ago(5), knowledge: '' }],
  tasks: [
    seedTask('T-0001', { workerId: 'W-01', status: 'paused', finishedAt: null }),
    seedTask('T-0002', { status: 'blocked', afterTaskId: 'T-0001', finishedAt: null }),
    // Cancelled before a Worker took it: nowhere to go to.
    seedTask('T-0003', { status: 'cancelled' }),
    seedTask('T-0004', { workerId: 'W-01', branch: 'agent/t-0004', prUrl: PR, prState: 'MERGED', mergedAt: ago(15) }),
  ],
});

flow('a task in a repository\'s list opens it, and so does one in the reasons it cannot be removed (T-0628)', { files: { 'data/state.json': TASKS_STATE } }, async (app) => {
  const row = (id) => `#repo-ins [data-action="task-ref"][data-id="${id}"]`;
  const inWorker = "document.querySelector('#views [aria-selected=true]')?.dataset.v === 'worker'";
  await openRepos(app);
  await pick(app, 'demo');
  await settled(app);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#repo-ins [data-action=\"task-ref\"]')].map((b) => [b.tagName, b.dataset.id, b.textContent])"), [['BUTTON', 'T-0004', 'T-0004 title'], ['BUTTON', 'T-0002', 'T-0002 title'], ['BUTTON', 'T-0001', 'T-0001 title']]);
  // The PR link in the row stays its own press.
  assert.equal(await app.evaluate(`const a = document.querySelector('#repo-ins [data-href="${PR}"]'); a.scrollIntoView({ block: 'nearest' }); const r = a.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === a;`), true);
  await app.press(row('T-0001'));
  await app.until(`${inWorker} && document.querySelector('#wk-ins .ins-h b')?.textContent === 'W-01'`, 'its Worker');
  await openRepos(app);
  await app.press(row('T-0002'));
  await app.until(`${inWorker} && !!document.querySelector('#wk-ins .qcard[data-task="T-0002"]')`, 'its waiting card');

  await openRepos(app);
  await app.click('#repo-ins [data-action="repo-remove"]');
  await app.until("!!document.querySelector('#dlg .dlg-list [data-action=\"task-ref\"][data-id=\"T-0001\"]')", 'the open tasks as links');
  await app.press('#dlg .dlg-list [data-id="T-0001"]');
  await app.until(`${inWorker} && document.querySelector('#dlg').hidden && document.querySelector('#wk-ins .ins-h b')?.textContent === 'W-01'`, 'the dialog gone and the Worker open');
});

flow('with nothing to pick the right sidebar asks for no pick (T-0628)', {}, async (app) => {
  for (const [v, ins] of [['repo', '#repo-ins'], ['worker', '#wk-ins']]) {
    await app.click(`#views button[data-v="${v}"]`);
    await app.until(`document.querySelector('#views [aria-selected=true]')?.dataset.v === '${v}' && !document.querySelector('${ins}').hidden`, `the ${v} view`);
    assert.equal(await app.evaluate(`document.querySelector('${ins}').textContent.trim()`), '', v);
  }
});

flow('every group of a repository\'s panel is as far from its heading (T-0628)', { files: { 'data/state.json': TASKS_STATE } }, async (app) => {
  await openRepos(app);
  await pick(app, 'demo');
  await app.until("!!document.querySelector('#repo-env .envt') && !!document.querySelector('#repo-am')", 'the variables and the after-merge script');
  await settled(app);
  const gaps = await app.evaluate("return [...document.querySelectorAll('#repo-ins .ins-h')].filter((h) => h.nextElementSibling).map((h) => [h.querySelector('b').textContent, Math.round(h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom)]);");
  assert.ok(gaps.length >= 7, JSON.stringify(gaps));
  assert.deepEqual(gaps.filter(([, px]) => px !== 10), []);
});
