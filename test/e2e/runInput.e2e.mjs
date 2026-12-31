// End-to-end flows: answering a command run with ! from its card (T-0870): questions, a password, keys, stop and quit.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const RUN = "[...document.querySelectorAll('#chat-thread .sh-run')].at(-1)";
const FIELD = `${RUN}?.querySelector('.sh-answer input')`;
const OUT = `(${RUN}?.querySelector('.sh-out')?.textContent ?? '')`;
const win = process.platform === 'win32';

/** A program for the line to run, in the profile. */
function program(app, name, code) {
  fs.writeFileSync(path.join(app.home, name), code);
  return `node ${name}`;
}
const ASK = `const r = require('readline').createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((ok) => r.question(q, ok));`;

async function run(app, line) {
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(`!${line}`)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chat-form').requestSubmit(); return 1;`);
}
const asks = (app, text) => app.until(`${OUT}.includes(${JSON.stringify(text)}) && document.activeElement === ${FIELD}`, `"${text}" with the focus in the card's field`, 30_000, OUT);
const enter = (app) => app.key('Enter', 'Enter', 13);
async function answer(app, text) {
  if (text) await app.cdp('Input.insertText', { text });
  await enter(app);
}
const over = (app, code = 'Exit 0') => app.until(`!!${RUN} && !${RUN}.classList.contains('live') && ${RUN}.innerText.includes(${JSON.stringify(code)})`, `the run ended with ${code}`, 30_000, OUT);
const lastRun = async (app) => (await app.state()).chat.filter((c) => c.kind === 'shell').at(-1).shell;

flow('a command run with ! that asks a yes or no is answered in its card, and the answer shows behind the question', {}, async (app) => {
  await run(app, program(app, 'ask.cjs', `${ASK} (async () => { const a = await ask('Continue? [y/N] '); console.log('got ' + a); r.close(); setTimeout(() => { console.error('to stderr'); process.exitCode = 3; }, 300); })();`));
  await asks(app, 'Continue? [y/N] ');
  const f = await app.evaluate(`const f = ${FIELD}; return [f.type, f.placeholder, f.getAttribute('aria-label')];`);
  assert.deepEqual(f, ['text', 'Input', 'Input for node ask.cjs']);
  await answer(app, 'yes');
  await over(app, 'Exit 3');
  const r = await lastRun(app);
  assert.equal(r.out, 'Continue? [y/N] yes\ngot yes\nto stderr');
  // stderr is still told apart, and nothing of the field is left.
  assert.deepEqual([r.err, r.input, r.asks], [[2], undefined, undefined]);
  await app.until(`!${FIELD} && document.activeElement?.id === 'chat-input'`, 'the field gone and the focus in the composer');
});

flow('a command that asks twice gets both answers, Korean and an empty one too, while the composer keeps talking to the Dispatcher', {}, async (app) => {
  await run(app, program(app, 'twice.cjs', `${ASK} (async () => { const a = await ask('Name: '); const b = await ask('Version: (1.0.0) '); console.log(JSON.stringify([a, b])); r.close(); })();`));
  await asks(app, 'Name: ');
  // A message sent meanwhile is a message.
  await app.say('@fake say still here');
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('still here'))", "the Dispatcher's answer");
  assert.equal((await lastRun(app)).out, 'Name: ');
  // Half-typed words stay through what is drawn meanwhile.
  await app.evaluate(`${FIELD}.focus(); return 1;`);
  await app.cdp('Input.insertText', { text: '네 ' });
  await app.say('@fake say and again');
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('and again'))", 'the second answer');
  await app.evaluate(`${FIELD}.focus(); return 1;`);
  await answer(app, '좋아요');
  await asks(app, 'Version: (1.0.0) ');
  await answer(app, '');
  await over(app);
  assert.equal((await lastRun(app)).out, 'Name: 네 좋아요\nVersion: (1.0.0) \n["네 좋아요",""]');
});

