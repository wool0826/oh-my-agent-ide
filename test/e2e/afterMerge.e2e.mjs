// The repository's after-merge script (T-0580), in the window: off until the user approves a saved script in the
// repository pane; a merge the queue makes runs it once and leaves a block with the PR; a named file that changed
// stops it until it is approved again; a failed run pauses it until it is resumed. The script is a throwaway one in
// the flow's own profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const pr = (n) => `https://github.com/o/demo/pull/${n}`;
const one = (n) => `@fake task demo Change ${n}\n@@fake write file${n}.txt ${n}\n@@fake commit Change ${n}\n@@fake pr ${pr(n)}\n@@fake result Changed ${n}.`;
const RUN = "await window.ide.call('mq:run');";
/** The after-merge blocks of the thread: 'ran <code>' or the reason it did not run, with the PR's number. */
const BLOCKS = "(await window.ide.call('state')).chat.filter((c) => c.shell?.merge && !c.shell.running).map((c) => `${c.shell.merge.pr.match(/\\d+$/)[0]} ${c.shell.merge.notRun ?? 'ran ' + c.shell.code}`).join()";
const AM = "document.querySelector('#repo-am')";

/** Opens PR n, puts it in the merge queue and waits until the queue merged it. */
async function mergePr(app, n) {
  await app.say(one(n));
  await app.until(`return (await window.ide.call('state')).tasks.some((x) => x.title === 'Change ${n}' && x.status === 'pr_open');`, `PR ${n} open`);
  await app.evaluate(`await window.ide.call('pr:check'); const t = (await window.ide.call('state')).tasks.find((x) => x.title === 'Change ${n}'); await window.ide.call('mq:add', [t.id]); return 1;`);
  await app.until(`${RUN} return (await window.ide.call('state')).tasks.some((x) => x.title === 'Change ${n}' && x.prState === 'MERGED');`, `PR ${n} merged by the queue`);
}

async function openPane(app) {
  await app.click('#views button[data-v="repo"]');
  await app.until("!!document.querySelector('#repo-main [data-action=\"repo-select\"]')", 'the repository list');
  await app.click('#repo-main [data-action="repo-select"]');
  await app.until(`!!${AM}`, 'the After merge section');
}

