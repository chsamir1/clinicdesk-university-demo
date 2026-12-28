# ClinicDesk Windows localhost demo
This folder contains ClinicDesk and the local-only demo setup. It is not a public deployment.
Use localhost (not 127.0.0.1) in the browser. The web proxy forwards /api; the database and API ports are not published.
First copy .env.local.example to .env.local, then fill in all required private local secrets and test login passwords. Keep .env.local untracked. The example uses a dedicated local MongoDB container with synthetic data.
Start core with .\local.ps1 -Mode Core, stop with .\local.ps1 -Mode Stop. Never run docker compose down -v to stop a demo.
To use Atlas, set MONGODB_URI and a dedicated DB_NAME in .env.local privately, use a scoped local-demo user, and allowlist only the laptop's current outbound IP. Do not reuse the Railway database. Do not run the seed against a cloud URI automatically.
To configure chat: .\local.ps1 -Mode ChatConfig validates. ChatPrepare prepares database (requires memory). ChatStart starts the services. Open http://localhost:5300 and http://localhost:5678 when services are healthy.
Use Chatwoot's fresh-instance onboarding and a local demo user, create the Website inbox using http://localhost:5180, then put its public widget token in LOCAL_CHATWOOT_WIDGET_TOKEN and rebuild the web container. The Chatwoot API URL inside Docker is http://chatwoot:3000; the n8n webhook inside Docker is http://n8n:5678/webhook/ followed by the configured path. Configure scoped test credentials before activation. Import the seven original inactive workflows with local.ps1 -Mode ImportWorkflows. Follow n8n/local-demo-templates/README.md to configure the optional local Groq/MCP and Chatwoot demo templates manually.
WAHA dashboard is http://localhost:5301 after .\local.ps1 -Mode WhatsAppStart. Pair only the authorized test number. Keep the dashboard, n8n, and Chatwoot admin private.
Do not enable live email campaigns, phone messages, or cloud upload credentials until the test-only setup is confirmed. Existing hosted services are unaffected.


### Verification
After Core starts, run .\Smoke-Local.ps1. Add -WriteBooking only for the isolated synthetic database; it leaves a synthetic booking locally.
The seven workflow exports are inactive. Run ImportWorkflows once on a fresh local n8n volume, before starting n8n. Add scoped credentials and activate only the intended test workflow.
On 23 December 2026, the reviewed API and web dependency audits reported zero vulnerabilities and the build passed. Keep this university demo loopback-only and use fictional data.

### Frontend demo
Navy, warm off-white and copper design across public, booking and staff screens; official shadcn Card, Input and Skeleton with original SVG clinic mark.
Teacher demo: open http://localhost:5180, select a real demo slot from the appointment board, confirm a fake booking, and show the updated Admin overview and Doctor day sheet. This local setup does not send live notifications.
The booking smoke is only for the isolated local MongoDB.

### Photo sources (local copies)
Illustrative waiting room: Los Muertos Crew, https://www.pexels.com/photo/waiting-room-in-a-hospital-8459996/. Illustrative medical desk: Tara Winstead, https://www.pexels.com/photo/black-stethoscope-near-the-blank-paper-7722680/. Both used under https://www.pexels.com/license/. Photos depict neither the demo clinic nor its staff.

Fictional clinician portraits are generated for the synthetic sample roster, not matched to real people. The original C-plus mark is used in the header and browser favicon.
### Additional integration setup (test environment only)

The application uses one main database (MongoDB); the Chatwoot database is only an internal dependency. Oracle hosting is not required for this local run.

| Variable/credential | Purpose |
| --- | --- |
| BREVO_API_KEY, MAIL_FROM, MAIL_FROM_NAME | Brevo HTTP API and verified sender for transactional mail. |
| MAIL_ALLOW_LIST | Exact team-owned test email addresses; never leave unrestricted when testing actual email. |
| BREVO_WEBHOOK_SECRET | Authentication for Brevo events to the API. |
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET | Server-side image/report upload and signed private links. |
| WAHA_API_KEY, N8N_WEBHOOK_KEY | Authenticate local WAHA and n8n integration requests. |
| N8N_WHATSAPP_WEBHOOK_URL, WHATSAPP_STATUS_URL | Local n8n authenticated send/status webhooks after validation. |
| CHATWOOT_API_TOKEN, CHATWOOT_ACCOUNT_ID | Chatwoot API integration; store the scoped agent credential in n8n. |
| Groq API key and local MCP bearer | Create in the local n8n credential store; never put them in the exported workflow JSON. |

