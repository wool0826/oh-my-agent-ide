// How the file viewer draws a JSON, YAML or plain text file (T-0507): escaped HTML with the app's syntax colours
// (the hl-* classes of the diff and code blocks), nothing run. JSON is read by a small parser of its own that keeps
// each value as written (a long number keeps its digits) and draws a tree that folds; YAML is coloured line by line,
// never parsed, so no tag of its runs. A diff is drawn with the chat's diff rows (ui/chatDiff.ts).

import { escHtml } from './markdown';

/* ---------- JSON ---------- */

type JNode =
  | { t: 'v'; cls: string; raw: string }
  | { t: 'o' | 'a'; items: { key?: string; v: JNode }[] };

/** Where a JSON text stops being JSON: 1-based line and column. */
export interface JsonError { line: number; col: number }

/** Nesting past this is not read (the parser recurses); such a file shows as text. */
const JSON_DEPTH = 200;

class Bad extends Error { constructor(readonly at: number) { super('json'); } }
/** Nested past JSON_DEPTH: JSON, but not drawn as a tree. */
class Deep extends Error { constructor() { super('deep'); } }
const ESC = /\\(?:["\\/bfnrt]|u[\da-fA-F]{4})/y;

const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

function parseJson(s: string): JNode {
  let i = 0;
  const ws = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++; };
  const str = (): string => {
    const a = i++;
    while (i < s.length) {
      const c = s[i];
      if (c === '\\') {
        ESC.lastIndex = i;
        if (!ESC.test(s)) throw new Bad(i + 1);
        i = ESC.lastIndex;
        continue;
      }
      if (c === '"') return s.slice(a, ++i);
      if (c < ' ') throw new Bad(i);
      i++;
    }
    throw new Bad(s.length);
  };
  const value = (depth: number): JNode => {
    ws();
    if (depth > JSON_DEPTH) throw new Deep();
    const c = s[i];
    if (c === '{' || c === '[') {
      const obj = c === '{';
      const close = obj ? '}' : ']';
      const items: { key?: string; v: JNode }[] = [];
      i++;
      ws();
      if (s[i] === close) { i++; return { t: obj ? 'o' : 'a', items }; }
      for (;;) {
        let key: string | undefined;
        if (obj) {
          ws();
          if (s[i] !== '"') throw new Bad(i);
          key = str();
          ws();
          if (s[i] !== ':') throw new Bad(i);
          i++;
        }
        items.push({ key, v: value(depth + 1) });
        ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === close) { i++; return { t: obj ? 'o' : 'a', items }; }
        throw new Bad(i);
      }
    }
    if (c === '"') return { t: 'v', cls: 'hl-str', raw: str() };
    for (const w of ['true', 'false', 'null']) if (s.startsWith(w, i)) { i += w.length; return { t: 'v', cls: 'hl-kw', raw: w }; }
    NUM.lastIndex = i;
    const m = NUM.exec(s);
    if (m) { i += m[0].length; return { t: 'v', cls: 'hl-num', raw: m[0] }; }
    throw new Bad(i);
  };
  const v = value(0);
  ws();
  if (i < s.length) throw new Bad(i);
  return v;
}

/** A container this deep or deeper, or with more items than JSON_OPEN_ITEMS, starts folded; the top one never does. */
export const JSON_OPEN_DEPTH = 3;
export const JSON_OPEN_ITEMS = 100;

/** Items of a long list in one group: a group far from the screen is neither styled nor laid out (T-0878). */
export const JSON_GROUP = 25;

/** A drawn value and the lines it takes as it starts, folded or not. */
interface Drawn { html: string; rows: number }

/** The parts one after another; more than JSON_GROUP of them in groups, each with its lines for its height until it is drawn. */
function grouped(parts: readonly Drawn[]): string {
  if (parts.length <= JSON_GROUP) return parts.map((p) => p.html).join('');
  let out = '';
  for (let i = 0; i < parts.length; i += JSON_GROUP) {
    const g = parts.slice(i, i + JSON_GROUP);
    out += `<div class="j-g" style="--n: ${g.reduce((n, p) => n + p.rows, 0)}">${g.map((p) => p.html).join('')}</div>`;
  }
  return out;
}

