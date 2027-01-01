// End-to-end flows: the resource monitor (T-0390), the top bar's chip, its popover and the Monitor view, the seventh
// view. Fake agents read fixed values (shared/resources.ts fakeSample); `e2e:resNext` takes the next one. One flow reads
// this computer for real. Each flow starts the built app on its own empty profile. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';

const MOD = process.platform === 'darwin' ? 4 : 2;
const TWO = [
  'Two tasks.',
  '@fake say Started.',
  '@fake task web-app Fix the settings search', '@@fake steps Find | Fix', '@@fake step 1', '@@fake silent',
  '@fake task web-app Bump the date library', '@@fake steps Update | Test', '@@fake step 1', '@@fake silent',
].join('\n');
const acct = (id, label) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: null, fiveHour: null, sevenDay: null });

// With an account, as in use: the 'Add an account' link is wider than one account's rings, and the chip gives way to it.
flow('the chip and its popover show the readings and take new ones in place', { repos: ['web-app'], settings: { maxWorkers: 2, accounts: [acct('a', 'Team A')] } }, async (app) => {
  await app.say(TWO);
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((x) => x.status === 'running').length === 2)", 'two tasks running');
  await app.until("!document.getElementById('res-btn').hidden && /^\\d+%$/.test(document.querySelector('#res-btn b').textContent)", 'the chip with its CPU figure');
  assert.match(await app.evaluate("return document.getElementById('res-btn').getAttribute('aria-label');"), /^Resources: CPU \d+%, memory \d+(\.\d)? [MG]B \/ 32\.0 GB \(\d+%\)$/);
  // CPU and memory side by side (T-0407): a short label and a value each.
  assert.match(await app.evaluate("return [...document.querySelectorAll('#res-btn .rin > *')].map((e) => e.className + ':' + e.textContent).join(' ');"), /^rk:CPU :\d+% rk:MEM :\d+(\.\d)?[MG]$/);

  await app.click('#res-btn');
  await app.until("document.getElementById('res-pop').classList.contains('on') && document.querySelectorAll('#res-pop .rr').length === 4", 'the popover with a row a group');
  assert.equal(await app.evaluate("return document.getElementById('res-btn').getAttribute('aria-expanded');"), 'true');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#res-pop .rr .rn b')].map((b) => b.textContent);"), ['IDE', 'Dispatcher', 'W-01', 'W-02']);
  // A Worker's row opens it; the others are not buttons.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#res-pop .rr')].map((r) => r.tagName + ':' + (r.dataset.action ?? ''));"), ['DIV:', 'DIV:', 'BUTTON:open-worker', 'BUTTON:open-worker']);
  assert.match(await app.evaluate("return document.querySelector('#res-pop .ufoot .uft').textContent;"), /^Disk C: · 182 GB free$/);

  // The next reading writes its values into the same elements: nothing is drawn again.
  await app.evaluate("window.__row = document.querySelector('#res-pop .rr[data-id=\"W-01\"]'); window.__chip = document.querySelector('#res-btn b'); window.__d = document.querySelector('#res-pop [data-r=\"pc-cpu-s\"] .l').getAttribute('d'); return 1;");
  await app.evaluate("await window.ide.call('e2e:resNext'); return 1;");
  await app.until("document.querySelector('#res-pop [data-r=\"pc-cpu-s\"] .l').getAttribute('d') !== window.__d", 'the next reading drawn');
  assert.equal(await app.evaluate("return window.__row === document.querySelector('#res-pop .rr[data-id=\"W-01\"]') && window.__row.isConnected && window.__chip === document.querySelector('#res-btn b');"), true);

  // Escape closes it; the chip opens it again, and its button leads to the Monitor view.
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.getElementById('res-pop').classList.contains('on')", 'the popover closed on Escape');
  await app.click('#res-btn');
  await app.until("document.getElementById('res-pop').classList.contains('on')", 'the popover again');
  assert.equal(await app.evaluate("const b = document.querySelector('#res-pop [data-action=\"res-monitor\"]'); return b.getAttribute('aria-label') + '|' + b.dataset.tip;"), 'Monitor|Monitor');
  await app.click('#res-pop [data-action="res-monitor"]');
  await app.until("!document.getElementById('mon-main').hidden", 'the Monitor view');
  // It has no tab: the first tab keeps the views' Tab stop.
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#views [role=\"tab\"]')].map((b) => b.tabIndex + (b.getAttribute('aria-selected') === 'true' ? '*' : '')).join();"), '0,-1,-1,-1,-1,-1');
  await app.until("document.getElementById('res-pop').hidden", 'the popover gone');
  assert.equal(await app.evaluate("return document.getElementById('win').classList.contains('mon-on') && document.getElementById('ins-toggle').disabled;"), true, 'no right sidebar on the Monitor');

  // A narrow strip: every tab stays in sight (the chip gives way first).
  await app.click('#views [data-v="chat"]');
  await app.size(960, 800);
  await app.until("return (() => { const v = document.querySelector('#views'); const bs = v.querySelectorAll(':scope > button'); return v.classList.contains('icons') && bs[bs.length - 1].getBoundingClientRect().right <= v.getBoundingClientRect().right + 0.5; })()", 'every tab in sight at 960px');
  // With room again (wide, the left sidebar folded) it shows whole; the tabs' names come before it (T-0396).
  await app.size(1440, 800);
  await app.click('#side-toggle');
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the left sidebar folded');
  const WHOLE = "(() => { const b = document.getElementById('res-btn'); return !b.classList.contains('cut') && b.clientWidth + 0.5 >= b.querySelector('.rin').scrollWidth; })()";
  await app.until(`return ${WHOLE}`, 'the whole chip at 1440px');
  // Its width is measured from its widest values in the font in use, not guessed (T-0407).
  assert.match(await app.evaluate("return document.getElementById('res-btn').style.flexBasis;"), /^\d+px$/);
  // At 1280 too, with the tabs' names in sight.
  await app.size(1280, 800);
  await app.until(`return !document.querySelector('#views').classList.contains('icons') && ${WHOLE}`, 'the tab names and the whole chip at 1280px');
});

