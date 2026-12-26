import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { areas } from '../src/shared/i18n';

// The user's rules for every text on screen (T-0654): Korean sentences in 해요체, 24-hour times written by
// src/shared/clockText.ts alone, and one word for one state on every screen.

type Table = Record<string, string>;
const all = (lang: 'en' | 'ko'): Table =>
  Object.assign({}, ...Object.values(areas).map((a) => (a as unknown as Record<'en' | 'ko', Table>)[lang]));
const en = all('en');
const ko = all('ko');
/** The texts a pattern finds, as "key: text" lines for the failure message. */
const found = (table: Table, re: RegExp) => Object.entries(table).filter(([, s]) => re.test(s)).map(([k, s]) => `${k}: ${s}`);

test('uiTone: no Korean text is in 합니다체', () => {
  assert.deepEqual(found(ko, /[가-힣](?:니다|니까|십시오)/), []);
});

/** A word that was dropped for another, so one thing has one name: the old one, and the one to write. */
const DROPPED: [RegExp, string][] = [
  [/슬롯/, '자리'],
  [/텔레그램/, 'Telegram'],
  [/일시 정지|일시 중지/, '일시정지'],
  [/새로 고침/, '새로고침'],
  [/병합/, '머지'],
  [/자리 비운/, '자리비운'],
  [/등록 해제/, '삭제'],
];

test('uiTone: a dropped Korean word does not come back', () => {
  for (const [re, use] of DROPPED) assert.deepEqual(found(ko, re), [], `write ${use}`);
});

/** The states that several screens name, each with every key that names it. */
const SAME: string[][] = [
  ['st.running', 'task.running', 'board.run', 'bot.st.working', 'today.st.running', 'bot.sec.progress', 'chat.working', 'sum.gOpen'],
  ['task.waiting', 'board.ask', 'bot.st.needs', 'today.st.ask'],
  ['task.done', 'board.done', 'today.st.done'],
  ['task.paused', 'bot.st.paused', 'today.st.paused'],
  ['task.queued', 'today.st.queued'],
  ['task.failed', 'today.st.failed'],
  ['task.merged', 'today.st.merged'],
];

test('uiTone: a state has one word on every screen', () => {
  for (const keys of SAME) {
    for (const table of [en, ko]) {
      const words = keys.map((k) => table[k]);
      assert.ok(words.every(Boolean), `a key is gone: ${keys.join(', ')}`);
      assert.equal(new Set(words).size, 1, keys.map((k, i) => `${k}: ${words[i]}`).join('\n'));
    }
  }
});

test('uiTone: no text writes a 12-hour time', () => {
  assert.deepEqual([...found(en, /\d ?[AP]M\b|\b[AP]M\b/), ...found(ko, /오전|오후|\b[AP]M\b/)], []);
});

/** Files that may format an hour themselves. */
const HOUR_OK: Record<string, string> = {
  'src/shared/clockText.ts': 'the one time function',
  'src/main/away.ts': 'a line to the model, not on screen',
};
const HOUR = /toLocaleTimeString|\bhour12\b|\bhourCycle\b|\btimeStyle\b|\bhour: ?['"](?:numeric|2-digit)|getHours\(\)\)?\.padStart/;

test('uiTone: only clockText.ts formats a time of day', () => {
  const root = path.join(process.cwd(), 'src');
  const hits = (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => `src/${f.replaceAll('\\', '/')}`)
    .filter((f) => /\.(?:ts|js|mjs|html)$/.test(f) && !HOUR_OK[f])
    .flatMap((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8').split('\n')
      .flatMap((line, i) => (HOUR.test(line) ? [`${f}:${i + 1} ${line.trim()}`] : [])));
  assert.deepEqual(hits, [], 'use hourMinute or clockText of src/shared/clockText.ts');
});
