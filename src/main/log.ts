import fs from 'node:fs';
import { paths } from './paths';

/** app.log moves to app.log.1 (the one before it goes) past this size, so lines anyone can cause cannot fill the disk. */
export const APP_LOG_MAX = 5 * 1024 * 1024;

/** Append to a log, moving it to `<file>.1` first when the line would take it past `max` bytes. */
export function appendCapped(file: string, text: string, max: number) {
  let size = 0;
  try { size = fs.statSync(file).size; } catch { /* no log yet */ }
  if (size > 0 && size + Buffer.byteLength(text) > max) {
    try { fs.renameSync(file, `${file}.1`); } catch { /* written on; the next line tries again */ }
  }
  fs.appendFileSync(file, text, 'utf8');
}

/** The end of a file, at most `bytes` of it, from the first whole line on: a large log is not read whole. */
export function readTail(file: string, bytes: number): string {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } finally {
    fs.closeSync(fd);
  }
}

function write(level: string, args: unknown[]) {
  const line = `${new Date().toISOString()} ${level} ${args.map((a) => (a instanceof Error ? a.stack ?? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  (level === 'ERROR' ? console.error : console.log)(line);
  try { appendCapped(paths().appLog, line + '\n', APP_LOG_MAX); } catch { /* the home folder may not exist yet */ }
}

export const log = {
  info: (...a: unknown[]) => write('INFO', a),
  warn: (...a: unknown[]) => write('WARN', a),
  error: (...a: unknown[]) => write('ERROR', a),
};
