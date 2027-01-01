// End-to-end flows: the Telegram channel in Settings > Notifications, against the stand-in for the Bot API.
// Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { flow, waitFor } from './harness.mjs';
import { startTelegramStub } from './telegram-stub.mjs';

const tg = await startTelegramStub();
after(() => tg.close());
// The first flow ends with a revoked token on its stub.
const tg2 = await startTelegramStub();
after(() => tg2.close());

/** Every file the app wrote under its profile, read as text: none may hold the token. */
function filesHolding(dir, secret) {
  const hits = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const p = path.join(e.parentPath ?? e.path, e.name);
    try { if (fs.readFileSync(p, 'latin1').includes(secret)) hits.push(p); } catch { /* gone meanwhile */ }
  }
  return hits;
}

flow('Telegram is turned on after a warning, paired by code and confirmed, tested, and shows a revoked token', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  // The other flows of the file send through the same stand-in.
  const from = tg.state.sent.length;
  const sent = () => tg.state.sent.slice(from);
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="integrations"]');
  await app.until("return !!document.getElementById('tg-on')", 'the Telegram switch');
  // The switch waits for the warning; cancelling leaves it off.
  await app.click('#tg-on');
  await app.until("return !!document.querySelector('[data-action=\"tg-warn-yes\"]')", 'the warning');
  await app.click('[data-action="tg-warn-no"]');
  assert.equal(await app.evaluate("return document.getElementById('tg-on').checked + '|' + !!document.getElementById('tg-tok');"), 'false|false');
  // The buttons of the warning are gone: the focus is back on the switch (T-0653).
  await app.until("document.activeElement?.id === 'tg-on'", 'the focus on the switch');
  await app.click('#tg-on');
  await app.click('[data-action="tg-warn-yes"]');
  await app.until("return document.getElementById('tg-st')?.dataset.tone === 'warning' && !!document.getElementById('tg-tok')", 'the token field');
  await app.until("document.activeElement?.id === 'tg-tok'", 'the focus in the token field');

  // The token goes to the main process once; the field is emptied and a code opens.
  await app.evaluate(`const el = document.getElementById('tg-tok'); el.value = ${JSON.stringify(tg.token)}; el.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
  await app.until("return document.getElementById('tg-st')?.dataset.tone === 'accent' && !!document.querySelector('code#tg-code')", 'the pairing code');
  assert.equal(await app.evaluate("return document.getElementById('tg-tok').value;"), '');
  const code = (await app.state()).telegram.code;
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.equal(JSON.stringify(await app.state()).includes(tg.token), false, 'the window never gets the token');
  await app.until(`return !!document.querySelector('[data-action="open-url"][data-href="https://t.me/stub_bot?start=${code}"]')`, 'the bot link');

  // A stranger's message does nothing; the code from the owner shows who sent it, and the desktop confirms.
  tg.push(tg.user(777, 'hi', { name: 'Stranger' }));
  tg.push(tg.user(42, `/start ${code}`, { name: 'Owner' }));
  await app.until("return document.getElementById('tg-cand')?.textContent === 'Owner · 42'", 'the sender to confirm');
  await app.click('[data-action="tg-confirm"]');
  await app.until("return document.getElementById('tg-st')?.dataset.tone === 'success' && document.getElementById('tg-owner')?.textContent === 'Owner · 42'", 'connected');
  assert.deepEqual(sent().map((m) => m.chat_id), [42]);

  await app.click('[data-action="tg-test"]');
  await app.until("return document.querySelector('.toast')?.textContent.includes('Test message sent')", 'the test toast');
  assert.equal(sent().length, 2);
  assert.match(sent()[1].text, /Test message/);

  // Narrow window: the group fits without a sideways scroll.
  await app.size(900);
  assert.equal(await app.evaluate("const p = document.querySelector('.pane[data-pane=\"integrations\"]'); return p.scrollWidth <= p.clientWidth;"), true);

  // The token is kept encrypted, and in no file of the profile in plain.
  const saved = JSON.parse(fs.readFileSync(path.join(app.dir, 'data', 'settings.json'), 'utf8'));
  assert.match(saved.telegramTokenEnc, /^enc:/);
  assert.equal(saved.telegram.ownerId, 42);
  assert.deepEqual(filesHolding(app.dir, tg.token), []);

  // Revoked in BotFather: the next send marks it, once, in Settings and the chat.
  tg.revoke();
  await app.click('[data-action="tg-test"]');
  await app.until("return document.getElementById('tg-st')?.dataset.tone === 'danger'", 'the invalid token chip');
  await app.until("return (await window.ide.call('state')).chat.some((m) => m.kind === 'error' && m.text.includes('no longer works'))", 'the chat told');
  assert.deepEqual(filesHolding(app.dir, tg.token), []);
});

flow('once paired, a permission reaches the phone with its command and Allow / Deny, a press allows it, and the result comes with its summary', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  const from = tg.state.sent.length;
  const news = () => tg.state.sent.slice(from + 1).map((m) => m.text);
  await app.evaluate("await window.ide.call('telegram:enable', true); return 1;");
  await app.evaluate(`await window.ide.call('telegram:token', ${JSON.stringify(tg.state.token)}); return 1;`);
  const code = (await app.state()).telegram.code;
  tg.push(tg.user(42, `/start ${code}`, { name: 'Owner' }));
  await app.until("return !!(await window.ide.call('state')).telegram.candidate", 'the sender');
  await app.evaluate("await window.ide.call('telegram:confirm'); return 1;");
  await app.until("return (await window.ide.call('state')).telegram.status === 'connected'", 'connected');

  await app.say(['Write a note', '@fake task - Write a note', '@@fake permission npm install left-pad', '@@fake result Wrote the note.'].join('\n'));
  await app.until("!!document.querySelector('#chat-tray .dec')", 'the permission card');
  await waitFor(() => news().length >= 1, 'the decision on the phone');
  const asked = tg.state.sent[from + 1];
  assert.match(asked.text, /^🔐 Permission request\ndecision needed · W-\d+ · #T\d+\n/);
  assert.match(asked.text, /npm install left-pad/, 'what it would run, above its buttons');
  assert.equal(asked.parse_mode, 'HTML');
  const [allow, deny] = asked.reply_markup.inline_keyboard[0];
  assert.deepEqual([allow.text, deny.text], ['✅ Allow', '✖ Deny']);
  tg.push(tg.press(42, asked.message_id, allow.callback_data));
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.source === 'permission' && d.answer === 'allow')", 'allowed from the phone');
  await waitFor(() => tg.state.edits.some((e) => e.message_id === asked.message_id && /→ Allow$/.test(e.text ?? '')), 'its buttons off on the phone');
  await app.until("return !document.querySelector('#chat-tray .dec')", 'the card gone from the desktop');
  await waitFor(() => news().some((t) => /^✅ /.test(t)), 'the result on the phone');
  const res = news().find((t) => /^✅ /.test(t));
  assert.match(res, /^✅ Write a note\ndone · W-\d+ · #T\d+/);
  assert.match(res, /Wrote the note\./);
});

flow('at the title level a permission reaches the phone without its command or buttons', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  await app.evaluate("await window.ide.call('telegram:prefs', { level: 'title' }); return 1;");
  const from = tg.state.sent.length;
  await app.say(['Write a note', '@fake task - Write a note', '@@fake permission npm install left-pad', '@@fake result Wrote the note.'].join('\n'));
  await waitFor(() => tg.state.sent.slice(from).some((m) => m.text.startsWith('🔐 ')), 'the decision on the phone');
  const asked = tg.state.sent.slice(from).find((m) => m.text.startsWith('🔐 '));
  assert.match(asked.text, /^🔐 Permission request\ndecision needed · W-\d+ · #T\d+$/);
  assert.deepEqual(asked.reply_markup.inline_keyboard.flat().map((b) => b.text), ['🖥 Open on PC']);
});

/** Turns Telegram on with the stand-in's token and pairs the owner (id 42) through the IPC, as Settings does. */
async function pair(app) {
  await app.evaluate("await window.ide.call('telegram:enable', true); return 1;");
  await app.evaluate(`await window.ide.call('telegram:token', ${JSON.stringify(tg.state.token)}); return 1;`);
  const code = (await app.state()).telegram.code;
  tg.push(tg.user(42, `/start ${code}`, { name: 'Owner' }));
  await app.until("return !!(await window.ide.call('state')).telegram.candidate", 'the sender');
  await app.evaluate("await window.ide.call('telegram:confirm'); return 1;");
  await app.until("return (await window.ide.call('state')).telegram.status === 'connected'", 'connected');
}

flow('from the paired phone, words reach the Dispatcher and its answer comes back; strangers and desktop turns stay off the phone', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  const mine = () => tg.state.sent.slice(from);
  tg.push(tg.user(777, '@fake say I am not the owner', { name: 'Stranger' }));
  tg.push(tg.user(42, '@fake say Gave it to W-01.'));
  await app.until("return (await window.ide.call('state')).chat.some((m) => m.kind === 'user' && m.via === 'telegram')", 'the phone message in the chat');
  await app.until("return !!document.querySelector('.bub.me .bub-via[aria-label=\"From Telegram\"]')", 'the phone mark on it');
  await waitFor(() => mine().some((m) => m.text === 'Gave it to W-01.'), 'the answer on the phone');
  const chat = (await app.state()).chat;
  assert.ok(chat.every((m) => !m.text.includes('not the owner')), 'the stranger reached nothing');
  assert.ok(tg.state.sent.every((m) => m.chat_id === 42), 'nobody but the owner is answered');

  // Written on the desktop: the answer stays there.
  await app.say('@fake say Desktop only.');
  await app.until("return (await window.ide.call('state')).chat.some((m) => m.kind === 'dispatcher' && m.text === 'Desktop only.')", 'the desktop answer');
  tg.push(tg.user(42, '/status'));
  await waitFor(() => mine().some((m) => m.text.startsWith('📊 Status\nDispatcher · ')), 'the status on the phone');
  assert.ok(mine().every((m) => !m.text.includes('Desktop only.')), 'a desktop turn is not sent to the phone');

  // Locked from the phone: words are turned away, and the switch shows off in Settings.
  tg.push(tg.user(42, '/lock'));
  await waitFor(() => mine().some((m) => /^🔒 Locked/.test(m.text)), 'the lock answer');
  await app.until("return (await window.ide.call('state')).telegram.prefs.requests === false", 'requests off');
});

flow('an answer reaches the phone with its suggested replies; a press there or in the window sends one, and the buttons go in both (T-0871)', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const asked = async (label) => {
    tg.push(tg.user(42, `@fake suggest ${label}\n@fake say Tell me when you are ready.`));
    const data = () => tg.state.sent.find((m) => m.reply_markup?.inline_keyboard?.[0]?.[0]?.text === label);
    await waitFor(data, `${label} on the phone`);
    await app.until(`document.querySelector('#chat-thread .sugs')?.textContent === '${label}'`, `${label} in the window`);
    return data();
  };
  const lastSaid = (end, via) => `const u = (await window.ide.call('state')).chat.filter((c) => c.kind === 'user').at(-1); return u.text.endsWith('\\n\\n${end}') && !!u.replyTo && u.via === ${via};`;
  const gone = (m) => waitFor(() => tg.state.edits.some((e) => e.message_id === m.message_id && !e.reply_markup?.inline_keyboard?.length), 'its buttons off on the phone');

  const first = await asked('Ready');
  const press = () => tg.push(tg.press(42, first.message_id, first.reply_markup.inline_keyboard[0][0].callback_data));
  press();
  await app.until(lastSaid('Ready', "'telegram'"), 'the reply from the phone');
  await app.until("!document.querySelector('#chat-thread .sugs')", 'the buttons gone in the window');
  await gone(first);

  const second = await asked('All set');
  await app.click('#chat-thread .sugs button');
  await app.until(lastSaid('All set', 'undefined'), 'the reply from the window');
  await gone(second);
  // The first again, late: nothing more is sent.
  const n = (await app.state()).chat.filter((c) => c.kind === 'user').length, acks = tg.state.acks.length;
  press();
  await waitFor(() => tg.state.acks.slice(acks).some((a) => a.text === 'Already handled.'), 'already handled');
  assert.equal((await app.state()).chat.filter((c) => c.kind === 'user').length, n);
});

flow('from the phone, sleep when done is turned on and off, and the phone is told before the computer sleeps', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  const mine = () => tg.state.sent.slice(from).map((m) => m.text);
  const armed = (on) => app.until(`return (await window.ide.call('state')).sleep.armed === ${on} && !(await window.ide.call('state')).dispatcher.busy`, `sleep when done ${on ? 'on' : 'off'}`);
  tg.push(tg.user(42, '@fake sleep on'));
  await armed(true);
  await waitFor(() => mine().some((m) => m.startsWith('On.')), 'the answer on the phone');
  tg.push(tg.user(42, '@fake sleep off'));
  await armed(false);
  await waitFor(() => mine().some((m) => m.startsWith('Off:')), 'the answer to turning it off');
  assert.equal(await app.evaluate("return await window.ide.call('e2e:slept');"), 0);

  // On again: once its turn ends the countdown runs out, the phone is told, and only then the computer sleeps.
  tg.push(tg.user(42, '@fake sleep on'));
  await app.until("const s = await window.ide.call('state'); return !s.dispatcher.busy && s.sleep.until !== null;", 'the countdown after the turn');
  await app.evaluate("return await window.ide.call('e2e:sleepTick', 61000);");
  await app.until("return await window.ide.call('e2e:slept') === 1;", 'the computer put to sleep');
  assert.ok(mine().some((m) => /^🌙 .+ · All work finished: going to sleep\.$/.test(m)), 'the phone was told before the sleep');
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.kind === 'event' && c.text.endsWith('going to sleep.'));", 'the chat line');
});

flow('a question reaches the phone with buttons and a press answers it; one answered on the desktop loses its buttons there', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const asked = (from, n = 1) => tg.state.sent.slice(from).filter((m) => m.reply_markup).slice(n - 1)[0];
  const from = tg.state.sent.length;
  await app.say('@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.\n@fake task - Pick again\n@@fake ask Which way? | Up | Down\n@@fake result Went.');
  await waitFor(() => asked(from, 2), 'both questions on the phone with buttons');
  const [q1, q2] = [asked(from, 1), asked(from, 2)];
  const side = /Which side/.test(q1.text) ? q1 : q2;
  const way = side === q1 ? q2 : q1;
  assert.deepEqual(side.reply_markup.inline_keyboard[0].map((b) => b.text), ['Left', 'Right']);

  tg.push(tg.press(42, side.message_id, side.reply_markup.inline_keyboard[0][1].callback_data));
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.answer === 'Right')", 'the answer in the app');
  await waitFor(() => tg.state.acks.some((a) => a.text === 'Right'), 'the press acknowledged');
  await waitFor(() => tg.state.edits.some((e) => e.message_id === side.message_id && /→ Right$/.test(e.text ?? '')), 'its buttons off on the phone');

  await app.click('#chat-tray .dec [data-action="answer"][data-val="Up"]');
  await waitFor(() => tg.state.edits.some((e) => e.message_id === way.message_id && /→ Up$/.test(e.text ?? '')), 'the desktop answer on the phone');
  // Pressed again after it was answered: already handled.
  tg.push(tg.press(42, way.message_id, way.reply_markup.inline_keyboard[0][1].callback_data));
  await waitFor(() => tg.state.acks.some((a) => a.text === 'Already handled.'), 'already handled');
  assert.ok(!(await app.state()).decisions.some((d) => d.answer === 'Down'));
});

flow('a Dispatcher card reaches the phone with every option, the recommended one starred and its link; a press or a reply answers it as the inbox does', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const art = 'https://claude.ai/artifact/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b';
  const card = (from, re) => tg.state.sent.slice(from).find((m) => m.reply_markup && re.test(m.text ?? ''));
  let from = tg.state.sent.length;
  await app.say(`@fake ask Which layout? | Cards | *Table ## ${art} | List | Grid`);
  await waitFor(() => card(from, /Which layout/), 'the card on the phone');
  const layout = card(from, /Which layout/);
  const rows = layout.reply_markup.inline_keyboard;
  // Four options: one button each (more than the OS notification's three), the recommended one first and starred.
  assert.deepEqual(rows.slice(0, 4).map((r) => r.map((b) => b.text)), [['⭐ Table'], ['Cards'], ['List'], ['Grid']]);
  for (const b of rows.flat()) if (b.callback_data) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
  assert.ok(rows.flat().some((b) => b.url === art), 'the mock-up as a link button');

  // Someone else pressing Cards answers nothing; the owner's Table does.
  tg.push(tg.press(77, layout.message_id, rows[1][0].callback_data));
  tg.push(tg.press(42, layout.message_id, rows[0][0].callback_data));
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.title === 'Which layout?' && d.answer === 'Table')", 'answered in the app');
  await waitFor(() => tg.state.edits.some((e) => e.message_id === layout.message_id && /→ Table$/.test(e.text ?? '')), 'the answer on the phone, its buttons off');
  // The Dispatcher hears it as an answer from the inbox.
  await app.until("return (await window.ide.call('state')).chat.some((c) => /Which layout\\? → Table/.test(c.text))", 'the answer in the chat');

  // Words in reply to the card answer it too.
  from = tg.state.sent.length;
  await app.say('@fake ask Ship it today? | Yes | No');
  await waitFor(() => card(from, /Ship it today/), 'the second card');
  const ship = card(from, /Ship it today/);
  const words = tg.user(42, 'After the review');
  words.message.reply_to_message = { message_id: ship.message_id };
  tg.push(words);
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.title === 'Ship it today?' && d.answer === 'After the review')", 'the reply as its answer');
  await waitFor(() => tg.state.edits.some((e) => e.message_id === ship.message_id && /→ After the review$/.test(e.text ?? '')), 'the reply shown on the card');
  // A stale press on it is told so and answers nothing.
  const handled = tg.state.acks.filter((a) => a.text === 'Already handled.').length;
  tg.push(tg.press(42, ship.message_id, ship.reply_markup.inline_keyboard[0][0].callback_data));
  await waitFor(() => tg.state.acks.filter((a) => a.text === 'Already handled.').length > handled, 'already handled');
  assert.equal((await app.state()).decisions.find((d) => d.title === 'Ship it today?').answer, 'After the review');
});

