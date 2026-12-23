// Slot engine (B-R01, B-R02, A-R03, A-R13). Free slots = schedule minus clinic
// holidays, doctor leave, active bookings, past times and the lead-time window.
import { Appointment, Doctor, Schedule, TimeOff } from '../models/index.js';
import {
  DAY,
  HOUR,
  MINUTE,
  addDays,
  minutesOf,
  pktDateString,
  pktTimeString,
  pktToUtc,
  weekdayOf,
  weekdayShort,
} from '../utils/time.js';

const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/** Load schedules, time off and active bookings for a date range in 3 queries. */
export async function loadDoctorWindow(doctorId, fromDate, toDate) {
  const from = pktToUtc(fromDate);
  const to = pktToUtc(addDays(toDate, 1));
  const [schedules, timeOff, bookings] = await Promise.all([
    Schedule.find({ doctorId }).lean(),
    TimeOff.find({
      $or: [{ scope: 'clinic' }, { scope: 'doctor', doctorId }],
      startUtc: { $lt: to },
      endUtc: { $gt: from },
    }).lean(),
    Appointment.find(
      { doctorId, startUtc: { $gte: from, $lt: to }, activeSlotKey: { $exists: true } },
      { startUtc: 1, endUtc: 1, status: 1 },
    ).lean(),
  ]);
  return { schedules, timeOff, bookings };
}

/**
 * All slots of one doctor on one PKT date with a state:
 * free | taken | unavailable (past, inside lead time or beyond horizon).
 * Slots inside time off are left out. Returns dayState too.
 */
export function buildDay(doctor, dateStr, window, { now = new Date(), settings, ignoreLead = false } = {}) {
  const weekday = weekdayOf(dateStr);
  const rows = window.schedules
    .filter((s) => s.weekday === weekday)
    .sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  if (!rows.length) return { date: dateStr, dayState: 'closed', slots: [] };

  const step = doctor.slotMinutes * MINUTE;
  const leadMs = ignoreLead ? 0 : (settings?.leadHours ?? 2) * HOUR;
  const horizonEnd = now.getTime() + (settings?.horizonDays ?? 30) * DAY;
  const taken = new Set(window.bookings.map((b) => new Date(b.startUtc).getTime()));

  const generated = [];
  for (const row of rows) {
    const end = pktToUtc(dateStr, row.end).getTime();
    for (let t = pktToUtc(dateStr, row.start).getTime(); t + step <= end; t += step) {
      generated.push({ start: t, end: t + step });
    }
  }
  let clinicClosed = false;
  let blockedCount = 0;
  const slots = [];
  for (const g of generated) {
    const off = window.timeOff.find((o) =>
      overlaps(g.start, g.end, new Date(o.startUtc).getTime(), new Date(o.endUtc).getTime()),
    );
    if (off) {
      blockedCount += 1;
      if (off.scope === 'clinic') clinicClosed = true;
      continue;
    }
    let state = 'free';
    if (taken.has(g.start)) state = 'taken';
    else if (g.start < now.getTime() + leadMs || g.start > horizonEnd) state = 'unavailable';
    slots.push({ startUtc: new Date(g.start), endUtc: new Date(g.end), state });
  }

  let dayState;
  if (generated.length && generated[0].start > horizonEnd) dayState = 'beyond';
  else if (!slots.length && blockedCount) dayState = clinicClosed ? 'holiday' : 'leave';
  else if (slots.some((s) => s.state === 'free')) dayState = 'open';
  else if (slots.some((s) => s.state === 'taken' && s.startUtc.getTime() > now.getTime())) dayState = 'full';
  else dayState = 'past';
  return { date: dateStr, dayState, slots };
}

export async function getDay(doctor, dateStr, opts = {}) {
  const window = await loadDoctorWindow(doctor._id, dateStr, dateStr);
  return buildDay(doctor, dateStr, window, opts);
}

/** First free slot from now up to the horizon (A-R03, A-R13). */
export async function nextFreeSlot(doctor, { now = new Date(), settings } = {}) {
  const today = pktDateString(now);
  const last = addDays(today, settings?.horizonDays ?? 30);
  const window = await loadDoctorWindow(doctor._id, today, last);
  for (let d = today; d <= last; d = addDays(d, 1)) {
    const day = buildDay(doctor, d, window, { now, settings });
    const free = day.slots.find((s) => s.state === 'free');
    if (free) return { ...free, date: d };
  }
  return null;
}

