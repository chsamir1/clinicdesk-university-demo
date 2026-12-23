# Bot and internal routes

These routes are documented here only; they are not served in `/api/docs` (Q-R05).
Errors use `{"error":{"code","message","requestId"}}`.

## Bot routes (`x-api-key: BOT_API_KEY`)

Data routes answer 503 `BOT_DISABLED` when the assistant is switched off in Admin settings.
Routes marked *token* also need `x-session-token`. Responses return only allow-listed fields: never visit notes, reports, other patients' data or admin data (J-R08).

| Method and path | Access | Body or query | Answer |
|---|---|---|---|
| GET /api/bot/status | key | | `{enabled}` |
| POST /api/bot/sessions | key | `{channel: "web"\|"whatsapp", phone?, chatwootConversationId?}` (phone from Chatwoot data; required on WhatsApp) | `{token, expiresAt, channel}` (30 minutes) |
| GET /api/bot/clinic | key | | name, address, phone, hours, open-now text, booking rules, FAQ |
| GET /api/bot/doctors | key | | `[{id, name, specialty, fee, hours[]}]` |
| GET /api/bot/availability | key | `doctorId`, `date` (YYYY-MM-DD PKT) | `{doctor, date, dayState, slots: [{start (UTC), label (PKT)}]}` |
| POST /api/bot/bookings | key + token | `{doctorId, start, name, email?, reason?}`; a `phone` field returns 400; email required on web | booking `{reference, doctor, date, time, start, status}`; 422 `PHONE_NEEDED` when the session has no phone |
| GET /api/bot/my-bookings | key + token, WhatsApp only | | upcoming bookings of the sender; website sessions get 403 `WEB_CHAT_READONLY` |
| POST /api/bot/bookings/:reference/cancel | key + token, WhatsApp only | | the cancelled booking (cutoff rules of Module B apply) |
| POST /api/bot/bookings/:reference/move | key + token, WhatsApp only | `{start}` | the moved booking |
| POST /api/bot/handoff | key + token | `{summary?}` (trimmed to 60 words) | `{ok, labelled}`; adds the `human` label and a private note when `CHATWOOT_*` is set |

## Internal routes (called by n8n or Brevo)

| Method and path | Access | Purpose |
|---|---|---|
| POST /api/internal/run-due | `x-api-key: INTERNAL_API_KEY` | Creates due reminders and follow-ups (dedupeKey), sends queued items, retries failures up to 3 times 30 minutes apart; returns counts |
| POST /api/internal/notifications/:id/result | INTERNAL_API_KEY | `{status: "sent"\|"failed", reason?}` from the WhatsApp workflow |
| POST /api/internal/chat-media | INTERNAL_API_KEY | Records a chat media copy `{conversationId, publicId, url, bytes?, mime?, resourceType?}` |
| POST /api/internal/events/brevo | INTERNAL_API_KEY, or `?secret=BREVO_WEBHOOK_SECRET` | Brevo event `{event, email, message-id, ...}`: unsubscribe sets email opt-in false; bounce, blocked and spam mark the notice failed |

## Outgoing call from the API to n8n

`POST N8N_WHATSAPP_WEBHOOK_URL` with header `x-api-key: N8N_WEBHOOK_KEY` and body `{notificationId, chatId: "923001234567@c.us", text}`. A 2xx answer marks the notice `sent`; n8n may later report `failed`.
