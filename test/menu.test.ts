import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { menuPlace, MENU_EDGE, POP_GAP } from '../src/shared/menu';

const tokens = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'tokens.css'), 'utf8');
const space = (name: string) => Number(new RegExp(`--space-${name}:\\s*(\\d+)px`).exec(tokens)?.[1]);

test('menu: a popup opens as far from its owner in code as --pop-gap says in CSS', () => {
  const gap = /--pop-gap:\s*var\(--space-(\d+)\)/.exec(tokens)?.[1];
  assert.ok(gap, '--pop-gap is a spacing token');
  assert.equal(space(gap), POP_GAP);
});

test('menu: a menu near the window edge is moved back inside it', () => {
  assert.deepEqual(menuPlace(1200, 700, 200, 160, 1280, 800), { left: 1280 - 200 - MENU_EDGE, top: 800 - 160 - MENU_EDGE });
  assert.deepEqual(menuPlace(-20, 40, 200, 160, 1280, 800), { left: MENU_EDGE, top: 40 });
});
