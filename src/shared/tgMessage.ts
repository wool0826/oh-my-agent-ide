// Telegram messages as cards (option 3A of the T-0203 mock-up): an icon and a bold title, a line of short facts in
// italics, and the body in a quote that folds when it is long. Everything here is Telegram HTML (parse_mode HTML):
// text from Workers, tasks and the Dispatcher is escaped, so it can never add a tag or hide one address behind
// another; the only tags are the ones built here. Limits count the text Telegram shows (tags left out, entities as
// one character), and every cut closes the tags it leaves open. Pure: remoteNotice.ts, remoteChat.ts and the bridge
// build their messages with it.
import type { Say } from './askWhy';
import type { TgButton } from './remoteDecision';
import { linkUrl } from './linkify';

/** Telegram's limits: a message's text, and a caption under a file. */
export const TG_TEXT_MAX = 4096;
export const TG_CAPTION_MAX = 1024;
/** A quote folds (expandable) past this many lines or characters. */
export const QUOTE_LINES = 5;
export const QUOTE_CHARS = 300;
/** Links under a message as buttons, at most; more go in the text as a list. */
export const LINK_BUTTONS = 3;
const LINK_LIST_MAX = 10;

/** Text as Telegram HTML: the three characters it reads as markup, and quotes for attribute values. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"' };
function unesc(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|#\d+|#x[0-9a-f]+);/gi, (_m, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()];
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** An entity's length as Telegram counts it: one, or two for a character past U+FFFF. */
function entityLength(e: string): number {
  if (e[1] !== '#') return 1;
  const code = e[2] === 'x' || e[2] === 'X' ? parseInt(e.slice(3, -1), 16) : Number(e.slice(2, -1));
  return code > 0xffff ? 2 : 1;
}

type Tok = { k: 'open' | 'close'; raw: string; name: string } | { k: 'text'; raw: string; n: number };

/** Tags, entities and characters (an emoji's surrogate pair is one, counted as two as Telegram does). */
function tokens(html: string): Tok[] {
  const out: Tok[] = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)[^<>]*>|&(?:lt|gt|amp|quot|#\d+|#x[0-9a-fA-F]+);|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S]/g;
  for (const m of html.matchAll(re)) {
    const raw = m[0];
    if (m[2]) out.push({ k: m[1] ? 'close' : 'open', raw, name: m[2].toLowerCase() });
    else out.push({ k: 'text', raw, n: raw[0] === '&' && raw.length > 1 ? entityLength(raw) : raw.length });
  }
  return out;
}

/** What the message shows: tags left out, entities read. */
export function plainOf(html: string): string {
  return unesc(html.replace(/<\/?[a-zA-Z][\w-]*[^<>]*>/g, ''));
}

/** The length Telegram checks against its limits. */
export function plainLength(html: string): number {
  let n = 0;
  for (const t of tokens(html)) if (t.k === 'text') n += t.n;
  return n;
}

const closeTag = (t: Tok) => `</${(t as { name: string }).name}>`;

/** Tags open after `body`, starting from `open`. */
function openAfter(open: Tok[], body: Tok[]): Tok[] {
  const stack = [...open];
  for (const t of body) {
    if (t.k === 'open') stack.push(t);
    else if (t.k === 'close') {
      const i = stack.map((x) => (x as { name: string }).name).lastIndexOf(t.name);
      if (i >= 0) stack.splice(i);
    }
  }
  return stack;
}

/** One part: the tags open before it again, its tokens without trailing space or empty tags, `more`, and every tag closed. */
function renderPart(open: Tok[], body: Tok[], more = ''): string {
  const stack = openAfter(open, body);
  let end = body.length;
  let dangling = 0;
  for (;;) {
    const t = body[end - 1];
    if (!t || end <= 0) break;
    if (t.k === 'text' && /^\s$/.test(t.raw)) end--;
    else if (t.k === 'open') { end--; dangling++; } else break;
  }
  const shut = stack.slice(0, stack.length - dangling).reverse().map(closeTag).join('');
  return open.map((t) => t.raw).join('') + body.slice(0, end).map((t) => t.raw).join('') + more + shut;
}

