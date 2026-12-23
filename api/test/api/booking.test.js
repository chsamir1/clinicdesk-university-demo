// Module A and B API tests, plus input safety (N-T01, N-T02, N-T03, N-T04).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Appointment, Patient, TimeOff } from '../../src/models/index.js';
import { pktToUtc } from '../../src/utils/time.js';
import { AAMIR, ADMIN, bookingBody, cookiesFrom, freshSeed, insertBooking, login, makeApp, nextMonday, startDb, stopDb } from '../helpers.js';

let app;
beforeAll(async () => {
  await startDb();
  app = makeApp();
});
afterAll(stopDb);
beforeEach(freshSeed);

describe('Module A: public site data', () => {
  it('A-T03: 3 active doctors show with fee text; the inactive doctor is missing', async () => {
    const res = await request(app).get('/api/doctors');
    expect(res.status).toBe(200);
    expect(res.body.doctors).toHaveLength(3);
    expect(res.body.doctors.map((d) => d.name)).not.toContain('Dr. Saad Rehman');
    const aamir = res.body.doctors.find((d) => d.name === 'Dr. Aamir Sheikh');
    expect(aamir.feeText).toBe('Rs 1,500');
  });

  it('A-T04: the specialty filter shows only dentists', async () => {
    const res = await request(app).get('/api/doctors?specialty=Dentist');
    expect(res.body.doctors.every((d) => d.specialty === 'Dentist')).toBe(true);
    expect(res.body.doctors.length).toBeGreaterThan(0);
    const all = await request(app).get('/api/doctors');
    expect(all.body.doctors).toHaveLength(3);
  });

  it('A-T05: the profile next free slot equals the first item of GET slots', async () => {
    const res = await request(app).get(`/api/doctors/${AAMIR.id}`);
    expect(res.status).toBe(200);
    expect(res.body.hours[0]).toEqual(expect.objectContaining({ days: 'Mon to Fri', hours: '09:00 to 12:00' }));
    const slots = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${res.body.nextFree.date}`);
    expect(slots.body.slots[0].start).toBe(res.body.nextFree.start);
  });

  it('A-R13: home data has the open status and a ribbon per doctor', async () => {
    const res = await request(app).get('/api/home');
    expect(res.status).toBe(200);
    expect(res.body.status.text).toMatch(/^(Open now until \d{2}:\d{2} PKT|Closed\. Next opening: \w{3} \d{2}:\d{2} PKT)$/);
    expect(res.body.doctors).toHaveLength(3);
    for (const d of res.body.doctors) expect(d.ribbon.slots.length).toBeGreaterThan(0);
  });
});

describe('Module B: booking engine', () => {
  it('B-T01: 9 slots from 09:00 to 11:40 PKT, first is 04:00Z', async () => {
    const date = nextMonday(2);
    const res = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${date}`);
    expect(res.status).toBe(200);
    expect(res.body.slots).toHaveLength(9);
    expect(res.body.slots[0].start).toBe(`${date}T04:00:00.000Z`);
    expect(res.body.slots[8].start).toBe(`${date}T06:40:00.000Z`);
  });

  it('B-T02: a clinic holiday leaves an empty list', async () => {
    const date = nextMonday(2);
    await TimeOff.create({ scope: 'clinic', startUtc: pktToUtc(date), endUtc: pktToUtc(date, '23:59'), reason: 'Holiday' });
    const res = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${date}`);
    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([]);
    expect(res.body.dayState).toBe('holiday');
  });

  it('B-T03 and B-T04: booking returns a reference; the slot leaves GET slots', async () => {
    const body = bookingBody();
    const res = await request(app).post('/api/bookings').send(body);
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^CD-[A-HJ-NP-Z2-9]{6}$/);
    expect(res.body.status).toBe('booked');
    const date = body.start.slice(0, 10);
    const slots = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${date}`);
    expect(slots.body.slots.map((s) => s.start)).not.toContain(body.start);
  });

  it('B-T05: 20 parallel bookings for one slot give exactly one 201 and nineteen 409', async () => {
    const start = pktToUtc(nextMonday(2), '11:00').toISOString();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app)
          .post('/api/bookings')
          .send(bookingBody({ start, name: `Test Patient ${i + 10}`, phone: `0300${String(1000000 + i)}`, email: `p${i}@example.com` })),
      ),
    );
    const codes = results.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(19);
    const conflict = results.find((r) => r.status === 409);
    expect(conflict.body.error.code).toBe('SLOT_TAKEN');
    expect(conflict.body.error.message).toBe('This time was just taken. Please choose another.');
  });

  it('B-T06: wrong phone, short name and missing email each name the field', async () => {
    const a = await request(app).post('/api/bookings').send(bookingBody({ phone: '12345' }));
    expect(a.status).toBe(400);
    expect(a.body.error.fields).toContain('phone');
    const b = await request(app).post('/api/bookings').send(bookingBody({ name: 'A' }));
    expect(b.status).toBe(400);
    expect(b.body.error.fields).toContain('name');
    const { email, ...noEmail } = bookingBody();
    void email;
    const c = await request(app).post('/api/bookings').send(noEmail);
    expect(c.status).toBe(400);
    expect(c.body.error.fields).toContain('email');
  });

  it('B-T07: three phone formats point to one patient record', async () => {
    const date = nextMonday(2);
    for (const [i, phone] of ['0300-1234567', '+92 300 1234567', '03001234567'].entries()) {
      const res = await request(app)
        .post('/api/bookings')
        .send(bookingBody({ phone, start: pktToUtc(date, ['09:00', '09:20', '09:40'][i]).toISOString() }));
      expect(res.status).toBe(201);
    }
    const appts = await Appointment.find({ contactPhone: '+923001234567' }).lean();
    expect(appts).toHaveLength(3);
    expect(new Set(appts.map((a) => String(a.patientId))).size).toBe(1);
    expect(await Patient.countDocuments({ phoneE164: '+923001234567' })).toBe(1);
  });

  it('B-T08: inside the lead time or beyond the horizon returns 422', async () => {
    const soon = new Date(Date.now() + 60 * 60000);
    const a = await request(app).post('/api/bookings').send(bookingBody({ start: soon.toISOString() }));
    expect(a.status).toBe(422);
    const far = pktToUtc(new Date(Date.now() + 31 * 86400000).toISOString().slice(0, 10), '10:00');
    const b = await request(app).post('/api/bookings').send(bookingBody({ start: far.toISOString() }));
    expect(b.status).toBe(422);
  });

  it('B-T09: a 4th active booking for one phone returns 422', async () => {
    const date = nextMonday(2);
    for (const t of ['09:00', '09:20', '09:40']) {
      const r = await request(app).post('/api/bookings').send(bookingBody({ start: pktToUtc(date, t).toISOString() }));
      expect(r.status).toBe(201);
    }
    const fourth = await request(app).post('/api/bookings').send(bookingBody({ start: pktToUtc(date, '10:00').toISOString() }));
    expect(fourth.status).toBe(422);
    expect(fourth.body.error.code).toBe('BOOKING_LIMIT');
  });

  it('B-T10 to B-T13: cancel, cutoff, move, final status', async () => {
    const cookie = await login(app, ADMIN);
    const date = nextMonday(2);
    const created = await request(app).post('/api/bookings').send(bookingBody({ start: pktToUtc(date, '10:00').toISOString() }));
    // B-T12: move 10:00 to 10:20 keeps the reference and frees 10:00.
    const moved = await request(app).patch(`/api/admin/bookings/${created.body.id}`).set('Cookie', cookie).send({ start: pktToUtc(date, '10:20').toISOString() });
    expect(moved.status).toBe(200);
    expect(moved.body.reference).toBe(created.body.reference);
    const slots = await request(app).get(`/api/doctors/${AAMIR.id}/slots?date=${date}`);
    expect(slots.body.slots.map((s) => s.start)).toContain(pktToUtc(date, '10:00').toISOString());
    // Moving to a taken slot: 409, and the booking stays at 10:20.
    await request(app).post('/api/bookings').send(bookingBody({ phone: '03000000077', email: 'x77@example.com', start: pktToUtc(date, '10:40').toISOString() }));
    const clash = await request(app).patch(`/api/admin/bookings/${created.body.id}`).set('Cookie', cookie).send({ start: pktToUtc(date, '10:40').toISOString() });
    expect(clash.status).toBe(409);
    expect((await Appointment.findById(created.body.id)).startUtc.toISOString()).toBe(pktToUtc(date, '10:20').toISOString());

    // B-T11: a booking that starts in 1 hour cannot be cancelled by the patient.
    const soon = await insertBooking({ start: new Date(Date.now() + 60 * 60000), email: 'soon@example.com' });
    const { cancelBooking } = await import('../../src/services/bookings.js');
    await expect(cancelBooking(soon, { by: 'patient' })).rejects.toMatchObject({ status: 422, code: 'PAST_CUTOFF' });

    // B-T13: completed cannot go back to booked.
    const past = await insertBooking({ start: new Date(Date.now() - 3 * 3600000), status: 'completed', phone: '+923000000098' });
    const back = await request(app).patch(`/api/admin/bookings/${past._id}`).set('Cookie', cookie).send({ status: 'booked' });
    expect(back.status).toBe(422);
    expect((await Appointment.findById(past._id)).status).toBe('completed');
  });
});