flow('a photo from the phone is saved in the app folder and reaches the Dispatcher with its caption; a program is refused', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  const mine = () => tg.state.sent.slice(from).map((m) => m.text);
  tg.addFile('ph1', 'not really a jpeg', { path: 'photos/file_1.jpg' });
  tg.push(tg.file(42, 'photo', 'ph1', { caption: '@fake say Got the photo.' }));
  await app.until("return (await window.ide.call('state')).chat.some((m) => m.kind === 'user' && m.via === 'telegram')", 'the photo in the chat');
  await waitFor(() => mine().includes('Got the photo.'), 'the answer on the phone');
  // The message names the file, written under <home>/data/telegram in a folder of its own.
  const item = (await app.state()).chat.find((m) => m.kind === 'user' && m.via === 'telegram');
  const file = item.text.match(/\S*[\\/]data[\\/]telegram[\\/]\d{8}-[0-9a-f]{8}[\\/]photo-\d{8}-\d{6}\.jpg/)?.[0];
  assert.ok(file, 'the saved photo in the message');
  assert.equal(fs.readFileSync(file, 'utf8'), 'not really a jpeg');

  tg.addFile('ex1', 'MZ');
  tg.push(tg.file(42, 'document', 'ex1', { name: 'setup.exe' }));
  await waitFor(() => mine().includes('Programs and shortcuts are not received.'), 'the refusal');
  assert.deepEqual(tg.state.downloads, ['photos/file_1.jpg']);
});