// A Mac's reading (T-0412): vm_stat's counts for a 16 GB Mac (test/fixtures/mem, the unit test's too) go through main's
// memory rules into the fake reading. Activity Monitor for them: Memory Used 10.5 GB, Cached Files 5.0 GB.
const VM_STAT = fs.readFileSync(path.join('test', 'fixtures', 'mem', 'vm_stat-mac16.txt'), 'utf8');
const KB_GB = 1024 ** 2;
const macMem = (extra = {}) => `return window.ide.call('e2e:resMem', ${JSON.stringify({ platform: 'darwin', totalKb: 16 * KB_GB, freeKb: 0.5 * KB_GB, vmStat: VM_STAT, pressure: '1', ...extra })}).then((p) => !!p);`;
const CHIP = "[...document.querySelectorAll('#res-btn .rin > *')].map((e) => e.className + ':' + e.textContent).join(' ')";

flow('on a Mac the chip shows CPU and Memory Used, and the Monitor the cache and the pressure', {}, async (app) => {
  await app.size(1440, 900);
  await app.until("!document.getElementById('res-btn').hidden && /^\\d+%$/.test(document.querySelector('#res-btn b').textContent)", 'the chip with its CPU figure');
  assert.equal(await app.evaluate(macMem()), true);
  await app.until(`/^rk:CPU :\\d+% rk:MEM :10\\.5G$/.test(${CHIP})`, "the chip's CPU and the Mac's Memory Used (10.5 GB), not with its cache (15.5 GB)");
  assert.equal(await app.evaluate("const c = document.getElementById('res-btn'); return [c.classList.contains('cut'), getComputedStyle(c).visibility, c.clientWidth + 0.5 >= c.querySelector('.rin').scrollWidth].join();"), 'false,visible,true', 'the whole chip in sight');
  assert.match(await app.evaluate("return document.getElementById('res-btn').getAttribute('aria-label');"), /^Resources: CPU \d+%, memory 10\.5 GB \/ 16\.0 GB \(66%\)$/);
  assert.equal(await app.evaluate("return document.getElementById('res-btn').dataset.tone ?? '';"), '');

  // The popover: the memory in use and the total; the cache is not there.
  await app.click('#res-btn');
  await app.until("document.getElementById('res-pop').classList.contains('on')", 'the popover');
  assert.deepEqual(await app.evaluate("return ['pc-mem', 'pc-mem-sub', 'pc-sub'].map((k) => document.querySelector(`#res-pop [data-r=\"${k}\"]`).textContent);"), ['66%', '10.5 GB / 16.0 GB', '16 cores · 16.0 GB']);
  assert.equal(await app.evaluate("return document.querySelector('#res-pop .mkv');"), null);

  // The Monitor's memory card: the same figures, then Cached files and the pressure.
  await app.click('#res-pop [data-action="res-monitor"]');
  await app.until("!document.getElementById('mon-main').hidden && !!document.querySelector('#mon-main .mpr')", 'the Monitor view with the pressure');
  assert.deepEqual(await app.evaluate("return ['pc-mem', 'pc-mem-sub', 'mem-cache', 'mem-pr'].map((k) => document.querySelector(`#mon-main [data-r=\"${k}\"]`).textContent);"), ['66%', '10.5 GB / 16.0 GB', '5.0 GB', 'Normal']);

  // Critical pressure: the chip takes the warning tone at 66% in use, and keeps both figures.
  assert.equal(await app.evaluate(macMem({ pressure: '4' })), true);
  await app.until("document.getElementById('res-btn').dataset.tone === 'warning'", 'the warning tone on critical pressure');
  assert.match(await app.evaluate(`return ${CHIP};`), /^rk:CPU :\d+% rk:MEM :10\.5G$/);
  assert.match(await app.evaluate("return document.getElementById('res-btn').dataset.tip;"), /^Resources: CPU \d+%, memory 10\.5 GB \/ 16\.0 GB \(66%\)$/);
  assert.deepEqual(await app.evaluate("const p = document.querySelector('#mon-main .mpr'); return [p.textContent, p.dataset.level];"), ['Critical', 'critical']);

  // No vm_stat (it failed): Electron's total − free, so the chip still has its memory figure; the cache line goes.
  assert.equal(await app.evaluate(macMem({ vmStat: null, pressure: null })), true);
  await app.until(`/^rk:CPU :\\d+% rk:MEM :15\\.5G$/.test(${CHIP})`, "the chip's memory figure without vm_stat");
  await app.until("!document.querySelector('#mon-main .mkv')", 'no cache or pressure line without them');
});

