#!/usr/bin/env bash
# Restore test (M-T11): restore a dump into an EMPTY database (default 'restore_test')
# and compare document counts with the source.
# Usage: RESTORE_URI="mongodb+srv://..." ./restore-mongo.sh backups/<stamp>/mongo.archive.gz [source_db] [target_db]
set -euo pipefail
ARCHIVE="${1:?archive path}"
SRC="${2:-clinicdesk_demo}"
DST="${3:-restore_test}"
: "${RESTORE_URI:?Set RESTORE_URI}"
docker run --rm -v "$(realpath "$(dirname "$ARCHIVE")"):/in:ro" mongo:7 \
  mongorestore --uri="${RESTORE_URI}" --archive="/in/$(basename "$ARCHIVE")" --gzip \
  --nsFrom="${SRC}.*" --nsTo="${DST}.*" --drop
docker run --rm mongo:7 mongosh "${RESTORE_URI}" --quiet --eval "
  const a = db.getSiblingDB('${SRC}'), b = db.getSiblingDB('${DST}');
  let ok = true;
  a.getCollectionNames().sort().forEach(c => {
    const x = a[c].countDocuments(), y = b[c].countDocuments();
    print(c.padEnd(16), x, y, x === y ? 'OK' : 'DIFF'); if (x !== y) ok = false;
  });
  quit(ok ? 0 : 1);"
