# Decisions and interpretations

Where the SRS left a choice open or two parts did not fully agree, the code follows the reading below. Each one is easy to change.

| # | Topic | Decision | SRS reference |
|---|---|---|---|
| 1 | Doctors in S0 | S0 has 3 active doctors (Dr. Aamir Sheikh, Dr. Bushra Malik, Dr. Hamza Qureshi) and 1 inactive, because A-T03 and A-T04 expect 3 active doctors. Section 12.5 lists 2 active; S1 and S3 use only Aamir and Bushra, so their expected numbers are unchanged. | 12.5, A-T03 |
| 2 | Admin bookings | Phone and walk-in bookings by an admin skip the lead time (a walk-in is booked for now) but keep the grid, horizon, holiday and one-booking-per-slot rules. | F-R05, B-R06 |
| 3 | Quiet hours | Held to 08:00 PKT: reminders, follow-ups, waitlist notices, campaigns and every WhatsApp message. Emails that answer an action at that moment (booking confirmation, move, cancel, report ready) go out at once, so a patient booking at 22:00 still gets the confirmation. | H-R13 |
| 4 | Opt-outs | `whatsappOptIn` covers every WhatsApp notice. `emailOptIn` covers campaigns only; booking emails always go to the booking email. | C-R08, H-R11, L-R06 |
| 5 | Reminders for late bookings | A reminder whose time passed before the booking was made is not sent (a booking made 23 hours ahead gets only the 2-hour reminder). | H-R02 |
| 6 | Logout | Logging out ends every session of that staff account (a token version). Deactivation and password changes do the same. | D-R03, D-R11 |
| 7 | Dashboard periods | 'Next 7 days' = tomorrow to 7 days ahead. 'This week' = Monday to Sunday in PKT. 'Today's bookings' leaves out cancelled ones. | F-R01, E-R11 |
| 8 | Waitlist | Each time a slot opens, the 3 oldest live entries for that doctor and date get a notice. An entry stays live until its range ends or the patient leaves, so it can be told about later openings too. | P-R02 |
| 9 | Deleting doctors | A doctor with any booking, past or future, can only be deactivated. | F-R15 |
| 10 | Bot cancel and move | `POST /api/bot/bookings/:id/cancel` and `.../move` take the booking reference as `:id`, matched to the sender's phone. | 10.7 |
| 11 | Website chat bookings | The phone comes from the Chatwoot pre-chat form (Chatwoot data), never from the model. Without it the API answers `PHONE_NEEDED`. | J-R05, J-R07 |
| 12 | Handoff label | The API handoff route can add the `human` label and the note itself when the optional `CHATWOOT_URL`, `CHATWOOT_API_TOKEN`, `CHATWOOT_ACCOUNT_ID` are set; the 20-reply limit handoff is done in n8n. | J-R10, J-R15 |
| 13 | CSV export | `/api/admin/reports.csv` exports the booking rows of the range (default) or, with `table=doctors`, the per-doctor table. No notes column in either. | G-R08 |
| 14 | Report files | Reports are Cloudinary `authenticated` assets (resource type image, format pdf) opened through `private_download_url` links that expire in 15 minutes. Check the Cloudinary PDF delivery setting (to verify). | I-R04 |
| 15 | Code requests | Requests for unknown emails also count towards the 3-per-hour limit, so the answers stay identical. | C-R03, C-R04 |
| 16 | QR in the email | The confirmation email carries the QR code as a PNG attachment, because many email apps block inline data images. | P-R03 |
| 17 | Open status | Built from the union of every active doctor's weekly hours, minus clinic holidays, shown with the weekday name and 24-hour time. | A-R13, A-T18 |
| 18 | Status page WhatsApp state | WAHA is private, so the API asks an n8n webhook (`WHATSAPP_STATUS_URL`) that checks WAHA inside Docker. | Q-R04, K-R04 |
| 19 | Installable Doctor Panel | The manifest and service worker are added only on Doctor Panel pages, so patients are not offered an install prompt. The worker caches only `/assets`, icons and the app shell, never `/api`. | P-R05 |
| 20 | Admin waking message | GET requests retry while the free API instance wakes (up to about 30 seconds) and the page shows the 'Waking the server' banner after 4 seconds. | M-R18 |
| 21 | Privacy and terms text | The pages hold draft text. It must be approved by the supervisor before the demo. | A-R10 |
| 22 | Sample names | Sample doctors, staff and patients have made-up natural names (Dr. Aamir Sheikh, Fatima Chaudhry) instead of 'Test Patient 01', at the client's request in December 2026. Phones stay +92300… and emails stay at example.com, and every public page shows the sample-data notice, so the data is still clearly fake (N-R06). | 12.5, N-R06 |
