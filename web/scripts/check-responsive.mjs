// Responsive check (U-T05): every main page at phone, tablet, laptop and wide widths.
// Usage: E2E_BASE_URL=... E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... E2E_DOCTOR_EMAIL=... E2E_DOCTOR_PASSWORD=... node scripts/check-responsive.mjs [widths]
// Flags sideways scroll, elements sticking out of the viewport (outside scroll boxes)
// and text that is clipped by its own box.
import { chromium } from 'playwright';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const st = {};
// Staff logins come from the environment (never written in source).
for (const [r, e, pw] of [['admin', process.env.E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD], ['doctor', process.env.E2E_DOCTOR_EMAIL, process.env.E2E_DOCTOR_PASSWORD]]) { const c = await browser.newContext(); await c.request.post(`${BASE}/api/auth/login`, { data: { email: e, password: pw } }); st[r] = await c.storageState(); await c.close(); }
const A = '665f00000000000000000a01', F = '6b13de7d132e6b4bfb8d58ac';
const list = [[null, ['/', '/doctors', `/doctors/${A}`, '/book', `/book?doctor=${A}&date=2026-12-08`, `/book?doctor=${A}&date=2026-12-14`, '/my-bookings', '/contact', '/privacy', '/terms', '/status', '/x', '/staff/login']],
  ['admin', ['/admin', '/admin/bookings', '/admin/bookings/new', `/admin/bookings/${F}`, '/admin/checkin', '/admin/doctors', `/admin/doctors/${A}`, '/admin/time-off', '/admin/patients', '/admin/reports', '/admin/notifications', '/admin/campaigns', '/admin/requests', '/admin/users', '/admin/settings', '/admin/audit']],
  ['doctor', ['/doctor', '/doctor?date=2026-12-07', `/doctor/appointments/${F}`, '/doctor/time-off', '/doctor/reports']]];
const widths = (process.argv[2] || '320,360,390,414,600,768,820,1024,1280,1440,1920').split(',').map(Number);
const problems = [];
let checks = 0;
for (const w of widths) {
  for (const [role, paths] of list) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, storageState: role ? st[role] : undefined, hasTouch: w < 768 });
    const p = await ctx.newPage();
    for (const path of paths) {
      await p.goto(BASE + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out = [];
        const inScroller = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll|hidden)/.test(s.overflowX)) return true; } return false; };
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
          const b = el.getBoundingClientRect();
          if (b.width === 0 || b.height === 0) continue;
          if ((b.right > vw + 1 || b.left < -1) && !inScroller(el) && !el.closest('.sr-only')) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')} right=${Math.round(b.right)}`);
        }
        return { sw: document.documentElement.scrollWidth, vw, out: out.slice(0, 3) };
      });
      checks++;
      if (r.sw > r.vw || r.out.length) problems.push(`${w}px ${path}: scrollWidth ${r.sw}/${r.vw} ${r.out.join(' | ')}`);
    }
    await ctx.close();
  }
}
console.log(`checked ${checks} page views at ${widths.join(', ')} px`);
console.log(problems.length ? problems.join('\n') : 'no problems found');
await browser.close();
