#!/bin/bash
# Daily encrypted Firestore backup for Artiva (cPanel cron).
# Schedule (server crontab): 23 3 * * * /bin/bash ~/api.myartiva.app/scripts/backup-cron.sh
# Output: ~/backups/artiva/artiva-backup-YYYY-MM-DD.enc (AES-256-GCM, mode 600,
# outside docroots, 14 daily retention). Encryption key lives at
# ~/backups/artiva/.backup-encryption-key (mode 600), generated on first run.
# OWNER ACTION: copy that key into a password manager off-server; a backup
# whose only key copy is on the same server cannot survive server loss.
set -euo pipefail
export HOME="${HOME:-/home/thelkcub}"
APP="$HOME/api.myartiva.app"
NODE="$HOME/nodevenv/api.myartiva.app/20/bin/node"
DIR="$HOME/backups/artiva"
mkdir -p "$DIR"
chmod 700 "$DIR"
KEY_FILE="$DIR/.backup-encryption-key"
if [ ! -s "$KEY_FILE" ]; then
  "$NODE" -e "console.log(require('crypto').randomBytes(32).toString('base64'))" > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
  echo "$(date -Is) generated backup encryption key at $KEY_FILE (copy off-server)"
fi
export BACKUP_ENCRYPTION_KEY="$(cat "$KEY_FILE")"
# Firebase credentials path from the API .env (value never printed).
SA_PATH="$(grep -E '^FIREBASE_SERVICE_ACCOUNT_PATH=' "$APP/.env" | tail -1 | cut -d= -f2-)"
export FIREBASE_SERVICE_ACCOUNT_PATH="${SA_PATH:-$APP/serviceAccountKey.json}"
export FIREBASE_PROJECT_ID="thematic-grin-482015-a3"
OUT="$DIR/artiva-backup-$(date +%F).enc"
cd "$APP"
"$NODE" scripts/backup-firestore.mjs --subcollections --out "$OUT"
chmod 600 "$OUT"
# Retention: keep the newest 14 daily backups.
ls -t "$DIR"/artiva-backup-*.enc 2>/dev/null | tail -n +15 | while read -r old; do rm -f "$old"; done
echo "$(date -Is) backup ok: $OUT ($(stat -c%s "$OUT") bytes)"
