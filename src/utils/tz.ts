/**
 * One clock for the whole site: Pacific time (America/Los_Angeles: PST in winter, PDT in summer), whatever the visitor's
 * device says (owner: "change everything to PST"). Every date, time, "today" and day rollover goes through here.
 *
 * The stored schedule data keeps its kickoffs as Eastern wall-clock times ("2026-12-18" + "20:15", as the NFL publishes
 * them); `kickPT` converts one to the instant it is and then to Pacific. Date-only strings ("2026-12-18") are calendar
 * days with no zone: `fmtYmd` formats them without ever passing through the device's zone, so they cannot shift a day.
 */
export const SITE_TZ = 'America/Los_Angeles';
/** The zone label shown beside a bare time */
export const TZ_LABEL = 'PT';
const SOURCE_TZ = 'America/New_York';

const fmts = new Map<string, Intl.DateTimeFormat>();
const dtf = (tz: string, key: string, o: Intl.DateTimeFormatOptions) => {
  const k = `${tz}|${key}`;
  let f = fmts.get(k);
  if (!f) fmts.set(k, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o })));
  return f;
};
const num = (parts: Intl.DateTimeFormatPart[], t: string) => Number(parts.find((x) => x.type === t)?.value);
const wallIn = (tz: string, ms: number) => {
  const p = dtf(tz, 'wall', { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms));
  return { y: num(p, 'year'), m: num(p, 'month'), d: num(p, 'day'), h: num(p, 'hour') % 24, mi: num(p, 'minute') };
};
const pad = (n: number) => String(n).padStart(2, '0');

/** The Pacific wall clock at an instant */
export const ptParts = (ms: number = Date.now()) => {
  const w = wallIn(SITE_TZ, ms);
  const dow = new Date(Date.UTC(w.y, w.m - 1, w.d, 12)).getUTCDay();
  return { ...w, dow, ymd: `${w.y}-${pad(w.m)}-${pad(w.d)}` };
};

/** The Pacific day as "2026-12-18": the site's "today" */
export const ptDayKey = (at: Date | number = Date.now()): string => ptParts(+at).ymd;
/** Pacific year (the season fallback, "Class of …") */
export const ptYear = (at: Date | number = Date.now()): number => ptParts(+at).y;
/** Milliseconds from now until the next Pacific midnight */
export const msUntilPtMidnight = (at: Date | number = Date.now()): number => {
  const w = ptParts(+at);
  return Math.max(0, ((24 - w.h) * 60 - w.mi) * 60_000 - (+at % 60_000));
};

const instantIn = (tz: string, date: string, time: string): number => {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi || 0);
  const w = wallIn(tz, guess);
  return guess - (Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - guess);
};
/** An Eastern wall-clock date ("2026-11-29") and time ("13:00") as the instant it is (how the stored kickoffs are written) */
export const etInstant = (date: string, time = '13:00'): number => instantIn(SOURCE_TZ, date, time);
/** A Pacific wall-clock date and minutes after midnight as the instant it is (the bus timetable) */
export const ptInstant = (date: string, minutes: number): number => instantIn(SITE_TZ, date, `${Math.floor(minutes / 60)}:${minutes % 60}`);
/** The Pacific day `n` days after a Pacific day */
export const addDaysYmd = (ymd: string, n: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** The Eastern hour (0-23) of an instant: the nearest thing to a stadium's local hour for the field's lighting */
export const etHour = (ms: number): number => wallIn(SOURCE_TZ, ms).h;

export const fmtClock = (h: number, m: number) => `${h % 12 || 12}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;

/** "5:15 PM" in Pacific, at an instant */
export const fmtTimePT = (at: Date | number | string, opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: SITE_TZ, ...opts }).format(new Date(at));
/** A date, and/or time, in Pacific: fmtPT(ms, { weekday: 'long', month: 'long', day: 'numeric' }) */
export const fmtPT = (at: Date | number | string, opts: Intl.DateTimeFormatOptions, locale = 'en-US'): string =>
  new Intl.DateTimeFormat(locale, { timeZone: SITE_TZ, ...opts }).format(new Date(at));

/** A calendar day ("2026-12-18", or an ISO stamp's first ten characters) formatted as that day, whatever the device's zone */
export const fmtYmd = (ymd: string, opts: Intl.DateTimeFormatOptions): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)));
};

export interface KickPT {
  /** the instant (the date's noon Eastern when no time is stored) */
  ms: number;
  /** the Pacific calendar day "2026-12-18" */
  ymd: string;
  /** Pacific weekday, 0 = Sunday */
  dow: number;
  /** "5:15 PM", no zone; '' when the game has no time */
  time: string;
  /** "5:15 PM PT" */
  timeZ: string;
}
/** A stored game (Eastern date + "HH:MM") as it is in Pacific. With no time, the stored calendar day stands. */
export const kickPT = (date: string, time?: string | null): KickPT => {
  if (!time || !/^\d{1,2}:\d{2}/.test(time)) {
    const [y, m, d] = date.split('-').map(Number);
    return { ms: etInstant(date), ymd: date, dow: new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay(), time: '', timeZ: '' };
  }
  const ms = etInstant(date, time);
  const p = ptParts(ms);
  const t = fmtClock(p.h, p.mi);
  return { ms, ymd: p.ymd, dow: p.dow, time: t, timeZ: `${t} ${TZ_LABEL}` };
};

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "10 PM" for an hour of the Pacific day */
export const fmtHour = (h: number) => `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`;