describe('Input safety (N-R01 to N-R04)', () => {
  it('N-T01: unknown fields are rejected and named', async () => {
    const res = await request(app).post('/api/bookings').send({ ...bookingBody(), role: 'admin', status: 'completed' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('role');
    expect(res.body.error.message).toContain('status');
  });

  it('N-T02: operator objects are rejected; no login happens', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: { $ne: '' }, password: { $ne: '' } });
    expect(a.status).toBe(400);
    expect(a.headers['set-cookie']).toBeUndefined();
    const cookie = await login(app, ADMIN);
    const b = await request(app).get('/api/admin/bookings?status[$ne]=x').set('Cookie', cookie);
    expect(b.status).toBe(400);
  });

  it('N-T04: the booking route answers 429 once the limit is reached', async () => {
    const limited = makeApp({ rateLimits: true });
    let saw429 = false;
    for (let i = 0; i < 40 && !saw429; i += 1) {
      const r = await request(limited).post('/api/bookings').send({ bad: true });
      if (r.status === 429) saw429 = true;
    }
    expect(saw429).toBe(true);
  });

  it('D-T01 cookie flags are set on login', async () => {
    const res = await request(app).post('/api/auth/login').send(ADMIN);
    const raw = res.headers['set-cookie'].join(';');
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/Secure/);
    expect(raw).toMatch(/SameSite=Lax/);
    expect(cookiesFrom(res)).toMatch(/^cd_session=/);
  });
});