function nodeHtml(n: JNode, key: string | undefined, tail: string, depth: number, ids: { n: number }): Drawn {
  const k = key === undefined ? '' : `<span class="hl-fn">${escHtml(key)}</span>: `;
  if (n.t === 'v') return { html: `<div class="j-r">${k}<span class="${n.cls}">${escHtml(n.raw)}</span>${tail}</div>`, rows: 1 };
  const [o, c] = n.t === 'o' ? ['{', '}'] : ['[', ']'];
  if (!n.items.length) return { html: `<div class="j-r">${k}${o}${c}${tail}</div>`, rows: 1 };
  const open = depth === 0 || (depth < JSON_OPEN_DEPTH && n.items.length <= JSON_OPEN_ITEMS);
  const last = n.items.length - 1;
  const id = ids.n++;
  const kids = n.items.map((it, i) => nodeHtml(it.v, it.key, i < last ? ',' : '', depth + 1, ids));
  const html = `<details class="j-r" data-j="${id}"${open ? ' open' : ''}><summary>${k}${o}<span class="j-more">…${n.items.length}${c}${tail}</span></summary><div class="j-in">${grouped(kids)}</div><div class="j-end">${c}${tail}</div></details>`;
  return { html, rows: open ? kids.reduce((x, p) => x + p.rows, 2) : 1 };
}

function lineCol(s: string, at: number, line0 = 0): JsonError {
  const before = s.slice(0, at);
  const nl = before.lastIndexOf('\n');
  return { line: line0 + before.split('\n').length, col: at - nl };
}

/**
 * A JSON file as a tree that folds: each value as written, keys, strings, numbers and true/false/null coloured.
 * `lines`: a .jsonl/.ndjson file, one value per line (blank lines skipped). Each object or array is numbered (data-j)
 * for jsonFolds. Not drawn: where it stops being JSON, or null for JSON nested too deep to draw.
 */
export function jsonHtml(text: string, lines = false): { html: string } | { error: JsonError | null } {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const ids = { n: 0 };
  const fail = (e: unknown, s: string, line0 = 0) => {
    if (e instanceof Deep) return { error: null };
    if (e instanceof Bad) return { error: lineCol(s, e.at, line0) };
    throw e;
  };
  if (!lines) {
    try { return { html: nodeHtml(parseJson(src), undefined, '', 0, ids).html }; }
    catch (e) { return fail(e, src); }
  }
  const out: Drawn[] = [];
  const rows = src.split('\n');
  for (let r = 0; r < rows.length; r++) {
    if (!rows[r].trim()) continue;
    try { const v = nodeHtml(parseJson(rows[r]), undefined, '', 1, ids); out.push({ html: `<div class="j-line">${v.html}</div>`, rows: v.rows }); }
    catch (e) { return fail(e, rows[r], r); }
  }
  return { html: grouped(out) };
}

/**
 * jsonHtml's tree with the folds the user opened or closed, by data-j. Without it the drawn `open` would come back
 * on the next draw after a click (ui/patch.ts puts a drawn attribute back then).
 */
export function jsonFolds(html: string, folds: ReadonlyMap<string, boolean>): string {
  if (!folds.size) return html;
  return html.replace(/<details class="j-r" data-j="(\d+)"( open)?>/g, (m, id: string) => {
    const open = folds.get(id);
    return open === undefined ? m : `<details class="j-r" data-j="${id}"${open ? ' open' : ''}>`;
  });
}

/** A JSON file larger than this is drawn as coloured lines, not as a tree (T-0558): a tree holds every value as elements. */
export const JSON_TREE_BYTES = 256 * 1024;

const J_TOK = /("(?:\\.|[^"\\])*"?)(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|\b(true|false|null)\b/g;

/**
 * JSON lines [from, to) coloured as the tree colours them, without reading the whole (T-0558): keys, strings, numbers,
 * true/false/null. A JSON string never spans lines, so each line is coloured on its own.
 */
export function jsonLinesHtml(lines: readonly string[], from: number, to: number): string {
  const out: string[] = [];
  for (let i = from; i < to; i++) {
    const s = lines[i];
    let h = '';
    let at = 0;
    J_TOK.lastIndex = 0;
    for (let m = J_TOK.exec(s); m; m = J_TOK.exec(s)) {
      h += escHtml(s.slice(at, m.index));
      const [, str, colon, num, kw] = m;
      if (str !== undefined) h += span(colon ? 'hl-fn' : 'hl-str', str) + escHtml(colon ?? '');
      else h += span(num !== undefined ? 'hl-num' : 'hl-kw', num ?? kw);
      at = J_TOK.lastIndex;
    }
    out.push(h + escHtml(s.slice(at)));
  }
  return out.join('\n');
}

/* ---------- YAML ---------- */

