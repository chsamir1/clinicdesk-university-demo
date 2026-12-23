// Time helpers. Everything is stored and compared in UTC; PKT (UTC+5, no daylight
// saving at the time of writing, to verify) is used only for display and for
// PKT day boundaries (N-R19, N-R20). The helpers never read the server time zone,
// so results are the same on any server (N-R21).

export const PKT_OFFSET_MINUTES = 300;
const OFFSET_MS = PKT_OFFSET_MINUTES * 60 * 1000;
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n) => String(n).padStart(2, '0');

/** Parts of a UTC instant as seen on a PKT wall clock. */
export function pktParts(date) {
  const d = new Date(new Date(date).getTime() + OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

/** 'YYYY-MM-DD' of the PKT calendar day that contains the instant. */
export function pktDateString(date) {
  const p = pktParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** 'HH:MM' on the PKT wall clock. */
export function pktTimeString(date) {
  const p = pktParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function isDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isTimeString(s) {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function minutesOf(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** UTC instant of a PKT wall-clock date and time. */
export function pktToUtc(dateStr, hhmm = '00:00') {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MS);
}

/** Start of the PKT day (00:00 PKT) as a UTC instant. */
export function pktDayStart(dateStr) {
  return pktToUtc(dateStr, '00:00');
}

/** End (exclusive) of the PKT day: next day 00:00 PKT. */
export function pktDayEnd(dateStr) {
  return new Date(pktDayStart(dateStr).getTime() + DAY);
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Whole days from a to b (both 'YYYY-MM-DD'). */
export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY);
}

/** 0 = Sunday ... 6 = Saturday, for a 'YYYY-MM-DD' calendar date. */
export function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function weekdayShort(dateStr) {
  return WEEKDAYS_SHORT[weekdayOf(dateStr)];
}

/** Monday of the PKT week that contains dateStr. */
export function pktWeekStart(dateStr) {
  const wd = weekdayOf(dateStr);
  const back = wd === 0 ? 6 : wd - 1;
  return addDays(dateStr, -back);
}

/** '10:00 AM PKT' (Section 11.9). */
export function formatPktTime(date, withZone = true) {
  const p = pktParts(date);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? 'AM' : 'PM';
  return `${pad(h12)}:${pad(p.minute)} ${ampm}${withZone ? ' PKT' : ''}`;
}

/** 'Mon 14 Dec 2026' (Section 11.9). */
export function formatPktDate(date) {
  const p = pktParts(date);
  return `${WEEKDAYS_SHORT[p.weekday]} ${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}`;
}

export function formatDateStr(dateStr) {
  return formatPktDate(pktToUtc(dateStr, '12:00'));
}

export function todayPkt(now = new Date()) {
  return pktDateString(now);
}

/**
 * Quiet hours (H-R13). If the instant falls inside [quietStart, quietEnd) PKT,
 * return the next quietEnd; otherwise return the instant unchanged.
 * Works for windows that cross midnight (21:00 to 08:00).
 */
export function applyQuietHours(date, quietStart = '21:00', quietEnd = '08:00') {
  const t = new Date(date);
  if (!quietStart || !quietEnd || quietStart === quietEnd) return t;
  const minute = pktParts(t).hour * 60 + pktParts(t).minute;
  const qs = minutesOf(quietStart);
  const qe = minutesOf(quietEnd);
  const crosses = qs > qe;
  const inside = crosses ? minute >= qs || minute < qe : minute >= qs && minute < qe;
  if (!inside) return t;
  const day = pktDateString(t);
  // Release time is quietEnd on the same PKT day when we are after midnight,
  // otherwise on the next PKT day.
  const releaseDay = crosses && minute >= qs ? addDays(day, 1) : day;
  return pktToUtc(releaseDay, quietEnd);
}
