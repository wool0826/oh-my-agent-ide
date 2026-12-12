/**
 * A bot's command MCP server as a Worker session starts it (T-0344). Claude Code starts its stdio servers with its own
 * environment, which holds the account's sign-in; this runs in between (the app's executable as Node) and starts the
 * real server with only the environment main put in OMA_MCP_SPEC: the names a script keeps (shared/botWatch.ts
 * scriptEnv), the server's env values and their secrets. Stdin, stdout and stderr are the server's own.
 * Built on its own (dist/mcpLaunch.cjs) and kept out of the asar.
 */
import type { ChildProcess, SpawnOptions } from 'node:child_process';

// Windows .cmd shims such as npx start through it, as the MCP SDK starts them.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- cross-spawn has no typings here; esbuild bundles it
const spawn = require('cross-spawn') as (cmd: string, args: string[], o: SpawnOptions) => ChildProcess;

interface Spec { command: string; args: string[]; env: Record<string, string> }

function spec(): Spec | null {
  try {
    const s = JSON.parse(Buffer.from(process.env.OMA_MCP_SPEC ?? '', 'base64').toString('utf8')) as Spec;
    return typeof s.command === 'string' && Array.isArray(s.args) && s.env && typeof s.env === 'object' ? s : null;
  } catch {
    return null;
  }
}

const s = spec();
if (!s) {
  process.stderr.write('mcpLaunch: no server to start\n');
  process.exit(2);
}
const child = spawn(s.command, s.args, { env: s.env, stdio: 'inherit', windowsHide: true });
child.on('error', (e) => {
  process.stderr.write(`mcpLaunch: ${s.command}: ${e.message}\n`);
  process.exit(127);
});
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
// Claude Code ends the server by ending this process: the server goes with it. Where a kill cannot be passed on
// (Windows), the server's stdin closes with Claude Code's end of it, and it exits as stdio servers do.
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => { child.kill(sig); });
