// Signed links and tokens (P-R01, P-R02, P-R03, L-R07). All use LINK_SIGNING_SECRET.
import { env } from '../config/env.js';
import { signLink, verifyLink } from '../utils/misc.js';
import { DAY, MINUTE, formatPktDate } from '../utils/time.js';

const site = () => env.publicSiteUrl || '';

// ---------- calendar file link: valid 7 days ----------

export function calendarLink(reference, now = new Date()) {
  const exp = Math.floor((now.getTime() + 7 * DAY) / 1000);
  const sig = signLink(`ics:${reference}:${exp}`);
  return `${site()}/api/bookings/${reference}/calendar.ics?exp=${exp}&sig=${sig}`;
}

export function verifyCalendar(reference, exp, sig, now = new Date()) {
  if (!exp || Number(exp) * 1000 < now.getTime()) return false;
  return verifyLink(`ics:${reference}:${exp}`, sig);
}

/** RFC 5545 calendar file. Times are UTC ('Z'), so any calendar app shows PKT correctly. */
export function buildIcs({ reference, doctorName, startUtc, endUtc, clinicName, address }) {
  const fmt = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClinicDesk//Appointments//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${reference}@clinicdesk`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(startUtc)}`,
    `DTEND:${fmt(endUtc)}`,
    `SUMMARY:${esc(`Appointment with ${doctorName}`)}`,
    `LOCATION:${esc([clinicName, address].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${esc(`Reference ${reference}. ${formatPktDate(startUtc)}. Please arrive 10 minutes early.`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

// ---------- QR check-in token (P-R03) ----------

export function checkinToken(appt) {
  const body = `${appt._id}.${Math.floor(new Date(appt.startUtc).getTime() / 1000)}`;
  return `${body}.${signLink(`qr:${body}`)}`;
}

/** Returns {appointmentId, startSec} or null when the token is not genuine. */
export function readCheckinToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [id, startSec, sig] = parts;
  if (!/^[a-f0-9]{24}$/.test(id) || !/^\d+$/.test(startSec)) return null;
  if (!verifyLink(`qr:${id}.${startSec}`, sig)) return null;
  return { appointmentId: id, startSec: Number(startSec) };
}

export const CHECKIN_EARLY = 60 * MINUTE;
export const CHECKIN_LATE = 30 * MINUTE;

// ---------- waitlist leave link (P-R02) ----------

export function waitlistLeaveLink(entryId) {
  const sig = signLink(`wl:${entryId}`);
  return `${site()}/waitlist/leave?id=${entryId}&sig=${sig}`;
}

export const verifyWaitlistSig = (entryId, sig) => verifyLink(`wl:${entryId}`, sig);

// ---------- unsubscribe link (L-R06, L-R07) ----------

export function unsubscribeLink(email) {
  const e = Buffer.from(email).toString('base64url');
  return `${site()}/api/unsubscribe?e=${e}&sig=${signLink(`unsub:${email}`)}`;
}

export function readUnsubscribe(e, sig) {
  try {
    const email = Buffer.from(String(e), 'base64url').toString('utf8');
    return verifyLink(`unsub:${email}`, sig) ? email : null;
  } catch {
    return null;
  }
}
