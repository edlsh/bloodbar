// Calendar and currency rules that QuickJS lacks, because it has no Intl. Pure functions of their arguments.
const DAY = 86400000;
const LAST = 8.64e15;

// Each formatter takes about 40 KB outside of what Node cleans up in time. So they are kept, and a plugin gets only a few.
const MOST = 32;
function few(make) {
  const kept = new Map();
  return name => {
    if (!kept.has(name)) {
      if (kept.size >= MOST) throw new RangeError(`more than ${MOST} different time zones or currencies`);
      kept.set(name, make(name));
    }
    return kept.get(name);
  };
}
const clock = few(zone => new Intl.DateTimeFormat("en-US", {
  timeZone: zone, calendar: "gregory", hourCycle: "h23", era: "short",
  year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
}));
const money = few(code => new Intl.NumberFormat("en-US", {style: "currency", currency: code}));
function wallClock(zone) {
  if (typeof zone !== "string" || !zone) throw new RangeError("invalid time zone");
  return clock(zone);
}
function utc(year, month, day, time = 0) {
  // Date.UTC takes the years 0 to 99 as 1900 to 1999.
  return new Date(0).setUTCFullYear(year, month, day) + time;
}
/** What a clock in the zone shows at `at`, written as if it were UTC. */
function wall(at, zone) {
  const p = Object.fromEntries(wallClock(zone).formatToParts(at).map(x => [x.type, x.value]));
  const year = p.era === "BC" ? 1 - Number(p.year) : Number(p.year);
  const ms = ((at % 1000) + 1000) % 1000;
  return utc(year, Number(p.month) - 1, Number(p.day), ((Number(p.hour) * 60 + Number(p.minute)) * 60 + Number(p.second)) * 1000 + ms);
}
const offset = (at, zone) => wall(at, zone) - at;

/** When the clock shows `shown`. An hour that occurs twice means the first time, or the `second`; a skipped one moves on through the gap. */
function moment(shown, zone, second = false) {
  const before = offset(shown - DAY, zone), after = offset(shown + DAY, zone);
  for (const o of second ? [after, before] : [before, after]) if (offset(shown - o, zone) === o) return shown - o;
  return shown - before;
}
function checked(at) {
  if (!Number.isFinite(at) || Math.abs(at) > LAST - 2 * DAY) throw new RangeError("date is out of range");
  return at;
}

export function nextDailyReset(now, zone, hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new RangeError("reset hour must be an integer from 0 through 23");
  const today = new Date(wall(checked(now), zone));
  const on = days => moment(utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour * 3600000), zone);
  const first = on(0);
  return first > now ? first : on(1);
}

export function addMonths(at, months, zone) {
  if (!Number.isInteger(months) || Math.abs(months) > 120000) throw new RangeError("invalid month offset");
  const from = new Date(wall(checked(at), zone));
  if (months === 0) return at;
  const year = from.getUTCFullYear(), month = from.getUTCMonth() + months;
  const days = new Date(utc(year, month + 1, 0)).getUTCDate();
  const time = from.getTime() - utc(year, from.getUTCMonth(), from.getUTCDate());
  // Like Apple's calendar, which looks backwards for an earlier month.
  return checked(moment(checked(utc(year, month, Math.min(from.getUTCDate(), days), time)), zone, months < 0));
}

// Rounds the decimal number that JavaScript shows, half to even. Node.js can do this itself only from version 20 on.
function rounded(value, digits) {
  if (!Number.isFinite(value) || value === 0) return value;
  const [, sign, whole, part = "", power = 0] = /^(-?)(\d+)(?:\.(\d+))?(?:e(.+))?$/.exec(String(value));
  const extra = part.length - Number(power) - digits;
  if (extra <= 0) return value;
  const all = BigInt(whole + part), unit = 10n ** BigInt(extra), twice = all % unit * 2n;
  const up = twice > unit || (twice === unit && all / unit % 2n === 1n);
  return Number(`${sign}${all / unit + (up ? 1n : 0n)}e-${digits}`);
}
export function currency(value, code) {
  if (typeof code !== "string" || !/^[A-Za-z]{3}$/.test(code)) throw new RangeError("invalid currency code");
  const format = money(code.toUpperCase());
  return format.format(rounded(value, format.resolvedOptions().maximumFractionDigits));
}
