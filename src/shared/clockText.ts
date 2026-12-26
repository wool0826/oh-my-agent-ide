// How a moment shows next to a usage figure, a limit or a notification (T-0207): in the local time zone, the time
// alone today, with the weekday within the week ahead, with the date otherwise; the full form names the zone.

export interface ClockOpts {
  /** BCP 47 locale ('en-US', 'ko-KR'); it also picks 12h or 24h. */
  locale: string;
  /** IANA zone; the system's when left out (what the window and notifications use). */
  timeZone?: string;
  now?: number;
  /** 24-hour time whatever the locale (T-0647). */
  h24?: boolean;
}

const cycle = (o: ClockOpts) => (o.h24 ? { hourCycle: 'h23' } as const : {});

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

/** "5:00 PM" today, "Wed 5:00 PM" in the next six days, "Dec 2 5:00 PM" otherwise (also for past days). */
export function clockText(at: number | string, o: ClockOpts): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at;
  if (!Number.isFinite(ms)) return '';
  const { locale, timeZone } = o;
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit', ...cycle(o) }).format(ms);
  const days = daysAhead(ms, o);
  if (days === 0) return time;
  const day = days > 0 && days < 7
    ? new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short' }).format(ms)
    : new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric' }).format(ms);
  return `${day} ${time}`;
}

/** "Wed, Dec 2, 2026, 5:00 PM GMT+9": the whole moment with its zone, for a tooltip. */
export function fullClockText(at: number | string, o: Omit<ClockOpts, 'now'>): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at;
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat(o.locale, {
    timeZone: o.timeZone, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'shortOffset', ...cycle(o),
  }).format(ms);
}
