// Seed data sets of Section 12.5. Fake data only (N-R06): made-up names such
// as 'Fatima Chaudhry' (the site shows a sample-data notice), phones like
// +923000000001 and emails at example.com unless SEED_PATIENT_EMAIL_DOMAIN
// names a team-owned domain.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  Appointment,
  AuditLog,
  Campaign,
  ChatSession,
  Counter,
  DataRequest,
  Doctor,
  FileAsset,
  Notification,
  OtpCode,
  Patient,
  Schedule,
  Settings,
  TimeOff,
  User,
  Visit,
  Waitlist,
} from '../models/index.js';
import { makeReference } from '../utils/misc.js';
import { MINUTE, addDays, pktDateString, pktToUtc, weekdayOf } from '../utils/time.js';
import { clearSettingsCache } from './core.js';

const oid = (hex) => new mongoose.Types.ObjectId(hex);

// Made-up but natural names for sample patients (client request, Dec 2026).
// sampleName(n) is unique for n = 1..399.
const FIRST = ['Ali', 'Fatima', 'Usman', 'Sana', 'Hassan', 'Mariam', 'Bilal', 'Zainab', 'Omar', 'Hira', 'Kamran', 'Amna', 'Fahad', 'Rabia', 'Danish', 'Nida', 'Imran', 'Saima', 'Junaid', 'Areeba', 'Faisal', 'Mehwish', 'Tariq', 'Iqra', 'Adeel', 'Khadija', 'Shahid', 'Noor', 'Waqas', 'Sadia', 'Zeeshan', 'Ayesha'];
const LAST = ['Raza', 'Ahmed', 'Khan', 'Malik', 'Iqbal', 'Hussain', 'Butt', 'Chaudhry', 'Siddiqui', 'Javed', 'Aslam', 'Shah', 'Mirza', 'Anwar', 'Akhtar', 'Farooq', 'Rauf', 'Haider', 'Abbasi', 'Nawaz', 'Saleem', 'Rashid', 'Baig'];
export function sampleName(n) {
  return `${FIRST[n % FIRST.length]} ${LAST[(n * 7 + Math.floor(n / FIRST.length)) % LAST.length]}`;
}
const REASONS = ['Check-up', 'Toothache', 'Fever', 'Follow-up', 'Cough and cold', 'Skin rash', 'Vaccination', 'Back pain', 'Blood pressure check', 'Stomach ache'];
export const sampleReason = (start) => REASONS[Math.floor(start.getTime() / 60000 / 20) % REASONS.length];

export const SEED_IDS = {
  aamir: oid('665f00000000000000000a01'),
  bushra: oid('665f00000000000000000a02'),
  hamza: oid('665f00000000000000000a03'),
  inactive: oid('665f00000000000000000a04'),
};

const emailDomain = () => process.env.SEED_PATIENT_EMAIL_DOMAIN || 'example.com';
const staffDomain = () => process.env.SEED_STAFF_EMAIL_DOMAIN || 'example.com';

