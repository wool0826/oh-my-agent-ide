import { spawn } from 'node:child_process';

/** Windows: ends a process and everything it started. No Electron here, so the PTY host uses it too (main/ptyHost.ts). */
export function killTree(pid: number, failed: (e: Error) => void, done?: () => void) {
  // taskkill that cannot start reports it later, as an event: without a listener it would end the app.
  const p = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }).on('error', failed);
  if (done) p.on('close', done);
}