flow('a plan reaches the phone with its text and Approve, and a press lets the Worker go on', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  await app.say('@fake task - Plan the change\n@@fake plan WHAT: rename the field\\nHOW: one commit\\nOUTPUT: a PR\\n\\n## Steps\\n### 1. Rename\\n- Files: a.ts\\n- Change: the field\n@@fake result Carried out the plan.');
  await waitFor(() => tg.state.sent.slice(from).some((m) => m.reply_markup), 'the plan with buttons');
  const plan = tg.state.sent.slice(from).find((m) => m.reply_markup);
  assert.match(plan.text, /rename the field/);
  const [approve, deny] = plan.reply_markup.inline_keyboard[0];
  assert.deepEqual([approve.text, deny.text], ['✅ Approve plan', '✖ Deny']);
  tg.push(tg.press(42, plan.message_id, approve.callback_data));
  await waitFor(() => tg.state.sent.slice(from).some((m) => /^✅ Plan the change\ndone · W-\d+/.test(m.text)), 'the result on the phone');
  // Not promised to come before the result: a press that lands while the plan's own send is still being answered
  // settles it only after that, behind the result the Worker had queued meanwhile (bridge.ts, `sending`).
  await waitFor(() => tg.state.edits.some((e) => e.message_id === plan.message_id && /→ Approve plan$/.test(e.text ?? '')), 'its buttons off');
});

