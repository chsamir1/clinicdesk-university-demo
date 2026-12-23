#!/usr/bin/env bash
# Backups (M-R11): MongoDB dump plus Docker volumes to a private location.
# Weekly by cron (daily in the last week before the demo):
#   15 2 * * 0  /opt/clinicdesk/infra/scripts/backup.sh >> /var/log/clinicdesk-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
STAMP="$(date -u +%Y%m%dT%H%MZ)"
DIR="backups/${STAMP}"
mkdir -p "$DIR"

# 1. MongoDB Atlas (database of the API). mongodump runs in a throwaway container.
docker run --rm -v "$PWD/$DIR:/out" mongo:7 \
  mongodump --uri="${MONGODB_BACKUP_URI}" --archive=/out/mongo.archive.gz --gzip

# 2. Chatwoot Postgres (consistent dump, not a raw volume copy).
docker compose exec -T chatwoot-db pg_dump -U chatwoot -Fc chatwoot_production > "$DIR/chatwoot.pgdump"

# 3. n8n data, WAHA sessions and Chatwoot uploads.
for vol in n8n-data waha-sessions chatwoot-storage; do
  docker run --rm -v "clinicdesk_${vol}:/v:ro" -v "$PWD/$DIR:/out" alpine \
    tar -czf "/out/${vol}.tar.gz" -C /v .
done

# 4. Copy to the private bucket and keep 8 local copies.
if [ -n "${BACKUP_BUCKET:-}" ]; then
  gsutil -m cp -r "$DIR" "gs://${BACKUP_BUCKET}/clinicdesk/${STAMP}/"
fi
ls -1dt backups/*/ | tail -n +9 | xargs -r rm -rf
echo "Backup ${STAMP} done."