// The strip on a Mac (strip.e2e.mjs: the traffic lights' box at the start, 12 at the end), on any system.
const MAC_STRIP = "document.body.classList.remove('platform-win32', 'platform-linux', 'fullscreen'); document.body.classList.add('platform-darwin'); document.body.style.setProperty('--win-box-x', '102px'); document.body.style.setProperty('--win-box-h', '56px'); return 1;";
const WHOLE_CHIP = "(() => { const b = document.getElementById('res-btn'); return !b.hidden && !b.classList.contains('cut') && getComputedStyle(b).visibility === 'visible' && b.clientWidth + 0.5 >= b.querySelector('.rin').scrollWidth; })()";
const OUT = "(() => { const b = document.getElementById('res-btn'); return !b.getClientRects().length; })()";
// The room between the search button and the chip's next neighbour beyond one gap: 0 when they sit together.
const BLANK = "(() => { const g = parseFloat(getComputedStyle(document.querySelector('.toolbar')).columnGap); return document.getElementById('usage').getBoundingClientRect().left - document.getElementById('cmdk-btn').getBoundingClientRect().right - g; })()";
const OUT_NO_BLANK = `return ${OUT} && Math.abs(${BLANK}) < 0.5`;

flow('on a Mac\'s strip the chip shows whole, leaves a short strip with no blank where it was, and follows the text size (T-0446)', {}, async (app) => {
  await app.size(1440, 900);
  await app.until("!document.getElementById('res-btn').hidden && /^\\d+%$/.test(document.querySelector('#res-btn b').textContent)", 'the chip with its CPU figure');
  await app.evaluate(MAC_STRIP);
  assert.equal(await app.evaluate(macMem()), true);
  await app.until(`return /^rk:CPU :\\d+% rk:MEM :10\\.5G$/.test(${CHIP}) && ${WHOLE_CHIP}`, "the whole chip with the Mac's figures");

  // No reading: no room taken (shown only from the first reading on).
  await app.evaluate("document.getElementById('res-btn').hidden = true; return 1;");
  await app.until(OUT_NO_BLANK, 'no chip and no blank without a reading');
  await app.evaluate("document.getElementById('res-btn').hidden = false; return 1;");
  await app.until(`return ${WHOLE_CHIP}`, 'the whole chip again');

  // 30px short of the chip's room: out of the strip, and its neighbours close up (it was hidden in place, a blank).
  const free = await app.evaluate("const g = parseFloat(getComputedStyle(document.querySelector('.toolbar')).columnGap); return document.getElementById('cmdk-btn').getBoundingClientRect().left - document.getElementById('views').getBoundingClientRect().right - g;");
  await app.size(Math.floor(1440 - free - 30), 900);
  await app.until(`${OUT_NO_BLANK} && document.getElementById('res-btn').classList.contains('cut')`, `the chip out of a strip 30px short at ${Math.floor(1440 - free - 30)}px, with no blank`);
  assert.equal(await app.evaluate("return document.getElementById('views').classList.contains('icons');"), false, 'the tabs keep their names');
  // The left sidebar folded with no transition (reduced motion): the tabs move left, and the chip is back whole in a
  // few frames, not at the next reading.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.click('#side-toggle');
  await app.until("document.getElementById('win').classList.contains('side-min')", 'the left sidebar folded');
  assert.equal(await app.evaluate(`for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); return ${WHOLE_CHIP};`), true, 'the whole chip within 3 frames of the fold');
  await app.click('#side-toggle');
  await app.until(`${OUT_NO_BLANK} && !document.getElementById('win').classList.contains('side-min')`, 'the chip out again with the left sidebar open');
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Room again: whole.
  await app.size(1440, 900);
  await app.until(`return ${WHOLE_CHIP}`, 'the whole chip with room again');

  // A larger text size after the chip was measured: measured again, so it stays whole (its first width cut it for good).
  // First the text size alone, with no reading or state behind it; then through the setting.
  const basis = "return document.getElementById('res-btn').style.flexBasis;";
  const first = await app.evaluate(basis);
  await app.evaluate("document.documentElement.style.setProperty('--ui-font-size', '18px'); return 1;");
  await app.until(`return document.getElementById('res-btn').style.flexBasis !== ${JSON.stringify(first)} && ${WHOLE_CHIP}`, 'the whole chip in an 18px text size');
  const larger = await app.evaluate(basis);
  await app.evaluate("await window.ide.call('settings:save', { fontSize: 16 }); return 1;");
  await app.until(`return document.getElementById('res-btn').style.flexBasis !== ${JSON.stringify(larger)} && ${WHOLE_CHIP}`, 'the whole chip in the 16px text size setting');
});

// The tabs slide to their new place while the strip holds the room they leave (T-0470). That room given back changes no
// size, and the chip stayed cut until the next reading when the sidebar's column had come to rest before it (T-0900).
// Here the column moves in one step, so it always has; the window is at rest first (.rz-still: no slide, so no room held).
flow('the chip is back once the room held for the sliding tabs is given back, with no size changing then (T-0900)', {}, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.size(1440, 900);
  await app.until(`return ${WHOLE_CHIP}`, 'the whole chip');
  const free = await app.evaluate("const g = parseFloat(getComputedStyle(document.querySelector('.toolbar')).columnGap); return document.getElementById('cmdk-btn').getBoundingClientRect().left - document.getElementById('views').getBoundingClientRect().right - g;");
  await app.size(Math.floor(1440 - free - 30), 900);
  await app.evaluate("const s = document.createElement('style'); s.textContent = '.win { transition: none !important; }'; document.head.append(s); return 1;");
  await app.until(`return ${OUT} && document.getElementById('res-btn').classList.contains('cut') && !document.getElementById('win').classList.contains('rz-still')`, 'the chip out of a strip 30px short, the window at rest');
  await app.evaluate("document.getElementById('side-toggle').click(); return 1;");
  const held = "document.getElementById('views').style.marginRight";
  // In the page, as the room is held for 300 ms only: whether it was, and the chip 3 frames after it was given back.
  const [was, whole] = await app.evaluate(`const was = ${held}; while (${held}) await new Promise((r) => requestAnimationFrame(r)); for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); return [was, ${WHOLE_CHIP}];`);
  assert.match(was, /^\d+(\.\d+)?px$/, 'room held while the tabs slide');
  assert.equal(whole, true, 'the whole chip within 3 frames of the room given back');
});

