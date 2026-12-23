# Requirement coverage

Generated from the traceability matrix of Section 13 (229 requirements, 264 tests). It shows where each requirement is built and which of its tests run automatically in this repository.

Legend: **auto** = an automated test in `api/test` or `web/e2e` carries this test ID; **ci** = checked by a CI step; **live** = run by hand on the live system (Chatwoot, WAHA, Cloudflare, Lighthouse, real devices and similar). Status stays *Planned* until the tests pass on the live system (Section 12.6).

Test references: 150 auto, 10 ci, 142 live (a test listed under two requirements is counted twice).

## Module A

Built in: web/src/pages/public, api/src/routes/public.js

| Requirement | Priority | What | Tests |
|---|---|---|---|
| A-R01 | Must | The home page shows clinic name, address, phone, opening hours and a 'Book appointment' link. All | A-T01 auto, A-T02 live |
| A-R02 | Must | The doctors page lists active doctors with photo, name, specialty and fee. The list can be filtered by | A-T03 auto, A-T04 auto |
| A-R03 | Must | The doctor profile shows qualifications, working days and hours, fee and the next free slot. | A-T05 auto |
| A-R04 | Must | Every doctor card and profile has a 'Book' link that opens the booking wizard with that doctor already | A-T06 live |
| A-R05 | Should | The contact page shows address, phone and a map link that opens in a new tab. | A-T08 live |
| A-R06 | Must | The Chatwoot website widget loads on all public pages when VITE_CHATWOOT_TOKEN is set. With | A-T09 live, A-T16 live, M-T19 auto |
| A-R07 | Must | All public pages work from 360 px width with no sideways scrolling. | A-T07 auto |
| A-R08 | Should | Pages have a title and description. The site has sitemap.xml, robots.txt and a 404 page with a link | A-T14 live |
| A-R09 | Must | Privacy policy and terms pages are linked in the footer. The privacy page states what data is collected | A-T13 live |
| A-R10 | Must | No invented statistics, logos or testimonials. No placeholder text. All content comes from the database | A-T15 live |
| A-R11 | Must | Every data screen shows loading, empty and error states. The error state has a Retry button. | A-T10 live, A-T11 live, A-T12 live |
| A-R12 | Should | A 'Chat on WhatsApp' link opens wa.me with the clinic WhatsApp number and a short ready-made | A-T17 live |
| A-R13 | Must | The home page starts with today's status: 'Open now until HH:MM PKT' or 'Closed. Next opening: day | A-T18 auto |

## Module B

Built in: api/src/services/bookings.js, api/src/services/slots.js, web/src/pages/public/Book.jsx

| Requirement | Priority | What | Tests |
|---|---|---|---|
| B-R01 | Must | Each doctor has a weekly schedule: weekdays, start time, end time and a slot length of 10, 15, 20 or 30 | B-T01 auto |
| B-R02 | Must | Free slots = schedule minus clinic holidays, doctor leave, existing active bookings, past times and the | B-T01 auto, B-T02 auto, B-T04 auto |
| B-R03 | Must | A booking needs doctor, slot, name (2 to 80 characters), a valid Pakistani mobile number, and an email. | B-T03 auto, B-T06 auto, B-T07 auto |
| B-R04 | Must | Only one active booking can exist per doctor and slot. A unique index enforces it. A second attempt | B-T05 auto |
| B-R05 | Must | A successful booking returns a reference like CD-7KQ2MX (6 characters, no 0, O, 1, I). | B-T03 auto |
| B-R06 | Must | Lead time (default 2 hours) and booking horizon (default 30 days) are settings. A slot outside them | B-T08 auto |
| B-R07 | Should | A phone number can hold at most 3 active future bookings. The 4th returns 422. | B-T09 auto |
| B-R08 | Must | Patients can move or cancel until the cutoff (default 2 hours before the start). After the cutoff the API | B-T10 auto, B-T11 auto, B-T12 auto |
| B-R09 | Must | Statuses: booked, completed, cancelled_by_patient, cancelled_by_clinic, no_show. Only allowed | B-T10 auto, B-T13 auto |
| B-R10 | Must | A cancelled slot is free again at once. | B-T10 auto |
| B-R11 | Must | The booking wizard has at most 4 steps: 1 doctor, 2 date and time, 3 details, 4 review and confirm. | B-T14 auto |
| B-R12 | Must | Slot times are stored in UTC and shown in PKT with the label 'PKT'. | B-T01 auto, B-T15 auto |
| B-R13 | Must | After booking, the screen shows reference, doctor, date and time in PKT. A confirmation email is sent | B-T16 auto |
| B-R14 | Should | The slot ribbon (see Section 11) shows free and taken slots. Taken slots are marked and cannot be | B-T17 live |
| B-R15 | Should | The same phone number reuses one patient record. | B-T07 auto |

