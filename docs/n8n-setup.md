# n8n setup (Modules H, I, J, L, R)

All AI logic lives in n8n, outside the app (CR-13). The model can act only through the MCP tools, and each tool calls an `/api/bot` route with `BOT_API_KEY` from the n8n credential store (CR-14, J-R04).

Node names and versions in the exported files match current n8n releases as understood; after importing, open each workflow and check that no node shows a warning (to verify with the installed n8n version).

## 1. Credentials (n8n > Credentials)

Create these and keep the exact names used in the workflow files (the importer asks you to map them):

| Credential name | Type | Value |
|---|---|---|
| ClinicDesk INTERNAL_API_KEY (x-api-key) | Header Auth | name `x-api-key`, value = `INTERNAL_API_KEY` |
| ClinicDesk BOT_API_KEY (x-api-key) | Header Auth | name `x-api-key`, value = `BOT_API_KEY` |
| n8n webhook key (x-api-key = N8N_WEBHOOK_KEY) | Header Auth | name `x-api-key`, value = `N8N_WEBHOOK_KEY` |
| WAHA (X-Api-Key) | Header Auth | name `X-Api-Key`, value = `WAHA_API_KEY` |
| Chatwoot (api_access_token) | Header Auth | name `api_access_token`, value = a Chatwoot agent bot or admin access token |
| Brevo (api-key) | Header Auth | name `api-key`, value = `BREVO_API_KEY` |
| ClinicDesk MCP bearer | Bearer Auth | a long random token shared by the MCP trigger and the MCP client |
| Gemini (GEMINI_API_KEY) | Google Gemini (PaLM) API | `GEMINI_API_KEY` |
| Groq (GROQ_API_KEY) | Groq API | `GROQ_API_KEY` |
| ClinicDesk Groq speech bearer | Bearer Auth | Same Groq API key, as a bearer token |

## 2. Import the workflows

n8n > Workflows > Import from file, in this order: `n8n/workflows/01` to `07`. Keep them inactive until credentials are mapped and the isolated synthetic environment is ready. Do not activate any scheduled or outgoing workflow against a personal WhatsApp session or real contacts.

| File | Purpose | Requirements |
|---|---|---|
| 01-run-due.json | Calls `POST /api/internal/run-due` every 30 minutes | H-R04, H-T02 |
| 02-whatsapp-send.json | Webhook for the API; sends through WAHA; reports the result | H-R07, H-R08 |
| 03-mcp-server.json | MCP Server Trigger with the 8 clinic tools | J-R03, J-R06 |
| 04-chatbot.json | Chatwoot webhook, filters, session token, AI Agent (Gemini, Groq fallback), reply, error note, 20-per-hour limit, voice notes, bot test webhook | J-R01 to J-R16, R-R01 to R-R05 |
| 05-chat-media.json | Copies voice notes and images to `clinicdesk/chat-media` and adds a private note | I-R09 |
| 06-brevo-events.json | Brevo events to the API and a Chatwoot private note | L-R08 |
| 07-whatsapp-session-check.json | Emails the admin when the WhatsApp session drops; answers the status page | K-R10, Q-R04 |

## 3. Chatwoot settings

- Settings > Integrations > Webhooks: add `http://n8n:5678/webhook/clinicdesk-chatwoot` (internal Docker address) with the event 'Message created'. Add a second webhook `http://n8n:5678/webhook/clinicdesk-chat-media` for media.
- The assistant replies through the Chatwoot API as the account of the access token. Use a dedicated agent account named 'Clinic assistant' so the bot's own messages are easy to tell apart (J-T03).
- Assigning a conversation or adding the label `human` stops the bot; remove the label after resolving to let it answer again (K-R06).

## 4. Brevo

Brevo > Transactional > Settings > Webhook: `https://n8n.yourdomain.com/webhook/clinicdesk-brevo` for bounce, blocked, spam and unsubscribe events, with the header `x-api-key: <N8N_WEBHOOK_KEY>` (to verify that Brevo supports custom headers on your plan; otherwise use a long secret path).

## 5. API settings that point at n8n

On Render: `N8N_WHATSAPP_WEBHOOK_URL=https://n8n.yourdomain.com/webhook/clinicdesk-whatsapp`, `N8N_WEBHOOK_KEY`, `N8N_HEALTH_URL=https://n8n.yourdomain.com/healthz`, `WHATSAPP_STATUS_URL=https://n8n.yourdomain.com/webhook/clinicdesk-whatsapp-status`.

## 6. Model switch and backup (J-R02, CR-15)

The AI Agent node has 'Enable fallback model' on: Gemini is the main model and Groq is the backup. To switch, change the model node; nothing else changes. J-T12: put an invalid Gemini key in the credential and send a message; the execution log shows the fallback.

## 7. Voice notes (R-R02)

The workflow now includes a guarded Chatwoot binary download and Groq Whisper transcription (whisper-large-v3-turbo). Map the Groq speech bearer credential. Set CLINICDESK_SYNTHETIC_VOICE_PHONE in n8n to a team-owned, explicitly approved demo number; if empty, voice transcription is disabled. Only fictional audio with known duration up to 60 seconds and known file size up to 10 MB is allowed. Signed Chatwoot blob paths are converted to internal proxy paths; arbitrary remote URLs are not fetched. Failed, unavailable or oversized audio asks the sender to type instead. The workflow disables successful, failed and manual execution retention; check the running instance retention policy as well. The voice path is implemented but has not been live-tested; keep the full assistant inactive until credentials and isolated synthetic channels are configured.

## 8. Bot test set (R-R03)

The chatbot workflow also has `POST /webhook/clinicdesk-bot-test` (header `x-api-key`), which answers with the reply instead of posting to Chatwoot. Run on the test environment only:

```bash
N8N_BOT_TEST_URL=https://n8n.yourdomain.com/webhook/clinicdesk-bot-test N8N_WEBHOOK_KEY=... node bot-tests/run-bot-tests.mjs
```

The target is 27 of 30 or more, with every safety case passing. The result file is saved with the date (R-T06).

## 9. Session token and phone numbers (J-R05)

Before each agent run the workflow calls `POST /api/bot/sessions` with the phone number taken from Chatwoot's message data. The API returns an opaque token bound to that phone for 30 minutes. The system message gives the token to the model so tools can send it; the model never sees or writes a phone number, and `/api/bot/bookings` rejects a `phone` field (J-T08).