flow('a message sent while the app was off waits, and Send passes it to the Dispatcher', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  tg.push(tg.user(42, '@fake say Picked up the old one.', { date: Math.floor(Date.now() / 1000) - 3600 }));
  await waitFor(() => tg.state.sent.slice(from).some((m) => m.reply_markup && /^📨 Sent while the app was off: 1\n/.test(m.text)), 'the question about it');
  assert.ok(!(await app.state()).chat.some((m) => m.kind === 'user' && m.via === 'telegram'), 'it waits');
  const ask = tg.state.sent.slice(from).find((m) => m.reply_markup && /^📨 Sent while the app was off: 1\n/.test(m.text));
  const send = ask.reply_markup.inline_keyboard.flat().find((b) => b.text === '▶ Send');
  assert.ok(send, 'a Send button');
  tg.push(tg.press(42, ask.message_id, send.callback_data));
  await waitFor(() => tg.state.sent.slice(from).some((m) => m.text === 'Picked up the old one.'), 'the answer on the phone');
});

flow('the second row: Retry runs a failed task again, Follow up\'s reply goes to its thread, and /status refreshes in place', { env: { OMA_TELEGRAM_API: tg.url } }, async (app) => {
  await pair(app);
  const from = tg.state.sent.length;
  const news = () => tg.state.sent.slice(from);
  const data = (m) => (m.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data).filter(Boolean);
  const acked = (text) => waitFor(() => tg.state.acks.some((a) => a.text === text), `the press acknowledged: ${text}`);

  await app.say('@fake task - Break it\n@@fake fail The build is broken');
  await waitFor(() => news().find((m) => /^❌ Break it\n/.test(m.text)), 'the failure on the phone');
  const failed = news().find((m) => /^❌ Break it\n/.test(m.text));
  const [retry, open] = data(failed);
  assert.match(retry, /^r:T-\d+$/);
  assert.equal(open, `o:${retry.slice(2)}`);
  tg.push(tg.press(42, failed.message_id, open));
  await acked('Opened on the computer.');
  tg.push(tg.press(42, failed.message_id, retry));
  await waitFor(() => tg.state.acks.some((a) => /^Queued again as T-\d+\.$/.test(a.text ?? '')), 'the retry acknowledged');
  await app.until("return (await window.ide.call('state')).tasks.filter((x) => x.title === 'Break it').length === 2", 'the task run again');

  await app.say('@fake task - Write a note\n@@fake result Wrote it.');
  await waitFor(() => news().find((m) => /^✅ Write a note\n/.test(m.text)), 'the result on the phone');
  const done = news().find((m) => /^✅ Write a note\n/.test(m.text));
  const follow = data(done).find((d) => d.startsWith('w:'));
  const task = follow.slice(2);
  tg.push(tg.press(42, done.message_id, follow));
  await waitFor(() => news().find((m) => m.reply_markup?.force_reply), 'the reply box opened');
  const prompt = news().find((m) => m.reply_markup?.force_reply);
  assert.equal(prompt.text, `💬 Follow up\n#${task.replace('-', '')}`);
  const words = tg.user(42, '@fake say Noted.');
  words.message.reply_to_message = { message_id: prompt.message_id };
  tg.push(words);
  await app.until(`return (await window.ide.call('state')).chat.some((m) => m.kind === 'user' && m.via === 'telegram' && m.replyTo === ${JSON.stringify(task)})`, 'the words in the task thread');

  tg.push(tg.user(42, '/status'));
  await waitFor(() => news().find((m) => /^📊 Status\n/.test(m.text)), 'the status card');
  const status = news().find((m) => /^📊 Status\n/.test(m.text));
  assert.equal(data(status)[0], 'c:refresh');
  tg.push(tg.press(42, status.message_id, 'c:refresh'));
  await waitFor(() => tg.state.edits.some((e) => e.message_id === status.message_id && /^📊 Status\n/.test(e.text ?? '') && e.reply_markup?.inline_keyboard?.length), 'the status card drawn again with its buttons');
});

