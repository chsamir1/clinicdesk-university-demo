// Q-R03: booking path, role checks as API calls (D-T05, D-T06) and screenshots
// of the main pages at 360, 768 and 1280 px (kept as run files).
import { expect, test } from '@playwright/test';

const SHOTS = 'e2e/screenshots';

test('booking path on a phone-size screen (B-T14, B-T16)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/doctors');
  await page.locator('a[aria-label^="Book "]').first().click();
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
  await page.locator('button.tick-free').first().click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Step 3 of 4')).toBeVisible();
  await page.getByLabel('Full name', { exact: true }).fill('Bilal Ahmed');
  await page.getByLabel('Mobile number', { exact: true }).fill(`0300${String(Date.now()).slice(-7)}`);
  await page.getByLabel('Email', { exact: true }).fill(process.env.E2E_PATIENT_EMAIL || 'playwright@example.com');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Step 4 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText('Your appointment is booked')).toBeVisible();
  await expect(page.locator('h1')).toHaveText(/^CD-[A-HJ-NP-Z2-9]{6}$/);
  await expect(page.locator('main').getByText(/PKT/)).toBeVisible();
});

test('role checks as API calls (D-T05, D-T06)', async ({ request }) => {
  expect((await request.get('/api/admin/doctors')).status()).toBe(401);
  const doctor = await request.post('/api/auth/login', { data: { email: process.env.E2E_DOCTOR_EMAIL, password: process.env.E2E_DOCTOR_PASSWORD } });
  test.skip(doctor.status() !== 200, 'doctor test account not configured');
  expect((await request.get('/api/admin/doctors')).status()).toBe(403);
  const me = await (await request.get('/api/auth/me')).json();
  const day = await request.get(`/api/doctor/day?doctorId=000000000000000000000000`);
  expect(day.status()).toBe(200);
  expect((await day.json()).doctor.id).toBe(me.doctor.id);
});

for (const width of [360, 768, 1280]) {
  test(`screenshots of the main pages at ${width} px, no sideways scroll (A-T07, U-T05, U-T12)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path, wait] of [
      ['home', '/', 'Next free slots'],
      ['doctors', '/doctors', 'Doctors'],
      ['book', '/book', 'Book an appointment'],
      ['my-bookings', '/my-bookings', 'My bookings'],
      ['status', '/status', 'Service status'],
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: wait })).toBeVisible();
      const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrolls, `${name} scrolls sideways at ${width}px`).toBe(false);
      await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
    }
  });
}
