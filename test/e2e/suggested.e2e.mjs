// End-to-end flows: the suggested reply buttons under a Dispatcher message (T-0871).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const T = '#chat-thread';
/** The open rows of buttons, each by its labels, in the order of the chat. */
const rows = `[...document.querySelectorAll('${T} .sugs')].map((r) => [...r.children].map((b) => b.textContent).join('/')).join()`;
const users = "(await window.ide.call('state')).chat.filter((c) => c.kind === 'user')";
const draft = (text) => `const i = document.querySelector('#chat-input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`;

flow('a press on a suggested reply sends it once as the reply to its message, and leaves the draft and the other buttons (T-0871)', { own: true }, async (app) => {
  await app.say('@fake suggest Logged in\n@fake say The login ran out. Please log in and tell me.');
  await app.until(`${rows} === 'Logged in'`, 'the button under the message');
  await app.say('@fake suggest Docs | Speed ## Make the totals faster\n@fake say What next?');
  await app.until(`${rows} === 'Logged in,Docs/Speed'`, 'both messages with their buttons');
  // What one sends is its tooltip when it says more than the label; a message of its own never carries raw markup.
  assert.equal(await app.evaluate(`return document.querySelector('${T} .sugs [data-n="1"][data-tip]').dataset.tip;`), 'Make the totals faster');

  // They are still there after a restart, and what is being written stays through a press by keyboard.
  const saved = path.join(app.home, 'data', 'state.json');
  await waitFor(() => fs.readFileSync(saved, 'utf8').includes('Make the totals faster'), 'the buttons saved');
  await app.restart();
  await app.until(`${rows} === 'Logged in,Docs/Speed'`, 'the buttons after a restart');
  await app.evaluate(draft('half a thought'));
  const before = await app.evaluate(`return ${users}.length;`);
  // Two presses at once, as a double click makes them.
  await app.evaluate(`const b = document.querySelector('${T} .sugs button'); b.focus(); b.click(); b.click(); return 1;`);
  await app.until(`${rows} === 'Docs/Speed'`, 'the pressed row gone, the other one left');
  assert.equal(await app.evaluate("return document.activeElement.id + ':' + document.querySelector('#chat-input').value;"), 'chat-input:half a thought');
  const sent = await app.evaluate(`const s = await window.ide.call('state'); const u = ${users}; return { n: u.length, last: u.at(-1), to: s.chat.find((c) => c.text.startsWith('The login'))?.id };`);
  assert.equal(sent.n, before + 1);
  assert.equal(sent.last.text, '[Reply to Dispatcher]\n> The login ran out. Please log in and tell me.\n\nLogged in');
  assert.equal(sent.last.replyTo, sent.to);
  await app.until(`document.querySelector('${T} .br-r.me .bub.me')?.textContent.includes('Logged in')`, 'the reply on a branch of the message');
  // A press that comes late, from a window not drawn yet, sends nothing.
  assert.equal(await app.evaluate(`return await window.ide.call('chat:suggested', ${JSON.stringify(sent.to)}, 0);`), false);
  assert.equal(await app.evaluate(`return ${users}.length;`), before + 1);

  await app.click(`${T} .sugs [data-n="1"]`);
  await app.until(`return ${users}.at(-1).text.endsWith('Make the totals faster');`, 'the longer text sent');
  await app.until(`!document.querySelector('${T} .sugs')`, 'no buttons left');
});

flow('a typed message leaves the buttons until the Dispatcher takes it as the answer; then it hangs under the message (T-0871)', {}, async (app) => {
  await app.say('@fake suggest Logged in | Not now, tomorrow\n@fake say The login ran out. Please log in and tell me.');
  await app.until(`document.querySelectorAll('${T} .sugs button').length === 2`, 'the buttons');
  await app.size(900, 800);
  assert.equal(await app.evaluate(`const t = document.querySelector('${T}'), r = document.querySelector('${T} .sugs').getBoundingClientRect(); return t.scrollWidth <= t.clientWidth && r.right <= t.getBoundingClientRect().right;`), true, 'inside a narrow window');
  // Something else: the Dispatcher is told what is open, and nothing changes.
  await app.say('How is the build?\n@fake echo The login');
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.kind === 'dispatcher' && /^- [\\w-]+: The login ran out.*\\(Logged in \\/ Not now/.test(c.text));",'the open buttons in what the Dispatcher read');
  assert.equal(await app.evaluate(`return document.querySelectorAll('${T} .sugs button').length;`), 2);
  assert.equal(await app.evaluate(`return document.querySelectorAll('${T} .br-r.me').length;`), 0);
  // The answer in the user's own words.
  await app.say('I just did, go on\n@fake settle answered\n@fake say Going on.');
  await app.until(`document.querySelector('${T} .br-r.me .bub.me')?.textContent.startsWith('I just did, go on')`, 'the typed message as the reply');
  await app.until(`!document.querySelector('${T} .sugs')`, 'the buttons gone');
  assert.match(await app.evaluate(`return document.querySelector('${T} .br.late .otag').textContent;`), /The login ran out/);
});