flow('a repository\'s after-merge script runs once a merge after it is approved, stops when a named file changed, and pauses on a failure', {
  repos: ['demo'],
}, async (app) => {
  const repo = path.join(app.home, '..', 'repos', 'demo');
  // Fails while fail.flag is there: a file the command does not name, so the approval holds.
  fs.writeFileSync(path.join(repo, 'deploy.mjs'), "import fs from 'node:fs';\nif (fs.existsSync('fail.flag')) process.exit(2);\nconsole.log('deployed-ok');\n");
  const id = await app.evaluate("return await window.ide.call('script:add', { name: 'Deploy', cmd: 'node deploy.mjs', repo: 'demo' });");

  // Off: the section has the picker and nothing else, and a merge runs nothing.
  await openPane(app);
  assert.equal(await app.evaluate(`return ${AM}.querySelector('[data-action="am-pick"]').innerText.trim();`), 'None');
  assert.equal(await app.evaluate(`return ${AM}.querySelectorAll('.pill, .script-cmd, .btn').length;`), 0);
  await mergePr(app, 1);
  assert.equal(await app.evaluate(`return ${BLOCKS};`), '');

  // Picked: all of the command, the folder and the limit are in view, and it is still off.
  await openPane(app);
  await app.click('#repo-am [data-action="am-pick"]');
  await app.until(`!!document.querySelector('.menu.pop [data-v="${id}"]')`, 'the script list');
  await app.click(`.menu.pop [data-v="${id}"]`);
  await app.until(`${AM}?.dataset.state === 'need'`, 'the picked script waiting for the approval');
  assert.equal(await app.evaluate(`return ${AM}.querySelector('.script-cmd').textContent;`), 'node deploy.mjs');
  assert.match(await app.evaluate(`return ${AM}.querySelector('.am-kv').innerText.replace(/\\s+/g, ' ');`), /Folder demo Daily limit 3 5 10/);
  assert.equal(await app.evaluate(`return ${AM}.querySelector('.ins-h .pill').textContent;`), 'Needs approval');
  assert.deepEqual((await app.state()).afterMerge, {});
  await app.click('#repo-am [data-segc="am-limit"][data-v="3"]');
  await app.click('#repo-am [data-action="am-approve"]');
  await app.until(`${AM}?.dataset.state === 'set'`, 'the script approved');
  assert.equal((await app.state()).afterMerge.demo.limit, 3);
  assert.equal(await app.evaluate(`return ${AM}.querySelector('.ins-h .pill').textContent;`), 'On');

  // A merge runs it once: a block in the thread with the PR and today's count.
  await mergePr(app, 2);
  await app.until(`return ${BLOCKS} === '2 ran 0';`, 'the run after PR 2');
  await app.click('#views button[data-v="chat"]');
  await app.until("/deployed-ok/.test([...document.querySelectorAll('.sh-run')].at(-1)?.querySelector('.sh-out')?.textContent ?? '')", 'the run\'s block with its output');
  const block = await app.evaluate("return [...document.querySelectorAll('.sh-run')].at(-1).innerText.replace(/\\s+/g, ' ');");
  assert.match(block, /Deploy node deploy\.mjs/);
  assert.match(block, /#2/);
  assert.match(block, /Today 1 \/ 3/);
  // The queue looking again does not run it again.
  await app.evaluate(`${RUN} ${RUN} return 1;`);
  assert.equal(await app.evaluate(`return ${BLOCKS};`), '2 ran 0');

  // The file the command names changed: the next merge does not run it, and says where to look.
  fs.appendFileSync(path.join(repo, 'deploy.mjs'), "console.log('more');\n");
  await mergePr(app, 3);
  await app.until(`return ${BLOCKS} === '2 ran 0,3 changed';`, 'the block for the run that did not happen');
  await app.click('#views button[data-v="chat"]');
  await app.until("!!document.querySelector('.sh-run[data-am=\"changed\"] [data-action=\"am-review\"]')", 'the "not run" block with Review');
  assert.match(await app.evaluate("return document.querySelector('.sh-run[data-am=\"changed\"]').innerText.replace(/\\s+/g, ' ');"), /#3 Not run Changed Review/);
  await app.click('.sh-run[data-am="changed"] [data-action="am-review"]');
  await app.until(`${AM}?.dataset.state === 'changed'`, 'the repository pane, with the change');
  assert.equal(await app.evaluate("return document.querySelector('#repo-main .li.repo .pill[data-am]')?.textContent;"), 'Changed');
  assert.match(await app.evaluate(`return ${AM}.querySelector('.am-kv').innerText.replace(/\\s+/g, ' ');`), /Files deploy\.mjs/);
  await app.click('#repo-am [data-action="am-approve"]');
  await app.until(`${AM}?.dataset.state === 'set' && !document.querySelector('#repo-main .li.repo .pill[data-am]')`, 'approved again, the pill gone');

  // A run that fails pauses it; the next merge does not run until Resume.
  fs.writeFileSync(path.join(repo, 'fail.flag'), '');
  await mergePr(app, 4);
  await app.until(`return ${BLOCKS} === '2 ran 0,3 changed,4 ran 2';`, 'the failed run');
  await mergePr(app, 5);
  await app.until(`return ${BLOCKS} === '2 ran 0,3 changed,4 ran 2,5 paused';`, 'the merge that did not run while paused');
  await openPane(app);
  await app.until(`${AM}?.dataset.state === 'paused'`, 'the pane paused');
  assert.equal(await app.evaluate("return document.querySelector('#repo-main .li.repo .pill[data-am]')?.textContent;"), 'Paused');
  fs.rmSync(path.join(repo, 'fail.flag'));
  await app.click('#repo-am [data-action="am-resume"]');
  await app.until(`${AM}?.dataset.state === 'set'`, 'resumed');
  // The day's three runs are used (PR 2, PR 4 and one more): the one after that is not run.
  await mergePr(app, 6);
  await app.until(`return ${BLOCKS}.endsWith('6 ran 0');`, 'the run after the resume');
  await mergePr(app, 7);
  await app.until(`return ${BLOCKS}.endsWith('7 limit');`, 'the merge past the daily limit');

  // None turns it off.
  await openPane(app);
  await app.click('#repo-am [data-action="am-pick"]');
  await app.until("!!document.querySelector('.menu.pop [data-v=\"\"]')", 'the script list');
  await app.click('.menu.pop [data-v=""]');
  await app.until(`!${AM}?.dataset.state`, 'the section off');
  assert.deepEqual((await app.state()).afterMerge, {});
});
