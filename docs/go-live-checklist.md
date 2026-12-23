# Go-live checklist

Status on 5 Dec 2026: **nothing is live yet.** The app has only run on a local computer with a local MongoDB and sample data. No hosting, domain, email, file storage, WhatsApp, chat or AI service is connected.

The detailed steps for every service are in [deployment.md](deployment.md). This page is the short list of what is left, in the order to do it, plus the clinic-data work that the deployment guide does not cover.

## Stage A: the website takes real bookings

When this stage is done, patients can book on the website, get email confirmations, and sign in to My bookings. Staff can use the admin and doctor panels.

- [ ] **MongoDB Atlas.** Create the cluster and a database user, then put the address in `MONGODB_URI`. Run `npm run db:indexes`. (deployment.md, Phase 3)
- [ ] **Render (API).** Deploy with `render.yaml` and fill the secret values in the Render dashboard. (Phase 4)
- [ ] **Netlify (website).** Deploy with `netlify.toml` and set `API_ORIGIN` to the Render address. (Phase 4)
- [ ] **Brevo (email).** Get an API key and a verified sender address, then set `BREVO_API_KEY` and `MAIL_FROM`. Without email, patients cannot get the My bookings sign-in code, booking confirmations, or staff password-reset links.
- [ ] **Empty `MAIL_ALLOW_LIST`.** While it has values, email goes only to the listed team addresses, never to real patients.
- [ ] **Domain and Cloudflare.** Optional for the first days, because the free Render and Netlify addresses work. After the domain is added, authenticate it in Brevo (SPF, DKIM, DMARC) and update `CORS_ORIGIN` and `PUBLIC_SITE_URL`. (Phase 5, step 1)
- [ ] **Cloudinary.** Set `CLOUDINARY_*`. This is needed to upload doctor photos and report PDFs.
- [ ] **Backups.** Turn on Atlas backups, or run `infra/scripts/backup.sh` on a schedule, and do one test restore. (Phase 5, step 8)
- [ ] **Uptime alert.** Watch `/api/health` and the website, and send alerts to the team email. (Phase 5, step 8)

## Clinic data: replace the sample data

The sample names, phones (+92300…) and emails (@example.com) are made up. Before the real clinic uses the system:

- [ ] Set `DEMO_MODE=false` on the API and `VITE_DEMO_MODE=false` in the website build. This removes the "Sample data" notice and the reset route.
- [ ] Start the real clinic on an empty database. Do not run the seed scripts there, because they add the sample doctors and accounts. Create the first admin with `npm run create-admin`, then add everything else in the admin panel.
- [ ] **Admin › Settings:** enter the real clinic name, address, phone, opening hours text, map link and WhatsApp number.
- [ ] **Admin › Doctors:** enter the real doctors, specialties, fees, visit lengths and weekly schedules. Use photos only with each doctor's written consent.
- [ ] **Admin › Holidays and leave:** add the clinic's real holidays.
- [ ] **Admin › Accounts:** create the real staff accounts with strong passwords. If seed accounts exist from testing, deactivate them.
- [ ] Ask the clinic to review the **Privacy policy** and **Terms** pages.
- [ ] Confirm the licence of the illustrations (docs/CREDITS.md marks it "to verify").

## Stage B: WhatsApp, chat and the assistant

- [ ] **A dedicated WhatsApp number and phone** for the clinic, never a personal number.
- [ ] **Decide on the WhatsApp connection.** The current design uses WAHA, which connects through WhatsApp Web and is not an official WhatsApp API. A number used this way can be blocked by WhatsApp. For a real clinic, the official WhatsApp Business Platform (Cloud API from Meta) is the safer choice. Choosing it means changing the n8n workflows that send and receive WhatsApp messages. The API side does not change, because it only calls an n8n webhook.
- [ ] **Google Cloud VM** with Docker for Chatwoot, n8n (and WAHA if kept). (Phase 5, step 2)
- [ ] **Chatwoot:** website chat widget and the reception inbox. Set `VITE_CHATWOOT_URL` and `VITE_CHATWOOT_TOKEN`. (Phase 5, step 3)
- [ ] **n8n and the assistant:** import the workflows from `n8n/workflows`, then add the Gemini and Groq keys to the n8n credential store. Set `N8N_WHATSAPP_WEBHOOK_URL`, `N8N_WEBHOOK_KEY`, `BOT_API_KEY` and `INTERNAL_API_KEY`. Until this is done, WhatsApp reminders show as "skipped" or "failed" in the notification log. (Phase 5, step 5, and [n8n-setup.md](n8n-setup.md))
- [ ] **Cloudflare WAF** rules and rate limits. (Phase 5, step 7)

## Not needed

- **Payment gateway.** Fees are paid at the clinic. The site takes no online payments.
- **SMS.** Codes and confirmations go by email, and reminders go by WhatsApp.
