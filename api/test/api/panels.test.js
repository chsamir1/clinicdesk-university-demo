// Doctor Panel (E), Admin Panel (F), Reports (G) and Files (I).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Appointment, AuditLog, FileAsset, Notification, Patient, Visit } from '../../src/models/index.js';
import { setFileService } from '../../src/services/integrations.js';
import { seedS1, S0_DOCTORS } from '../../src/services/seedData.js';
import { addDays, pktDateString, pktToUtc, todayPkt } from '../../src/utils/time.js';
import {
  AAMIR,
  ADMIN,
  BUSHRA,
  bookingBody,
  freshSeed,
  insertBooking,
  login,
  makeApp,
  nextMonday,
  startDb,
  stopDb,
} from '../helpers.js';

let app;
const stored = new Map();
const fakeFiles = {
  async upload(buffer, opts) {
    const id = `${opts.folder}/${Math.random().toString(16).slice(2)}`;
    stored.set(id, { bytes: buffer.length, ...opts });
    return { public_id: id, format: opts.format || 'jpg' };
  },
  async destroy(id) {
    stored.delete(id);
    return { result: 'ok' };
  },
  signedUrl: (id, o) => `https://files.example.test/${id}.pdf?exp=${Math.floor(o.expiresAt / 1000)}&sig=x`,
  photoUrl: (id, w) => `https://files.example.test/f_auto,q_auto,w_${w}/${id}`,
  ping: async () => true,
};

beforeAll(async () => {
  await startDb();
  app = makeApp();
  setFileService(fakeFiles);
});
afterAll(async () => {
  setFileService(null);
  await stopDb();
});
beforeEach(freshSeed);

const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024, 0x20)]);
const jpg = (size) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 1)]);