flow('a password typed for a run is masked and is in no file, log or message', {}, async (app) => {
  const SECRET = 'hunter2-Zq9';
  // It hides nothing itself, as npm: the terminal's echo is on. Then it prints the password, as a careless program would.
  await run(app, program(app, 'pass.cjs', `${ASK} (async () => { const a = await ask('Password: '); console.log('length ' + a.length + ' is ' + a); console.log('@fake echo length'); r.close(); })();`));
  await asks(app, 'Password: ');
  assert.deepEqual(await app.evaluate(`const f = ${FIELD}; return [f.type, f.placeholder];`), ['password', 'Hidden input']);
  await answer(app, SECRET);
  await over(app);
  assert.equal((await lastRun(app)).out, `Password: \nlength ${SECRET.length} is ••••\n@fake echo length`);
  // The Dispatcher took its turn for the run by itself, and says the line back as it got it.
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('length 11 is ••••'))", 'the run in what the Dispatcher received');
  assert.ok(!JSON.stringify(await app.state()).includes(SECRET), 'not in the state');
  const state = path.join(app.home, 'data', 'state.json');
  await waitFor(() => fs.existsSync(state) && fs.readFileSync(state, 'utf8').includes('length 11 is'), 'the saved state');
  const holds = [];
  const look = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) look(p);
      else try { if (fs.readFileSync(p).includes(SECRET)) holds.push(p); } catch { /* held open by the app */ }
    }
  };
  look(path.join(app.home, 'data'));
  assert.deepEqual(holds, []);
  assert.ok(!(await app.evaluate('return document.documentElement.outerHTML;')).includes(SECRET), 'not on the page');
});

flow('half a password stays masked while the run prints, and is hidden far up in a long output too', {}, async (app) => {
  await run(app, program(app, 'late.cjs', `${ASK} const fs = require('fs');
    const t = setInterval(() => { if (fs.existsSync('go')) { clearInterval(t); console.log('meanwhile'); } }, 50);
    (async () => { const a = await ask('Password: '); console.log(['is ' + a, ...Array.from({ length: 150 }, (_, i) => 'l' + i)].join(String.fromCharCode(10))); r.close(); })();`));
  await asks(app, 'Password: ');
  await app.cdp('Input.insertText', { text: 'hunter2' });
  fs.writeFileSync(path.join(app.home, 'go'), '');
  await app.until(`${OUT}.includes('meanwhile')`, 'what it printed meanwhile', 30_000, OUT);
  assert.deepEqual(await app.evaluate(`const f = ${FIELD}; return [f.type, f.value];`), ['password', 'hunter2']);
  await answer(app, '-Zq9');
  await over(app);
  const { out } = await lastRun(app);
  assert.ok(out.includes('is ••••') && out.includes('l149') && !out.includes('hunter2'), out.slice(0, 200));
});

flow('a command that never asks prints what it printed without a terminal, and takes no focus', {}, async (app) => {
  const line = program(app, 'plain.cjs', "console.log([process.stdout.isTTY, process.stderr.isTTY].join()); for (let i = 0; i < 300; i++) console.log('line ' + i + ' ' + 'x'.repeat(200)); process.stdout.write('no break');");
  await run(app, line);
  await over(app);
  const r = await lastRun(app);
  assert.equal(r.lines, 302);
  assert.ok(r.out.endsWith('no break') && r.out.includes(`line 299 ${'x'.repeat(200)}\n`), r.out.slice(-300));
  assert.equal(await app.evaluate('return document.activeElement?.id;'), 'chat-input');
  // One that reads its input to the end goes on at Ctrl+D (Ctrl+Z on Windows) in the empty field.
  if (!win) {
    await run(app, 'cat');
    await app.until(`!!${FIELD}`, 'the field');
    await app.evaluate(`${FIELD}.focus(); return 1;`);
    await answer(app, 'abc');
    await app.until(`${OUT}.includes('abc\\nabc')`, 'the line back');
    await app.key('KeyD', 'd', 68, 2);
    await over(app);
  }
});

flow('a menu is moved in with the arrow keys and drawn in place', {}, async (app) => {
  // As the menus of npm create and others: raw keys, and the list drawn again over itself.
  await run(app, program(app, 'menu.cjs', `const o = process.stdout, items = ['red', 'green', 'blue']; let at = 0;
    const draw = (again) => o.write((again ? '\\x1b[3A\\x1b[J' : '') + items.map((x, i) => (i === at ? '❯ ' : '  ') + x + '\\n').join(''));
    o.write('? Pick a colour\\n'); draw(false); process.stdin.setRawMode(true);
    process.stdin.on('data', (d) => { const k = String(d); if (k === '\\x1b[B') { at++; draw(true); } else if (k === '\\r') { console.log('picked ' + items[at]); process.exit(); } else if (k === '\\x03') process.exit(130); });`));
  await app.until(`${OUT}.includes('❯ red')`, 'the menu', 30_000, OUT);
  await app.evaluate(`${FIELD}.focus(); return 1;`);
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.until(`${OUT}.includes('❯ green')`, 'the second choice', 30_000, OUT);
  await enter(app);
  await over(app);
  assert.equal((await lastRun(app)).out, '? Pick a colour\n  red\n❯ green\n  blue\npicked green');
});

