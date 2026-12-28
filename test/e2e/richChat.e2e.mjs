// End-to-end flows: the scope of a task in its hand-out row, Workers named in answers, and lists with titles (T-0688).
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';
import { richState } from './richChatState.mjs';

const seeded = (filler = 0, quoted = null) => ({ files: { get 'data/state.json'() { return JSON.stringify(richState(filler, quoted)); } } });
const T = '#chat-thread';
const texts = (sel) => `[...document.querySelectorAll('${sel}')].map((x) => x.textContent)`;
/** The buttons of the answer that starts with `text`: Worker, state, note and task. */
const refs = (text) => `[...[...document.querySelectorAll('${T} .bub.ai')].find((b) => b.textContent.startsWith(${JSON.stringify(text)})).querySelectorAll('.wref')].map((x) => [x.textContent, x.dataset.st, x.dataset.note ?? '', x.dataset.for ?? ''].join(' '))`;

flow('a task\'s scope is folded in its hand-out row, not a bubble, and a decision answer takes its request\'s card down to it (T-0688, T-0695)', seeded(), async (app) => {
  await app.until(`document.querySelectorAll('${T} .hand').length === 1`, 'a card for the request');
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${T} .hand')].map((h) => h.querySelector('.hand-h b').textContent + ': ' + [...h.querySelectorAll('.hrow .t > b')].map((b) => b.textContent).join(', '));`),
    ['Do both, please: the top bar, the Settings screen, the resource chip, Write the notes'], 'each task named by the target of its scope, else its title (T-0694)');
  // The card stands where the answer was given, with a mark where its first tasks were handed out; no scope is a message.
  assert.deepEqual(await app.evaluate(`return [...document.querySelector('${T}').children].flatMap((x) => x.classList.contains('hand') ? ['card'] : x.classList.contains('rq-mark') ? ['mark'] : ['Do both, please', 'W-01 takes the chip', 'Fix the spacing too', 'W-01 goes on'].filter((s) => x.textContent.includes(s)));`),
    ['Do both, please', 'mark', 'W-01 takes the chip', 'Fix the spacing too', 'card', 'W-01 goes on']);
  assert.deepEqual(await app.evaluate(`return ${texts(`${T} .bub.ai`)}.filter((x) => x.startsWith('Target '));`), []);
  // Only a task with a scope has the button, named by its label; it opens and folds that task's scope alone.
  const btn = `${T} [data-action="scope-fold"]`;
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${btn}')].map((b) => [b.getAttribute('aria-label'), b.dataset.tip, b.getAttribute('aria-expanded')].join());`), ['Scope,Scope,false', 'Scope,Scope,false', 'Scope,Scope,false']);
  await app.click(btn);
  await app.until(`document.querySelectorAll('${T} .scope').length === 1`, 'the first scope');
  assert.deepEqual(await app.evaluate(`return ${texts(`${T} .scope > *`)};`), ['Target', 'the top bar', 'Change', 'a memory figure in the resource chip', 'Keep', 'the other chips']);
  assert.equal(await app.evaluate(`return document.querySelector('${btn}').getAttribute('aria-expanded');`), 'true');
  await app.click(btn);
  await app.until(`!document.querySelector('${T} .scope')`, 'the scope folded');
  // A search hit on a scope goes to its card and opens its row.
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.key('KeyF', 'f', 70, 2);
  await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'margin padding'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("const el = [...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('margin and padding')); el?.click(); return !!el;", 'the scope among the results');
  await app.until(`${texts(`${T} .scope dd`)}.join() === 'the resource chip,its margin and padding,other screens'`, 'the scope of the task found');
});

// The request's lines in the page shown; its first hand-out above that page, its card in it; all of it above.
for (const [where, quoted] of [['in sight', 0], ['cut by the page', 87], ['above the page', 160]]) {
  flow(`the quote of a scope goes to its hand-out card, ${where} (T-0688)`, seeded(0, quoted), async (app) => {
    const quote = `${T} [data-action="goto-quote"]`;
    await app.until(`document.querySelector('${quote}')`, 'the reply with the quote');
    await app.click(quote);
    await app.until(`${texts(`${T} .scope dd`)}.join() === 'the Settings screen,the order of its sections'`, 'the quoted scope, open');
    assert.equal(await app.evaluate(`return document.querySelector('${T} .scope').closest('.hand').querySelectorAll('.hrow').length;`), 4);
  });
}

