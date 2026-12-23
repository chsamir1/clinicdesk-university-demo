# Runbooks (Q-R07)

Short, tested steps. The other student follows them on a clean folder (Q-T09).

## 1. Deploy

1. Open a pull request into `main`. CI must be green (lint, tests, build, gitleaks, localhost check, `npm audit`).
2. The other student reviews and merges (M-R15).
3. Render and Netlify deploy from `main` automatically. The 'Smoke after deploy' workflow waits until `/api/health` reports the new commit and runs the smoke set, then Playwright.
4. If the smoke job is red, follow the rollback runbook.

## 2. Rollback (M-R16, target 15 minutes)

- Netlify: Deploys > pick the last good deploy > 'Publish deploy'.
- Render: the service > Events > the last good deploy > 'Rollback'.
- Check `/api/health` and run the smoke set. Then revert the bad commit in Git so auto-deploy does not bring it back.

## 3. Key rotation (M-R13)

For `BOT_API_KEY` (same steps for `INTERNAL_API_KEY` and `N8N_WEBHOOK_KEY`):

1. Make a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
2. Render > Environment: replace the value, save (the service restarts).
3. n8n > Credentials > 'ClinicDesk BOT_API_KEY (x-api-key)': paste the new value, save.
4. Check M-T13: `curl -i -H "x-api-key: <old>" https://api.yourdomain.com/api/bot/status` returns 401; the new key returns 200. Send a test chat message.
5. Write the date in the audit notes. Never paste keys into chat tools or prompts.

## 4. Backup and restore (M-R11, N-R18)

Backup (cron on the VM, weekly; daily in the last week before the demo):

```bash
/opt/clinicdesk/infra/scripts/backup.sh
```

It writes a MongoDB dump, a Chatwoot Postgres dump and the n8n, WAHA and Chatwoot volumes, then copies them to `gs://$BACKUP_BUCKET` (private).

Restore test (M-T11): restore into an empty database and compare counts.

```bash
RESTORE_URI="mongodb+srv://<user>:<pass>@<cluster>/" \
  infra/scripts/restore-mongo.sh infra/backups/<stamp>/mongo.archive.gz clinicdesk_demo restore_test
```

Restore of the Docker tools: `infra/scripts/restore-volumes.sh infra/backups/<stamp>`. Record the time taken (target 4 hours or less).

## 5. Demo reseed (P-R09)

Only on the demo environment (`DEMO_MODE=true`, `DB_NAME=clinicdesk_demo`):

- In the Admin Panel: Settings > 'Reset demo data', type RESET and press the button. From a computer instead: `DB_NAME=clinicdesk_demo npm run seed -- S0`.
- Accounts and the audit log are kept; everything else is replaced by S0.
- Every reset is written to the audit log.

## 6. WhatsApp session dropped (K-R10)

The 'WhatsApp session check' workflow emails `ADMIN_ALERT_EMAIL` within 15 minutes. Web chat and email keep working. Open the WAHA dashboard through an SSH tunnel and scan the QR code again with the dedicated phone.

## 7. Free API instance is asleep (R-01)

The first request after 15 idle minutes is slow. The website shows 'Waking the server' (M-R18) and retries GET requests. The uptime monitor also keeps the instance warm during the demo.
