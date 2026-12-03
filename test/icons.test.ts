import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ICONS, PACK, iconBox, spriteHtml } from '../src/shared/icons';
import { EV_KINDS } from '../src/shared/chatEvents';

/** Every renderer and shared source file but the icon module, read once. */
const sources = (() => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|html)$/.test(e.name) && !p.endsWith(path.join('shared', 'icons.ts'))) out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join('src', 'renderer'));
  walk(path.join('src', 'shared'));
  return out.join('\n');
})();

test('icons: every icon a screen names by its id is in the pack', () => {
  const named = new Set<string>();
  for (const m of sources.matchAll(/sym\('([a-z0-9-]+)'|['"`]#?([seg]-[a-z0-9-]+)['"`]/g)) named.add(m[1] ?? m[2]);
  const missing = [...named].filter((id) => !ICONS[id]);
  assert.deepEqual(missing, []);
});

test('icons: every chat event and status glyph has its icon', () => {
  const ev = [...new Set(Object.values(EV_KINDS).map((k) => `e-${k.icon}`))].filter((id) => !ICONS[id]);
  assert.deepEqual(ev, []);
  // ic(kind, glyph) draws `g-${glyph}`; each glyph is a quoted name somewhere in the renderer.
  for (const id of Object.keys(ICONS).filter((x) => x.startsWith('g-'))) assert.ok(sources.includes(`'${id.slice(2)}'`), `${id} is drawn by no screen`);
});

test('icons: no icon is left that no screen draws', () => {
  const unused = Object.keys(ICONS).filter((id) => {
    if (new RegExp(`(?<![a-z0-9-])${id}(?![a-z0-9-])`).test(sources)) return false;
    const name = id.slice(2);
    return !(id.startsWith('e-') || id.startsWith('g-')) || !sources.includes(`'${name}'`);
  });
  assert.deepEqual(unused, []);
});

test('icons: the sprite holds one symbol an icon, hidden from the page and from screen readers', () => {
  const html = spriteHtml();
  assert.match(html, /^<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>/);
  assert.equal(html.match(/<symbol /g)?.length, Object.keys(ICONS).length);
  for (const id of Object.keys(ICONS)) assert.ok(html.includes(`<symbol id="${id}" viewBox="${iconBox(ICONS[id])}"`), id);
});

test('icons: every symbol draws the pack\'s thin line in the text colour, with no fill', () => {
  const html = spriteHtml();
  for (const m of html.matchAll(/<symbol id="([^"]+)" viewBox="[^"]+" ([^>]*)>/g)) {
    assert.equal(m[2], `fill="none" stroke="currentColor" stroke-width="${PACK.stroke}" stroke-linecap="round" stroke-linejoin="round"`, m[1]);
  }
  for (const [id, i] of Object.entries(ICONS)) assert.doesNotMatch(i.body, /fill=|stroke=|stroke-width/, `${id} sets its own paint`);
});

test('icons: every icon sits on the 24 grid; a narrow frame is a cut of it', () => {
  for (const [id, i] of Object.entries(ICONS)) {
    const [x, y, w, h] = iconBox(i).split(' ').map(Number);
    assert.ok(x >= 0 && y >= 0 && x + w <= PACK.grid && y + h <= PACK.grid, id);
  }
  assert.equal(iconBox({ body: '' }), '0 0 24 24');
});
