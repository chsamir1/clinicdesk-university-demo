# Local synthetic appointment lifecycle (test-only)

`12-local-bot-fixture-lifecycle.json` defines a separate authenticated n8n test workflow with a fixed fixture protocol. Do not connect it to a real Chatwoot inbox or deploy it publicly. The current local website Groq/MCP roster workflow remains independent and read-only; the legacy chatbot and outgoing notification workflows should remain inactive until their full safety checks pass.

## Isolation and prerequisites

- Run a disposable API container on `http://clinicdesk-bot-fixture-api-dec23:4000` inside the n8n backend network, without any published host ports. It must connect only to its own fresh synthetic MongoDB, with `DB_NAME=clinicdesk_test`, S0 demo data, no Brevo/WAHA/Chatwoot/Cloudinary credentials, and no external notification workflow URL. Never point the fixture URL to the real ClinicDesk API.
- In n8n, configure a Header Auth credential for the disposable API's independently generated `BOT_API_KEY`; remap `ClDeskFixtureApi01` to it. Remap the authenticated fixture webhook credential to the existing local test webhook key, not a production credential. Never put credential values in JSON or the report.
- Import the workflow inactive, inspect the fixed hostname, credential mappings, validation code and output behavior, then publish only for the isolated test. The workflow stores fixture state in n8n static data for at most 30 minutes and allows at most 20 commands per fixture run. Successful/error execution data saving is disabled. It accepts no raw patient message, phone, email or reference from the request. The test API receives only hard-coded fictional identity values; the session token remains in HTTP nodes and is not sent to an LLM.

## Test protocol

POST `/webhook/clinicdesk-local-bot-fixture-dec23` with the local test key header `x-api-key` and JSON body containing exactly `run`, `channel`, `command`. `run` must be `fixture-` followed by 12 hexadecimal characters, `channel` is `web` or `whatsapp`; commands are `clinic`, `doctors`, `availability`, `book`, `yes`, `list`, `move`, `cancel`, `human`. Use a fresh fixture run for each test; execute sequentially.

For a WhatsApp-simulated run, test `yes` first (no pending action), `book` (proposal only), `yes` (create), `list` (one booking), `move` (proposal), `yes` (move), `cancel` (proposal), `yes` (cancel), `list` (none), and `human` (fixture handoff record). On a separate web run, `list`, `move` and `cancel` must refuse and direct to My bookings. Test missing authorization and an extra `message` field; these must not perform any operation. This is a command-based fixture harness, not a general free-text patient chatbot or WhatsApp integration.

`13-local-whatsapp-status.json` is a separate read-only 3-node workflow for GET `/webhook/clinicdesk-local-whatsapp-status`: remap the local test header credential and a scoped WAHA `X-Api-Key` credential (referenced as `ClDeskWahaAuth01`); check HTTP 200 `{working:true}` for a WORKING session or 503 otherwise. It does not send messages, read message history or schedule anything. Do not configure the live API to use the URL until independently verified.

## Evidence and limits

On 23 December 2026, a separate Vitest test `api/test/api/bot-lifecycle-isolated.test.js` passed all 3 cases using a disposable MongoMemoryServer, stubbed mail and disabled WhatsApp. It covers create/list/move/cancel, freed slots, web and foreign-sender restrictions, missing phone, expired sessions, disabled bot, and synthetic handoff audit. The workflow's request validation, proposal/confirmation gate and state transitions were simulated with mocked API responses, passing all assertions. The isolated fixture workflow 12 remains uninstalled. The read-only WAHA status workflow 13 was imported and published on the university laptop on 23 December; the authenticated status webhook returned HTTP 200 working=true. This is not an outbound notification or inbox-delivery test. A full multilingual natural-language write chatbot, actual staff handoff, the new voice transcription implementation and the 30 scripted conversation suite remain unverified.

## Local reminder schedule (14)

Import template 14, map the local INTERNAL_API_KEY header credential, and publish only against the dedicated laptop demo. The API rejects the call unless it is in development demo mode, using clinicdesk_local_demo on local Docker MongoDB, the memory outbox is enabled, and the outgoing WhatsApp webhook URL is empty. It runs every 30 minutes; email is stored locally and WhatsApp delivery is not enabled. Never point this template at production. External automatic delivery is not claimed.
