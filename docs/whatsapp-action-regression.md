# Conversational booking regression checks (local university demo)

The WhatsApp inbox uses the authenticated local WAHA/Chatwoot account, an exact
sender-number match and the existing bounded demo window. A first-time sender
can book within the chat only when their Pakistani mobile number is explicitly
included in the configured demo phone list. No existing booking or email is
required. The bot asks for a name locally and confirms the selected doctor,
date/time, fee and consent before calling the normal booking engine. It never
trusts a phone number typed into a message. An anonymous website/Chatwoot
visitor may ask public FAQs but cannot read or mutate another person's bookings.
No real WhatsApp session, credential or patient record is required for tests.

## Run tests
From the API directory:
```bash
npm ci
npm run lint
npm test
```
CI uses an isolated MongoMemoryServer and no production secrets. For pure unit
execution when a local Mongo process cannot start, use the normal unit command
with the test global-setup's unused URI override (no unit case connects):
```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:65534/clinicdesk_unused npm run test:unit
```
The end-to-end synthetic poller suite executes the real conversation state
machine and the real polling function using in-memory DB/provider adapters.
It deliberately mocks booking persistence and network transports; that is
different from an actual handheld WhatsApp delivery or live Groq test.

## Regression coverage

* First appointments, existing-booking moves and cancellations, typo/date/
  time combinations, name validation, interruptions and intent corrections.
* Approval must follow a delivered proposal; early queued YES, expired YES,
  failed delivery and duplicate events cannot create duplicate appointments.
* Durable per-conversation cursor and Chatwoot pagination prevent old events
  from blocking the sixth and later messages. Up to five fresh events per
  conversation are processed each poll; 20-message pages are read backwards
  until the prior cursor or cutoff. This matches the pinned [Chatwoot v4.8.0
  MessageFinder](https://github.com/chatwoot/chatwoot/blob/v4.8.0/app/finders/message_finder.rb).
  If more than 50 pages are needed with no cursor/cutoff, the worker records a
  review-required state rather than process a partial out-of-order backlog.
* STOP wins over queued actions, persists opt-out, and clears inactive drafts.
  STOP ACTION withdraws a specific draft. Staff-assigned or human-labelled
  conversations are not taken over. Missing Groq does not disable local
  booking parsing, and no names or medical details are sent to Groq from the
  new-name collection stage.
* Patient number ownership and booking engine's existing race/cutoff/slot
  protections stay authoritative. A suggestion is not proof that a booking
  exists; only the booking service's committed response is described as done.

Actual WhatsApp delivery is intentionally not tested on a personal paired
number. Confirm on the existing laptop stack with a dedicated synthetic demo
contact and the required local configuration before demonstrating live.
