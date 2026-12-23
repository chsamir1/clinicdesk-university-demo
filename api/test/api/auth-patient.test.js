// Module C (one-time code) and Module D (staff login and roles).
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog, OtpCode, User } from '../../src/models/index.js';
import { pktToUtc } from '../../src/utils/time.js';
import {
  AAMIR,
  ADMIN,
  BUSHRA,
  bookingBody,
  cookiesFrom,
  freshSeed,
  insertBooking,
  lastCodeFor,
  login,
  makeApp,
  nextMonday,
  outbox,
  startDb,
  stopDb,
} from '../helpers.js';

let app;
beforeAll(async () => {
  await startDb();
  app = makeApp();
});
afterAll(stopDb);
beforeEach(freshSeed);

async function patientSession(email) {
  await request(app).post('/api/patient/request-code').send({ email });
  const code = lastCodeFor(email);
  const res = await request(app).post('/api/patient/verify-code').send({ email, code });
  expect(res.status).toBe(200);
  return cookiesFrom(res);
}

describe('Module C: patient one-time code', () => {
  it('C-T01, C-T02, C-T03: same answer for known and unknown emails; code opens a session', async () => {
    await request(app).post('/api/bookings').send(bookingBody({ email: 'known@example.com' }));
    outbox.length = 0;
    const a = await request(app).post('/api/patient/request-code').send({ email: 'known@example.com' });
    const b = await request(app).post('/api/patient/request-code').send({ email: 'unknown@example.com' });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).toEqual(b.body);
    expect(a.body.message).toBe('If this email has bookings, a code was sent.');
    expect(outbox.filter((m) => m.to === 'known@example.com')).toHaveLength(1);
    expect(outbox.filter((m) => m.to === 'unknown@example.com')).toHaveLength(0);

    const code = lastCodeFor('known@example.com');
    const v = await request(app).post('/api/patient/verify-code').send({ email: 'known@example.com', code });
    expect(v.status).toBe(200);
    const raw = v.headers['set-cookie'].join(';');
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/Secure/);
    const list = await request(app).get('/api/me/bookings').set('Cookie', cookiesFrom(v));
    expect(list.body.upcoming).toHaveLength(1);

    // C-T04: the same code a second time.
    const again = await request(app).post('/api/patient/verify-code').send({ email: 'known@example.com', code });
    expect(again.status).toBe(401);
    expect(again.body.error.message).toBe('Code is wrong or has expired.');
  });

  it('C-T05: 5 wrong codes, then the right code returns 429', async () => {
    await request(app).post('/api/bookings').send(bookingBody({ email: 'c5@example.com' }));
    await request(app).post('/api/patient/request-code').send({ email: 'c5@example.com' });
    const code = lastCodeFor('c5@example.com');
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const r = await request(app).post('/api/patient/verify-code').send({ email: 'c5@example.com', code: wrong });
      expect(r.status).toBe(401);
    }
    const sixth = await request(app).post('/api/patient/verify-code').send({ email: 'c5@example.com', code });
    expect(sixth.status).toBe(429);
  });

  it('C-T06: the 4th code request in one hour returns 429', async () => {
    for (let i = 0; i < 3; i += 1) {
      expect((await request(app).post('/api/patient/request-code').send({ email: 'c6@example.com' })).status).toBe(200);
    }
    expect((await request(app).post('/api/patient/request-code').send({ email: 'c6@example.com' })).status).toBe(429);
  });

  it('C-T07 and C-T08: an expired code fails; only the hash is stored', async () => {
    await request(app).post('/api/bookings').send(bookingBody({ email: 'c7@example.com' }));
    await request(app).post('/api/patient/request-code').send({ email: 'c7@example.com' });
    const code = lastCodeFor('c7@example.com');
    const doc = await OtpCode.findOne({ email: 'c7@example.com' }).lean();
    expect(doc.codeHash).toBeTruthy();
    expect(JSON.stringify(doc)).not.toContain(code);
    await OtpCode.updateOne({ _id: doc._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await request(app).post('/api/patient/verify-code').send({ email: 'c7@example.com', code });
    expect(r.status).toBe(401);
  });

  it('C-T09: a patient cannot read another patient booking (404)', async () => {
    const date = nextMonday(2);
    await request(app).post('/api/bookings').send(bookingBody({ email: 'a@example.com', start: pktToUtc(date, '09:00').toISOString() }));
    const b = await request(app).post('/api/bookings').send(bookingBody({ email: 'b@example.com', phone: '03000000002', start: pktToUtc(date, '09:20').toISOString() }));
    const cookieA = await patientSession('a@example.com');
    const res = await request(app).get(`/api/me/bookings/${b.body.id}`).set('Cookie', cookieA);
    expect(res.status).toBe(404);
    const cancel = await request(app).post(`/api/me/bookings/${b.body.id}/cancel`).set('Cookie', cookieA);
    expect(cancel.status).toBe(404);
  });

  it('C-T10 and C-T11: cancel and move own bookings; no cookie means session ended', async () => {
    const date = nextMonday(2);
    const one = await request(app).post('/api/bookings').send(bookingBody({ email: 'c10@example.com', start: pktToUtc(date, '09:00').toISOString() }));
    const two = await request(app).post('/api/bookings').send(bookingBody({ email: 'c10@example.com', start: pktToUtc(date, '09:20').toISOString() }));
    const cookie = await patientSession('c10@example.com');
    expect((await request(app).post(`/api/me/bookings/${one.body.id}/cancel`).set('Cookie', cookie)).body.status).toBe('cancelled_by_patient');
    const moved = await request(app).post(`/api/me/bookings/${two.body.id}/move`).set('Cookie', cookie).send({ start: pktToUtc(date, '11:00').toISOString() });
    expect(moved.status).toBe(200);
    expect(moved.body.start).toBe(pktToUtc(date, '11:00').toISOString());
    const ended = await request(app).post(`/api/me/bookings/${two.body.id}/cancel`);
    expect(ended.status).toBe(401);
    expect(ended.body.error.code).toBe('SESSION_ENDED');
  });

  it('C-T14: an email with no future bookings gets an empty upcoming list', async () => {
    await insertBooking({ start: new Date(Date.now() - 86400000), status: 'completed', email: 'past@example.com' });
    const cookie = await patientSession('past@example.com');
    const res = await request(app).get('/api/me/bookings').set('Cookie', cookie);
    expect(res.body.upcoming).toEqual([]);
    expect(res.body.past).toHaveLength(1);
  });
});