flow('a scope said for a new task shows only in its row, while and after its Worker is made (T-0688)', { repos: ['demo'] }, async (app) => {
  await app.evaluate(`window.__said = []; new MutationObserver(() => { for (const b of document.querySelectorAll('${T} .bub.ai')) if (b.textContent.startsWith('Target ')) window.__said.push(b.textContent); }).observe(document.querySelector('${T}'), { childList: true, subtree: true }); return 1;`);
  await app.say('@fake task demo scope=the_top_bar|its_colour First\n@@fake wait 300\n@@fake result Done.\n@fake task demo scope=the_side_bar|its_width|the_top_bar Second\n@@fake result Done.');
  await app.until(`return document.querySelectorAll('${T} .hand').length === 1 && (await window.ide.call('state')).tasks.filter((x) => x.status === 'done').length === 2;`, 'both tasks done in one card');
  assert.deepEqual(await app.evaluate('return window.__said;'), []);
  if (await app.evaluate(`return document.querySelector('${T} .hand-h').getAttribute('aria-expanded') === 'false';`)) await app.click(`${T} .hand-h`);
  await app.until(`document.querySelectorAll('${T} [data-action="scope-fold"]').length === 2`, 'a button on each row');
});

flow('a Worker named in an answer shows the state of the task that answer was about (T-0688)', seeded(), async (app) => {
  await app.until(`document.querySelectorAll('${T} .wref').length === 5`, 'the Worker buttons');
  // W-01 has a later task: the first answer keeps the one it was about. An archived Worker is a button, an unknown one text.
  assert.deepEqual(await app.evaluate(`return ${refs('W-01 takes the chip')};`), ['W-01 done  T-0001', 'W-02 err  T-0002', 'W-03 done  T-0004']);
  assert.deepEqual(await app.evaluate(`return ${refs('W-01 goes on')};`), ['W-01 pause 1/3 T-0003', 'W-04 pause 2/4 T-0005']);
  // Text in code, quotes and links stays text.
  assert.equal(await app.evaluate(`return document.querySelectorAll('${T} :is(code, blockquote, a) .wref').length;`), 0);
  assert.equal(await app.evaluate(`return document.querySelector('${T} .wref[data-for="T-0003"]').getAttribute('aria-label');`), 'W-01 · Paused · 1/3 · Fix the chip spacing');
  // A copy has the id alone.
  const copied = await app.evaluate(`const b = [...document.querySelectorAll('${T} .bub.ai')].find((x) => x.textContent.startsWith('W-01 goes on')); const p = document.createRange(); p.selectNodeContents(b.querySelector('p') ?? b); const s = getSelection(); s.removeAllRanges(); s.addRange(p); const t = s.toString(); s.removeAllRanges(); return t;`);
  assert.match(copied, /^W-01 goes on with the spacing and W-04 writes it up\./);
  // The button opens the Worker, an archived one too.
  await app.click(`${T} .wref[data-id="W-03"]`);
  await app.until("document.querySelector('#views [data-v=\"worker\"]').getAttribute('aria-selected') === 'true' && document.querySelector('#ws-thread, #main')", 'the Worker');
});

