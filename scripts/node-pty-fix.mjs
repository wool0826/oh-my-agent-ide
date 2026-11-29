// The fix-up of node-pty's macOS helper path, applied by scripts/pty-helper.mjs after every install (T-0210).
//
// node-pty (1.1.0, and 1.2.0 betas) finds spawn-helper beside its native module and, for Electron apps, turns
// "app.asar" in that path into "app.asar.unpacked" (lib/unixTerminal.js). The PTY host loads node-pty from
// app.asar.unpacked already (package.json asarUnpack, main/pty.ts), so the path became
// ".../app.asar.unpacked.unpacked/.../spawn-helper", which does not exist, and every shell of the packaged macOS app
// failed at once with "posix_spawnp failed.". The fix turns only an "app.asar" that is not unpacked yet.

/** What node-pty has, and what it gets instead. */
export const HELPER_LINES = [
  ["helperPath = helperPath.replace('app.asar', 'app.asar.unpacked');", "helperPath = helperPath.replace(/app\\.asar(?!\\.unpacked)/, 'app.asar.unpacked');"],
  ["helperPath = helperPath.replace('node_modules.asar', 'node_modules.asar.unpacked');", "helperPath = helperPath.replace(/node_modules\\.asar(?!\\.unpacked)/, 'node_modules.asar.unpacked');"],
];

/**
 * lib/unixTerminal.js with the fix: `fixed` when it was changed, `done` when it already had it, `unknown` when its
 * lines are not the ones known (another node-pty version: look at its helper path again).
 */
export function fixHelperPath(src) {
  if (HELPER_LINES.every(([, to]) => src.includes(to)) && !HELPER_LINES.some(([from]) => src.includes(from))) return { text: src, state: 'done' };
  if (!HELPER_LINES.every(([from, to]) => src.includes(from) || src.includes(to))) return { text: src, state: 'unknown' };
  let text = src;
  for (const [from, to] of HELPER_LINES) text = text.replace(from, to);
  return { text, state: 'fixed' };
}
