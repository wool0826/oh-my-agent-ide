// What a run's output reads like once a program moves the cursor in it (T-0870): a menu that is drawn again after each
// arrow key, an answer typed behind a question, a line taken back. Output that only goes forward, which is nearly all
// of it, is added exactly as before (runOutput.ts appendOutput).
import { appendOutput } from './runOutput';

/** Lines above the end a program can still draw over. */
const REACH = 120;
/** Codes that move the cursor or clear below it. "\x1b[K" alone does not count: git and others end plain lines with it. */
const MOVES = /\u001b\[[0-9;]*[A-GJ]|\u0008/;
/** One terminal code (CSI, OSC, or a short escape), a control character, or a stretch of text. */
const TOKEN = /\u001b\[([0-9;?<=>]*)[ -/]*([@-~])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()#][0-9A-Za-z]|\u001b[^[\]()#]|[\u0000-\u001f\u007f]|[^\u0000-\u001f\u007f]+/g;
/** A code cut off at the end of a chunk. */
const PARTIAL = /\u001b(?:\[[0-9;?<=>]*[ -/]*|\][^\u0007\u001b]*\u001b?|[()#])?$/;

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f680}-\u{1f6ff}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u;
/** Marks drawn on the character before them, and joiners. */
const onLast = (n: number) => (n >= 0x300 && n <= 0x36f) || (n >= 0x200b && n <= 0x200f) || (n >= 0xfe00 && n <= 0xfe0f);
/** Columns a character takes in a terminal. */
const cells = (ch: string) => (onLast(ch.codePointAt(0)!) ? 0 : WIDE.test(ch) ? 2 : 1);
const widthOf = (s: string) => { let n = 0; for (const ch of s) n += cells(ch); return n; };

/** A line by its columns: a wide character is followed by an empty one. */
function toCells(s: string): string[] {
  const out: string[] = [];
  for (const ch of s) {
    const w = cells(ch);
    if (!w && out.length) { out[out.length - 1] += ch; continue; }
    out.push(ch);
    if (w === 2) out.push('');
  }
  return out;
}

/** Holds back a terminal code that a chunk ends in the middle of, until the rest of it comes. */
export class WholeCodes {
  private rest = '';
  take(text: string): string {
    const all = this.rest + text;
    const at = PARTIAL.exec(all);
    // An escape that never ends is no code.
    if (!at || all.length - at.index > 2000) { this.rest = ''; return all; }
    this.rest = all.slice(at.index);
    return all.slice(0, at.index);
  }
}

/**
 * A run's output as it stands, with the place the next character goes. `breaks` counts the line breaks of all of it,
 * past what is kept, so it is also the number of the last line.
 */
export class RunScreen {
  out = '';
  breaks = 0;
  /** Lines the cursor is above the last one, and its column; null: at the end of its line. */
  private up = 0;
  private col: number | null = null;
  constructor(private max: number) {}

  /** The number of the line the next character goes on. */
  get line() { return this.breaks - this.up; }
  /** A program drew over its output: a menu, not only lines. */
  moved = false;

  /** Adds what a program printed. `moves`: it may have a terminal, so its cursor codes count. */
  write(text: string, moves = false) {
    if (moves && (this.up || this.col !== null || MOVES.test(text))) { this.draw(text); return; }
    this.out = appendOutput(this.out, text, this.max);
    // Counted as kept: without terminal codes, with "\r\n" and "\r" as one break.
    this.breaks += (appendOutput('', text, Infinity).match(/\n/g) ?? []).length;
  }

  /** Changes the last lines without moving the cursor's line (what must not be shown, shellInput.ts). */
  edit(fn: (tail: string) => string) {
    const cut = this.tailAt();
    const tail = this.out.slice(cut);
    const now = fn(tail);
    if (now !== tail) this.out = this.out.slice(0, cut) + now;
  }

  private tailAt(): number {
    let at = this.out.length;
    for (let i = 0; i < REACH && at > 0; i++) at = this.out.lastIndexOf('\n', at - 1);
    return at <= 0 ? 0 : at + 1;
  }

  private draw(text: string) {
    const cut = this.tailAt();
    const lines = this.out.slice(cut).split('\n').map(toCells);
    const before = lines.length;
    let row = Math.max(0, lines.length - 1 - this.up);
    let col = this.col ?? lines[row].length;
    const to = (r: number) => { while (lines.length <= r) lines.push([]); row = Math.max(0, r); };
    for (const m of text.matchAll(TOKEN)) {
      const [tok, args, code] = m;
      if (code !== undefined) {
        const n = Math.max(1, parseInt(args, 10) || 1);
        const mode = parseInt(args, 10) || 0;
        if (code === 'A' || code === 'F') { row = Math.max(0, row - n); if (code === 'F') col = 0; this.moved = true; }
        else if (code === 'B' || code === 'E') { to(Math.min(row + n, Math.max(row, lines.length - 1))); if (code === 'E') col = 0; }
        else if (code === 'C') col += n;
        else if (code === 'D') col = Math.max(0, col - n);
        else if (code === 'G') col = n - 1;
        else if (code === 'K') {
          if (mode === 0) lines[row].length = Math.min(lines[row].length, col);
          else if (mode === 2) lines[row] = [];
          else for (let i = 0; i < Math.min(col, lines[row].length); i++) lines[row][i] = ' ';
        } else if (code === 'J' && mode === 0) { lines[row].length = Math.min(lines[row].length, col); lines.length = row + 1; }
        continue;
      }
      if (tok === '\n') { to(row + 1); col = 0; continue; }
      if (tok === '\r') { col = 0; continue; }
      if (tok === '\b') { col = Math.max(0, col - 1); continue; }
      if (tok === '\t') { col += 8 - (col % 8); continue; }
      if (tok < ' ' || tok[0] === '\u001b' || tok === '\u007f') continue;
      const line = lines[row];
      for (const ch of tok) {
        const w = cells(ch);
        while (line.length < col) line.push(' ');
        if (!w) { if (col) line[col - 1] += ch; continue; }
        // Half of a wide character that is drawn over leaves a blank.
        if (line[col] === '' && col) line[col - 1] = ' ';
        line[col] = ch;
        if (w === 2) line[col + 1] = '';
        else if (line[col + 1] === '') line[col + 1] = ' ';
        col += w;
      }
    }
    // A screen is wiped with blanks: they are no text, but for those a question ends with.
    lines.forEach((l, i) => { const keep = i === row && i === lines.length - 1 && l.some((ch) => ch.trim()) ? col : 0; while (l.length > keep && l[l.length - 1] === ' ') l.pop(); });
    // The cursor stands past the text: the blanks before it are the end of a question ("Name: ").
    if (row === lines.length - 1 && lines[row].length) while (lines[row].length < col) lines[row].push(' ');
    this.up = lines.length - 1 - row;
    this.col = !this.up && col === lines[row].length ? null : col;
    this.breaks += lines.length - before;
    this.out = appendOutput(this.out.slice(0, cut) + lines.map((l) => l.join('')).join('\n'), '', this.max);
  }
}

/**
 * What a pseudo terminal itself shows, as text for RunScreen: the echo of what is typed, and what programs write to the
 * terminal past their own output (git asking for a name). Windows draws it as a screen, at rows and columns of its own,
 * so those are turned into steps from where the last character went. `whole`: all of the run's output comes this way, so
 * it may also go back up; else a step up would land in lines the terminal knows nothing of.
 */
export class TtyText {
  private r = 0;
  private c = 0;
  private codes = new WholeCodes();
  constructor(private rows: number, private cols: number, private whole: boolean) {}

  take(chunk: string): string {
    let out = '';
    for (const m of this.codes.take(chunk).matchAll(TOKEN)) {
      const [tok, args, code] = m;
      if (code !== undefined) {
        if (args.startsWith('?') || args.startsWith('<') || args.startsWith('>')) continue;
        const [a, b] = args.split(';').map((x) => parseInt(x, 10));
        const n = Math.max(1, a || 1);
        if (code === 'H' || code === 'f') out += this.go(n - 1, Math.max(1, b || 1) - 1);
        else if (code === 'A') out += this.go(Math.max(0, this.r - n), this.c);
        else if (code === 'B') out += this.go(Math.min(this.rows - 1, this.r + n), this.c);
        else if (code === 'C') out += this.go(this.r, this.c + n);
        else if (code === 'D') out += this.go(this.r, Math.max(0, this.c - n));
        else if (code === 'G') out += this.go(this.r, n - 1);
        else if (code === 'K') out += tok;
        else if (code === 'J' && this.whole) {
          if (!a) out += tok;
          else if (a === 2) { const [r, c] = [this.r, this.c]; out += `${this.go(0, 0)}\u001b[J${this.go(r, c)}`; }
        }
        continue;
      }
      if (tok === '\n') { out += '\n'; this.r = Math.min(this.rows - 1, this.r + 1); if (this.c) out += `\u001b[${this.c + 1}G`; continue; }
      if (tok === '\r') { if (this.c) out += '\u001b[1G'; this.c = 0; continue; }
      if (tok === '\b') { out += this.go(this.r, Math.max(0, this.c - 1)); continue; }
      if (tok === '\t') { out += this.go(this.r, this.c + 8 - (this.c % 8)); continue; }
      if (tok < ' ' || tok[0] === '\u001b' || tok === '\u007f') continue;
      out += tok;
      this.c += widthOf(tok);
      while (this.c > this.cols) { this.c -= this.cols; this.r = Math.min(this.rows - 1, this.r + 1); }
    }
    // A break needs no step to the first column before it.
    return out.replace(/(?:\u001b\[1G)+\n/g, '\n');
  }

  private go(r: number, c: number): string {
    const dr = r - this.r;
    const dc = c - this.c;
    if (dr < 0 && !this.whole) { this.r = r; this.c = c; return ''; }
    this.r = r;
    this.c = c;
    if (dr > 0) return `${'\n'.repeat(dr)}${c ? `\u001b[${c + 1}G` : ''}`;
    if (dr < 0) return `\u001b[${-dr}A\u001b[${c + 1}G`;
    if (!dc) return '';
    return dc > 0 ? `\u001b[${dc}C` : `\u001b[${-dc}D`;
  }
}
