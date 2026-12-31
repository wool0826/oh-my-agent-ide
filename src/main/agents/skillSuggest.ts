import fs from 'node:fs';
import path from 'node:path';
import { automations } from '../automations';
import { fakeMode } from '../fake';
import { helperQuery, type HelperAsk } from '../helperQuery';
import { langName, t } from '../i18n';
import { log } from '../log';
import { helperMemoryDigest } from '../memory';
import { paths } from '../paths';
import { loadSettings } from '../settings';
import { listSkills, personalDir, readDir } from '../skills';
import { store } from '../store';
import { nowIso, uid } from '../util';
import { recall } from './memorySuggest';
import { skillName } from '../../shared/skillPr';
import { answered, asksOf, checked, KIND_SCHEMA, kindPrompt, likelyKind, mayCheck, nameWords, noSkillSuggest, pickOffer, RULE, savedSkill, type Known } from '../../shared/skillSuggest';
import { SUGGEST_TIMEOUT_MS } from '../../shared/timeLimit';
import type { ChatItem, SkillOffer } from '../../shared/types';

/**
 * "Save as a skill?" cards (T-0875). A message the user sends is compared on this PC with those of the last weeks; only
 * when enough of them look alike does the helper model judge them, behind the Dispatcher's turn. The rules are in
 * shared/skillSuggest.ts. No skill is written before the user saves the draft.
 */

const state = () => (store.data.skillSuggest ??= noSkillSuggest());

/** A check is under way: messages sent meanwhile are not looked at, but count for the next one. */
let busy = false;

/** A message of the user's was sent (Dispatcher.send). */
export function noteRequest(item: ChatItem) {
  if (!fakeMode()) void checkRequest(item);
}

export async function checkRequest(item: ChatItem, ask?: HelperAsk, limitMs = SUGGEST_TIMEOUT_MS) {
  if (busy || !loadSettings().skillSuggest || !mayCheck(state()) || !asksOf(item).length) return;
  busy = true;
  try {
    const all = (await store.chatSince(Date.now() - RULE.days * 86_400_000)).flatMap(asksOf);
    const kind = likelyKind(all, item.id, state(), nameWords(store.data.repos.map((r) => r.name)));
    if (!kind) return;
    const known = whatIsKnown(kind.asks.map((a) => a.text).join('\n'));
    const offers = state().offers;
    const out = await helperQuery({ name: 'repeated request check', prompt: kindPrompt(kind.asks, known, offers, langName()), limitMs, ask, schema: KIND_SCHEMA });
    // Without an answer the group may be asked about again; the try still counts for the day.
    store.data.skillSuggest = checked(state(), out ? kind.msgs : []);
    const card = pickOffer(out, kind.asks, known, offers);
    log.info(`repeated requests: ${kind.msgs.length} alike, ${card ? `offered ${card.name}` : 'nothing offered'}`);
    if (card && loadSettings().skillSuggest) addOffer(card);
    else store.changed();
  } catch (e) {
    log.warn('repeated request check failed', (e as Error).message);
  } finally {
    busy = false;
  }
}

/** The skills there are, the app's own among them, and what else may keep a kind of work. */
function whatIsKnown(text: string): Known {
  const own = readDir(path.join(paths().plugin, 'skills'), { source: 'personal' });
  const listed = listSkills();
  return {
    skills: [...listed, ...own.filter((s) => !listed.some((x) => x.name === s.name))],
    automations: automations.list().map((a) => a.title),
    scripts: (store.data.scripts ?? []).map((s) => s.name),
    memory: [helperMemoryDigest(null, text, 3000), ...recall(text, null).map((h) => `- ${h.text}`)].filter(Boolean).join('\n'),
  };
}

export function addOffer(card: Omit<SkillOffer, 'id' | 'createdAt' | 'status'>) {
  const s = state();
  store.data.skillSuggest = { ...s, offers: [...s.offers, { ...card, id: uid(), status: 'pending', createdAt: nowIso() }] };
  store.changed();
}

const pending = (id: string) => state().offers.find((o) => o.id === id && o.status === 'pending');

export function closeOffer(id: string, status: 'saved' | 'dismissed') {
  if (!pending(id)) return;
  store.data.skillSuggest = answered(state(), id, status);
  store.changed();
}

/** The name and the text the user saves, checked. Throws what is wrong with them. */
export function offerToSave(id: string, rawName: string, md: string): { name: string; md: string } {
  if (!pending(id)) throw new Error(t('err.noItem'));
  const name = skillName(rawName);
  if (!name) throw new Error(t('err.skillName'));
  const text = savedSkill(md, name);
  if (!text) throw new Error(t('err.skillText'));
  return { name, md: text };
}

/** Writes a new skill into the user's own skills folder; one there is already is never touched. Gives its SKILL.md. */
export function writeOwnSkill(name: string, md: string): string {
  const dir = personalDir();
  if (!dir) throw new Error(t('err.noItem'));
  const folder = path.join(dir, name);
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.mkdirSync(folder);
  } catch (e) {
    throw (e as NodeJS.ErrnoException).code === 'EEXIST' ? new Error(t('err.skillThere', { name })) : e;
  }
  const file = path.join(folder, 'SKILL.md');
  try {
    fs.writeFileSync(file, md, { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    // The folder made above would block the next try.
    fs.rmSync(file, { force: true });
    fs.rmdirSync(folder);
    throw e;
  }
  return file;
}
