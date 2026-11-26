#!/bin/sh
# pg_dump -> (optional AES-256 encryption) -> Cloudflare R2, then prune.
#
# Required env:
#   DATABASE_URL          Postgres URL (use the private/internal one on Railway)
#   BACKUP_S3_BUCKET      dedicated bucket, NOT the images bucket
#   BACKUP_S3_ENDPOINT    https://<account-id>.r2.cloudflarestorage.com
#   BACKUP_S3_ACCESS_KEY_ID / BACKUP_S3_SECRET_ACCESS_KEY
# Optional env:
#   BACKUP_PASSPHRASE     if set, dumps are encrypted (customer data = GDPR).
#                         Store it in a password manager: without it the
#                         backups are unreadable.
#   BACKUP_KEEP_DAILY     days to keep daily dumps (default 30)
#   BACKUP_KEEP_MONTHLY   months to keep monthly dumps (default 12)
#   BACKUP_HEARTBEAT_URL  pinged on success (healthchecks.io style), /fail on error
set -eu

: "${DATABASE_URL:?}" "${BACKUP_S3_BUCKET:?}" "${BACKUP_S3_ENDPOINT:?}"
: "${BACKUP_S3_ACCESS_KEY_ID:?}" "${BACKUP_S3_SECRET_ACCESS_KEY:?}"

KEEP_DAILY="${BACKUP_KEEP_DAILY:-30}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-12}"

export AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto
s3() { aws s3 "$@" --endpoint-url "$BACKUP_S3_ENDPOINT"; }

fail() {
  echo "[backup] FAILED: $1" >&2
  [ -n "${BACKUP_HEARTBEAT_URL:-}" ] && curl -fsS -m 10 "${BACKUP_HEARTBEAT_URL}/fail" >/dev/null || true
  exit 1
}

STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
DAY="$(date -u +%F)"
FILE="/tmp/medusa-$STAMP.dump"

echo "[backup] dumping…"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file "$FILE" \
  || fail "pg_dump"

# Sanity checks: readable archive and not suspiciously small.
pg_restore --list "$FILE" >/dev/null || fail "dump is not a valid archive"
SIZE="$(wc -c < "$FILE")"
[ "$SIZE" -gt 50000 ] || fail "dump too small ($SIZE bytes)"

UPLOAD="$FILE"
KEY_NAME="medusa-$STAMP.dump"
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE \
    -in "$FILE" -out "$FILE.enc" || fail "encryption"
  UPLOAD="$FILE.enc"
  KEY_NAME="$KEY_NAME.enc"
fi

echo "[backup] uploading $KEY_NAME ($SIZE bytes before encryption)…"
s3 cp "$UPLOAD" "s3://$BACKUP_S3_BUCKET/daily/$KEY_NAME" --only-show-errors \
  || fail "upload daily"

# First dump of the month also goes to monthly/.
if [ "$(date -u +%d)" = "01" ]; then
  s3 cp "$UPLOAD" "s3://$BACKUP_S3_BUCKET/monthly/$KEY_NAME" --only-show-errors \
    || fail "upload monthly"
fi
rm -f "$FILE" "$FILE.enc"

# Prune by the date embedded in the file name (YYYY-MM-DD sorts as text).
cutoff() { date -u -d "@$(( $(date -u +%s) - $1 * 86400 ))" +%F; }
prune() { # prefix keep_days
  limit="$(cutoff "$2")"
  s3 ls "s3://$BACKUP_S3_BUCKET/$1/" | awk '{print $4}' | while read -r name; do
    d="$(echo "$name" | sed -n 's/^medusa-\([0-9-]\{10\}\)T.*/\1/p')"
    if [ -n "$d" ] && [ "$d" \< "$limit" ]; then
      echo "[backup] pruning $1/$name"
      s3 rm "s3://$BACKUP_S3_BUCKET/$1/$name" --only-show-errors
    fi
  done
}
prune daily "$KEEP_DAILY"
prune monthly "$((KEEP_MONTHLY * 31))"

echo "[backup] done ($DAY)."
[ -n "${BACKUP_HEARTBEAT_URL:-}" ] && curl -fsS -m 10 "$BACKUP_HEARTBEAT_URL" >/dev/null || true