export const S0_DOCTORS = [
  {
    _id: SEED_IDS.aamir,
    name: 'Dr. Aamir Sheikh',
    // Sample portrait: an illustration of an invented person, never a photo of a real one (U-R15).
    photo: { url: '/illustrations/doctors/aamir.webp' },
    specialty: 'Dentist',
    qualifications: 'BDS',
    bio: 'Check-ups, fillings, root canal treatment and children’s dental care.',
    feePkr: 1500,
    slotMinutes: 20,
    active: true,
    hours: { weekdays: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' },
  },
  {
    _id: SEED_IDS.bushra,
    name: 'Dr. Bushra Malik',
    // Sample portrait: an illustration of an invented person, never a photo of a real one (U-R15).
    photo: { url: '/illustrations/doctors/bushra.webp' },
    specialty: 'General physician',
    qualifications: 'MBBS',
    bio: 'Fever, flu, blood pressure, diabetes follow-up and general check-ups for adults.',
    feePkr: 1500,
    slotMinutes: 15,
    active: true,
    hours: { weekdays: [1, 2, 3, 4, 5], start: '14:00', end: '17:00' },
  },
  {
    _id: SEED_IDS.hamza,
    name: 'Dr. Hamza Qureshi',
    // Sample portrait: an illustration of an invented person, never a photo of a real one (U-R15).
    photo: { url: '/illustrations/doctors/hamza.webp' },
    specialty: 'Paediatrician',
    qualifications: 'MBBS, FCPS (Paediatrics)',
    bio: 'Care for babies and children: growth checks, vaccinations, fever and coughs.',
    feePkr: 2000,
    slotMinutes: 15,
    active: true,
    hours: { weekdays: [2, 4], start: '10:00', end: '13:00' },
  },
  {
    _id: SEED_IDS.inactive,
    name: 'Dr. Saad Rehman',
    specialty: 'Dermatologist',
    qualifications: 'MBBS',
    bio: 'Inactive fake profile. Must not show on the public site.',
    feePkr: 2500,
    slotMinutes: 30,
    active: false,
    hours: { weekdays: [6], start: '10:00', end: '12:00' },
  },
];

export const S0_SETTINGS = {
  clinicName: 'ClinicDesk Family Clinic',
  address: 'Main Boulevard, Model Town, Lahore',
  phone: '+92 42 0000 0000',
  whatsappNumber: '',
  hoursText: 'Mon to Fri, 09:00 to 17:00 PKT. Closed on Saturday and Sunday.',
  mapUrl: 'https://www.openstreetmap.org/search?query=Model%20Town%20Lahore',
  faq: [
    { q: 'Do I pay online?', a: 'No. There are no online payments. You pay the fee at the clinic.' },
    { q: 'Can I change my booking?', a: 'Yes. Use My bookings up to 2 hours before your visit, or phone the clinic.' },
    { q: 'Who answers the chat?', a: 'An automated assistant answers first. Type "human" at any time to reach staff.' },
  ],
  leadHours: 2,
  horizonDays: 30,
  cutoffHours: 2,
  reminderHours: [24, 2],
  followUpSendTime: '09:00',
  quietStart: '21:00',
  quietEnd: '08:00',
  emailDailyLimit: 300,
  botEnabled: true,
};

const DATA_MODELS = [Appointment, Visit, Patient, Notification, OtpCode, FileAsset, Campaign, ChatSession, Waitlist, DataRequest, TimeOff, Schedule, Doctor, Counter];

/** Remove seedable data. Users and the audit log stay unless asked. */
export async function resetData({ users = false, audit = false } = {}) {
  for (const M of DATA_MODELS) await M.deleteMany({});
  await Settings.deleteMany({});
  if (users) await User.deleteMany({});
  if (audit) await AuditLog.deleteMany({});
  clearSettingsCache();
}

function randomPassword() {
  return `${crypto.randomBytes(9).toString('base64url')}-${crypto.randomInt(1000, 9999)}`;
}

/** Create or keep an account. Passwords come from env or are generated and printed once. */
async function ensureUser({ email, name, role, doctorId = null, password, mustChangePassword }) {
  const existing = await User.findOne({ email });
  if (existing) {
    if (doctorId && String(existing.doctorId) !== String(doctorId)) {
      existing.doctorId = doctorId;
      await existing.save();
    }
    return { email, created: false };
  }
  const pw = password || randomPassword();
  await User.create({
    name,
    email,
    role,
    doctorId,
    passwordHash: await bcrypt.hash(pw, 12),
    mustChangePassword: mustChangePassword ?? !password,
  });
  return { email, created: true, generatedPassword: password ? undefined : pw };
}

/** S0 (base): clinic, doctors, schedules, one admin and two doctor accounts. */
export async function seedS0({ accounts = true, env = process.env } = {}) {
  await Settings.findByIdAndUpdate('clinic', { $set: S0_SETTINGS }, { upsert: true });
  clearSettingsCache();
  for (const d of S0_DOCTORS) {
    const { hours, ...doc } = d;
    await Doctor.findByIdAndUpdate(d._id, { $set: doc }, { upsert: true });
    await Schedule.deleteMany({ doctorId: d._id });
    await Schedule.insertMany(hours.weekdays.map((weekday) => ({ doctorId: d._id, weekday, start: hours.start, end: hours.end })));
  }
  const created = [];
  if (accounts) {
    created.push(
      await ensureUser({
        email: (env.SEED_ADMIN_EMAIL || `admin@${staffDomain()}`).toLowerCase(),
        name: 'Ayesha Khan',
        role: 'admin',
        password: env.SEED_ADMIN_PASSWORD,
        mustChangePassword: false,
      }),
      await ensureUser({
        email: `dr.aamir@${staffDomain()}`,
        name: 'Dr. Aamir Sheikh',
        role: 'doctor',
        doctorId: SEED_IDS.aamir,
        password: env.SEED_DOCTOR_PASSWORD,
        mustChangePassword: false,
      }),
      await ensureUser({
        email: `dr.bushra@${staffDomain()}`,
        name: 'Dr. Bushra Malik',
        role: 'doctor',
        doctorId: SEED_IDS.bushra,
        password: env.SEED_DOCTOR_PASSWORD,
        mustChangePassword: false,
      }),
    );
  }
  return { doctors: S0_DOCTORS.length, accounts: created };
}

// ---------- helpers for booking seeds ----------

function slotTimes(doctor, dateStr) {
  const { hours, slotMinutes } = doctor;
  if (!hours.weekdays.includes(weekdayOf(dateStr))) return [];
  const out = [];
  let t = pktToUtc(dateStr, hours.start).getTime();
  const end = pktToUtc(dateStr, hours.end).getTime();
  while (t + slotMinutes * MINUTE <= end) {
    out.push(new Date(t));
    t += slotMinutes * MINUTE;
  }
  return out;
}

async function fakePatient(n) {
  const nn = String(n).padStart(2, '0');
  const phone = `+92300${String(n).padStart(7, '0')}`;
  return Patient.findOneAndUpdate(
    { phoneE164: phone },
    {
      $setOnInsert: {
        name: sampleName(n),
        phoneE164: phone,
        email: `patient${nn}@${emailDomain()}`,
        emailOptIn: n % 3 === 0,
        whatsappOptIn: true,
      },
    },
    { upsert: true, new: true },
  ).lean();
}

function apptDoc({ doctor, patient, start, status, source, createdAt }) {
  const active = status === 'booked' || status === 'completed' || status === 'no_show';
  const doc = {
    reference: makeReference(),
    doctorId: doctor._id,
    patientId: patient._id,
    startUtc: start,
    endUtc: new Date(start.getTime() + doctor.slotMinutes * MINUTE),
    status,
    source,
    reason: sampleReason(start),
    contactName: patient.name,
    contactPhone: patient.phoneE164,
    contactEmail: patient.email,
    feePkr: doctor.feePkr,
    history: [{ at: createdAt, action: 'created', by: 'seed' }],
    createdAt,
    updatedAt: createdAt,
  };
  if (active) doc.activeSlotKey = `${doctor._id}:${start.toISOString()}`;
  return doc;
}

/** Spread items over working days, using distinct slots. */
function pickSlots(doctor, dates, count, offset = 0) {
  const all = dates.flatMap((d) => slotTimes(doctor, d));
  if (all.length < count) throw new Error(`Not enough slots for ${doctor.name}`);
  const step = Math.max(1, Math.floor(all.length / count));
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(all[(offset + i * step) % all.length]);
  return [...new Set(out.map((d) => d.getTime()))].map((t) => new Date(t)).slice(0, count);
}

/**
 * S1 (reports): 40 bookings in one 30-day range, 20 per doctor, fee Rs 1,500.
 * Totals: completed 22, no_show 6, cancelled 8 (5 by patient, 3 by clinic), booked 4.
 * Source: web 24, whatsapp 10, admin 6. No-show rate 6 of 28 (21.4%). Fees PKR 33,000.
 */
export async function seedS1({ now = new Date() } = {}) {
  const today = pktDateString(now);
  const from = addDays(today, -25);
  const to = addDays(today, 4);
  const pastDates = [];
  for (let d = from; d < today; d = addDays(d, 1)) pastDates.push(d);
  const futureDates = [];
  for (let d = addDays(today, 1); d <= to; d = addDays(d, 1)) futureDates.push(d);

  const [aamir, bushra] = [S0_DOCTORS[0], S0_DOCTORS[1]];
  const plan = [
    { doctor: aamir, completed: 12, no_show: 3, cancelled_by_patient: 3, cancelled_by_clinic: 1, booked: 1 },
    { doctor: bushra, completed: 10, no_show: 3, cancelled_by_patient: 2, cancelled_by_clinic: 2, booked: 3 },
  ];
  const sources = [...Array(24).fill('web'), ...Array(10).fill('whatsapp'), ...Array(6).fill('admin')];
  const docs = [];
  let patientNo = 1;
  let sourceIdx = 0;
  for (const p of plan) {
    const pastCount = p.completed + p.no_show + p.cancelled_by_patient + p.cancelled_by_clinic;
    const past = pickSlots(p.doctor, pastDates, pastCount, 1);
    const future = pickSlots(p.doctor, futureDates, p.booked, 0);
    const statuses = [
      ...Array(p.completed).fill('completed'),
      ...Array(p.no_show).fill('no_show'),
      ...Array(p.cancelled_by_patient).fill('cancelled_by_patient'),
      ...Array(p.cancelled_by_clinic).fill('cancelled_by_clinic'),
    ];
    for (let i = 0; i < past.length; i += 1) {
      const patient = await fakePatient(patientNo);
      patientNo = (patientNo % 30) + 1;
      docs.push(apptDoc({ doctor: p.doctor, patient, start: past[i], status: statuses[i], source: sources[sourceIdx++], createdAt: new Date(past[i].getTime() - 3 * 86400000) }));
    }
    for (const start of future) {
      const patient = await fakePatient(patientNo);
      patientNo = (patientNo % 30) + 1;
      docs.push(apptDoc({ doctor: p.doctor, patient, start, status: 'booked', source: sources[sourceIdx++], createdAt: new Date(now.getTime() - 86400000) }));
    }
  }
  await Appointment.insertMany(docs);
  const expected = {
    range: { from, to },
    total: 40,
    completed: 22,
    no_show: 6,
    cancelled: 8,
    cancelledByPatient: 5,
    cancelledByClinic: 3,
    booked: 4,
    perDoctor: { 'Dr. Aamir Sheikh': { completed: 12, no_show: 3, cancelled: 4, booked: 1 }, 'Dr. Bushra Malik': { completed: 10, no_show: 3, cancelled: 4, booked: 3 } },
    sources: { web: 24, whatsapp: 10, admin: 6 },
    noShowRate: '21.4% (6 of 28)',
    fees: 'PKR 33,000',
  };
  return expected;
}

/** S2 (load): 1,000 fake bookings over the past 90 days for report timing (G-T11). */
export async function seedS2({ now = new Date(), count = 1000 } = {}) {
  const today = pktDateString(now);
  const from = addDays(today, -90);
  const dates = [];
  for (let d = from; d < today; d = addDays(d, 1)) dates.push(d);
  const [aamir, bushra] = [S0_DOCTORS[0], S0_DOCTORS[1]];
  const slots = [
    ...dates.flatMap((d) => slotTimes(aamir, d).map((s) => ({ doctor: aamir, s }))),
    ...dates.flatMap((d) => slotTimes(bushra, d).map((s) => ({ doctor: bushra, s }))),
  ];
  const statuses = ['completed', 'completed', 'completed', 'no_show', 'cancelled_by_patient', 'completed', 'cancelled_by_clinic', 'completed'];
  const sources = ['web', 'web', 'whatsapp', 'admin', 'web'];
  const docs = [];
  const step = slots.length / count;
  for (let i = 0; i < count && i < slots.length; i += 1) {
    const { doctor, s } = slots[Math.floor(i * step)];
    const patient = await fakePatient((i % 60) + 1);
    docs.push(apptDoc({ doctor, patient, start: s, status: statuses[i % statuses.length], source: sources[i % sources.length], createdAt: new Date(s.getTime() - 2 * 86400000) }));
  }
  for (let i = 0; i < docs.length; i += 500) await Appointment.insertMany(docs.slice(i, i + 500));
  return { range: { from, to: addDays(today, -1) }, total: docs.length };
}

/** Next Monday after today (PKT). */
export function nextMonday(now = new Date()) {
  const today = pktDateString(now);
  const wd = weekdayOf(today);
  const ahead = wd === 1 ? 7 : (8 - wd) % 7 || 7;
  return addDays(today, ahead);
}

/** S3 (waitlist): Dr. Aamir Sheikh fully booked next Monday (9 bookings) and 4 waitlist entries. */
export async function seedS3({ now = new Date(), env = process.env } = {}) {
  const monday = nextMonday(now);
  const aamir = S0_DOCTORS[0];
  const docs = [];
  const times = slotTimes(aamir, monday);
  for (let i = 0; i < times.length; i += 1) {
    const patient = await fakePatient(40 + i);
    docs.push(apptDoc({ doctor: aamir, patient, start: times[i], status: 'booked', source: 'web', createdAt: new Date(now.getTime() - 3600000) }));
  }
  await Appointment.insertMany(docs);
  const teamEmails = (env.SEED_TEAM_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const entries = [];
  for (let i = 0; i < 4; i += 1) {
    entries.push({
      doctorId: aamir._id,
      name: sampleName(300 + i),
      phoneE164: `+92300100000${i + 1}`,
      email: teamEmails[i % (teamEmails.length || 1)] || `waitlist${i + 1}@${emailDomain()}`,
      fromDate: monday,
      toDate: addDays(monday, 2),
      status: 'active',
      expiresAt: pktToUtc(addDays(monday, 3)),
      createdAt: new Date(now.getTime() - (10 - i) * 60000),
    });
  }
  await Waitlist.insertMany(entries);
  return { monday, bookings: docs.length, waitlist: entries.length };
}

/** Demo reset (P-R09): everything except users and the audit log, then S0 again. */
export async function resetDemoData() {
  await resetData({ users: false, audit: false });
  const result = await seedS0({ accounts: true });
  return { reseeded: 'S0', doctors: result.doctors };
}
