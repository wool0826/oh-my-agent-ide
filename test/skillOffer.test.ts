// "Save as a skill?" in the main process (T-0875): the check behind a sent message, and saving into a temporary folder.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRequest, closeOffer, offerToSave, writeOwnSkill } from '../src/main/agents/skillSuggest';
import type { HelperAsk } from '../src/main/helperQuery';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import type { ChatItem } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-skill-'));
process.env.OMA_DATA_DIR = tmp;
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude');
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));
const own = path.join(tmp, 'claude', 'skills');

const good = { same: [1, 2, 3, 4], keep: 'skill', covered: false, use: '', confidence: 'high', name: 'notes', what: 'Writes customer notes', description: 'Writes notes.', body: 'Steps' };
let prompts: string[] = [];
const says = (out: unknown) => ((c: { prompt: string }) => {
  prompts.push(c.prompt);
  return (async function* () { yield { type: 'result', subtype: 'success', result: '', structured_output: out }; })();
}) as unknown as HelperAsk;

const offers = () => store.data.skillSuggest?.offers ?? [];
let last: ChatItem;
beforeEach(() => {
  prompts = [];
  loadSettings().skillSuggest = true;
  store.data.skillSuggest = undefined;
  const line = (text: string, ago: number, i: number) => ({ id: `m${i}`, ts: new Date(Date.now() - ago * 86_400_000).toISOString(), kind: 'user', text }) as ChatItem;
  store.data.chat = [
    line('Write release notes for the shop', 6, 1), line('Turn merged work into release notes', 4, 2), line('release notes for billing in plain words', 2, 3),
    ...['Move the search field up', 'Show the total under the basket', 'Rename the profile page', 'Use a darker card border', 'Let people sort orders', 'Compare two hosting offers', 'Explain how the cache works', 'Remove the import screen'].map((x, i) => line(x, 1, 10 + i)),
    line('Draft the release notes for customers', 0, 4),
  ];
  last = store.data.chat.at(-1)!;
});

test('skillOffer: a repeated request becomes one waiting card, and nothing is written', async () => {
  await checkRequest(last, says(good));
  assert.deepEqual(offers().map((o) => [o.name, o.status, o.msgs.length]), [['notes', 'pending', 4]]);
  assert.equal(fs.existsSync(own), false);
  await checkRequest(last, says(good));
  assert.equal(prompts.length, 1);
});

test('skillOffer: the helper model is not asked with the setting off, or for a request of its own', async () => {
  await checkRequest(store.data.chat[4], says(good));
  loadSettings().skillSuggest = false;
  await checkRequest(last, says(good));
  assert.deepEqual([prompts.length, offers().length], [0, 0]);
});

test('skillOffer: a no closes the card for good', async () => {
  await checkRequest(last, says(good));
  closeOffer(offers()[0].id, 'dismissed');
  offers()[0].createdAt = store.data.skillSuggest!.checks[0].at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  await checkRequest(last, says(good));
  assert.deepEqual([prompts.length, offers().map((o) => o.status)], [1, ['dismissed']]);
});

test('skillOffer: a skill is written as a new file, and one there already is left alone', async () => {
  await checkRequest(last, says(good));
  const { name, md } = offerToSave(offers()[0].id, 'My Notes', offers()[0].md.replace('Steps', 'Other steps'));
  const file = writeOwnSkill(name, md);
  assert.equal(file, path.join(own, 'my-notes', 'SKILL.md'));
  assert.equal(fs.readFileSync(file, 'utf8'), '---\nname: my-notes\ndescription: "Writes notes."\n---\n\nOther steps\n');
  assert.throws(() => writeOwnSkill(name, 'x'), /already a skill named my-notes/);
  assert.match(fs.readFileSync(file, 'utf8'), /Other steps/);
});

test('skillOffer: a name or a text that makes no skill is refused with the reason', async () => {
  await checkRequest(last, says(good));
  const { id, md } = offers()[0];
  assert.throws(() => offerToSave(id, '한글', md), /skill name/);
  assert.throws(() => offerToSave(id, 'notes', 'just text'), /SKILL\.md needs/);
  assert.throws(() => offerToSave('gone', 'notes', md), /no longer exists/);
});