/** `html` cut to at most `max` shown characters, ending in `more`, with every tag it leaves open closed. */
export function cutHtml(html: string, max: number, more = '…'): string {
  if (plainLength(html) <= max) return html;
  const toks = tokens(html);
  const room = Math.max(0, max - more.length);
  let n = 0;
  let i = 0;
  for (; i < toks.length; i++) {
    const t = toks[i];
    if (t.k !== 'text') continue;
    if (n + t.n > room) break;
    n += t.n;
  }
  return renderPart([], toks.slice(0, i), more);
}

/**
 * Long HTML in at most `parts` messages of at most `max` shown characters each: cut at a line break, else a space,
 * in the second half of a part, else where it is full. Tags open at a cut are closed there and opened again at the
 * start of the next part. What does not fit ends the last part with a line of `more`.
 */
export function splitHtml(html: string, max = TG_TEXT_MAX, parts = 3, more = '…'): string[] {
  const text = html.trim();
  if (!text) return [];
  if (plainLength(text) <= max) return [text];
  const toks = tokens(text);
  const out: string[] = [];
  let open: Tok[] = [];
  let i = 0;
  while (i < toks.length && out.length < parts) {
    // A part starts with no space, and with no tag that closes at once.
    for (;;) {
      const t = toks[i];
      if (t?.k === 'text' && /^\s$/.test(t.raw)) i++;
      else if (t?.k === 'close' && open.length && (open[open.length - 1] as { name: string }).name === t.name) { open = open.slice(0, -1); i++; } else break;
    }
    if (i >= toks.length) break;
    const last = out.length === parts - 1;
    const room = last ? max - more.length - 1 : max;
    let n = 0, j = i, brk = -1, space = -1;
    for (; j < toks.length; j++) {
      const t = toks[j];
      if (t.k !== 'text') continue;
      if (n + t.n > room) break;
      n += t.n;
      if (n > room / 2) { if (t.raw === '\n') brk = j; else if (t.raw === ' ') space = j; }
    }
    const done = j >= toks.length;
    const cut = done ? toks.length : brk >= 0 ? brk : space >= 0 ? space : j;
    const body = toks.slice(i, cut);
    const rest = !done && last;
    out.push(renderPart(open, body, rest ? `\n${more}` : ''));
    open = openAfter(open, body);
    i = cut;
  }
  return out.filter((p) => plainOf(p).trim());
}

/** `s` cut to `max` characters with "…", never through an emoji. */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  let at = Math.max(0, max - 1);
  const c = s.charCodeAt(at - 1);
  if (c >= 0xd800 && c <= 0xdbff) at--;
  return `${s.slice(0, at).trimEnd()}…`;
}

const oneLine = (s: string, max: number) => clip(s.replace(/\s+/g, ' ').trim(), max);

/** A task id as a Telegram hashtag (`T-0199` → `#T0199`), so the phone finds a task's messages with one tap. */
export function taskTag(id: string): string {
  const tag = id.replace(/[^\p{L}\p{N}_]/gu, '');
  return tag ? `#${tag}` : '';
}

export interface Card {
  /** An emoji for the state (✅ done, ❌ failed, 🟡 waits on the user…). */
  icon?: string;
  /** Plain text, bold. */
  title: string;
  /** Short facts under the title, in italics, joined with " · "; empty ones are left out. */
  meta?: (string | null | undefined | false)[];
  /** Plain text in a quote, folded past QUOTE_LINES or QUOTE_CHARS (or always, with `fold`), cut to what fits. */
  quote?: string | null;
  fold?: boolean;
  /** Lines of HTML built by the caller from escaped parts (a list), after the title. */
  rows?: string[];
  /** A last line of HTML built by the caller (a decision's answer). */
  end?: string | null;
  /** Plain text in italics at the very end (when it was told). */
  foot?: string | null;
  /** The limit the card is fitted to: a message, or a caption. */
  max?: number;
}