// Seven Workers that have each done a task, so the fake readings have nine groups (T-0649).
const SEVEN = () => {
  const at = new Date().toISOString();
  const ids = [1, 2, 3, 4, 5, 6, 7];
  return JSON.stringify({
    version: 1, counters: { task: 7, worker: 7 },
    workers: ids.map((i) => ({ id: `W-0${i}`, title: `Task ${i}`, model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: [`T-000${i}`], createdAt: at, lastActiveAt: at, knowledge: '' })),
    tasks: ids.map((i) => ({ id: `T-000${i}`, title: `Task ${i}`, prompt: 'Do it.', kind: 'code', repo: 'demo', workerId: `W-0${i}`, status: 'done', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: at, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null })),
  });
};

flow('the Monitor chart gives the five groups that use the most a colour each and adds up the rest (T-0649)', { files: { get 'data/state.json'() { return SEVEN(); } } }, async (app) => {
  await app.key('Digit7', '7', 55, MOD);
  await app.until("document.querySelectorAll('#mon-main tbody.mgrp').length === 9", 'the Monitor with nine groups');
  const legend = await app.evaluate("return [...document.querySelectorAll('#mon-main .mlg .lg')].map((l) => [l.textContent, l.querySelector('i').className, getComputedStyle(l.querySelector('i')).backgroundColor]);");
  assert.deepEqual(legend.map((l) => l[0]), ['W-03', 'W-04', 'W-05', 'W-06', 'W-07', '4 others', 'This PC']);
  assert.equal(new Set(legend.slice(0, 6).map((l) => l[2])).size, 6, 'no colour twice');
  // The chart has a band for each legend entry, and a group's trend line has its colour there.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main .stk .ly')].map((p) => [p.dataset.r, p.classList[1], !!p.getAttribute('d')]);"), [...legend.slice(0, 5).map((l) => [`stk-${l[0]}`, l[1], true]), ['stk-rest', 'cx', true]]);
  assert.deepEqual(await app.evaluate("return ['IDE', 'W-01', 'W-07'].map((id) => [...document.querySelector(`#mon-main tbody.mgrp[data-id=\"${id}\"] .mtrend .spk`).classList].find((c) => /^c[0-9x]$/.test(c)));"), ['cx', 'cx', legend[4][1]]);
});

