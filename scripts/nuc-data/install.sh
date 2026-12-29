#!/usr/bin/env bash
# Sets up a trial copy of the database on the NUC and checks it. The live apps
# keep using Supabase and aren't touched. Run again, it only updates the tool. See docs/nuc-data.md.
set -euo pipefail
REF="${DK_DATA_REF:-main}"
SOURCE="${DK_DATA_SOURCE:-https://raw.githubusercontent.com/Dan-K-07/dk-timesheet/$REF/scripts}"
APP=/opt/dk-data
CONFIG=/etc/dk-data
DATA="${DK_DATA_DIR:-/var/lib/dk-data}"

stop() { echo; echo "STOPPED: $*"; exit 1; }
[ "$(id -u)" = 0 ] || stop "run this as root."
for c in docker curl openssl; do command -v "$c" >/dev/null || stop "$c isn't installed on this machine."; done
docker compose version >/dev/null 2>&1 || stop "docker compose isn't installed on this machine."
[ -s /etc/dk-backup/settings ] || stop "the nightly backup isn't set up on this machine."
[ ! -e "$DATA" ] || [ -f "$DATA/THIS-IS-A-COPY" ] || stop "$DATA isn't marked as a trial copy, so nothing was changed."

if [ ! -e "$DATA" ]; then

echo "Checking the NUC..."
memory=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
space=$(df -Pm /var/lib | awk 'NR==2 {print $4}')
echo "  Memory available: $memory MB. Disk free: $space MB."
[ "$memory" -ge 3500 ] || stop "less than 3.5 GB of memory is available."
[ "$space" -ge 15000 ] || stop "less than 15 GB of disk is free."
fi

mkdir -p "$APP/db" "$APP/load"
install -d -m 700 "$CONFIG"
get() { curl -fsSL "$SOURCE/$1" -o "$2.new" && mv "$2.new" "$2" || stop "couldn't download $1."; }
for f in compose.yml gateway.conf dk-data db/roles.sql db/jwt.sql db/realtime.sql db/privileges.sql; do get "nuc-data/$f" "$APP/$f"; done
for f in Dockerfile load.py standby.py switch.sql; do get "nuc-data/$f" "$APP/load/$f"; done
for f in backup.py drive.py common.py; do get "backup/$f" "$APP/load/$f"; done
install -m 755 "$APP/dk-data" /usr/local/bin/dk-data

if [ -e "$DATA" ]; then
  echo "The dk-data command is up to date. The copy already here was kept."
  exit 0
fi

# Passwords and keys for the NUC's own database. Made here, never shown.
if [ ! -s "$CONFIG/settings" ]; then
  url64() { openssl enc -base64 -A | tr '+/' '-_' | tr -d '='; }
  secret="$(openssl rand -hex 32)"
  key() {  # $1 = role. A signed key that lasts 10 years.
    local now body
    now=$(date +%s)
    body="$(printf '{"alg":"HS256","typ":"JWT"}' | url64).$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$now" $((now + 315360000)) | url64)"
    printf '%s.%s' "$body" "$(printf '%s' "$body" | openssl dgst -binary -sha256 -hmac "$secret" | url64)"
  }
  (umask 077; cat > "$CONFIG/settings" <<T
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$secret
ANON_KEY=$(key anon)
SERVICE_ROLE_KEY=$(key service_role)
SECRET_KEY_BASE=$(openssl rand -hex 48)
REALTIME_DB_ENC_KEY=$(openssl rand -hex 8)
RELEASE_COOKIE=$(openssl rand -hex 28)
SITE_URL=https://timesheets-trial.dkevent.co.uk
T
  )
fi

/usr/local/bin/dk-data first-load
echo
/usr/local/bin/dk-data status
echo
echo "TRIAL COPY READY. Your apps still use Supabase, and nothing outside the NUC can reach this copy."