const span =(cls: string, s: string) => (s ? `<span class="${cls}">${escHtml(s)}</span>` : '');
const Y_WORD = /^(?:true|false|null|~)$/i;
const Y_NUM = /^[-+]?(?:\d[\d_]*(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|0x[\da-fA-F_]+|0o[0-7_]+|\.inf|\.nan)$/i;
// A value's tokens: blanks, a comment (only at the start or after a blank: a plain word keeps an inner #), quoted
// strings (also one left open on its line), an anchor or alias, a tag, flow punctuation, a plain word run.
const Y_TOK = /(\s+)|(#.*)|("(?:\\.|[^"\\])*"?)|('(?:''|[^'])*'?)|([&*][^\s,[\]{}]+)|(![^\s,[\]{}]*)|([[\]{},])|([^\s,[\]{}#](?:[^\s,[\]{}]|[ \t]+(?=[^\s#,[\]{}]))*)/y;
// A key: quoted, or a plain one up to the first ": " (or a colon at the end of the line). The blanks before its colon
// are split off in code: a group of them here backtracks over a long blank run with no colon.
const Y_KEY = /^("(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\s#'"[\]{},&*!|>%@`-][^#]*?|-[^\s#][^#]*?):(?=\s|$)/;
// A block scalar's start (| or >, with its chomping and indent), the lines below it being its text.
const Y_BLOCK = /^[|>][-+0-9]*\s*(?:#.*)?$/;

function yamlValue(s: string): string {
  let out = '';
  Y_TOK.lastIndex = 0;
  while (Y_TOK.lastIndex < s.length) {
    const at = Y_TOK.lastIndex;
    const m = Y_TOK.exec(s);
    if (!m) { out += escHtml(s.slice(at)); break; }
    const [t, blank, com, dq, sq, ref, tag, , word] = m;
    if (blank || m[7]) out += escHtml(t);
    else if (com) out += span('hl-com', com);
    else if (dq || sq) out += span('hl-str', t);
    else if (ref || tag) out += span('hl-kw', t);
    else if (word) out += span(Y_WORD.test(word) ? 'hl-kw' : Y_NUM.test(word) ? 'hl-num' : 'hl-str', word);
  }
  return out;
}

/**
 * A YAML file coloured line by line: keys, strings, numbers, true/false/null, comments, anchors, aliases and tags,
 * and the document markers (--- and ...). Nothing is parsed or run; text that is not YAML is still drawn as it reads.
 */
export function yamlHtml(text: string): string {
  const lines = String(text ?? '').split('\n');
  return yamlLinesHtml(lines, 0, lines.length).html;
}

/**
 * Lines [from, to) of a YAML file coloured as yamlHtml colours them, joined by line ends (T-0558: the viewer colours a
 * long file a chunk at a time). `block`: the indent of the block scalar the lines start in (-1 for none), which is
 * what each line hands the next; the one after `to` is returned with the colours.
 */
export function yamlLinesHtml(lines: readonly string[], from: number, to: number, block = -1): { html: string; block: number } {
  const st = { block };
  const out: string[] = [];
  for (let i = from; i < to; i++) out.push(yamlLine(lines[i], st, true));
  return { html: out.join('\n'), block: st.block };
}

/** The block scalar indent after lines [from, to), as yamlLinesHtml would return it, without colouring them. */
export function yamlBlockAfter(lines: readonly string[], from: number, to: number, block = -1): number {
  const st = { block };
  for (let i = from; i < to; i++) yamlLine(lines[i], st, false);
  return st.block;
}

/** One line coloured (or only read, without `paint`), with the block scalar it is in (st.block) moved on. */
function yamlLine(line: string, st: { block: number }, paint: boolean): string {
  const ind = /^ */.exec(line)![0].length;
  if (st.block >= 0) {
    if (!line.trim() || ind > st.block) return paint ? span('hl-str', line) : '';
    st.block = -1;
  }
  const doc = /^(?:---|\.\.\.)(?=\s|$)/.exec(line);
  if (doc) return paint ? span('hl-kw y-doc', doc[0]) + yamlValue(line.slice(3)) : '';
  if (line.startsWith('%')) return paint ? span('hl-com', line) : '';
  let out = paint ? escHtml(line.slice(0, ind)) : '';
  let rest = line.slice(ind);
  for (let d = /^-(?:[ \t]+|$)/.exec(rest); d; d = /^-(?:[ \t]+|$)/.exec(rest)) {
    if (paint) out += escHtml(d[0]);
    rest = rest.slice(d[0].length);
  }
  const key = Y_KEY.exec(rest);
  if (key) {
    if (paint) {
      const name = key[1].replace(/[ \t]+$/, '');
      out += `${span('hl-fn', name)}${escHtml(key[1].slice(name.length))}:`;
    }
    rest = rest.slice(key[0].length);
  }
  if (Y_BLOCK.test(rest.trim())) st.block = ind;
  return paint ? out + yamlValue(rest) : '';
}