The default demo keeps external delivery inactive. With MAIL_DEV_OUTBOX=true, email remains in the local memory outbox even when a scoped Brevo credential is configured. The status page checks read-only transactional permission, not actual email delivery. For the university laptop use template 14, which runs due notices every 30 minutes against the dedicated local fictional database; its API route refuses production, remote MongoDB, disabled demo/outbox mode or any configured outgoing WhatsApp webhook. Real external messaging requires a separate explicitly approved configuration. Configure the provider credentials in `.env.local` privately and map n8n credential placeholders. Verify each provider using only an authorized synthetic test case before enabling the original scheduled notification workflows. Do not enable the private-network webhook flag for hosted/public services. Use the three read-only local Groq/MCP/Chatwoot templates for the working demo. The additional `12` fixture template is inactive and requires its own disposable fake-data API. Template `13` is an authenticated, read-only WAHA session check; import and map the credentials, publish, then set `WHATSAPP_STATUS_URL=http://n8n:5678/webhook/clinicdesk-local-whatsapp-status` in `.env.local` and recreate only the API. This checks the WAHA session, not actual notification delivery. See `README-fixture-lifecycle.md`. The new isolated API lifecycle test can be run using `npm test` in `api` without the real clinic database.

The public source repository does not run destructive hosted smoke tests by default. Set the repository variable CLINICDESK_SMOKE_ENABLED=true only after configuring its dedicated synthetic deployment and SMOKE_BASE_URL, SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD, SMOKE_PATIENT_EMAIL, E2E_DOCTOR_EMAIL, and E2E_DOCTOR_PASSWORD as GitHub Secrets. A manual dispatch fails fast if the target is missing. A mismatched deployment commit blocks the test rather than operating against an older build.

### Local WhatsApp confirmation, AI inbox and staff replies

This is a local university demonstration. The public deployment does not enable this worker or expose patient chats. The homepage has a Staff WhatsApp inbox shortcut; admin authentication is required. The inbox matches opted-in demo patients by phone, lists candidate booking references and keeps actual appointment records unchanged. It displays new clinic messages and AI/staff replies, with sensitive or unclear inbound messages referred to staff. A staff member can type a reply and explicitly click Send to WhatsApp.

1. Start the local Docker core, Chatwoot, n8n and WAHA services using the existing steps. Pair only a university demo WhatsApp account, not a personal production account. In Chatwoot create a dedicated API inbox and configure the WAHA native Chatwoot app. The supplied demo expects account 1 and inbox 2. Keep the website widget inbox separate. Do not import unrelated chat histories.
2. Use the blank variables in .env.local.example; configure them privately in .env.local. Set both cutoff timestamps to current UTC ISO-8601 time before testing; only later events qualify. CLINICDESK_DEMO_CONFIRM_PHONE is a comma-separated list of exact consented E.164 test numbers. CLINICDESK_DEMO_CONFIRM_EMAIL must also be on MAIL_ALLOW_LIST. No real phone numbers, passwords or tokens belong in Git.
3. CLINICDESK_WA_CHATWOOT_TOKEN is the local Chatwoot agent API token; CLINICDESK_WA_GROQ_KEY is a scoped Groq API key. A live Groq response uses only pre-defined public clinic FAQ facts; patient text and booking details are not transmitted to the AI provider. No medical diagnosis, automatic booking modification, or general personal-chat bot is supported. The worker ignores old messages, non-opted-in contacts, assigned conversations and duplicate IDs.
4. Rebuild the local API and web containers. Use the admin login and open the WhatsApp inbox. New qualifying confirmations use WAHA and the native integration mirrors them in Chatwoot. A new approved incoming message should trigger the AI reply through Chatwoot and WAHA. For a one-handset demo, clearly label a simulated incoming message; it is not a real independent inbound test. Verify handset receipt separately from provider acceptance. The staff reply button requires explicit staff action and targets only approved demo patients with a booked appointment. Refreshing the page does not send a message.
