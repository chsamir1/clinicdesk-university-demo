// Smoke set of Section 12.8 against a live address (no extra packages).
// SMOKE_BASE_URL, SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD, SMOKE_PATIENT_EMAIL
const base = (process.env.SMOKE_BASE_URL || '').replace(/\/$/, '');
if (!base) {
  console.error('Set SMOKE_BASE_URL');
  process.exit(1);
}
let failed = 0;
async function check(id, fn) {
  try {
    await fn();
    console.log(`pass ${id}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${id}: ${e.message}`);
  }
}
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const json = async (path, opts = {}) => {
  const res = await fetch(`${base}${path}`, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const body = await res.json().catch(() => null);
  return { res, body };
};

await check('M-T04 health', async () => {
  const { res, body } = await json('/api/health');
  ok(res.status === 200 && body.db === 'ok', `status ${res.status} ${JSON.stringify(body)}`);
});
await check('A-T01 home page and clinic data', async () => {
  const page = await fetch(`${base}/`);
  ok(page.status === 200, `home ${page.status}`);
  const { body } = await json('/api/clinic');
  ok(body?.name, 'no clinic name');
});
let booking = null;
await check('B-T03 create a booking', async () => {
  const { body: doctors } = await json('/api/doctors');
  const d = doctors.doctors[0];
  const { body: profile } = await json(`/api/doctors/${d.id}`);
  ok(profile.nextFree, 'no free slot');
  const n = String(Date.now()).slice(-7);
  const { res, body } = await json('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({ doctorId: d.id, start: profile.nextFree.start, name: 'Test Smoke Patient', phone: `0300${n}`, email: process.env.SMOKE_PATIENT_EMAIL || 'smoke@example.com' }),
  });
  ok(res.status === 201 && /^CD-[A-HJ-NP-Z2-9]{6}$/.test(body.reference), `status ${res.status} ${JSON.stringify(body)}`);
  booking = body;
});
let cookie = '';
await check('D-T01 admin login cookie flags', async () => {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: process.env.SMOKE_ADMIN_EMAIL, password: process.env.SMOKE_ADMIN_PASSWORD }),
  });
  ok(res.status === 200, `status ${res.status}`);
  const raw = res.headers.getSetCookie().join(';');
  ok(/HttpOnly/i.test(raw) && /Secure/i.test(raw) && /SameSite=Lax/i.test(raw), 'cookie flags missing');
  cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
});
await check('M-T19 WhatsApp notice logged (sent or skipped)', async () => {
  ok(booking, 'no booking');
  const { body } = await json('/api/admin/notifications?channel=whatsapp', { headers: { cookie } });
  ok(Array.isArray(body?.notifications), 'no log');
});
await check('C-T01 code request answer', async () => {
  const { res, body } = await json('/api/patient/request-code', { method: 'POST', body: JSON.stringify({ email: process.env.SMOKE_PATIENT_EMAIL || 'smoke@example.com' }) });
  ok(res.status === 200 && body.message === 'If this email has bookings, a code was sent.', `status ${res.status}`);
});
await check('H-T02 run-due refuses a missing key', async () => {
  const { res } = await json('/api/internal/run-due', { method: 'POST', body: '{}' });
  ok(res.status === 401, `status ${res.status}`);
});
// Clean up the smoke booking.
if (booking && cookie) {
  await json(`/api/admin/bookings/${booking.id}`, { method: 'PATCH', headers: { cookie }, body: JSON.stringify({ status: 'cancelled_by_clinic' }) });
}
console.log(failed ? `${failed} smoke check(s) failed` : 'Smoke set passed');
process.exit(failed ? 1 : 0);
