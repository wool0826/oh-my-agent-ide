// End-to-end flows: what lies over the window (T-0636). One registry says what Escape, Ctrl/Cmd+W, Back and Forward
// close, and one dialog is open at a time. Each flow starts the built app on its own empty profile with fake agents.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const MAC = process.platform === 'darwin';
const MOD = MAC ? 4 : 2;
const closeKey = (app) => app.key('KeyW', 'w', 87, MOD);
const DLG = (sel) => `!document.getElementById('dlg').hidden && !!document.querySelector('#dlg ${sel}')`;
const NO_DLG = "document.getElementById('dlg').hidden && document.getElementById('dlg').innerHTML === ''";
const VIEW = (v) => `document.querySelector('main.view:not([hidden])').dataset.view === '${v}'`;
const RES = "document.getElementById('res-pop').classList.contains('on')";

/** The mouse's side button, over the middle of the window. */
const mouse = async (app, button) => {
  const at = await app.evaluate('return { x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 2) };');
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button, buttons: button === 'back' ? 8 : 16, clickCount: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button, buttons: 0, clickCount: 1 });
};
/** The Back or Forward key, sent from the page's body (a field keeps Alt+arrow for itself). */
const navKey = (app, dir) => app.evaluate(`const [code, key] = ${JSON.stringify(MAC ? { back: ['BracketLeft', '['], forward: ['BracketRight', ']'] } : { back: ['ArrowLeft', 'ArrowLeft'], forward: ['ArrowRight', 'ArrowRight'] })}.${dir};
  document.body.dispatchEvent(new KeyboardEvent('keydown', { code, key, ${MAC ? 'metaKey' : 'altKey'}: true, bubbles: true, cancelable: true })); return 1;`);

flow('Ctrl/Cmd+W with the resource popover open closes it, not the panel behind it (T-0636)', {}, async (app) => {
  // Wide enough for the chip: one the strip has no room for closes its popover at its next reading.
  await app.size(1500, 900);
  await app.until("document.getElementById('res-btn').checkVisibility()", 'the resource chip');
  await app.key('KeyJ', 'j', 74, MOD);
  await app.until("!document.querySelector('#sq').hidden && document.activeElement?.id === 'sq-input'", 'the side question, focused');
  // Opened with the focus left in the panel: the key used to go to the panel.
  await app.evaluate("document.getElementById('res-btn').click(); document.getElementById('sq-input').focus(); return 1;");
  await app.until(RES, 'the resource popover');
  await closeKey(app);
  await app.until(`!${RES}`, 'the popover closed');
  assert.equal(await app.evaluate("return !document.querySelector('#sq').hidden && document.activeElement?.id === 'sq-input';"), true, 'the side question stays open');
  await closeKey(app);
  await app.until("document.querySelector('#dock').hidden", 'the side question put away by the next press');
});

flow('a dialog does not open over another, so what was typed stays (T-0636)', { repos: ['web-app'] }, async (app) => {
  await app.key('Digit4', '4', 52, MOD);
  await app.click('[data-action="repo-select"][data-id="web-app"]');
  await app.until("!!document.querySelector('[data-action=\"repo-remove\"]')", "the repository's Remove button");
  // Pressed from the page, as the dialog covers it for the mouse.
  const remove = "document.querySelector('[data-action=\"repo-remove\"]').click(); return 1;";
  await app.key('Digit3', '3', 51, MOD);
  await app.until("!!document.querySelector('#bots-main .empty-view [data-action=\"bot-new\"]')", 'the Bots view');
  await app.click('#bots-main [data-action="bot-new"]');
  await app.click('.menu.pop .menu-item[data-v="template"]');
  await app.until(DLG('#bd-name'), 'the new-bot dialog');
  await app.evaluate("const i = document.getElementById('bd-name'); i.value = 'typed-name'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.evaluate(remove);
  assert.deepEqual(await app.evaluate("return [document.getElementById('bd-name')?.value, document.querySelectorAll('#dlg .dlg').length, document.getElementById('dlg').dataset.key];"), ['typed-name', 1, 'bot']);
  await app.key('Escape', 'Escape', 27);
  await app.until(NO_DLG, 'the new-bot dialog closed');
  // Nothing was kept waiting behind it; asked again, the question opens, its safe button focused.
  await app.evaluate(remove);
  await app.until(`${DLG('[data-action="confirm-ok"]')} && document.activeElement?.dataset.action === 'confirm-dismiss'`, 'the question, Cancel focused');
  await app.key('Escape', 'Escape', 27);
  await app.until(NO_DLG, 'the question closed');
  assert.equal((await app.state()).repos.length, 1, 'the repository is still there');
});

flow('Back closes a dialog or the palette before it moves the screen, and Forward waits (T-0636)', {}, async (app) => {
  await app.key('Digit2', '2', 50, MOD);
  await app.until(VIEW('worker'), 'the Workers view');
  const stays = async (what) => assert.equal(await app.evaluate(`return ${VIEW('worker')};`), true, what);

  await app.key('Slash', '/', 191, MOD);
  await app.until("document.activeElement?.dataset.action === 'keys-close'", 'the list of keys');
  await navKey(app, 'forward');
  assert.equal(await app.evaluate(`return ${DLG('.keys')};`), true, 'Forward leaves the dialog open');
  await mouse(app, 'back');
  await app.until(NO_DLG, 'Back closed the list of keys');
  await stays('the screen stays behind the dialog');

  await app.key('KeyK', 'k', 75, MOD);
  await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette');
  await mouse(app, 'back');
  await app.until("document.getElementById('cmdk').hidden", 'Back closed the palette');
  await stays('the screen stays behind the palette');
});

flow('Back closes a popover and moves the screen in one step (T-0636)', {}, async (app) => {
  await app.key('Digit2', '2', 50, MOD);
  await app.until(VIEW('worker'), 'the Workers view');

  await app.click('#away-btn');
  await app.until("!document.getElementById('away-pop').hidden", "Away's popover");
  await navKey(app, 'back');
  await app.until(`document.getElementById('away-pop').hidden && ${VIEW('chat')}`, 'the popover closed and the screen before it');
});