## Module C

Built in: api/src/routes/patient.js, web/src/pages/patient/MyBookings.jsx

| Requirement | Priority | What | Tests |
|---|---|---|---|
| C-R01 | Must | On 'My bookings' the patient enters an email and asks for a one-time code. | C-T01 auto |
| C-R02 | Must | The code has 6 digits from a secure random generator. It is valid for 10 minutes, works once, and is | C-T01 auto, C-T04 auto, C-T07 auto, C-T08 auto |
| C-R03 | Must | The answer to a code request is identical whether the email is known or not: 200 with 'If this email has | C-T02 auto |
| C-R04 | Must | At most 3 code requests per email per hour and 5 wrong tries per code. Beyond that the API returns | C-T05 auto, C-T06 auto |
| C-R05 | Must | After a correct code the patient gets a 30-minute session (httpOnly, Secure cookie) limited to bookings | C-T03 auto, C-T11 auto |
| C-R06 | Must | The patient can list upcoming and past bookings and can move or cancel them using the rules of | C-T03 auto, C-T10 auto |
| C-R07 | Must | The patient can see reports attached to own bookings and open each through a signed link (Module I). | C-T12 live |
| C-R08 | Should | The patient can switch WhatsApp reminders and email campaigns on or off. | C-T13 live |
| C-R09 | Must | A patient can never read another patient's booking. A foreign ID returns 404. | C-T09 auto |
| C-R10 | Must | The pages show loading, empty, error and 'session ended' states. | C-T11 auto, C-T14 auto |

## Module D

Built in: api/src/routes/auth.js, api/src/middleware/auth.js, web/src/pages/staff/StaffArea.jsx

| Requirement | Priority | What | Tests |
|---|---|---|---|
| D-R01 | Must | Admins and doctors log in with email and password at POST /api/auth/login. | D-T01 auto |
| D-R02 | Must | Passwords are hashed with bcrypt (cost 12 or more) or argon2id. They are never logged or returned. | D-T04 auto |
| D-R03 | Must | The session is a cookie with HttpOnly, Secure and SameSite=Lax. It lasts 8 hours. Logout ends it. | D-T01 auto, D-T07 auto, M-T20 live |
| D-R04 | Must | Roles are admin and doctor. Middleware checks the role on every protected route. The default is deny. | D-T05 auto |
| D-R05 | Must | A doctor sees only own appointments and visits. The API filters by the doctor ID from the session, never | D-T06 auto |
| D-R06 | Must | After 5 failed logins for one email the account is locked for 15 minutes. The error text is always 'Wrong | D-T02 auto, D-T03 auto |
| D-R07 | Should | Passwords need at least 10 characters. Only admins create accounts. A new user must change the | D-T09 auto |
| D-R08 | Should | Password reset uses an email link that is valid for 30 minutes and works once. | D-T10 auto |
| D-R09 | Must | The first admin is created by a seed script that reads environment variables. The repository contains no | D-T11 live |
| D-R10 | Should | An audit log records logins, failed logins, user changes, schedule changes, report attach or delete, and | D-T12 auto |
| D-R11 | Must | A deactivated user cannot log in. Existing sessions stop working at the next request. | D-T08 auto |
| D-R12 | Must | Front desk staff use Chatwoot agent accounts only. They have no panel access unless an admin | D-T13 live |

## Module E

Built in: api/src/routes/doctor.js, web/src/pages/doctor/DoctorPages.jsx

