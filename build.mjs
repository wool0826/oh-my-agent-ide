import { build, context } from 'esbuild';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stylesheet } from './scripts/stylesheet.mjs';

const watch = process.argv.includes('--watch');
fs.mkdirSync('dist/renderer', { recursive: true });
for (const f of ['index.html', 'tokens.css', 'quick.html']) fs.copyFileSync(`src/renderer/${f}`, `dist/renderer/${f}`);
// The page's one sheet: the area files of src/renderer/styles/ joined in the order of its index.css (T-0586).
fs.writeFileSync('dist/renderer/styles.css', stylesheet());
// xterm.js's own sheet, as it ships: kept out of src/renderer, where every sheet is checked for tokens (cssTokens.test).
fs.copyFileSync('node_modules/@xterm/xterm/css/xterm.css', 'dist/renderer/xterm.css');
// Lottie's light canvas player (no expressions, no eval), as it ships: the mascot loads it the first time a pack's
// state is a Lottie file (renderer/ui/mascotAnim.ts). On load it plays any element with the class `lottie` or
// `bodymovin` by itself: the app uses neither.
fs.copyFileSync('node_modules/lottie-web/build/player/lottie_light_canvas.min.js', 'dist/renderer/lottie.js');
// The built-in mascot pack (T-0435), read by main/mascots.ts next to dist/main.mjs.
fs.cpSync('assets/mascot', 'dist/mascot', { recursive: true });

// The commit the app is built from, its subject and the build time, embedded in the main bundle (__OMA_BUILD__,
// main/buildStatus.ts): `npm run build`, `dist:win` and the in-app build of main (T-0491) all come through here.
const git = (args) => { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const commit = git(['rev-parse', 'HEAD']);
const buildInfo = /^[0-9a-f]{40}$/.test(commit)
  ? { commit, subject: git(['log', '-1', '--format=%s']), dirty: git(['status', '--porcelain', '--untracked-files=no']) !== '', builtAt: new Date().toISOString() }
  : { commit: null, subject: null, dirty: false, builtAt: new Date().toISOString() };

const common = { bundle: true, sourcemap: true, logLevel: 'info' };
const configs = [
  {
    ...common,
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist/main.mjs',
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['electron', '@anthropic-ai/claude-agent-sdk', '@modelcontextprotocol/sdk', 'zod', 'electron-updater'],
    define: { __OMA_BUILD__: JSON.stringify(buildInfo) },
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  },
  { ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] },
  // The terminal's PTY host (main/ptyHost.ts), a utility process of its own; node-pty is loaded from node_modules.
  { ...common, entryPoints: ['src/main/ptyHost.ts'], outfile: 'dist/ptyHost.cjs', platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'node-pty'] },
  // A bot's command MCP server as a Worker session starts it (main/mcpLaunch.ts): the server gets a clean environment.
  { ...common, entryPoints: ['src/main/mcpLaunch.ts'], outfile: 'dist/mcpLaunch.cjs', platform: 'node', format: 'cjs', target: 'node22' },
  { ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js', platform: 'browser', format: 'iife', target: 'chrome130', loader: { '.html': 'text' } },
  // The example screen of Settings › UI values (T-0760): the app's page in a frame of its own, with sample data.
  { ...common, entryPoints: ['src/renderer/example.ts'], outfile: 'dist/renderer/example.js', platform: 'browser', format: 'iife', target: 'chrome130', loader: { '.html': 'text' } },
  { ...common, entryPoints: ['src/renderer/quick.ts'], outfile: 'dist/renderer/quick.js', platform: 'browser', format: 'iife', target: 'chrome130' },
  // Voice input's tap on the microphone, loaded by the page as an AudioWorklet module (T-0202).
  { ...common, entryPoints: ['src/renderer/voiceWorklet.ts'], outfile: 'dist/renderer/voiceWorklet.js', platform: 'browser', format: 'iife', target: 'chrome130' },
];

if (watch) {
  for (const c of configs) await (await context(c)).watch();
} else {
  await Promise.all(configs.map((c) => build(c)));
}