flow('the Monitor view shows the figures, the chart and the groups, opens a group and keeps up in place', { repos: ['web-app'], settings: { maxWorkers: 2 } }, async (app) => {
  await app.say(TWO);
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((x) => x.status === 'running').length === 2)", 'two tasks running');
  await app.key('Digit7', '7', 55, MOD);
  await app.until("!document.getElementById('mon-main').hidden && document.querySelectorAll('#mon-main tbody.mgrp').length === 4", 'the Monitor on Ctrl/Cmd+7 with a row a group');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main .mstat .rch-h > span')].map((s) => s.textContent);"), ['CPU', 'Memory', 'Disk C:', 'Processes']);
  assert.equal(await app.evaluate("return document.querySelector('#mon-main [data-r=\"app-workers\"]').textContent;"), '2 Workers');
  // The file cache on its own, not in the memory in use, and the pressure's level (the fake reading: macOS-like).
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main .mkv > span > span')].map((s) => s.textContent);"), ['Cached files', 'Pressure']);
  assert.match(await app.evaluate("return document.querySelector('#mon-main [data-r=\"mem-cache\"]').textContent;"), /^6\.\d GB$/);
  assert.deepEqual(await app.evaluate("const p = document.querySelector('#mon-main .mpr'); return [p.textContent, p.dataset.level];"), ['Normal', 'ok']);
  await app.until("document.querySelector('#mon-main [data-r=\"g-W-02-sub\"]').textContent === 'Bump the date library'", 'a Worker row with its task');
  assert.equal(await app.evaluate("return document.querySelectorAll('#mon-main .stk .ly').length;"), 4, 'a band a group');
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#mon-main .stk .ly')].every((p) => /^M.+Z$/.test(p.getAttribute('d')));"), true);

  // A group opens to its processes; the next reading keeps the row and its button (and the focus on it).
  await app.click('#mon-main [data-action="res-expand"][data-id="W-01"]');
  await app.until("document.querySelectorAll('#mon-main tbody[data-id=\"W-01\"] tr.mk').length === 2", 'the processes of W-01');
  await app.evaluate("document.querySelector('#mon-main [data-action=\"res-expand\"][data-id=\"W-01\"]').focus(); return 1;");
  assert.equal(await app.evaluate("return document.querySelector('#mon-main [data-action=\"res-expand\"][data-id=\"W-01\"]').getAttribute('aria-expanded');"), 'true');
  await app.evaluate("window.__btn = document.activeElement; window.__cpu = document.querySelector('#mon-main [data-r=\"g-W-01-cpu\"]').textContent; window.__d = document.querySelector('#mon-main [data-r=\"mon-cpu-s\"] .l').getAttribute('d'); return 1;");
  assert.equal(await app.evaluate("return window.__btn.dataset.action + ':' + window.__btn.dataset.id;"), 'res-expand:W-01');
  await app.evaluate("await window.ide.call('e2e:resNext'); return 1;");
  await app.until("document.querySelector('#mon-main [data-r=\"mon-cpu-s\"] .l').getAttribute('d') !== window.__d", 'the next reading drawn');
  assert.equal(await app.evaluate("return document.activeElement === window.__btn && window.__btn.isConnected && document.querySelectorAll('#mon-main tbody[data-id=\"W-01\"] tr.mk').length === 2;"), true);

  // T-0414: room around the table's rows: the card, the header and a group's row, and its processes a nested, tighter row
  // whose names start under the group's name; at both usual sizes nothing scrolls sideways.
  for (const [w, h] of [[1280, 800], [1440, 900]]) {
    await app.size(w, h);
    await app.until(`document.getElementById('win').clientWidth === ${w}`, `the window at ${w}`);
    assert.deepEqual(await app.evaluate(`const pad = (s) => { const c = getComputedStyle(document.querySelector('#mon-main ' + s)); return [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].join(' '); };
      const x = (s) => Math.round(document.querySelector('#mon-main ' + s).getBoundingClientRect().left), t = document.querySelector('#mon-main .mtbl');
      return [pad('.mtbl'), pad('.mtbl th:nth-child(2)'), pad('tr.mg td:nth-child(2)'), pad('tr.mk td:nth-child(2)'), x('tr.mk .kn') + parseFloat(getComputedStyle(document.querySelector('#mon-main tr.mk .kn')).paddingLeft) === x('tr.mg .rn'), t.scrollWidth > t.clientWidth, document.documentElement.scrollWidth > innerWidth];`),
      ['8px 12px 8px 12px', '8px 10px 8px 10px', '8px 10px 8px 10px', '4px 10px 4px 10px', true, false, false], `the table's room at ${w}`);
    assert.ok(await app.evaluate("return document.querySelector('#mon-main tr.mk').getBoundingClientRect().height <= 24;"), `a process row stays compact at ${w}`);
  }

  // Range and metric: the memory chart's axis is in GB and the computer's line is gone.
  await app.click('#mon-main [data-action="res-range"][data-v="1h"]');
  await app.until("document.querySelector('#mon-main [data-action=\"res-range\"][data-v=\"1h\"]').getAttribute('aria-checked') === 'true'", 'the hour picked');
  await app.click('#mon-main [data-action="res-metric"][data-v="mem"]');
  await app.until("/GB$/.test(document.querySelector('#mon-main [data-r=\"ax-top\"]').textContent)", 'the memory axis');
  assert.equal(await app.evaluate("return document.querySelector('#mon-main [data-r=\"stk-tl\"]').getAttribute('d');"), '');
  assert.equal(await app.evaluate("return document.querySelectorAll('#mon-main tbody[data-id=\"W-01\"] tr.mk').length;"), 2, 'an opened group stays open');

  // Narrow: nothing goes past the window or the view.
  await app.size(900, 800);
  await app.until("document.getElementById('win').clientWidth === 900", 'the narrow window');
  assert.deepEqual(await app.evaluate("const m = document.querySelector('#mon-main .mon'), t = document.querySelector('#mon-main .mtbl'); return [document.documentElement.scrollWidth > innerWidth, m.scrollWidth > m.clientWidth, t.scrollWidth > t.clientWidth, [...document.querySelectorAll('.toolbar > *')].some((e) => !e.hidden && e.getBoundingClientRect().right > innerWidth + 1)];"), [false, false, false, false]);

  // A Worker's open button goes to that Worker.
  await app.click('#mon-main [data-action="open-worker"][data-id="W-02"]');
  await app.until("!document.querySelector('.view[data-view=\"worker\"]').hidden", 'the Worker view');
});

