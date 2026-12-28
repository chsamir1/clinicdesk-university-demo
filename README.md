# ClinicDesk

Appointments, reminders and a shared chat inbox for small clinics in Pakistan.
Built from *ClinicDesk Software Requirements and Test Specification v3.2* (Group D, BCS, CUI Lahore, Web Engineering).

- **api/**: Node.js and Express API with MongoDB (Modules B to M, P, Q).
- **web/**: React app with the public site, the Admin Panel and the Doctor (mentor) Panel (Modules A, C, E, F, G, P, Section 11).
- **infra/**: Docker Compose for Chatwoot, WAHA, n8n and Caddy on the GCP VM, plus backup and firewall scripts (Modules K, M).
- **n8n/**: importable n8n workflows: reminders, WhatsApp notices, MCP server, chat assistant, chat media, Brevo events, WhatsApp session check (Modules H, I, J, L, R).
- **bot-tests/**: the 30-conversation bot test set and its runner (R-R03).
- **docs/**: deployment guide, runbooks, requirement coverage, decisions, licences and credits.

Only fake data is used for tests and the demo (N-R06).

**Windows local demonstration:** follow [START-LOCAL.md](START-LOCAL.md) for the Docker-based laptop setup, port 5180, verified synthetic test flows and environment-variable instructions. The hosted architecture below is a reference; the local university demo does not require Oracle or GCP hosting.

## Team responsibilities

The group has agreed on this division of responsibilities for the project handoff and demonstration:

| Member | Responsibilities |
|---|---|
| Samir Afzal | Backend API, MongoDB, deployment, core n8n automation, and integration configuration. |
| Ayesha Amjad | React frontend, responsive design, user interface testing, and chat/notification workflow review. |
| Both members | Appointment flow, integration acceptance checks, documentation, and demonstration. |

This is the team's responsibility split, not a count of historical Git commits. Each contributor should commit their own changes and review the other member's work.
## Architecture

```mermaid
flowchart LR
  subgraph Edge[Cloudflare: DNS, WAF, DDoS, CDN, SSL]
  end
  P[Patient phone] --> Edge
  S[Staff] --> Edge
  Edge --> N[Netlify: React app<br/>clinic.yourdomain.com]
  N -- "/api/* forwarding" --> R[Render: Express API<br/>api.yourdomain.com]
  R --> DB[(MongoDB Atlas)]
  R --> CL[Cloudinary<br/>photos, reports, chat media]
  R --> BR[Brevo HTTP API<br/>email]
  subgraph VM[GCP VM, Docker]
    CA[Caddy] --> CW[Chatwoot]
    CA --> NN[n8n + MCP server]
    W[WAHA, private] <--> CW
    NN <--> W
  end
  Edge --> CA
  CW -- webhook --> NN
  NN -- "x-api-key: /api/bot, /api/internal" --> R
  NN --> LLM[Gemini main<br/>Groq backup]
  R -- "WhatsApp notices (protected webhook)" --> NN
```

The model never touches the database. It can act only through MCP tools that call `/api/bot` routes with a key kept in the n8n credential store (CR-13, CR-14).

## Stage 1: run the core app on your computer

Build first (Section 6): the core app runs locally on a local MongoDB with no hosting account, domain or external tool. One start command per part (M-R21).

Requirements: Node.js 22 and MongoDB 7 (Community Server or `docker run -p 27017:27017 mongo:7`).

```bash
# API
cd api
cp .env.example .env          # fill MONGODB_URI (your local MongoDB), JWT_SECRET, LINK_SIGNING_SECRET,
                              # SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD; set MAIL_DEV_OUTBOX=true while Brevo is not set up
npm ci
npm run db:indexes            # creates and checks every unique index of Section 9
npm run seed -- S1            # S0 base data plus the 40 report bookings (or S0, S2, S3)
npm run dev                   # API on port 4000

# Web app (second terminal)
cd web
cp .env.example .env          # VITE_API_URL = the address of your local API, for example http://localhost:4000
npm ci
npm run dev                   # open the address Vite prints
```

- The website always calls the API with relative `/api` paths; the dev server forwards them using `VITE_API_URL` from the ignored `.env` file. No address is written in source (Section 6.6, rules 1 and 2).
- With `MAIL_DEV_OUTBOX=true` in development, even when Brevo is configured, emails (including one-time codes) are kept in memory and listed at `/api/dev/outbox`. This route never exists in production.
- Staff login: `/staff/login`. Seed accounts are `SEED_ADMIN_EMAIL`, `dr.aamir@<SEED_STAFF_EMAIL_DOMAIN>` and `dr.bushra@...`; empty seed passwords are generated and printed once.

## Tests

```bash
cd api && npm test            # unit and API tests on an in-memory MongoDB
cd api && npm run lint
cd web && npm run lint && npm run check:tokens && npm run build && npm run check:budget
cd web && E2E_BASE_URL=<site> npx playwright test     # booking path, role checks, screenshots
SMOKE_BASE_URL=<site> SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD=... node web/e2e/smoke.mjs
```

The API tests carry the SRS test IDs in their names (for example `B-T05: 20 parallel bookings ...`). See [docs/requirements-coverage.md](docs/requirements-coverage.md) for which tests are automated and which must be run by hand on the live system. Acceptance evidence comes only from the live system (Section 12.2).

## Going live

What is still left before real use, in order, is in [docs/go-live-checklist.md](docs/go-live-checklist.md). Follow [docs/deployment.md](docs/deployment.md) for each step. In short:

| Phase | What | Check |
|---|---|---|
| 3 | Create the Atlas cluster, change only `MONGODB_URI`, run `db:indexes` and `seed` | B-T05 on Atlas, M-T04 |
| 4 | Render (blueprint `render.yaml`), Netlify (`netlify.toml`, set `API_ORIGIN`), CORS list, CI | M-T01, M-T04, M-T20, smoke set, Q-T01 |
| 5+ | Domain and Cloudflare, VM with Docker (`infra/`), Chatwoot, WAHA, n8n (`n8n/`), hardening, backups | Section 6.3 order |

Runbooks for deploy, rollback, key rotation, backup restore and demo reseed: [docs/runbooks.md](docs/runbooks.md).

## Environment variables

Names only; values never go into Git (M-R03). Full lists with comments: `api/.env.example`, `web/.env.example`, `infra/.env.example`.

| Name | Used by | Purpose |
|---|---|---|
| `MONGODB_URI`, `DB_NAME` | API | Database address; `clinicdesk_test` or `clinicdesk_demo` |
| `JWT_SECRET` | API | Signs session cookies |
| `LINK_SIGNING_SECRET` | API | Signs QR tokens, calendar links, waitlist and unsubscribe links |
| `BOT_API_KEY` | API, n8n | Protects `/api/bot` routes |
| `INTERNAL_API_KEY` | API, n8n | Protects `/api/internal` routes |
| `N8N_WHATSAPP_WEBHOOK_URL`, `N8N_WEBHOOK_KEY` | API | WhatsApp notices through n8n (empty: logged 'skipped, n8n not installed') |
| `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_ALLOW_LIST` | API | Email over the Brevo HTTP API; test allow-list (L-R10) |
| `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET` | API, n8n | Uploads and signed links |
| `CORS_ORIGIN`, `PUBLIC_SITE_URL` | API | Allowed origins (list); site address for email links |
| `CHATWOOT_URL`, `CHATWOOT_API_TOKEN`, `CHATWOOT_ACCOUNT_ID` | API (optional) | Lets the handoff route add the 'human' label and note |
| `N8N_HEALTH_URL`, `WHATSAPP_STATUS_URL` | API (optional) | Status page checks |
| `DEMO_MODE` | API | 'true' only in the demo environment (banner, reset route) |
| `VITE_API_URL` | web (dev only) | Address the dev server forwards `/api` to |
| `VITE_CHATWOOT_URL`, `VITE_CHATWOOT_TOKEN` | web | Chat widget (empty: no widget, no error) |
| `VITE_SITE_URL`, `VITE_DEMO_MODE`, `API_ORIGIN` | web build | Sitemap, demo banner, Netlify `/api/*` forwarding rule |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `CHATWOOT_API_TOKEN`, `WAHA_API_KEY` | n8n, VM | Kept in the n8n credential store or the VM `.env`, never in prompts |

## Open items for the team

These come from the SRS 'Open items' table and cannot be filled in by code: supervisor name, demo date, domain, GCP trial eligibility, the dedicated WhatsApp number and phone, the clinic WhatsApp number (Admin > Settings), photo source, the two reference sites for the design comparison, signed wireframes (U-R01), and every provider limit marked 'to verify' (Section 5.3).

### WhatsApp appointment actions (local university demo)

The local WhatsApp action worker matches an opted-in sender to their own booking. It can respond to natural booking, status, cancellation and rescheduling requests, read current doctor availability, suggest nearby free times and the next available date, and call the existing appointment service after an explicit affirmative reply. If multiple confirmed appointments match, it asks for the booking reference. Action state expires after ten minutes and approval cannot be reused.

Import and publish `local-workflows/15-local-whatsapp-verified-actions.json` in the local n8n instance. Enable `CLINICDESK_ACTION_N8N=true` only after checking that the private workflow endpoint works. The backend sends only sanitized action/stage and confirmation flags to n8n; raw chats and contact details stay in the local app. External delivery windows must be explicitly configured in the ignored environment file, have a maximum duration of three hours, and default to disabled. No keys, live contacts or timestamps are included.
