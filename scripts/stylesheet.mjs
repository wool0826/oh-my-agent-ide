// The app's stylesheet is one file per screen area in src/renderer/styles/ (T-0586). index.css names them in the
// order of the cascade; the build joins them in that order into dist/renderer/styles.css, the one sheet the page loads.
import fs from 'node:fs';
import path from 'node:path';

export const STYLES_DIR = 'src/renderer/styles';

/** The area files in load order: the `@import "<name>.css";` lines of index.css. Throws on a file index.css leaves out or names twice. */
export function styleFiles(dir = STYLES_DIR) {
  const index = fs.readFileSync(path.join(dir, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = [...index.matchAll(/@import\s+"([^"]+\.css)"\s*;/g)].map((m) => m[1]);
  const rest = index.replace(/@import\s+"[^"]+\.css"\s*;/g, '').trim();
  if (rest) throw new Error(`${dir}/index.css holds more than its @import lines: ${rest.slice(0, 60)}`);
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  if (twice.length) throw new Error(`${dir}/index.css names a file twice: ${twice.join(', ')}`);
  const missing = fs.readdirSync(dir).filter((f) => f.endsWith('.css') && f !== 'index.css' && !names.includes(f));
  if (missing.length) throw new Error(`${dir}/index.css does not name: ${missing.join(', ')}`);
  return names;
}

/** The whole sheet: the area files joined in load order. */
export function stylesheet(dir = STYLES_DIR) {
  return styleFiles(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
}