flow('a waiting run ends with Ctrl+C in its field, and Stop ends it with all it started', {}, async (app) => {
  const wait = program(app, 'wait.cjs', `${ASK} ask('Really? ');`);
  await run(app, wait);
  await asks(app, 'Really? ');
  await app.key('KeyC', 'c', 67, 2);
  await app.until(`!${RUN}.classList.contains('live')`, 'the run ended by Ctrl+C', 30_000, OUT);
  assert.equal((await lastRun(app)).stopped, false);
  // Stop: the program and the one it started are gone, and its result goes nowhere.
  const pids = path.join(app.home, 'pids.txt');
  await run(app, program(app, 'tree.cjs', `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    require('fs').writeFileSync('pids.txt', process.pid + ' ' + c.pid); ${ASK} ask('Go on? ');`));
  await asks(app, 'Go on? ');
  const ids = fs.readFileSync(pids, 'utf8').split(' ').map(Number);
  const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
  assert.deepEqual(ids.map(alive), [true, true]);
  await app.evaluate(`${RUN}.querySelector('[data-action="shell-stop"]').click(); return 1;`);
  await app.until(`!${RUN}.classList.contains('live')`, 'the stopped run');
  await waitFor(() => !ids.some(alive), 'both programs gone');
  const r = await lastRun(app);
  assert.deepEqual([r.stopped, r.sent, r.code], [true, 'off', null]);
});

flow('quitting the app ends a waiting run with all it started, and the next start shows it as stopped', { own: true }, async (app) => {
  await run(app, program(app, 'tree.cjs', `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    require('fs').writeFileSync('pids.txt', process.pid + ' ' + c.pid); ${ASK} ask('Go on? ');`));
  await asks(app, 'Go on? ');
  const ids = fs.readFileSync(path.join(app.home, 'pids.txt'), 'utf8').split(' ').map(Number);
  const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
  assert.deepEqual(ids.map(alive), [true, true]);
  await app.once(['--quit-for-update'], { beside: true });
  await waitFor(() => !ids.some(alive), 'both programs gone');
  await waitFor(() => !fs.existsSync(path.join(app.home, 'data', 'running.json')), 'the app gone');
  await app.restart();
  const r = await lastRun(app);
  assert.deepEqual([r.running, r.stopped, r.input, r.asks, r.sent], [false, true, undefined, undefined, 'off']);
});

if (win) flow('PowerShell asks with Read-Host, in secret too, and a saved script is answered the same way', {}, async (app) => {
  await run(app, "$a = Read-Host 'Your name'; $p = Read-Host 'Pass' -AsSecureString; Write-Output \"hi $a $($p.Length)\"");
  await asks(app, 'Your name: ');
  await answer(app, 'kim');
  await asks(app, 'Pass: ');
  assert.equal(await app.evaluate(`return ${FIELD}.type;`), 'password');
  await answer(app, 'abcd');
  await over(app);
  assert.equal((await lastRun(app)).out.replace(/\*+/, '*'), 'Your name: kim\nPass: *\nhi kim 4');
  const script = { name: 'Ask me', cmd: "$x = Read-Host 'Ready'\nWrite-Output $x.Length", repo: '' };
  await app.evaluate(`const id = await window.ide.call('script:add', ${JSON.stringify(script)}); await window.ide.call('script:run', id); return 1;`);
  await asks(app, 'Ready: ');
  await answer(app, 'yes');
  await over(app);
  assert.equal((await lastRun(app)).out, 'Ready: yes\n3');
});

flow('without a pseudo terminal a run has no field and a command that asks ends at once', { env: { OMA_PTY: '0' } }, async (app) => {
  await run(app, program(app, 'ask.cjs', "let s = ''; process.stdout.write('Continue? '); process.stdin.on('data', (d) => { s += d; }).on('end', () => console.log('end:' + s));"));
  await over(app);
  assert.equal((await lastRun(app)).out, 'Continue? end:');
  assert.equal(await app.evaluate("return document.querySelectorAll('.sh-answer').length;"), 0);
});
