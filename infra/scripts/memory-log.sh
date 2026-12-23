#!/usr/bin/env bash
# K-T09: record 'docker stats' every hour for 24 hours.
#   0 * * * * /opt/clinicdesk/infra/scripts/memory-log.sh
mkdir -p /var/log/clinicdesk
{ date -u +%FT%TZ; free -m | awk '/Mem:/ {printf "host used %d of %d MB (%.0f%%)\n", $3, $2, $3*100/$2}'; docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.MemPerc}}'; } >> /var/log/clinicdesk/memory.log