/**
 * Is startUtc a real slot of this doctor (on the schedule grid and not inside
 * time off)? Used before a booking is written; taken slots are caught by the
 * unique index (B-R04).
 */
export async function slotOnGrid(doctor, startUtc) {
  const dateStr = pktDateString(startUtc);
  const window = await loadDoctorWindow(doctor._id, dateStr, dateStr);
  const day = buildDay(doctor, dateStr, { ...window, bookings: [] }, {
    now: new Date(0),
    settings: { leadHours: 0, horizonDays: 100000 },
  });
  return day.slots.find((s) => s.startUtc.getTime() === new Date(startUtc).getTime()) || null;
}

export const slotKey = (doctorId, startUtc) => `${doctorId}:${new Date(startUtc).toISOString()}`;

/** Weekly hours of a doctor as text rows, e.g. [{days:'Mon to Fri', hours:'09:00 to 12:00'}]. */
export function describeSchedule(schedules) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const byHours = new Map();
  for (const s of schedules) {
    const key = `${s.start} to ${s.end}`;
    if (!byHours.has(key)) byHours.set(key, []);
    byHours.get(key).push(s.weekday);
  }
  const rows = [];
  for (const [hours, days] of byHours) {
    const sorted = [...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const contiguous =
      sorted.length > 2 && sorted.every((d, i) => i === 0 || (d + 6) % 7 === ((sorted[i - 1] + 6) % 7) + 1);
    const label = contiguous
      ? `${names[sorted[0]]} to ${names[sorted[sorted.length - 1]]}`
      : sorted.map((d) => names[d]).join(', ');
    rows.push({ days: label, hours, weekdays: sorted });
  }
  return rows;
}

// ---------- open status of the clinic (A-R13) ----------

/**
 * Pure function. schedules: [{weekday, start, end}] of all active doctors;
 * holidays: [{startUtc, endUtc}] clinic time off.
 * Returns {open, text, until?, next?}.
 */
export function openStatus(schedules, holidays, now = new Date()) {
  const today = pktDateString(now);
  const intervals = [];
  for (let i = -1; i <= 14; i += 1) {
    const d = addDays(today, i);
    const wd = weekdayOf(d);
    for (const s of schedules.filter((x) => x.weekday === wd)) {
      let start = pktToUtc(d, s.start).getTime();
      let end = pktToUtc(d, s.end).getTime();
      for (const h of holidays) {
        const hs = new Date(h.startUtc).getTime();
        const he = new Date(h.endUtc).getTime();
        if (hs <= start && he >= end) {
          start = end;
          break;
        }
        if (hs <= start && he > start) start = he;
        if (hs < end && he >= end) end = hs;
      }
      if (end > start) intervals.push([start, end]);
    }
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([...iv]);
  }
  const t = now.getTime();
  const current = merged.find(([s, e]) => s <= t && t < e);
  if (current) {
    const until = new Date(current[1]);
    return { open: true, until, text: `Open now until ${hhmm(until)} PKT` };
  }
  const next = merged.find(([s]) => s > t);
  if (!next) return { open: false, next: null, text: 'Closed. No opening hours are set yet.' };
  const at = new Date(next[0]);
  return {
    open: false,
    next: at,
    text: `Closed. Next opening: ${weekdayShort(pktDateString(at))} ${hhmm(at)} PKT`,
  };
}

/** 24-hour 'HH:MM' on the PKT clock, as used in the open-status line. */
function hhmm(date) {
  return pktTimeString(date);
}

/** Load what openStatus needs from the database. */
export async function clinicOpenStatus(now = new Date()) {
  const doctors = await Doctor.find({ active: true }, { _id: 1 }).lean();
  const ids = doctors.map((d) => d._id);
  const [schedules, holidays] = await Promise.all([
    Schedule.find({ doctorId: { $in: ids } }).lean(),
    TimeOff.find({
      scope: 'clinic',
      endUtc: { $gt: new Date(now.getTime() - DAY) },
      startUtc: { $lt: new Date(now.getTime() + 15 * DAY) },
    }).lean(),
  ]);
  return openStatus(schedules, holidays, now);
}