/** A card as Telegram HTML, never past its limit: the quote gives way first, then the whole is cut. */
export function card(c: Card): string {
  const max = c.max ?? TG_TEXT_MAX;
  const meta = (c.meta ?? []).filter((x): x is string => !!x && !!x.trim()).map((x) => oneLine(x, 120));
  const head = [`${c.icon ? `${c.icon} ` : ''}<b>${esc(oneLine(c.title, 200) || '·')}</b>`];
  if (meta.length) head.push(`<i>${esc(meta.join(' · '))}</i>`);
  head.push(...(c.rows ?? []).filter(Boolean));
  const tail: string[] = [];
  if (c.end) tail.push(c.end);
  if (c.foot?.trim()) tail.push(`<i>${esc(oneLine(c.foot, 120))}</i>`);
  const parts = [...head];
  const quote = (c.quote ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (quote) {
    // What the rest shows, and a line break on each side of the quote.
    const room = max - plainLength([...head, ...tail].join('\n')) - 2;
    if (room >= 20) {
      const body = clip(quote, room);
      const fold = c.fold || body.split('\n').length > QUOTE_LINES || body.length > QUOTE_CHARS;
      parts.push(`<blockquote${fold ? ' expandable' : ''}>${esc(body)}</blockquote>`);
    }
  }
  parts.push(...tail);
  return cutHtml(parts.join('\n'), max);
}

/** One of the bot's own short answers: escaped, with an icon when it has one. */
export function note(text: string, icon?: string): string {
  return `${icon ? `${icon} ` : ''}${esc(text)}`;
}

/** A link that may go under a message: http(s) only, no spaces or quotes, not absurdly long. Else null. */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u || u.length > 2048 || /[\s"<>\\]/.test(u)) return null;
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? u : null;
  } catch { return null; }
}

/** A PR's number as "PR #271", or null for anything that is not a PR's address. */
export function prLabel(say: Say, u: string | null | undefined): string | null {
  const n = u?.match(/\/pull\/(\d+)/)?.[1];
  return n ? say('noti.pr', { n }) : null;
}