// The usage tab (T-0578). Fake agents cost nothing: `e2e:spend` charges a turn as a session reports it.
const CELLS = (sel) => `return [...document.querySelectorAll('#mon-main ${sel}')].map((e) => e.textContent.trim());`;
flow('the usage tab shows what a period\'s tasks cost by task, Worker, repository and kind, each account against its limits, and a failed read as failed', { repos: ['web-app'], settings: { maxWorkers: 2, taskBudgetUsd: 3, dayBudgetUsd: 10, accounts: [acct('a', 'Team A'), acct('b', 'Team B')] } }, async (app) => {
  await app.say(TWO);
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((x) => x.status === 'running').length === 2)", 'two tasks running');
  await app.key('Digit7', '7', 55, MOD);
  await app.until("!document.getElementById('mon-main').hidden && !!document.querySelector('#mon-main .mon-tabs')", 'the Monitor with its tabs');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main .mon-tabs button')].map((b) => b.textContent + ':' + b.getAttribute('aria-checked'));"), ['Resources:true', 'Usage:false']);

  // No spend yet: zeros and an empty table, with the period switch where the range was.
  await app.click('#mon-main [data-action="mon-tab"][data-v="usage"]');
  await app.until("!!document.querySelector('#mon-main .mon[data-u=\"today\"]')", 'the usage tab, today');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main .vhead-r button')].map((b) => b.dataset.action + ':' + b.textContent + ':' + b.getAttribute('aria-checked'));"), ['usage-period:Today:true', 'usage-period:7 days:false', 'usage-period:30 days:false']);
  assert.deepEqual(await app.evaluate(CELLS('.mstat .rch-h > span')), ['Whole-task cost', 'Tokens', "Today's budget", 'Over budget']);
  assert.deepEqual(await app.evaluate(CELLS('.mstat .rch-h > b')), ['$0', '0', '$0', '0']);
  assert.equal(await app.evaluate("return document.querySelector('#mon-main [data-u=\"groups\"] .mon-wait').textContent;"), 'No tasks in this period');
  assert.equal(await app.evaluate("return document.querySelectorAll('#mon-main [data-u=\"groups\"] table').length;"), 0);
  // Each account with no figure yet says so, never 0%.
  assert.deepEqual(await app.evaluate(CELLS('[data-u="accounts"] tbody tr')), ['Team AClaude Team · tokenNo figureNo figureNo forecast$0', 'Team BClaude Team · tokenNo figureNo figureNo forecast$0']);

  // Two tasks' cost: the tab reads again by itself, the costlier task first, the one over its budget marked.
  const ids = await app.evaluate("return (await window.ide.call('state')).tasks.map((x) => x.id);");
  await app.evaluate(`await window.ide.call('e2e:spend', ${JSON.stringify(ids[0])}, 4); await window.ide.call('e2e:spend', ${JSON.stringify(ids[1])}, 1.5); return 1;`);
  await app.until("document.querySelectorAll('#mon-main [data-u=\"groups\"] tbody tr').length === 2", 'the two tasks listed', 20_000);
  assert.deepEqual(await app.evaluate(CELLS('.mstat .rch-h > b')), ['$5.50', '11M', '$5.50', '1']);
  assert.deepEqual(await app.evaluate(CELLS('.mstat .rch-h > small')), ['2 tasks', 'in 116K · out 66K', '/ $10.00', 'per task $3.00']);
  assert.deepEqual(await app.evaluate(CELLS('[data-u="groups"] tbody tr')), [`Fix the settings search${ids[0]} · web-app · W-01$4.00Over budget`, `Bump the date library${ids[1]} · web-app · W-02$1.50`]);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#mon-main [data-u=\"groups\"] .ushare .meter')].map((m) => m.getAttribute('aria-valuenow'));"), ['73', '27']);
  assert.equal(await app.evaluate("return document.querySelector('#mon-main [data-u=\"groups\"] .pill').dataset.tone;"), 'warning');

  // The other groupings sum the same tasks.
  const group = async (v) => {
    await app.click(`#mon-main [data-action="usage-group"][data-v="${v}"]`);
    await app.until(`document.querySelector('#mon-main [data-action="usage-group"][data-v="${v}"]').getAttribute('aria-checked') === 'true'`, `grouped by ${v}`);
    return app.evaluate(CELLS('[data-u="groups"] tbody tr'));
  };
  assert.deepEqual(await group('worker'), ['W-011 task$4.001', 'W-021 task$1.501']);
  assert.deepEqual(await group('repo'), ['web-app2 tasks$5.502']);
  const kinds = await group('kind');
  assert.ok(kinds.length >= 1 && kinds.every((k) => /^(Simple|Mechanical|Code|Research|Mock-up|Design)\d+ tasks?\$/.test(k)), `kinds by name: ${kinds.join(' | ')}`);
  assert.deepEqual(await app.evaluate(CELLS('[data-u="groups"] thead th')), ['Kind', 'Cost', 'Share', 'Tasks']);
  await group('task');

  // A longer period holds the same tasks; the choice is kept in the header.
  await app.click('#mon-main [data-action="usage-period"][data-v="7d"]');
  await app.until("!!document.querySelector('#mon-main .mon[data-u=\"7d\"]')", 'the last 7 days');
  assert.equal(await app.evaluate("return document.querySelector('#mon-main .mstat .rch-h > b').textContent;"), '$5.50');

  // An account's window with a figure shows it and its reset; the cost is the tasks' on that account.
  await app.evaluate(`await window.ide.call('e2e:usage', 'a', 42, ${JSON.stringify(new Date(Date.now() + 2 * 3600_000).toISOString())}); return 1;`);
  await app.until("/42%/.test(document.querySelector('#mon-main [data-u=\"accounts\"] tr[data-id=\"a\"]')?.textContent ?? '')", "Team A's 5-hour figure");
  assert.match(await app.evaluate("return document.querySelector('#mon-main [data-u=\"accounts\"] tr[data-id=\"a\"]').textContent;"), /^Team AClaude Team · token42%Resets in .+No figureLasts until reset\$\d/);
  assert.deepEqual(await app.evaluate(CELLS('[data-u="accounts"] thead th')), ['Account', '5h', '7d', 'Forecast', 'Cost']);
  // The forecast column (T-0579): it lasts at 42% three hours in; an account with no figure has no forecast; at 80%
  // it runs out before the reset, with the time; the column goes with the run-out forecast setting.
  const FC = (id) => `return ((c) => c && c.dataset.fc + ':' + c.textContent)(document.querySelector('#mon-main [data-u="accounts"] tr[data-id="${id}"] .ufc'));`;
  assert.deepEqual([await app.evaluate(FC('a')), await app.evaluate(FC('b'))], ['ok:Lasts until reset', 'none:No forecast']);
  await app.evaluate(`await window.ide.call('e2e:usage', 'a', 80, ${JSON.stringify(new Date(Date.now() + 2 * 3600_000).toISOString())}); return 1;`);
  await app.until(`return ((c) => c?.dataset.fc === 'out')(document.querySelector('#mon-main [data-u="accounts"] tr[data-id="a"] .ufc'));`, "Team A's run-out");
  assert.match(await app.evaluate(FC('a')), /^out:Runs out (?:[A-Z][a-z]{2} )?\d\d:\d\d$/);
  await app.evaluate("await window.ide.call('settings:save', { usageForecast: false }); return 1;");
  await app.until("!document.querySelector('#mon-main [data-u=\"accounts\"] .ufc')", 'no forecast column without the setting');
  assert.deepEqual(await app.evaluate(CELLS('[data-u="accounts"] thead th')), ['Account', '5h', '7d', 'Cost']);
  await app.evaluate("await window.ide.call('settings:save', { usageForecast: true }); return 1;");
  await app.until("!!document.querySelector('#mon-main [data-u=\"accounts\"] .ufc')", 'the forecast column again');
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#mon-main [data-u=\"accounts\"] td.num')].reduce((s, c) => s + Number(c.textContent.slice(1)), 0);"), 5.5);

  // Narrow: nothing goes past the window, the view or a table.
  await app.size(900, 800);
  await app.until("document.getElementById('win').clientWidth === 900", 'the narrow window');
  assert.deepEqual(await app.evaluate("const m = document.querySelector('#mon-main .mon'); return [document.documentElement.scrollWidth > innerWidth, m.scrollWidth > m.clientWidth, ...[...document.querySelectorAll('#mon-main .mtbl')].map((t) => t.scrollWidth > t.clientWidth), document.querySelector('#mon-main .vhead').scrollWidth > document.querySelector('#mon-main .vhead').clientWidth];"), [false, false, false, false, false], 'nothing overflows at 900px');
  await app.size(1280, 800);

  // A read that fails is shown as failed, not as an empty period; the button reads again.
  await app.evaluate("await window.ide.call('e2e:failNext', 'usage:report', 1); return 1;");
  await app.click('#mon-main [data-action="usage-period"][data-v="30d"]');
  await app.until("!!document.querySelector('#mon-main [data-u=\"failed\"]')", 'the failed read');
  assert.equal(await app.evaluate("return document.querySelector('#mon-main .ufail .err-line > span').textContent;"), 'Usage could not be read');
  assert.equal(await app.evaluate("return document.querySelectorAll('#mon-main .mon-stats, #mon-main .mon-wait').length;"), 0, 'no figures and no empty state');
  assert.equal(await app.evaluate("const b = document.querySelector('#mon-main [data-action=\"usage-retry\"]'); return b.getAttribute('aria-label') + '|' + b.dataset.tip;"), 'Try again|Try again');
  await app.click('#mon-main [data-action="usage-retry"]');
  await app.until("!!document.querySelector('#mon-main .mon[data-u=\"30d\"]') && document.querySelectorAll('#mon-main [data-u=\"groups\"] tbody tr').length === 2", 'the last 30 days after a retry');

  // The same with figures on the screen: a read again that fails takes them away, so none looks like the latest.
  await app.evaluate("await window.ide.call('e2e:failNext', 'usage:report', 1); return 1;");
  await app.click('#mon-main [data-action="mon-tab"][data-v="res"]');
  await app.click('#mon-main [data-action="mon-tab"][data-v="usage"]');
  await app.until("!!document.querySelector('#mon-main [data-u=\"failed\"]') && !document.querySelector('#mon-main .mon-stats, #mon-main .mtbl')", 'the failed read without the old figures');
  await app.click('#mon-main [data-action="usage-retry"]');
  await app.until("!!document.querySelector('#mon-main .mon[data-u=\"30d\"]')", 'the figures after a retry');

  // The resources tab is as it was.
  await app.click('#mon-main [data-action="mon-tab"][data-v="res"]');
  await app.until("!!document.querySelector('#mon-main .mchart') && !!document.querySelector('#mon-main [data-action=\"res-range\"]')", 'the resources tab again');
});

