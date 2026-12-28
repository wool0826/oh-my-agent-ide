// A `gh api` command read as gh reads it (T-0603): the always-ask rules, the merge gate, Away mode and a report-only task
// each read it their own way before, and a method in a group of one-letter options (`-iX PUT`) got past all of them.

import { hostOf } from './prOwner';
import { unsaidOption } from './shellPaths';
import type { ShellCmd } from './shellWords';

export interface ApiCall {
  /** The method as gh works it out, in capitals. One with `$` in it is not known: it may be any (see methodIn). */
  method: string;
  /** The endpoint, without its host (and the `api/v3` a company server puts before it), query and outer slashes. */
  path: string;
  /** The GitHub host the call names, by a full URL or `--hostname`: null for none (the session's), `?` for one that cannot be read. */
  host: string | null;
  /** The fields it sends, `name=value`. */
  fields: string[];
  /** The body comes from a file or the input (`--input`). */
  input: boolean;
  /** Part of the endpoint is a variable or a substitution. */
  live: boolean;
  /** What it sends is not all among `fields`: a variable, a substitution, a file. */
  open: boolean;
}

/** gh api's one-letter options that take a value; `-i` takes none. */
const SHORT = 'XfFHqtp';
const LONG = new Set(['--method', '--field', '--raw-field', '--header', '--jq', '--template', '--preview', '--hostname', '--cache', '--input']);
/** `{-XPUT,repos/o/r}`: the shell makes words of it, an option among them. */
const OPTION_LIST = /^\{(?=[^{}\s]*\}$)(?=[^{}\s]*,)(?:[^{},\s]*,)*--?[A-Za-z][^{}\s]*\}$/;
/** A word that is all variable or substitution, so it may be several words with options among them. */
const ALL_LIVE = /^[$`%@][^/]*$/;

/**
 * The GitHub host of an API address: `api.github.com` is github.com's and `api.NAME.ghe.com` NAME.ghe.com's; another
 * server has its API under its own name. `?` for one that is not written out, and for one with a port, which may be
 * another server of that name.
 */
function apiHost(authority: string): string {
  const m = /^(?:[\w.:-]*@)?([\w.-]+)$/.exec(authority);
  return m ? hostOf(m[1]).replace(/^api\.(github\.com|[\w-]+\.ghe\.com)$/, '$1') : '?';
}

/**
 * The call of a `gh api` command, or null when the command is not one. `hidden`: the line keeps an option in a variable
 * (hidesOption), so an endpoint that is all variable may hold the method too.
 */
export function ghApi(c: ShellCmd, hidden = false): ApiCall | null {
  if (c.prog !== 'gh') return null;
  let i = 0;
  while (i < c.args.length && c.args[i].startsWith('-')) i += /^(-R|--repo|--hostname)$/.test(c.args[i]) ? 2 : 1;
  if (c.args[i]?.toLowerCase() !== 'api') return null;
  const args = c.args.flatMap((w, at) => {
    if (at <= i) return [];
    const live = !!c.live?.includes(at) || (!!c.slot && w.includes(c.slot));
    return OPTION_LIST.test(w) ? w.slice(1, -1).split(',').map((x) => ({ w: x, live })) : [{ w, live }];
  });
  // `… | xargs gh api`: the words after the last one are not in the line.
  const more = !!c.fed && !c.slot;
  const words: { w: string; live: boolean }[] = [];
  const fields: string[] = [];
  let method = '', host: string | null = null, input = false, unsaid = false, open = more;
  for (let k = 0; k < args.length; k++) {
    const { w, live } = args[k];
    if (unsaidOption(w, live, SHORT)) { unsaid = true; continue; }
    if (!w.startsWith('-') || w === '-') { words.push(args[k]); continue; }
    let name = w, value: string | null = null, from = live;
    if (w.startsWith('--')) {
      const eq = w.indexOf('=');
      if (eq > 0) { name = w.slice(0, eq); value = w.slice(eq + 1); }
      if (!LONG.has(name)) continue;
    } else {
      // A group such as `-iX`: its first letter that takes a value takes the rest of the word, or the next word.
      const at = [...w].findIndex((x, n) => n > 0 && SHORT.includes(x));
      if (at < 0) continue;
      name = `-${w[at]}`;
      if (at < w.length - 1) value = w.slice(at + 1).replace(/^=/, '');
    }
    if (value === null) { k++; value = args[k]?.w ?? ''; from = !!args[k]?.live; }
    if (name === '-X' || name === '--method') method = from ? '$' : value;
    else if (name === '--hostname') host = from ? '?' : apiHost(value);
    else if (name === '--input') { input = true; open = true; }
    else if (/^(-f|-F|--field|--raw-field)$/.test(name)) { fields.push(value); if (from || /^[^=]*=@/.test(value)) open = true; }
  }
  if (more) words.push({ w: '$', live: true });
  const end = words.find((x) => !x.live) ?? words[0] ?? { w: '', live: false };
  // gh takes one endpoint: a second word, one of them a variable, is an option the line does not show.
  if (unsaid || words.some((x) => x.live && (words.length > 1 || (hidden && ALL_LIVE.test(x.w))))) method = '$';
  const url = /^https?:\/\/([^/]+)\//i.exec(end.w);
  const at = url ? end.w.slice(url[0].length).replace(/^\/*api\/(?:v3\/+|(?=graphql\b))/i, '') : end.w;
  return {
    method: (method || (fields.length || input ? 'POST' : 'GET')).toUpperCase(),
    path: at.replace(/^\/+/, '').replace(/[?#].*$/, '').replace(/\/+$/, ''),
    host: url ? apiHost(url[1]) : host,
    fields, input, live: end.live, open,
  };
}

/** The call's method is one of `methods`, or may be: the line does not say it. */
export const methodIn = (a: ApiCall, ...methods: string[]) => methods.includes(a.method) || /[$`%]/.test(a.method);