describe('Module D: staff login and roles', () => {
  it('D-T02: wrong password and unknown email give the same 401 text', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: ADMIN.email, password: 'wrong-password-1' });
    const b = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password-1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe('Wrong email or password.');
    expect(b.body.error.message).toBe('Wrong email or password.');
  });

  it('D-T03: 5 wrong passwords lock the account; the right one is refused with 429', async () => {
    for (let i = 0; i < 5; i += 1) await request(app).post('/api/auth/login').send({ email: ADMIN.email, password: 'wrong-password-1' });
    const locked = await request(app).post('/api/auth/login').send(ADMIN);
    expect(locked.status).toBe(429);
    await User.updateOne({ email: ADMIN.email }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await request(app).post('/api/auth/login').send(ADMIN)).status).toBe(200);
  });

  it('D-T04: the hash starts with $2b$12$ and is never returned', async () => {
    const user = await User.findOne({ email: ADMIN.email }).select('+passwordHash').lean();
    expect(user.passwordHash.startsWith('$2b$12$')).toBe(true);
    const res = await request(app).post('/api/auth/login').send(ADMIN);
    expect(JSON.stringify(res.body)).not.toContain('$2b$');
  });

  it('D-T05: no cookie 401, doctor 403, admin 200', async () => {
    expect((await request(app).get('/api/admin/doctors')).status).toBe(401);
    expect((await request(app).get('/api/admin/doctors').set('Cookie', await login(app, AAMIR))).status).toBe(403);
    expect((await request(app).get('/api/admin/doctors').set('Cookie', await login(app, ADMIN))).status).toBe(200);
  });

  it('D-T06: a doctorId parameter is ignored; another doctor booking returns 404', async () => {
    const date = nextMonday(2);
    const b = await insertBooking({ doctor: { _id: BUSHRA.id, slotMinutes: 15, feePkr: 1500 }, start: pktToUtc(date, '14:00') });
    const cookie = await login(app, AAMIR);
    const day = await request(app).get(`/api/doctor/day?date=${date}&doctorId=${BUSHRA.id}`).set('Cookie', cookie);
    expect(day.status).toBe(200);
    expect(day.body.doctor.id).toBe(AAMIR.id);
    expect(day.body.appointments).toHaveLength(0);
    expect((await request(app).get(`/api/doctor/appointments/${b._id}`).set('Cookie', cookie)).status).toBe(404);
  });

  it('D-T07: an old cookie after logout returns 401', async () => {
    const cookie = await login(app, ADMIN);
    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('D-T08: a deactivated doctor is stopped at the next request and at login', async () => {
    const admin = await login(app, ADMIN);
    const doctor = await login(app, AAMIR);
    const u = await User.findOne({ email: AAMIR.email }).lean();
    expect((await request(app).patch(`/api/admin/users/${u._id}`).set('Cookie', admin).send({ active: false })).status).toBe(200);
    expect((await request(app).get('/api/doctor/day').set('Cookie', doctor)).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: AAMIR.email, password: AAMIR.password })).status).toBe(401);
  });

  it('D-T09: short password 400; new user must change password first', async () => {
    const admin = await login(app, ADMIN);
    const short = await request(app).post('/api/admin/users').set('Cookie', admin).send({ name: 'Test Admin Two', email: 'two@example.com', role: 'admin', password: 'short' });
    expect(short.status).toBe(400);
    const ok = await request(app).post('/api/admin/users').set('Cookie', admin).send({ name: 'Test Admin Two', email: 'two@example.com', role: 'admin', password: 'A-strong-password-9' });
    expect(ok.status).toBe(201);
    const first = await request(app).post('/api/auth/login').send({ email: 'two@example.com', password: 'A-strong-password-9' });
    expect(first.body.mustChangePassword).toBe(true);
    const blocked = await request(app).get('/api/admin/doctors').set('Cookie', cookiesFrom(first));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const changed = await request(app).post('/api/auth/change-password').set('Cookie', cookiesFrom(first)).send({ currentPassword: 'A-strong-password-9', newPassword: 'Another-strong-pw-10' });
    expect(changed.status).toBe(200);
    expect((await request(app).get('/api/admin/doctors').set('Cookie', cookiesFrom(changed))).status).toBe(200);
  });

  it('D-T10: a reset link works once', async () => {
    await request(app).post('/api/auth/forgot-password').send({ email: ADMIN.email });
    const msg = outbox.filter((m) => m.to === ADMIN.email).pop();
    const token = msg.text.match(/token=([A-Za-z0-9_-]+)/)[1];
    const first = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'Brand-new-password-1' });
    expect(first.status).toBe(200);
    const second = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'Brand-new-password-2' });
    expect(second.status).toBe(400);
  });

  it('D-T12: the audit log records logins and user changes without passwords', async () => {
    await request(app).post('/api/auth/login').send({ email: ADMIN.email, password: 'wrong-password-1' });
    const admin = await login(app, ADMIN);
    await request(app).post('/api/admin/users').set('Cookie', admin).send({ name: 'Test Doc Three', email: 'three@example.com', role: 'admin', password: 'A-strong-password-9' });
    const actions = (await AuditLog.find().lean()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login_failed', 'auth.login', 'user.created']));
    const all = JSON.stringify(await AuditLog.find().lean());
    expect(all).not.toContain('A-strong-password-9');
    expect(all).not.toContain(ADMIN.password);
  });
});
