import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import { createApp } from '../src/app.js';
import { Appointment } from '../src/models/index.js';
import { clearSettingsCache } from '../src/services/core.js';
import { setMailTransport } from '../src/services/mail.js';
import { setWhatsappTransport } from '../src/services/integrations.js';
import { resetData, seedS0, SEED_IDS, S0_DOCTORS } from '../src/services/seedData.js';
import { slotKey } from '../src/services/slots.js';
import { createIndexes } from '../scripts/create-indexes.js';
import { addDays, pktDateString, pktToUtc, weekdayOf } from '../src/utils/time.js';
import { makeReference } from '../src/utils/misc.js';

export const ADMIN = { email: 'admin@example.com', password: 'Admin-pass-for-tests-1' };
export const DOCTOR_PASSWORD = 'Doctor-pass-for-tests-1';
export const AAMIR = { email: 'dr.aamir@example.com', password: DOCTOR_PASSWORD, id: String(SEED_IDS.aamir) };
export const BUSHRA = { email: 'dr.bushra@example.com', password: DOCTOR_PASSWORD, id: String(SEED_IDS.bushra) };

export const outbox = [];

export async function startDb() {
  const uri = inject('mongoUri');
  const dbName = `t_${crypto.randomBytes(4).toString('hex')}`;
  await mongoose.connect(uri, { dbName });
  await createIndexes({ quiet: true });
  setMailTransport(async (msg) => {
    outbox.push(msg);
    return { messageId: `test-${outbox.length}` };
  });
  return dbName;
}

export async function stopDb() {
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
  setMailTransport(null);
  setWhatsappTransport(null);
}

export async function freshSeed() {
  await resetData({ users: true, audit: true });
  outbox.length = 0;
  clearSettingsCache();
  await seedS0({
    env: { SEED_ADMIN_EMAIL: ADMIN.email, SEED_ADMIN_PASSWORD: ADMIN.password, SEED_DOCTOR_PASSWORD: DOCTOR_PASSWORD },
  });
}

export function makeApp(opts = { rateLimits: false }) {
  return createApp(opts);
}

/** Cookie values from a response (the Secure flag stops supertest from replaying them over http). */
export function cookiesFrom(res) {
  return (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
}

export async function login(app, who) {
  const res = await request(app).post('/api/auth/login').send({ email: who.email, password: who.password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  return cookiesFrom(res);
}

/** Next date (PKT) on the given weekday, at least `minDays` ahead. */
export function nextWeekday(weekday, minDays = 1, now = new Date()) {
  let d = addDays(pktDateString(now), minDays);
  while (weekdayOf(d) !== weekday) d = addDays(d, 1);
  return d;
}

export const nextMonday = (minDays = 1) => nextWeekday(1, minDays);

export function bookingBody(overrides = {}) {
  return {
    doctorId: AAMIR.id,
    start: pktToUtc(nextMonday(2), '10:00').toISOString(),
    name: 'Test Patient 01',
    phone: '0300 0000001',
    email: 'patient01@example.com',
    ...overrides,
  };
}

/** Insert a booking directly (for times the API would refuse, such as 1 hour from now). */
export async function insertBooking({ doctor = S0_DOCTORS[0], start, phone = '+923000000099', email = 'direct@example.com', name = 'Test Patient 99', status = 'booked', patientId = new mongoose.Types.ObjectId() } = {}) {
  const doc = await Appointment.create({
    reference: makeReference(),
    doctorId: doctor._id,
    patientId,
    startUtc: start,
    endUtc: new Date(start.getTime() + doctor.slotMinutes * 60000),
    activeSlotKey: ['booked', 'completed', 'no_show'].includes(status) ? slotKey(doctor._id, start) : undefined,
    status,
    source: 'web',
    contactName: name,
    contactPhone: phone,
    contactEmail: email,
    feePkr: doctor.feePkr,
  });
  return doc.toObject();
}

export function lastCodeFor(email) {
  const msg = outbox.filter((m) => m.to === email && /code/i.test(m.subject)).pop();
  return msg ? msg.subject.match(/(\d{6})/)[1] : null;
}