| Requirement | Priority | What | Tests |
|---|---|---|---|
| E-R01 | Must | The day view lists the appointments of the chosen day (default today, PKT) in time order with patient | E-T01 auto, P-T09 live |
| E-R02 | Should | The doctor can go to the previous or next day or pick a date. | E-T02 live |
| E-R03 | Must | Opening an appointment shows the patient's name and phone and the doctor's own earlier visits with | E-T03 live, E-T09 auto |
| E-R04 | Must | The doctor can mark an appointment completed or no_show, but only after its start time. | E-T04 auto |
| E-R05 | Must | Visit notes: text up to 2000 characters saved per visit. Only the treating doctor can read them. | E-T05 auto, E-T06 auto |
| E-R06 | Must | Follow-up: the doctor sets a future follow-up date (up to 365 days) and an optional message (up to 160 | E-T07 auto |
| E-R07 | Should | The doctor can block a date or time range. Existing bookings in the range are listed for the admin and | E-T08 auto |
| E-R08 | Should | The day view uses the slot ribbon and works at 360 px. Tap targets are at least 44 by 44 CSS pixels. | E-T10 live |
| E-R09 | Must | Visit notes never appear in the Admin Panel, CSV files, /api/bot responses or logs. | E-T06 auto, N-T07 live |
| E-R10 | Must | Every screen shows loading, empty, error and success states. Leaving a screen with unsaved notes | E-T11 live, E-T12 live |
| E-R11 | Should | A small summary shows today's and this week's counts. | E-T13 live |

## Module F

Built in: api/src/routes/admin.js, web/src/pages/admin

| Requirement | Priority | What | Tests |
|---|---|---|---|
| F-R01 | Must | The dashboard shows today's bookings, the next 7 days, no-shows this week, failed notifications today | F-T01 auto |
| F-R02 | Must | Admins create, edit and deactivate doctors: name, specialty, qualifications, photo, fee in whole PKR, | F-T02 auto, F-T03 auto |
| F-R03 | Must | Admins manage doctor schedules, clinic holidays and doctor leave. | F-T04 auto |
| F-R04 | Must | The bookings list filters by date range, doctor and status, and searches by name, phone and reference. | F-T05 auto |
| F-R05 | Must | Admins create, move and cancel bookings for patients (phone calls and walk-ins). The source is | F-T06 auto, F-T07 auto |
| F-R06 | Must | The patients list shows contact data and booking history. It does not show visit notes. | F-T08 auto |
| F-R07 | Must | Admins attach report PDFs to a booking, list them and delete them. | F-T09 auto |
| F-R08 | Must | Clinic settings: name, address, phone, hours text, lead time, horizon, cutoff, reminder hours, follow-up | F-T10 auto, F-T11 auto |
| F-R09 | Should | A notification log can be filtered by status. Failed items can be retried. | F-T12 live |
| F-R10 | Should | An audit log view lists recent actions. | F-T10 auto |
| F-R11 | Must | Admins create, deactivate and reset the password of doctor and admin accounts. | F-T13 live |
| F-R12 | Should | A shadcn-admin style layout: the sidebar becomes a menu button on phones. Wide tables scroll inside | F-T14 live |
| F-R13 | Must | A cancellation by the clinic sends a notice to the patient (Module H). | F-T07 auto |
| F-R14 | Must | Destructive actions (delete, cancel, deactivate) ask for confirmation inside the page. | F-T15 auto |
| F-R15 | Must | A doctor with bookings cannot be deleted, only deactivated. The API returns 409 with that advice. | F-T16 auto |

## Module G

Built in: api/src/services/reports.js, web/src/pages/reports/ReportView.jsx

| Requirement | Priority | What | Tests |
|---|---|---|---|
| G-R01 | Must | Reports filter by start and end date (PKT). The range is at most 366 days and the end is not before the | G-T01 auto, G-T02 auto |
| G-R02 | Must | A chart shows bookings over time: per day when the range is 31 days or less, per week otherwise. The | G-T03 auto |
| G-R03 | Must | A table and chart per doctor show booked, completed, cancelled and no-show counts. | G-T01 auto, G-T04 auto |
| G-R04 | Must | No-show rate = no_show / (completed + no_show), shown as a percent with the counts. If the | G-T05 auto |
| G-R05 | Should | A source split shows web, whatsapp and admin bookings. | G-T06 live |
| G-R06 | Should | 'Fees recorded' sums the fee of completed visits. It is labelled 'PKR, fees recorded, not payments | G-T07 auto |
| G-R07 | Should | A notification summary shows sent, failed and skipped by channel. | G-T08 live |
| G-R08 | Must | CSV export of the report tables. It has no visit notes. Cells that start with = + - or @ are prefixed with an | G-T09 auto |
| G-R09 | Must | A doctor sees only own numbers. | G-T10 auto |
| G-R10 | Should | A report for 1,000 bookings loads within 3 seconds on the live system (design target). | G-T11 live |
| G-R11 | Must | Loading, empty ('No data for this range.') and error states exist. | G-T12 live |

## Module H

Built in: api/src/services/notifications.js, n8n/workflows/01, 02, 07

| Requirement | Priority | What | Tests |
|---|---|---|---|
| H-R01 | Must | Notification types: booking_confirmation, booking_cancelled, booking_moved, reminder, follow_up, | H-T01 auto, H-T13 live |
| H-R02 | Must | Reminders are sent 24 hours and 2 hours before the visit (set in settings). | H-T01 auto, H-T07 auto |
| H-R03 | Must | A follow-up message is sent at 09:00 PKT on the day before the follow-up date (set in settings). | H-T06 auto |
| H-R04 | Must | n8n calls POST /api/internal/run-due every 30 minutes with INTERNAL_API_KEY. The API finds what | H-T02 auto |
| H-R05 | Must | A unique dedupeKey prevents duplicates. Running the job twice sends once. | H-T03 auto |
| H-R06 | Must | Every attempt is logged: type, channel, status (queued, sent, failed, skipped), time, reason or error. The | H-T11 auto |
| H-R07 | Must | WhatsApp messages go through a protected n8n webhook (x-api-key). n8n sends through WAHA. | H-T09 auto, H-T10 live |
| H-R08 | Must | If n8n or WAHA is down, the attempt is logged 'failed' and retried up to 3 times, 30 minutes apart. Email | H-T09 auto |
| H-R09 | Must | Before n8n is installed, WhatsApp notices are logged as 'skipped' with the reason 'n8n not installed'. | H-T01 auto, M-T19 auto |
| H-R10 | Must | Cancelled or completed bookings get no reminders. A moved booking gets new reminder times. | H-T04 auto, H-T05 live |
| H-R11 | Must | A patient who opted out of a channel gets no message on it. The log shows 'skipped, opt-out'. | H-T08 auto |
| H-R12 | Must | Messages are short and plain. They contain clinic name, doctor name, date, time with 'PKT', and | H-T12 auto |
| H-R13 | Should | Quiet hours: nothing is sent between 21:00 and 08:00 PKT. Held items go out at 08:00. | H-T07 auto |

## Module I

Built in: api/src/routes/files.js, api/src/services/integrations.js, n8n/workflows/05

| Requirement | Priority | What | Tests |
|---|---|---|---|
| I-R01 | Must | All uploads go through one server module (cloudinary). No code writes uploads to server disk. | I-T01 live |
| I-R02 | Must | Allowed files: doctor photo (JPG, PNG, WebP, up to 5 MB), report (PDF, up to 10 MB). The type is | I-T02 auto, I-T04 auto |
| I-R03 | Should | Doctor photos are public and served resized with automatic format. | I-T03 live |
| I-R04 | Must | Reports are private assets. Access is by a signed link that expires after 15 minutes and is made per | I-T04 auto, I-T05 live |
| I-R05 | Must | Only admins upload or delete reports. A patient (code session) opens own reports. The treating doctor | I-T05 live, I-T06 live, I-T07 auto |
| I-R06 | Must | Cloudinary secrets are environment variables. No unsigned upload preset is used. | I-T08 live |
| I-R07 | Must | Files survive API redeploys and restarts. | I-T09 live |
| I-R08 | Must | A failed upload shows a clear message. A database record is created only after Cloudinary confirms. | I-T10 auto |
| I-R09 | Should | An n8n workflow copies chat voice notes and images from Chatwoot to the folder clinicdesk/chat-media | I-T11 live |
| I-R10 | Must | File IDs are random. Patient names are not part of file names or URLs. | I-T12 live |

## Module J

Built in: api/src/routes/bot.js, n8n/workflows/03, 04, n8n/bot-system-prompt.md

| Requirement | Priority | What | Tests |
|---|---|---|---|
| J-R01 | Must | A Chatwoot webhook (incoming messages only) calls n8n. n8n ignores outgoing and private messages, | J-T01 live, J-T02 live, J-T03 live |
| J-R02 | Must | The n8n AI Agent uses the main LLM (Gemini) and switches to the backup (Groq) when the main call | J-T12 live |
| J-R03 | Must | Tools are served by an n8n MCP server. Each tool is an HTTP request to a /api/bot route with the | J-T07 auto |
| J-R04 | Must | The model has no database access. Keys and tokens are in the n8n credential store and never in a | J-T15 live, J-T16 live |
| J-R05 | Must | Before each agent run n8n calls POST /api/bot/sessions with the phone number taken from Chatwoot | J-T05 auto, J-T08 auto |
| J-R06 | Must | Tools: get_clinic_info, list_doctors, get_availability, create_booking, my_bookings, cancel_booking, | J-T01 live, J-T04 auto, J-T05 auto |
| J-R07 | Must | On website chat the bot can give information, show availability and create a booking from details the | J-T04 auto, J-T06 auto |
| J-R08 | Must | /api/bot routes return only allow-listed fields. They never return visit notes, reports, other patients' data | J-T09 auto |
| J-R09 | Must | The prompt limits the bot to clinic information and booking. It gives no medical advice. For urgent | J-T10 live |
| J-R10 | Must | Handoff: when the patient asks for a person, or after 2 failed attempts to understand, the bot adds the | J-T02 live, J-T11 live |
| J-R11 | Must | On any failure the bot sends nothing wrong. The message stays open in Chatwoot with a private note | J-T13 live |
| J-R12 | Should | A bot on/off setting is read by n8n from GET /api/bot/status. | J-T14 live |
| J-R13 | Must | During the project only fake data goes through any LLM. No real patient data. | J-T18 live |
| J-R14 | Must | Instructions typed by a patient cannot widen tool permissions or reveal prompts, keys or other patients' | J-T15 live |
| J-R15 | Should | At most 20 bot replies per conversation per hour. After that the bot hands off. | J-T17 live |
| J-R16 | Should | Replies are short (80 words or fewer). English is the default; the language rules are in R-R01. | J-T19 live |

## Module K

Built in: infra/docker-compose.yml, docs/deployment.md (steps 2 to 4)

| Requirement | Priority | What | Tests |
|---|---|---|---|
| K-R01 | Must | Chatwoot runs in Docker on the GCP VM at https://chat.yourdomain.com. | K-T01 live, K-T02 live |
| K-R02 | Must | A website inbox and widget exist. The widget token is an environment variable in the frontend. No | K-T03 live |
| K-R03 | Must | WAHA runs in Docker and is connected to Chatwoot with its Chatwoot integration. A dedicated | K-T02 live, K-T04 live |
| K-R04 | Must | The WAHA API and dashboard are not reachable from the internet. They are protected with an API key | K-T05 live |
| K-R05 | Must | Front desk staff use Chatwoot 'agent' accounts. The Chatwoot administrator has 2FA. | K-T06 live |
| K-R06 | Must | Assigning a conversation or adding the label 'human' stops the bot. Removing the label after resolving | K-T07 live |
| K-R07 | Must | Website chat and WhatsApp appear in the shared inbox with their channel shown. | K-T03 live, K-T04 live |
| K-R08 | Should | The VM has about 8 GB of RAM. Memory use stays below 85% over 24 hours (design target). | K-T09 live |
| K-R09 | Must | All containers use restart policy 'unless-stopped' and return after a VM reboot. | K-T08 live |
| K-R10 | Should | If the WhatsApp session drops, an n8n check emails the admin within 15 minutes. Web chat keeps | K-T10 live |
| K-R11 | Must | A dedicated number is used, never a personal number. The ban risk of WAHA is recorded in Section | K-T11 live |

## Module L

Built in: api/src/services/mail.js, n8n/workflows/06

| Requirement | Priority | What | Tests |
|---|---|---|---|
| L-R01 | Must | All email is sent from the API with BREVO_API_KEY over the Brevo HTTP API. No SMTP and no | L-T04 live |
| L-R02 | Must | The sender domain is authenticated: SPF, DKIM and DMARC records exist in Cloudflare and Brevo | L-T01 live |
| L-R03 | Must | Transactional emails: one-time code, booking confirmation, booking cancelled, booking moved, | L-T02 auto |
| L-R04 | Must | Templates are plain English, readable at 360 px, show the clinic name and contact, and never contain | L-T02 auto, L-T05 live |
| L-R05 | Should | The API counts emails per day. Above the configured limit (default 300, to verify) extra emails are | L-T06 auto |
| L-R06 | Should | Campaigns: an admin writes subject and text and chooses opted-in patients. The API sends it through | L-T08 live |
| L-R07 | Must | An unsubscribe is honoured at once: the patient's email opt-in becomes false. | L-T09 auto |
| L-R08 | Should | A Brevo events webhook (bounce, blocked, spam, unsubscribe) goes to n8n. n8n updates the log | L-T10 live |
| L-R09 | Must | If email fails, the booking still succeeds. The notification is logged 'failed' and retried. | L-T07 auto |
| L-R10 | Must | During tests mail goes only to team-owned addresses. | L-T11 live |
| L-R11 | Must | One-time code and confirmation emails arrive within 60 seconds. | L-T02 auto, L-T03 live |

## Module M

Built in: render.yaml, netlify.toml, .github/workflows, infra/, api/src/app.js

| Requirement | Priority | What | Tests |
|---|---|---|---|
| M-R01 | Must | The React app deploys to Netlify and the API to Render automatically from the GitHub main branch. | M-T01 live |
| M-R02 | Must | The source has no 'localhost' or '127.0.0.1'. A check runs on every push. | M-T02 ci |
| M-R03 | Must | All keys are environment variables. .env is ignored by Git. .env.example has names only. A secret scan | M-T03 ci |
| M-R04 | Must | GET /api/health returns 200 with status, db and time. It returns 503 if the database is down. It shows no | M-T04 auto |
| M-R05 | Must |  | M-T05 live |
| M-R06 | Must | HTTPS only. SSL mode is Full (strict). HSTS is on. | M-T06 live |
| M-R07 | Must | WAF managed rules are on. A rate-limit rule covers /api/auth/* and /api/patient/request-code (10 | M-T07 live |
| M-R08 | Must | CORS accepts only the clinic domain. | M-T08 auto |
| M-R09 | Should | Security headers (CSP, X-Content-Type-Options, frame protection) are set, for example with Helmet. | M-T09 auto |
| M-R10 | Must | The VM firewall opens only ports 80 and 443 to the internet. SSH is limited to team addresses. | M-T10 live |
| M-R11 | Must | MongoDB is dumped weekly (daily in the last week before the demo). Docker volumes are saved | M-T11 live |
| M-R12 | Must | An uptime monitor checks /api/health, the clinic site, chat and n8n. Alerts go to the team email. | M-T12 live |
| M-R13 | Should | A key rotation drill is written and tested for BOT_API_KEY and INTERNAL_API_KEY. | M-T13 live |
| M-R14 | Must | A GCP budget alert is set. The trial end date is recorded and is later than the demo date. | M-T14 live |
| M-R15 | Should | The main branch is protected. Changes go through a pull request reviewed by the other student. | M-T15 live |
| M-R16 | Should | A previous Netlify or Render deploy can be restored within 15 minutes. | M-T16 live |
| M-R17 | Must | The Docker compose files live in the repository with no secrets. Restart policy is 'unless-stopped'. | M-T17 live |
| M-R18 | Should | The UI shows a 'waking the server' message when the free API instance is starting. | M-T18 live |
| M-R19 | Must |  | M-T19 auto |
| M-R20 | Should | Until the domain exists, Netlify forwards /api/* to the Render API, so the browser sees one address and | M-T20 live |
| M-R21 | Must | The project runs on a developer computer for Stage 1: one start command for the API and one for the | M-T21 live |

## Module P

Built in: api/src/routes (public, patient, admin, doctor), api/src/services/links.js, web/src/pages

| Requirement | Priority | What | Tests |
|---|---|---|---|
| P-R01 | Should | The success screen, the confirmation email and My bookings offer 'Add to calendar'. It downloads a | P-T01 auto, P-T02 auto |
| P-R02 | Should | When every slot of a doctor on a working day is taken, the page offers 'Tell me if a slot opens'. The | P-T03 auto, P-T04 live, P-T05 live, P-T06 auto |
| P-R03 | Should | The success screen and the confirmation email show a QR code with a signed token for the booking. | P-T07 auto, P-T08 auto, P-T09 live |
| P-R04 | Should | The Doctor Panel day view and the Admin dashboard update within 5 seconds when a booking is | P-T10 live, P-T11 live |
| P-R05 | Should | The Doctor Panel can be installed on a phone (web app manifest, palette icons, service worker). The | P-T12 live |
| P-R06 | Should |  | P-T13 live, P-T14 live |
| P-R07 | Should | Doctor and admin day lists have a print view (print stylesheet, A4, black on white) with clinic, doctor, | P-T15 live |
| P-R08 | Should | On My bookings a patient can download own data (bookings and preferences, no visit notes) as a | P-T16 auto, P-T17 auto |
| P-R09 | Should | When DEMO_MODE is 'true' (demo environment only) every page shows the banner 'Demo Clinic: fake | P-T18 live, P-T19 auto |

## Module Q

Built in: .github/workflows, api/src/services/status.js, api/src/docs/openapi.js, api/src/middleware/requestLog.js, README.md, docs/runbooks.md

| Requirement | Priority | What | Tests |
|---|---|---|---|
| Q-R01 | Must | A GitHub Actions workflow runs on every push and pull request: install, lint, unit tests, API tests, web | Q-T01 ci, Q-T02 ci, Q-T03 ci |
| Q-R02 | Should | After each deploy of the API to Render a workflow waits for /api/health and then runs the smoke set of | Q-T04 ci |
| Q-R03 | Should | A Playwright run in CI covers the booking path and the role checks (D-T05, D-T06 as API calls). It | Q-T05 ci |
| Q-R04 | Should | A public /status page shows API, database, email (Brevo), files (Cloudinary), chat inbox (Chatwoot), | Q-T06 auto |
| Q-R05 | Should | The API is described by an OpenAPI 3 file made from its route schemas. Interactive documentation at | Q-T07 auto |
| Q-R06 | Should | Every request gets an x-request-id (made if missing). Logs are JSON lines with id, method, route | Q-T08 auto |
| Q-R07 | Should | The repository README has an architecture diagram, setup steps, the environment table, and short | Q-T09 live |

## Module R

Built in: n8n/workflows/04, n8n/bot-system-prompt.md, bot-tests/

| Requirement | Priority | What | Tests |
|---|---|---|---|
| R-R01 | Should | The assistant understands English, Urdu script and Roman Urdu. It replies in English, or in simple Urdu | R-T01 live, R-T02 live, R-T03 live |
| R-R02 | Should | A WhatsApp voice note of up to 60 seconds is turned into text by a speech-to-text step in n8n (provider | R-T04 live, R-T05 live |
| R-R03 | Should | A bot test set of 30 scripted fake conversations (English, Urdu, Roman Urdu) is kept in the repository. It | R-T06 live |
| R-R04 | Must | The first bot reply of a conversation says that it is an automated assistant, that it gives no medical | R-T07 live |
| R-R05 | Should | On handoff the bot adds a private Chatwoot note of 60 words or fewer that sums up what the patient | R-T08 live |

## Module N

Built in: api/src/app.js, api/src/middleware, api/src/utils/time.js, web/src/styles

| Requirement | Priority | What | Tests |
|---|---|---|---|
| N-R01 | Must | Every route validates input with a schema. Unknown fields are rejected with 400. | N-T01 auto |
| N-R02 | Must | Objects and operators in input (for example $ne) are rejected, so NoSQL injection is blocked. | N-T02 auto |
| N-R03 | Must | Stored text is shown escaped. No user text is inserted as raw HTML. | N-T03 auto |
| N-R04 | Should | Public write routes have an application rate limit in addition to Cloudflare. | N-T04 auto |
| N-R05 | Should | At release 'npm audit --omit=dev' shows no high or critical issues. | N-T05 ci |
| N-R06 | Must | Only fake data is used for tests and the demo. No real patient data goes to any LLM. | N-T06 live, N-T07 live |
| N-R07 | Should | Only needed personal data is collected: name, phone, email, short reason. | N-T06 live |
| N-R08 | Must | Logs contain no passwords, tokens, one-time codes or visit notes. Phone numbers are masked except | Q-T08 auto, N-T08 auto |
| N-R09 | Should | An admin can anonymise a patient. Name, phone and email are replaced. Booking counts stay. | N-T09 auto |
| N-R10 | Must | WCAG 2.1 AA is the target for the public site and both panels. | N-T10 live |
| N-R11 | Must | Everything works with the keyboard only. Focus is visible. A skip link is the first tab stop. | N-T11 live |
| N-R12 | Must | Text contrast is at least 4.5 to 1 (3 to 1 for large text and interface parts). | N-T12 live |
| N-R13 | Must | Pages work at 200% zoom and at 360 px width without loss of content. | N-T13 live |
| N-R14 | Must | Form fields have labels. Errors are linked to fields with aria-describedby and are announced. | N-T14 live |
| N-R15 | Must | Lighthouse (mobile profile) scores 90 or more for performance and accessibility on home, doctors and | N-T15 live |
| N-R16 | Should | API read routes answer in 800 ms or less at the 95th percentile on a warm instance (design target). | N-T16 live |
| N-R17 | Should | The system handles 20 virtual users for 5 minutes with p95 at 1.5 s or less and fewer than 1% server | N-T17 live |
| N-R18 | Should | Recovery targets: data loss at most 7 days (1 day in the last week before the demo). Restore time at | N-T18 live |
| N-R19 | Must | All times are stored in UTC and shown in PKT (UTC+5). Pakistan has no daylight saving at the time of | N-T19 auto |
| N-R20 | Must | 'Today' and report days use PKT boundaries (00:00 to 23:59 PKT). | N-T19 auto |
| N-R21 | Must | The API gives the same results whatever the server time zone is. | N-T20 auto |

## Module U

Built in: web/src/styles/tokens.css, web/src/components, web/scripts, docs/design-review

| Requirement | Priority | What | Tests |
|---|---|---|---|
| U-R01 | Must | Wireframes for home, booking, doctor day view and admin dashboard are approved by the supervisor | U-T01 live |
| U-R02 | Must | Design tokens (colours, type scale, spacing, radius) are defined once in one file and used everywhere. | U-T02 ci |
| U-R03 | Must | None of the 20 banned patterns in Section 11.1 appears. | U-T03 live |
| U-R04 | Must | Every data screen has loading, empty, error and success states. | U-T04 live |
| U-R05 | Must | Mobile first from 360 px. Layouts are checked at 360, 768 and 1280 px. | U-T05 auto |
| U-R06 | Must | Only open-source building blocks are used. A licence list is kept in the repository. Licence doubts are | U-T06 live |
| U-R07 | Must | Charts show units and date ranges in titles and axis labels. | U-T07 live |
| U-R08 | Should | The slot ribbon is used on the booking page and the doctor day view. | U-T08 live |
| U-R09 | Should | Fonts are self-hosted with a real fallback stack. The page stays readable if the fonts fail. | U-T09 live |
| U-R10 | Must | Icons come from Lucide only. No emoji are used as icons. | U-T10 live |
| U-R11 | Should | Photos are free-licensed. A credits file lists source and licence of each. | U-T11 live |
| U-R12 | Must | Every main page follows its blueprint in Section 11.6. The home page has no hero image and the doctor | U-T12 auto |
| U-R13 | Should | Every booking status is shown as a stamp with a word, using only the colour pairs of Section 11.3. | U-T13 live |
| U-R14 | Should | All photos are served from Cloudinary with automatic format and responsive sizes. Informative images | U-T14 live |
| U-R15 | Must | No photo of a person represents a named staff member unless the clinic admin uploaded it. Demo | U-T15 live |
| U-R16 | Should | The performance budget of Section 11.10 is met, and route-based code splitting keeps panel code out | U-T16 ci |
| U-R17 | Should | Motion follows Section 11.9: state changes only, 200 ms or less, and off when reduced motion is | U-T17 live |
| U-R18 | Should | A design review record (detector output, three fixes, side-by-side note, screenshots at three widths) is | U-T18 live |