flow('a step changes only its Worker button and hand-out row, and the scroll position stays (T-0688)', seeded(120), async (app) => {
  await app.say('@fake task - Live\n@@fake steps One | Two | Three\n@@fake ask Go? | *Yes | No\n@@fake step 1\n@@fake wait 400\n@@fake step 2\n@@fake wait 400\n@@fake step 3\n@@fake result Done.\n@fake say W-05 is on it.');
  const live = `${T} .wref[data-id="W-05"]`;
  await app.until(`document.querySelector('${live}')?.dataset.st === 'ask'`, 'the button asking');
  // The reader goes up to old messages; what changes from here on is noted, element by element.
  await app.evaluate(`const t = document.querySelector('${T}'); t.scrollTop = Math.round(t.scrollHeight / 3); return 1;`);
  const seen = `(() => { const t = document.querySelector('${T}'); const top = t.getBoundingClientRect().top; const el = [...t.children].find((x) => x.getBoundingClientRect().bottom > top + 40 && x.querySelector('.bub')); return [el.textContent.slice(0, 40), Math.round(el.getBoundingClientRect().top)].join(); })()`;
  await app.until(`return ${seen}.startsWith('Answer') || ${seen}.startsWith('Question') || ${seen}.startsWith('Moves');`, 'old messages in sight');
  const before = await app.evaluate(`return ${seen};`);
  await app.evaluate(`window.__hit = []; window.__notes = []; new MutationObserver((l) => { for (const m of l) { const el = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (el && !el.closest('.tref, .hand, .jump')) window.__hit.push(el.className + ' ' + (m.attributeName ?? m.type)); } window.__notes.push(document.querySelector('${live}').dataset.note ?? ''); }).observe(document.querySelector('${T}'), { childList: true, subtree: true, attributes: true, characterData: true }); return 1;`);
  await app.evaluate("await window.ide.call('decision:answer', (await window.ide.call('state')).decisions.find((d) => d.status === 'pending').id, 'Yes'); return 1;");
  await app.until(`window.__notes.includes('2/3')`, 'the steps on the button');
  await app.until(`document.querySelector('${live}').dataset.st === 'done' && !document.querySelector('${live}').dataset.note`, 'how the task ended');
  assert.equal(await app.evaluate(`return ${seen};`), before);
  assert.deepEqual(await app.evaluate("return window.__hit.filter((x) => !/^thread/.test(x));"), []);
});

flow('a list with bold titles has two columns, and is the plain list where the window is narrow (T-0688)', seeded(), async (app) => {
  await app.size(1320, 900);
  await app.until(`document.querySelectorAll('${T} .tl').length === 2`, 'the two lists with titles');
  const beside = `[...document.querySelectorAll('${T} .tl > li')].map((li) => { const b = li.querySelector('.tl-t').getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(li); r.setStartAfter(li.querySelector(':scope > .tl-c') ?? li.querySelector('.tl-t')); const x = r.getClientRects()[0]; return x.left >= b.right && Math.abs(x.top - b.top) < 6; })`;
  assert.deepEqual(await app.evaluate(`return ${beside};`), [true, true, true, true, true]);
  assert.deepEqual(await app.evaluate(`const o = document.querySelector('${T} ol.tl'); return [o.start, getComputedStyle(o).listStyleType];`), [3, 'decimal']);
  const copy = `(() => { const s = getSelection(); s.selectAllChildren(document.querySelector('${T} ul.tl')); const t = s.toString(); s.removeAllRanges(); return t.trim(); })()`;
  const wide = await app.evaluate(`return ${copy};`);
  assert.match(wide, /^Chip: the figure shows/);
  assert.match(wide, /\nReport: done$/);
  // No bubble runs out of its thread or past 720px, wide or narrow.
  const fits = `(() => { const t = document.querySelector('${T}'); return t.scrollWidth <= t.clientWidth && [...t.querySelectorAll('.bub')].every((b) => b.getBoundingClientRect().width <= 720 && [...b.querySelectorAll('li, .wref')].every((x) => x.getBoundingClientRect().right <= b.getBoundingClientRect().right)); })()`;
  assert.equal(await app.evaluate(`return ${fits};`), true);
  await app.size(2200, 1000);
  assert.equal(await app.evaluate(`return ${fits};`), true);
  await app.size(900, 800);
  assert.equal(await app.evaluate(`return ${fits};`), true);
  await app.evaluate(`document.querySelector('${T}').style.maxWidth = '420px'; return 1;`);
  await app.until(`[...document.querySelectorAll('${T} .tl-t')].every((x) => getComputedStyle(x).float === 'none')`, 'the plain list');
  assert.equal(await app.evaluate(`return getComputedStyle(document.querySelector('${T} ul.tl')).listStyleType;`), 'disc');
  assert.equal(await app.evaluate(`return ${copy};`), wide);
  assert.equal(await app.evaluate(`return ${fits};`), true);
});
