import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { styleFiles, stylesheet, STYLES_DIR } from '../scripts/stylesheet.mjs';

// The stylesheet is one file per screen area, joined by the build in the order of index.css (T-0586).

const temp = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-styles-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
};

test('stylesheet: the files are joined in the order of index.css, comments in it aside', () => {
  const dir = temp({ 'index.css': '/* order */\n@import "b.css";\n@import "a.css";\n', 'a.css': '.a { }\n', 'b.css': '.b { }\n' });
  assert.deepEqual(styleFiles(dir), ['b.css', 'a.css']);
  assert.equal(stylesheet(dir), '.b { }\n.a { }\n');
});

test('stylesheet: a file index.css leaves out, names twice or does not have stops the build', () => {
  assert.throws(() => styleFiles(temp({ 'index.css': '@import "a.css";\n', 'a.css': '', 'b.css': '' })), /does not name: b\.css/);
  assert.throws(() => styleFiles(temp({ 'index.css': '@import "a.css";\n@import "a.css";\n', 'a.css': '' })), /twice: a\.css/);
  assert.throws(() => stylesheet(temp({ 'index.css': '@import "a.css";\n' })), /ENOENT/);
  assert.throws(() => styleFiles(temp({ 'index.css': '@import "a.css";\n.x { }\n', 'a.css': '' })), /more than its @import lines/);
});

test('stylesheet: the app\'s own index names every area file, base first', () => {
  const names = styleFiles();
  assert.equal(names[0], 'base.css');
  assert.ok(names.length > 20);
  assert.deepEqual([...names].sort(), fs.readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css') && f !== 'index.css').sort());
});

test('stylesheet: every area file ends at the top level, so the next one starts a rule of its own', () => {
  for (const f of styleFiles()) {
    const text = fs.readFileSync(path.join(STYLES_DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '');
    let depth = 0;
    for (const c of text) { if (c === '{') depth++; else if (c === '}') depth--; assert.ok(depth >= 0, f); }
    assert.equal(depth, 0, f);
    assert.match(text, /\n$/, f);
  }
});

test('stylesheet: the page loads the joined sheet after the tokens', () => {
  const html = fs.readFileSync('src/renderer/index.html', 'utf8');
  assert.ok(html.indexOf('href="tokens.css"') < html.indexOf('href="styles.css"'));
  assert.match(fs.readFileSync('build.mjs', 'utf8'), /writeFileSync\('dist\/renderer\/styles\.css', stylesheet\(\)\)/);
});
