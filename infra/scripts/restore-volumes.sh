#!/usr/bin/env bash
# Restore Chatwoot Postgres and Docker volumes from a backup folder.
# Usage: ./restore-volumes.sh backups/<stamp>
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="${1:?backup folder}"
docker compose stop chatwoot chatwoot-sidekiq n8n waha
for vol in n8n-data waha-sessions chatwoot-storage; do
  docker run --rm -v "clinicdesk_${vol}:/v" -v "$PWD/$DIR:/in:ro" alpine sh -c "rm -rf /v/* && tar -xzf /in/${vol}.tar.gz -C /v"
done
docker compose exec -T chatwoot-db pg_restore -U chatwoot -d chatwoot_production --clean --if-exists < "$DIR/chatwoot.pgdump"
docker compose up -d
