import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockText, daysAhead, fullClockText } from '../src/shared/clockText';

// Sunday 2026-11-29 11:43 in Seoul (UTC+9, no DST).
const NOW = Date.parse('2026-11-29T02:43:00Z');
const seoul = (locale: string) => ({ locale, timeZone: 'Asia/Seoul', now: NOW });
// Normalise the narrow spaces some ICU versions put before AM/PM.
const n = (s: string) => s.replace(/\s/g, ' ');

test('clockText: a time today is the time alone', () => {
  assert.equal(n(clockText('2026-11-29T12:48:00Z', seoul('en-US'))), '9:48 PM');
  assert.equal(n(clockText('2026-11-29T12:48:00Z', seoul('ko-KR'))), '오후 9:48');
});

test('clockText: tomorrow and the days of the week ahead carry the weekday', () => {
  assert.equal(n(clockText('2026-11-30T08:00:00Z', seoul('en-US'))), 'Mon 5:00 PM');
  assert.equal(n(clockText('2026-12-02T08:00:00Z', seoul('en-US'))), 'Wed 5:00 PM');
  assert.equal(n(clockText('2026-12-02T08:00:00Z', seoul('ko-KR'))), '수 오후 5:00');
});

test('clockText: a week or more ahead, and past days, carry the date', () => {
  assert.equal(n(clockText('2026-12-06T08:00:00Z', seoul('en-US'))), 'Dec 6 5:00 PM');
  assert.equal(n(clockText('2026-11-28T08:00:00Z', seoul('en-US'))), 'Nov 28 5:00 PM');
  assert.equal(n(clockText('2026-12-06T08:00:00Z', seoul('ko-KR'))), '12월 6일 오후 5:00');
});

test('clockText: the day turns at local midnight, not at UTC midnight', () => {
  // 23:59 and 00:00 in Seoul are 14:59 and 15:00 UTC, the same UTC day.
  assert.equal(daysAhead(Date.parse('2026-11-29T14:59:00Z'), seoul('en-US')), 0);
  assert.equal(daysAhead(Date.parse('2026-11-29T15:00:00Z'), seoul('en-US')), 1);
  assert.equal(n(clockText('2026-11-29T15:00:00Z', seoul('en-US'))), 'Mon 12:00 AM');
});

test('clockText: a day with a DST change still counts as one day', () => {
  // New York leaves DST on 2026-11-01 (a 25-hour day).
  const ny = { locale: 'en-US', timeZone: 'America/New_York', now: Date.parse('2026-10-31T23:30:00-04:00') };
  assert.equal(daysAhead(Date.parse('2026-11-01T23:30:00-05:00'), ny), 1);
  assert.equal(n(clockText('2026-11-01T23:30:00-05:00', ny)), 'Sun 11:30 PM');
});

test('clockText: the locale picks 12h or 24h', () => {
  assert.equal(clockText('2026-11-29T08:00:00Z', seoul('en-GB')), '17:00');
});

test('clockText: the full form names the zone', () => {
  assert.equal(n(fullClockText('2026-12-02T08:00:00Z', { locale: 'en-US', timeZone: 'Asia/Seoul' })), 'Wed, Dec 2, 2026, 5:00 PM GMT+9');
  assert.match(fullClockText('2026-12-02T08:00:00Z', { locale: 'ko-KR', timeZone: 'Asia/Seoul' }), /GMT\+9/);
  assert.match(fullClockText('2026-12-02T08:00:00Z', { locale: 'en-US', timeZone: 'UTC' }), /8:00\sAM GMT(\+0)?$/);
});

test('clockText: an unreadable time is empty', () => {
  assert.equal(clockText('soon', seoul('en-US')), '');
  assert.equal(fullClockText('soon', { locale: 'en-US' }), '');
});

test('clockText: h24 gives 24-hour time in every language, midnight as 00', () => {
  const h24 = (locale: string) => ({ ...seoul(locale), h24: true });
  assert.equal(n(clockText('2026-11-29T12:48:00Z', h24('en-US'))), '21:48');
  assert.equal(n(clockText('2026-12-02T08:00:00Z', h24('ko-KR'))), '수 17:00');
  assert.equal(n(clockText('2026-11-29T15:05:00Z', h24('en-US'))), 'Mon 00:05');
  assert.match(n(fullClockText('2026-11-29T12:48:00Z', h24('en-US'))), /21:48/);
});