// T-0405: a Worker's ring spins only while it works; its group stays listed after its task, with a still glyph (idle or done, as its state goes).
const SPIN = (where, id) => `return [...document.querySelectorAll('${where} [data-id="${id}"] .ic')].map((i) => [i.classList.contains('k-run'), i.querySelector('svg').getAnimations().length > 0]);`;
flow('a Worker\'s ring in the popover and the Monitor spins only while it works', { repos: ['web-app'], settings: { maxWorkers: 2 } }, async (app) => {
  // Motion on, whatever the computer's setting (a CI runner asks for reduced motion): the spin is what is checked.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.say('One task.\n@fake task web-app Write the notes\n@@fake result Wrote the notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.length === 1 && s.tasks[0].status === 'done' && s.workers.every((w) => w.status !== 'running'))", 'the task done, no Worker running');
  await app.click('#res-btn');
  await app.until("document.querySelector('#res-pop .rr[data-id=\"W-01\"]')", 'the idle Worker\'s row');
  assert.deepEqual(await app.evaluate(SPIN('#res-pop', 'W-01')), [[false, false]], 'popover: no running ring with no Worker running');
  await app.click('#res-pop [data-action="res-monitor"]');
  await app.until("!document.getElementById('mon-main').hidden && document.querySelector('#mon-main tbody[data-id=\"W-01\"]')", 'the Monitor with the idle Worker');
  assert.deepEqual(await app.evaluate(SPIN('#mon-main', 'W-01')), [[false, false]], 'Monitor: no running ring with no Worker running');
  assert.equal(await app.evaluate("return document.querySelectorAll('#mon-main .k-run, #res-btn .k-run').length;"), 0);

  // One Worker works: its ring spins, the idle one's stays still.
  await app.say('@fake task web-app Bump the date library\n@@fake steps Update | Test\n@@fake step 1\n@@fake silent');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'running'))", 'a task running');
  const busy = await app.evaluate("return window.ide.call('state').then((s) => s.tasks.find((x) => x.status === 'running').workerId);");
  await app.until(`document.querySelector('#mon-main tbody[data-id="${busy}"] .k-run')`, 'the working Worker\'s ring');
  assert.deepEqual(await app.evaluate(SPIN('#mon-main', busy)), [[true, true]], 'Monitor: the working Worker\'s ring spins');
  if (busy !== 'W-01') assert.deepEqual(await app.evaluate(SPIN('#mon-main', 'W-01')), [[false, false]]);
  await app.click('#res-btn');
  await app.until(`document.querySelector('#res-pop .rr[data-id="${busy}"] .k-run')`, 'the popover with the working Worker');
  assert.deepEqual(await app.evaluate(SPIN('#res-pop', busy)), [[true, true]], 'popover: the working Worker\'s ring spins');
});