/** What a link is called on its button: the PR or issue, an artifact, else its site. */
export function linkLabel(say: Say, u: string): string {
  const pr = prLabel(say, u);
  if (pr) return pr;
  const issue = u.match(/^https?:\/\/[^/]+\/[^/]+\/[^/]+\/issues\/(\d+)(?:[/?#]|$)/)?.[1];
  if (issue) return say('tg.l.issue', { n: issue });
  if (/^https:\/\/claude\.ai\/(code\/)?artifact\//.test(u)) return say('tg.l.artifact');
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; }
}

/**
 * Links under a message: up to LINK_BUTTONS as one row of buttons, more as a list of links in the text. Each one is
 * named after its own address, never after words from a Worker, also when it is kept as "[title](address)". Unsafe or
 * repeated links are left out.
 */
export function linkParts(say: Say, urls: readonly (string | null | undefined)[]): { buttons: TgButton[][]; rows: string[] } {
  const list = [...new Set(urls.map((u) => safeUrl(u && linkUrl(u))).filter((u): u is string => !!u))];
  if (!list.length) return { buttons: [], rows: [] };
  const seen = new Map<string, number>();
  const named = list.map((u) => {
    const base = linkLabel(say, u);
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    return { url: u, text: k > 1 ? `${base} ${k}` : base };
  });
  if (named.length <= LINK_BUTTONS) return { buttons: [named.map((b) => ({ text: b.text, url: b.url }))], rows: [] };
  return { buttons: [], rows: named.slice(0, LINK_LIST_MAX).map((b) => `• <a href="${esc(b.url)}">${esc(b.text)}</a>`) };
}

/**
 * The Dispatcher's Markdown as Telegram HTML: **bold**, `code`, headings as bold lines, list marks as bullets, and
 * [words](address) as the words and the address, so the address always shows. Everything else is text.
 */
export function mdHtml(text: string): string {
  return text.split('\n').map((raw) => {
    const l = raw.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)');
    const h = l.match(/^\s{0,3}#{1,6}\s+(.*)$/);
    if (h) return `<b>${esc(h[1].replace(/\*\*|`/g, '').trim())}</b>`;
    const item = l.replace(/^(\s*)[-*+]\s+/, '$1• ');
    return item.split(/(`[^`\n]+`)/).map((seg) => {
      if (/^`[^`\n]+`$/.test(seg)) return `<code>${esc(seg.slice(1, -1))}</code>`;
      return seg.split(/(\*\*[^*\n]+?\*\*)/).map((s) => (/^\*\*[^*\n]+\*\*$/.test(s) ? `<b>${esc(s.slice(2, -2))}</b>` : esc(s))).join('');
    }).join('');
  }).join('\n');
}

/** A Dispatcher answer past this many characters or lines goes folded, with its first paragraph above the fold. */
export const LONG_REPLY = 1200;
const LONG_LINES = 15;
const LEAD_MAX = 400;

/** A Dispatcher answer: as it is when short; when long, its opening paragraph and the rest in a folded quote. */
export function replyHtml(text: string): string {
  const t = text.trim();
  if (t.length <= LONG_REPLY && t.split('\n').length <= LONG_LINES) return mdHtml(t);
  const brk = t.indexOf('\n\n');
  const lead = brk > 0 && brk <= LEAD_MAX ? t.slice(0, brk) : '';
  const rest = lead ? t.slice(brk + 2) : t;
  return `${lead ? `${mdHtml(lead)}\n` : ''}<blockquote expandable>${mdHtml(rest)}</blockquote>`;
}

/** The parts of one message as they go: split to fit, each after the first marked "2/3" at its end. */
export function messageParts(html: string, max = TG_TEXT_MAX, parts = 3): string[] {
  const one = splitHtml(html, max, parts);
  if (one.length <= 1) return one;
  // Room for the mark: "\n" and "n/m" shown.
  const list = splitHtml(html, max - 8, parts);
  return list.map((p, i) => `${p}\n<i>${i + 1}/${list.length}</i>`);
}

/**
 * Telegram HTML checked as Telegram would: only its tags, each closed in order, `a` with an http(s) href, entities
 * it knows. The reason it would refuse it, or null. Tests and the e2e stand-in use it.
 */
export function htmlProblem(html: string): string | null {
  const allowed = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'a', 'code', 'pre', 'blockquote', 'tg-spoiler', 'span']);
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([^\s<>/]*)([^<>]*)>|&([^;\s]{0,10});?|<|>/g)) {
    if (m[0] === '<' || m[0] === '>') return `unescaped ${m[0]}`;
    if (m[0][0] === '&') {
      if (!/^&(lt|gt|amp|quot|#\d+|#x[0-9a-f]+);$/i.test(m[0])) return `bad entity ${m[0]}`;
      const num = m[0][1] === '#' ? (/x/i.test(m[0][2]) ? parseInt(m[0].slice(3, -1), 16) : Number(m[0].slice(2, -1))) : 1;
      if (!(num > 0 && num <= 0x10ffff)) return `bad entity ${m[0]}`;
      continue;
    }
    const name = m[2].toLowerCase();
    if (!allowed.has(name)) return `unsupported tag ${name}`;
    if (m[1]) {
      if (stack.pop() !== name) return `unexpected </${name}>`;
      continue;
    }
    const attrs = m[3].trim();
    if (name === 'a' && !/^href="https?:\/\/[^"]+"$/.test(attrs)) return 'bad link';
    if (name === 'blockquote' && attrs && attrs !== 'expandable') return 'bad blockquote';
    if (name === 'span' && attrs !== 'class="tg-spoiler"') return 'bad span';
    if (name !== 'a' && name !== 'blockquote' && name !== 'span' && attrs) return `attributes on ${name}`;
    if (name === 'blockquote' && stack.includes('blockquote')) return 'nested blockquote';
    if (stack.includes('code') || (stack.includes('pre') && name !== 'code')) return `${name} inside code`;
    stack.push(name);
  }
  return stack.length ? `unclosed <${stack[stack.length - 1]}>` : null;
}