{
  const at = (mins) => new Date(Date.now() + mins * 60_000).toISOString();
  const account = { id: 'a', label: 'Team A', kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe',
    limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: at(-2),
    fiveHour: { utilization: 50, resetsAt: at(70) }, sevenDay: { utilization: 10, resetsAt: at(4500) } };

  flow('an automation\'s result comes to the phone silent and Turn off switches it off; usage past the threshold and at the limit ring', { env: { OMA_TELEGRAM_API: tg.url }, settings: { accounts: [account] } }, async (app) => {
    await pair(app);
    const from = tg.state.sent.length;
    const news = () => tg.state.sent.slice(from);
    const find = (re) => news().find((m) => re.test(m.text));

    await app.evaluate("await window.ide.call('auto:add', 'Morning PRs\\n@fake say Merged two PRs.', { kind: 'merged' }); return 1;");
    const id = await app.evaluate("return (await window.ide.call('state')).automations[0].id;");
    await app.evaluate(`await window.ide.call('auto:run', ${JSON.stringify(id)}); return 1;`);
    await waitFor(() => find(/^🤖 /), "the automation's result on the phone");
    const card = find(/^🤖 /);
    assert.match(card.text, /^🤖 Morning PRs\nautomation · .+ · done\nMerged two PRs\.$/);
    assert.equal(card.disable_notification, true);
    // The answer goes as the result card, not as a Dispatcher answer of its own.
    assert.equal(news().filter((m) => m.text.includes('Merged two PRs.')).length, 1);
    assert.deepEqual(card.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), ['o:-', `a:${id}`]);
    tg.push(tg.press(42, card.message_id, `a:${id}`));
    await waitFor(() => tg.state.acks.some((a) => a.text === 'Turned off "Morning PRs".'), 'Turn off acknowledged');
    await app.until("return (await window.ide.call('state')).automations[0].enabled === false", 'the automation off');

    const reset = JSON.stringify(account.fiveHour.resetsAt);
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 91, ${reset}); return 1;`);
    await waitFor(() => find(/^⏳ /), 'the usage warning on the phone');
    assert.match(find(/^⏳ /).text, /^⏳ Usage 91%\n5h limit · resets .+ · Team A$/);
    assert.notEqual(find(/^⏳ /).disable_notification, true);
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 100, ${reset}); return 1;`);
    await waitFor(() => find(/^🛑 /), 'the limit on the phone');
    assert.match(find(/^🛑 /).text, /^🛑 Usage limit\nuntil .+$/);
    assert.notEqual(find(/^🛑 /).disable_notification, true);
    // A later reading in the same window tells nothing again.
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 100, ${reset}); return 1;`);
    await app.evaluate("await window.ide.call('state'); return 1;");
    assert.equal(news().filter((m) => /^(⏳|🛑) /.test(m.text)).length, 2);
  });
}

flow('a token being typed stays in its field when the group is drawn again', { env: { OMA_TELEGRAM_API: tg2.url } }, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="integrations"]');
  await app.click('#tg-on');
  await app.click('[data-action="tg-warn-yes"]');
  await app.until("return !!document.getElementById('tg-tok')", 'the token field');
  await app.evaluate("const e = document.getElementById('tg-tok'); e.was = true; e.focus(); return 1;");
  await app.cdp('Input.insertText', { text: '987:half-a-tok' });
  // A key the user pressed, then something else in the app: every part of the window is drawn.
  await app.key('ShiftLeft', 'Shift', 16);
  await app.evaluate("await window.ide.call('memo:add', 'Call the bank'); return 1;");
  // The group itself changes: a token set elsewhere brings the code.
  await app.evaluate(`await window.ide.call('telegram:token', ${JSON.stringify(tg2.token)}); return 1;`);
  await app.until("return !!document.querySelector('code#tg-code')", 'the group drawn with the code');
  assert.deepEqual(await app.evaluate("const e = document.getElementById('tg-tok'); return { typed: e.value, same: !!e.was, focus: document.activeElement === e, at: e.selectionStart };"), { typed: '987:half-a-tok', same: true, focus: true, at: 14 });
});