// T-0411: the chip keeps the top bar's rhythm: the Away button's height, line and padding, the strip's gap to each
// neighbour, and its two pairs (a label and its value) apart from each other.
const RHYTHM = `return (() => {
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const chip = box('#res-btn'), away = box('#away-btn'), find = box('#cmdk-btn'), next = box('#usage');
  const [cpuK, cpuV, memK, memV] = [...document.querySelectorAll('#res-btn .rin > *')].map((e) => e.getBoundingClientRect());
  const pad = (s) => parseFloat(getComputedStyle(document.querySelector(s)).paddingLeft);
  const gap = parseFloat(getComputedStyle(document.querySelector('.toolbar')).columnGap);
  const inner = parseFloat(getComputedStyle(document.querySelector('#res-btn .rin')).columnGap), apart = inner + parseFloat(getComputedStyle(document.querySelector('#res-btn .rin > b + .rk')).marginLeft);
  const r = (n) => Math.round(n * 2) / 2;
  return {
    height: [r(chip.height), r(away.height)], top: [r(chip.top), r(away.top)],
    gaps: [r(chip.left - find.right), r(next.left - chip.right), gap],
    padding: [pad('#res-btn .rin'), pad('#away-btn')],
    insets: r(cpuK.left - chip.left) === r(chip.right - memV.right),
    warn: document.getElementById('usage-warn').hidden,
    pairs: [r(cpuV.left - cpuK.right), r(memK.left - cpuV.right), inner, apart],
  };
})()`;
for (const [name, settings] of [['with accounts', { accounts: [acct('a', 'Team A'), acct('b', 'Team B')] }], ['with no account', {}]]) {
  flow(`the resource chip keeps the top bar's height, padding and gaps ${name} (T-0411)`, { repos: ['web-app'], settings: { maxWorkers: 2, ...settings } }, async (app) => {
    await app.say(TWO);
    await app.until("!document.getElementById('res-btn').hidden && /^\\d+%$/.test(document.querySelector('#res-btn b').textContent)", 'the chip with its CPU figure');
    await app.click('#side-toggle');
    await app.until("document.querySelector('#win').classList.contains('side-min')", 'the left sidebar folded');
    for (const w of [1440, 1280]) {
      await app.size(w, 800);
      await app.until("!document.getElementById('res-btn').classList.contains('cut')", `the whole chip at ${w}px`);
      const m = await app.evaluate(RHYTHM);
      assert.equal(m.height[0], m.height[1], `${w}px: the chip as tall as the Away button`);
      assert.equal(m.top[0], m.top[1], `${w}px: the chip on the Away button's line`);
      assert.deepEqual(m.gaps, [m.gaps[2], m.gaps[2], m.gaps[2]], `${w}px: the strip's gap to Find and to the next control`);
      assert.equal(m.padding[0], m.padding[1], `${w}px: the Away button's padding`);
      assert.ok(m.insets, `${w}px: the same room on both ends`);
      assert.ok(m.warn, 'no usage warning chip between Find and the chip');
      assert.deepEqual(m.pairs, [4, 8, 4, 8], `${w}px: 4px from a label to its value, the pairs 8px apart`);
    }
  });
}

flow('a real reading counts this computer and the IDE\'s own processes', {}, async (app) => {
  const p = await app.evaluate("return await window.ide.call('e2e:resReal');");
  assert.ok(p.sample.cpu >= 0 && p.sample.cpu <= 100, `CPU ${p.sample.cpu}`);
  assert.ok(p.sample.memTotal > 0 && p.sample.mem > 0 && p.sample.mem <= p.sample.memTotal, 'memory in use');
  assert.equal(p.sample.groups[0]?.id, 'IDE');
  assert.ok(p.sample.groups[0].n >= 2, `the IDE's processes: ${p.sample.groups[0].n}`);
  assert.ok(p.sample.groups[0].mem > 0);
  assert.ok(p.procs.IDE.some((x) => x.name === 'Main'), 'Electron names its main process');
  assert.ok(p.disk && p.disk.total > 0 && p.disk.free > 0, 'the drive');
  assert.ok(p.cores >= 1);
});
