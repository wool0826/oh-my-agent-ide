// The one place that writes a time of day (T-0654): "09:05", 24-hour in every language (test/uiTone.test.ts). Next to a
// usage figure, a limit or a notification (T-0207) a moment is the time alone today, with the weekday within the week
// ahead, with the date otherwise; the full form names the zone.

export interface ClockOpts {
  /** BCP 47 locale ('en-US', 'ko-KR'); it picks the words of the day, never the clock. */
  locale: string;
  /** IANA zone; the system's when left out (what the window and notifications use). */
  timeZone?: string;
  now?: number;
}

/** A time of day as "09:05", in the system's zone unless one is named; '' for an unreadable time. */
export function hourMinute(at: number | string | Date, timeZone?: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  if (timeZone) return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const DAY = 86_400_000;

/** The calendar day of `ms` in the zone, as days since 1970 (so a DST day still counts as one). */
function dayNumber(ms: number, timeZone?: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(ms);
  const n = (k: string) => Number(p.find((x) => x.type === k)!.value);
  return Math.round(Date.UTC(n('year'), n('month') - 1, n('day')) / DAY);
}

/** Calendar days from `now` to `ms` in the zone: 0 today, 1 tomorrow, -1 yesterday. */
export function daysAhead(ms: number, o: ClockOpts): number {
  return dayNumber(ms, o.timeZone) - dayNumber(o.now ?? Date.now(), o.timeZone);
}

/** "17:00" today, "Wed 17:00" in the next six days, "Dec 2 17:00" otherwise (also for past days). */
export function clockText(at: number | string, o: ClockOpts): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at;
  if (!Number.isFinite(ms)) return '';
  const { locale, timeZone } = o;
  const time = hourMinute(ms, timeZone);
  const days = daysAhead(ms, o);
  if (days === 0) return time;
  const day = days > 0 && days < 7
    ? new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short' }).format(ms)
    : new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric' }).format(ms);
  return `${day} ${time}`;
}

/** "Wed, Dec 2, 2026, 17:00 GMT+9": the whole moment with its zone, for a tooltip. */
export function fullClockText(at: number | string, o: Omit<ClockOpts, 'now'>): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at;
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat(o.locale, {
    timeZone: o.timeZone, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
  }).format(ms);
}
