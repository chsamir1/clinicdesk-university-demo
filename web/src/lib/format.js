// PKT display helpers. All times arrive from the API in UTC; they are shown in
// PKT (UTC+5) whatever the device time zone is (B-R12, N-R19).
const OFFSET = 5 * 3600 * 1000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

function parts(value) {
  const d = new Date(new Date(value).getTime() + OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), wd: d.getUTCDay() };
}

/** '10:00 AM PKT' */
export function fmtTime(value, zone = true) {
  const p = parts(value);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${pad(h12)}:${pad(p.min)} ${p.h < 12 ? 'AM' : 'PM'}${zone ? ' PKT' : ''}`;
}

/** '09:20' (24 hour, used on ribbon ticks) */
export function fmtClock(value) {
  const p = parts(value);
  return `${pad(p.h)}:${pad(p.min)}`;
}

/** 'Mon 14 Dec 2026' */
export function fmtDate(value) {
  const p = parts(value);
  return `${WD[p.wd]} ${p.d} ${MO[p.m]} ${p.y}`;
}

/** 'Mon 14 Dec' (no year, for compact labels) */
export function fmtDayMonth(value) {
  const p = parts(value);
  return `${WD[p.wd]} ${p.d} ${MO[p.m]}`;
}

export function fmtDateStr(dateStr) {
  return fmtDate(`${dateStr}T07:00:00Z`);
}

export const fmtDateTime = (value) => `${fmtDate(value)}, ${fmtTime(value)}`;

export function pktDateOf(value) {
  const p = parts(value);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
}

export const todayPkt = () => pktDateOf(new Date());

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function weekdayShort(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 'Rs 1,500' */
export const fee = (n) => `Rs ${Number(n || 0).toLocaleString('en-US')}`;

export const STAMPS = {
  booked: { word: 'Booked', cls: 'stamp-booked' },
  completed: { word: 'Done', cls: 'stamp-done' },
  no_show: { word: 'Missed appointment', cls: 'stamp-noshow' },
  cancelled_by_patient: { word: 'Cancelled', cls: 'stamp-cancelled' },
  cancelled_by_clinic: { word: 'Cancelled', cls: 'stamp-cancelled' },
  failed: { word: 'Failed', cls: 'stamp-failed' },
  sent: { word: 'Sent', cls: 'stamp-done' },
  skipped: { word: 'Skipped', cls: 'stamp-cancelled' },
  queued: { word: 'Queued', cls: 'stamp-booked' },
  sending: { word: 'Sending', cls: 'stamp-booked' },
};

export function initials(name = '') {
  return name
    .replace(/^Dr\.?\s+/i, '')
    .replace(/^Test\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