describe('Module E: Doctor Panel', () => {
  it('E-T01: the day view lists bookings in time order', async () => {
    const date = nextMonday(2);
    for (const [i, t] of ['11:00', '09:00', '10:00', '09:40'].entries()) {
      await insertBooking({ start: pktToUtc(date, t), phone: `+92300000010${i}`, name: `Test Patient 1${i}` });
    }
    const res = await request(app).get(`/api/doctor/day?date=${date}`).set('Cookie', await login(app, AAMIR));
    expect(res.status).toBe(200);
    expect(res.body.appointments.map((a) => a.start)).toEqual(
      ['09:00', '09:40', '10:00', '11:00'].map((t) => pktToUtc(date, t).toISOString()),
    );
    expect(res.body.ribbon).toHaveLength(9);
  });

  it('E-T04: completed before the start returns 422; after the start 200', async () => {
    const cookie = await login(app, AAMIR);
    const future = await insertBooking({ start: pktToUtc(nextMonday(2), '09:00') });
    const r1 = await request(app).patch(`/api/doctor/appointments/${future._id}/outcome`).set('Cookie', cookie).send({ status: 'completed' });
    expect(r1.status).toBe(422);
    expect(r1.body.error.message).toBe('Visit has not started yet.');
    const past = await insertBooking({ start: new Date(Date.now() - 2 * 3600000), phone: '+923000000055' });
    const r2 = await request(app).patch(`/api/doctor/appointments/${past._id}/outcome`).set('Cookie', cookie).send({ status: 'completed' });
    expect(r2.status).toBe(200);
  });

  it('E-T05 and E-T06: notes of 2000 characters save; 2001 fail; notes never reach admin views or CSV', async () => {
    const cookie = await login(app, AAMIR);
    const appt = await insertBooking({ start: new Date(Date.now() - 3600000) });
    const ok = await request(app).put(`/api/doctor/appointments/${appt._id}/visit`).set('Cookie', cookie).send({ notes: 'x'.repeat(2000) });
    expect(ok.status).toBe(200);
    const bad = await request(app).put(`/api/doctor/appointments/${appt._id}/visit`).set('Cookie', cookie).send({ notes: 'x'.repeat(2001) });
    expect(bad.status).toBe(400);
    await request(app).put(`/api/doctor/appointments/${appt._id}/visit`).set('Cookie', cookie).send({ notes: 'ZEBRA-NOTE-77' });
    const admin = await login(app, ADMIN);
    const views = await Promise.all([
      request(app).get(`/api/admin/bookings/${appt._id}`).set('Cookie', admin),
      request(app).get('/api/admin/bookings').set('Cookie', admin),
      request(app).get(`/api/admin/reports.csv?from=${addDays(todayPkt(), -1)}&to=${todayPkt()}`).set('Cookie', admin),
      request(app).get('/api/admin/dashboard').set('Cookie', admin),
      request(app).get('/api/admin/audit').set('Cookie', admin),
    ]);
    for (const v of views) {
      expect(v.status).toBe(200);
      expect(v.text).not.toContain('ZEBRA-NOTE-77');
    }
  });

  it('E-T07: follow-up tomorrow with 160 characters is pending; yesterday and 161 characters fail', async () => {
    const cookie = await login(app, AAMIR);
    const appt = await insertBooking({ start: new Date(Date.now() - 3600000) });
    const url = `/api/doctor/appointments/${appt._id}/visit`;
    const ok = await request(app).put(url).set('Cookie', cookie).send({ followUpDate: addDays(todayPkt(), 1), followUpMessage: 'm'.repeat(160) });
    expect(ok.status).toBe(200);
    expect(ok.body.followUpStatus).toBe('pending');
    expect((await request(app).put(url).set('Cookie', cookie).send({ followUpDate: addDays(todayPkt(), -1) })).status).toBe(400);
    expect((await request(app).put(url).set('Cookie', cookie).send({ followUpDate: addDays(todayPkt(), 3), followUpMessage: 'm'.repeat(161) })).status).toBe(400);
  });

  it('E-T08: blocked time lists the booking for the admin and offers no slots', async () => {
    const date = nextMonday(2);
    const appt = await insertBooking({ start: pktToUtc(date, '10:00') });
    const res = await request(app).post('/api/doctor/time-off').set('Cookie', await login(app, AAMIR)).send({ date, from: '09:30', to: '11:00' });
    expect(res.status).toBe(201);
    expect(res.body.bookingsNeedAttention).toBe(1);
    expect((await Appointment.findById(appt._id)).status).toBe('booked');
    const slots = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${date}`);
    const starts = slots.body.slots.map((s) => s.start);
    expect(starts).not.toContain(pktToUtc(date, '10:20').toISOString());
    expect(starts).toContain(pktToUtc(date, '11:00').toISOString());
    const dash = await request(app).get('/api/admin/dashboard').set('Cookie', await login(app, ADMIN));
    expect(dash.body.needsAttention.some((n) => n.reference === appt.reference)).toBe(true);
  });

  it('E-T09: another doctor gets 404 for the appointment', async () => {
    const appt = await insertBooking({ start: pktToUtc(nextMonday(2), '09:00') });
    expect((await request(app).get(`/api/doctor/appointments/${appt._id}`).set('Cookie', await login(app, BUSHRA))).status).toBe(404);
  });
});

describe('Module F: Admin Panel', () => {
  it('F-T02 and F-T03: create a doctor; bad fee and slot length return 400', async () => {
    const admin = await login(app, ADMIN);
    const ok = await request(app).post('/api/admin/doctors').set('Cookie', admin).send({ name: 'Dr. Test New', specialty: 'Dentist', feePkr: 1500, slotMinutes: 15 });
    expect(ok.status).toBe(201);
    expect(ok.body.feeText).toBe('Rs 1,500');
    const photo = await request(app).post('/api/admin/files').set('Cookie', admin).field('kind', 'photo').field('doctorId', ok.body.id).attach('file', jpg(1024 * 1024), 'photo.jpg');
    expect(photo.status).toBe(201);
    const pub = await request(app).get('/api/doctors');
    expect(pub.body.doctors.find((d) => d.id === ok.body.id).photoUrl).toContain('f_auto');
    for (const body of [{ feePkr: -100 }, { feePkr: 1.5 }, { slotMinutes: 25 }]) {
      const r = await request(app).post('/api/admin/doctors').set('Cookie', admin).send({ name: 'Dr. Test Bad', specialty: 'Dentist', feePkr: 1500, slotMinutes: 15, ...body });
      expect(r.status).toBe(400);
      expect(r.body.error.fields[0]).toBe(Object.keys(body)[0]);
    }
  });

  it('F-T04: a Tuesday holiday removes Tuesday slots only', async () => {
    const admin = await login(app, ADMIN);
    const created = await request(app).post('/api/admin/doctors').set('Cookie', admin).send({ name: 'Dr. Test Sched', specialty: 'Dentist', feePkr: 1000, slotMinutes: 30 });
    const id = created.body.id;
    await request(app).put(`/api/admin/doctors/${id}/schedule`).set('Cookie', admin).send({ rows: [1, 2, 3].map((weekday) => ({ weekday, start: '10:00', end: '14:00' })) });
    const mon = nextMonday(2);
    const tue = addDays(mon, 1);
    const wed = addDays(mon, 2);
    await request(app).post('/api/admin/time-off').set('Cookie', admin).send({ scope: 'clinic', date: tue, reason: 'Holiday' });
    const count = async (d) => (await request(app).get(`/api/doctors/${id}/slots?date=${d}`)).body.slots.length;
    expect(await count(mon)).toBe(8);
    expect(await count(tue)).toBe(0);
    expect(await count(wed)).toBe(8);
  });

  it('F-T05: filters and paging match a database count', async () => {
    await seedS1();
    const admin = await login(app, ADMIN);
    const f = await request(app).get(`/api/admin/bookings?doctorId=${AAMIR.id}&status=booked`).set('Cookie', admin);
    expect(f.body.total).toBe(await Appointment.countDocuments({ doctorId: AAMIR.id, status: 'booked' }));
    const p1 = await request(app).get('/api/admin/bookings?page=1').set('Cookie', admin);
    const p2 = await request(app).get('/api/admin/bookings?page=2').set('Cookie', admin);
    expect(p1.body.bookings).toHaveLength(20);
    expect(p2.body.bookings).toHaveLength(20);
    const one = p1.body.bookings[0];
    const byPhone = await request(app).get(`/api/admin/bookings?q=${one.phone.slice(-5)}`).set('Cookie', admin);
    expect(byPhone.body.bookings.some((b) => b.id === one.id)).toBe(true);
  });

  it('F-T06 and F-T07: admin booking for a walk-in; clinic cancel creates a notice', async () => {
    const admin = await login(app, ADMIN);
    const body = { doctorId: AAMIR.id, start: pktToUtc(nextMonday(2), '09:00').toISOString(), name: 'Test Walk In', phone: '03000000300' };
    const r1 = await request(app).post('/api/admin/bookings').set('Cookie', admin).send(body);
    expect(r1.status).toBe(201);
    expect(r1.body.source).toBe('admin');
    expect((await request(app).post('/api/admin/bookings').set('Cookie', admin).send({ ...body, phone: '03000000301' })).status).toBe(409);
    const c = await request(app).patch(`/api/admin/bookings/${r1.body.id}`).set('Cookie', admin).send({ status: 'cancelled_by_clinic' });
    expect(c.body.status).toBe('cancelled_by_clinic');
    expect(await Notification.countDocuments({ appointmentId: r1.body.id, type: 'booking_cancelled' })).toBeGreaterThan(0);
  });

  it('F-T08: the patient page has no notes field', async () => {
    const r = await request(app).post('/api/bookings').send(bookingBody());
    const appt = await Appointment.findById(r.body.id).lean();
    await Visit.create({ appointmentId: appt._id, doctorId: appt.doctorId, patientId: appt.patientId, notes: 'ZEBRA-NOTE-77' });
    const res = await request(app).get(`/api/admin/patients/${appt.patientId}`).set('Cookie', await login(app, ADMIN));
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('ZEBRA-NOTE-77');
    expect(res.text).not.toMatch(/"notes"/);
  });

  it('F-T09 and I-T04 to I-T07: attach a report; access rules for the signed link; delete', async () => {
    const admin = await login(app, ADMIN);
    const r = await request(app).post('/api/bookings').send(bookingBody({ email: 'owner@example.com' }));
    const up = await request(app).post('/api/admin/files').set('Cookie', admin).field('kind', 'report').field('appointmentId', r.body.id).attach('file', pdf, 'report.pdf');
    expect(up.status).toBe(201);
    const fileId = up.body.id;
    expect(stored.get((await FileAsset.findById(fileId)).publicId).deliveryType).toBe('authenticated');
    // Admin 200, unrelated doctor 404, treating doctor 200.
    expect((await request(app).get(`/api/files/${fileId}/link`).set('Cookie', admin)).status).toBe(200);
    expect((await request(app).get(`/api/files/${fileId}/link`).set('Cookie', await login(app, BUSHRA))).status).toBe(404);
    expect((await request(app).get(`/api/files/${fileId}/link`).set('Cookie', await login(app, AAMIR))).status).toBe(200);
    expect((await request(app).get(`/api/files/${fileId}/link`)).status).toBe(401);
    // I-T07: a doctor cannot upload.
    const doc = await request(app).post('/api/admin/files').set('Cookie', await login(app, AAMIR)).field('kind', 'report').field('appointmentId', r.body.id).attach('file', pdf, 'r.pdf');
    expect(doc.status).toBe(403);
    expect(await FileAsset.countDocuments({ kind: 'report', appointmentId: r.body.id })).toBe(1);
    // report_ready notice
    expect(await Notification.countDocuments({ type: 'report_ready', appointmentId: r.body.id })).toBeGreaterThan(0);
    // Delete; the old link is gone.
    expect((await request(app).delete(`/api/admin/files/${fileId}`).set('Cookie', admin)).status).toBe(200);
    expect((await request(app).get(`/api/files/${fileId}/link`).set('Cookie', admin)).status).toBe(404);
  });

  it('I-T02: photo size and type checks: 2 MB 201, 6 MB 413, fake jpg 415, PDF as photo 415', async () => {
    const admin = await login(app, ADMIN);
    const send = (buf, name) => request(app).post('/api/admin/files').set('Cookie', admin).field('kind', 'photo').field('doctorId', AAMIR.id).attach('file', buf, name);
    expect((await send(jpg(2 * 1024 * 1024), 'a.jpg')).status).toBe(201);
    expect((await send(jpg(6 * 1024 * 1024), 'b.jpg')).status).toBe(413);
    expect((await send(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]), 'c.jpg')).status).toBe(415);
    expect((await send(pdf.subarray(0, 2000), 'd.jpg')).status).toBe(415);
  });

  it('I-T10: a broken file service returns 502 and writes no record', async () => {
    setFileService({ ...fakeFiles, upload: async () => { throw new Error('bad key'); } });
    const r = await request(app).post('/api/bookings').send(bookingBody());
    const res = await request(app).post('/api/admin/files').set('Cookie', await login(app, ADMIN)).field('kind', 'report').field('appointmentId', r.body.id).attach('file', pdf, 'r.pdf');
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe('File service unavailable.');
    expect(await FileAsset.countDocuments({ kind: 'report' })).toBe(0);
    setFileService(fakeFiles);
  });

  it('F-T10 and F-T11: settings change lead time (audited) and switch the bot off', async () => {
    const admin = await login(app, ADMIN);
    const current = (await request(app).get('/api/admin/settings').set('Cookie', admin)).body;
    const { updatedAt, ...rest } = current;
    void updatedAt;
    expect((await request(app).put('/api/admin/settings').set('Cookie', admin).send({ ...rest, leadHours: 4, botEnabled: false })).status).toBe(200);
    const in3h = new Date(Date.now() + 3 * 3600000);
    const r = await request(app).post('/api/bookings').send(bookingBody({ start: in3h.toISOString() }));
    expect(r.status).toBe(422);
    expect(await AuditLog.countDocuments({ action: 'settings.changed' })).toBe(1);
    const status = await request(app).get('/api/bot/status').set('x-api-key', process.env.BOT_API_KEY);
    expect(status.body).toEqual({ enabled: false });
    expect((await request(app).get('/api/bot/doctors').set('x-api-key', process.env.BOT_API_KEY)).status).toBe(503);
  });

  it('F-T15/F-T16: a doctor with bookings cannot be deleted (409)', async () => {
    await request(app).post('/api/bookings').send(bookingBody());
    const res = await request(app).delete(`/api/admin/doctors/${AAMIR.id}`).set('Cookie', await login(app, ADMIN));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Deactivate/);
  });

  it('N-T09: anonymise keeps booking counts', async () => {
    const r = await request(app).post('/api/bookings').send(bookingBody());
    const appt = await Appointment.findById(r.body.id).lean();
    const admin = await login(app, ADMIN);
    expect((await request(app).post(`/api/admin/patients/${appt.patientId}/anonymise`).set('Cookie', admin)).status).toBe(200);
    const p = await Patient.findById(appt.patientId).lean();
    expect(p.name).toBe('Anonymised patient');
    expect(p.email).toBeNull();
    expect(await Appointment.countDocuments({ patientId: appt.patientId })).toBe(1);
  });
});

describe('Module G: reports with seed S1', () => {
  let expected;
  beforeEach(async () => {
    expected = await seedS1();
  });

  it('G-T01, G-T04 to G-T07: totals, per doctor, rate, sources and fees match S1', async () => {
    const { from, to } = expected.range;
    const res = await request(app).get(`/api/admin/reports?from=${from}&to=${to}`).set('Cookie', await login(app, ADMIN));
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ booked: 4, completed: 22, no_show: 6, cancelled: 8, total: 40 });
    const a = res.body.perDoctor.find((d) => d.name === 'Dr. Aamir Sheikh');
    const b = res.body.perDoctor.find((d) => d.name === 'Dr. Bushra Malik');
    expect([a.completed, a.no_show, a.cancelled, a.booked]).toEqual([12, 3, 4, 1]);
    expect([b.completed, b.no_show, b.cancelled, b.booked]).toEqual([10, 3, 4, 3]);
    expect(res.body.noShow.text).toBe('21.4% (6 of 28)');
    expect(res.body.sources).toEqual({ web: 24, whatsapp: 10, admin: 6 });
    expect(res.body.fees.text).toBe('PKR 33,000');
    expect(res.body.fees.label).toBe('PKR, fees recorded, not payments received');
    expect(res.body.granularity).toBe('day');
  });

  it('G-T02 and G-T03: bad ranges 400; 90 days are grouped by week', async () => {
    const admin = await login(app, ADMIN);
    expect((await request(app).get('/api/admin/reports?from=2026-12-10&to=2026-12-01').set('Cookie', admin)).status).toBe(400);
    expect((await request(app).get('/api/admin/reports?from=2025-01-01&to=2026-02-05').set('Cookie', admin)).status).toBe(400);
    const r = await request(app).get(`/api/admin/reports?from=${addDays(todayPkt(), -89)}&to=${todayPkt()}`).set('Cookie', admin);
    expect(r.body.granularity).toBe('week');
    expect(r.body.series).toHaveLength(13);
  });

  it('G-T09: CSV has a guarded formula cell, matching row count and no notes column', async () => {
    const one = await Appointment.findOne({ status: 'completed' });
    await Appointment.updateOne({ _id: one._id }, { $set: { contactName: '=HYPERLINK("http://x")' } });
    const { from, to } = expected.range;
    const res = await request(app).get(`/api/admin/reports.csv?from=${from}&to=${to}`).set('Cookie', await login(app, ADMIN));
    expect(res.status).toBe(200);
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(res.text.trim().split('\r\n')).toHaveLength(41);
    expect(res.text.split('\r\n')[0]).not.toMatch(/note/i);
  });

  it('G-T10: a doctor sees only own numbers; doctorId is ignored', async () => {
    const { from, to } = expected.range;
    const res = await request(app).get(`/api/doctor/reports?from=${from}&to=${to}&doctorId=${BUSHRA.id}`).set('Cookie', await login(app, AAMIR));
    expect(res.status).toBe(200);
    expect(res.body.totals.total).toBe(20);
    expect(res.body.perDoctor.map((d) => d.name)).toEqual(['Dr. Aamir Sheikh']);
  });

  it('F-T01: dashboard figures match a database count', async () => {
    const res = await request(app).get('/api/admin/dashboard').set('Cookie', await login(app, ADMIN));
    const today = todayPkt();
    const todayCount = await Appointment.countDocuments({
      status: { $nin: ['cancelled_by_patient', 'cancelled_by_clinic'] },
      startUtc: { $gte: pktToUtc(today), $lt: pktToUtc(addDays(today, 1)) },
    });
    expect(res.body.figures.today).toBe(todayCount);
    expect(typeof res.body.figures.next7Days).toBe('number');
    expect(pktDateString(new Date())).toBe(res.body.date);
    void S0_DOCTORS;
  });
});
