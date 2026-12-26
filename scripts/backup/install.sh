#!/usr/bin/env bash
# Sets up backups on the NUC: asks for the settings, makes and checks the first
# backup, then turns on the nightly one. Safe to run again. See docs/backups.md.
# Passwords are typed here, stay on this machine, and are never shown.
set -euo pipefail
REF="${DK_BACKUP_REF:-main}"
SOURCE="${DK_BACKUP_SOURCE:-https://raw.githubusercontent.com/Dan-K-07/dk-timesheet/$REF/scripts/backup}"
PROJECT=axiqpqjquywvzymmzwgr
APP=/opt/dk-backup
CONFIG=/etc/dk-backup
BACKUPS=/var/backups/dk-timesheet

stop() { echo; echo "STOPPED: $*"; exit 1; }
[ "$(id -u)" = 0 ] || stop "run this as root."
for c in docker curl flock systemctl; do command -v "$c" >/dev/null || stop "$c isn't installed on this machine."; done

mkdir -p "$APP"
install -d -m 700 "$CONFIG" "$BACKUPS"
for f in Dockerfile backup.py drive.py common.py dk-backup; do
  curl -fsSL "$SOURCE/$f" -o "$APP/$f.new" || stop "couldn't download $f."
  mv "$APP/$f.new" "$APP/$f"
done
install -m 755 "$APP/dk-backup" /usr/local/bin/dk-backup

ask_hidden() {  # $1 = question. Answer goes in REPLY_VALUE.
  local v
  while :; do
    read -rsp "$1" v; echo
    v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
    [ -n "$v" ] && break
    echo "   Nothing was entered. Try again."
  done
  echo "   Got it (${#v} characters)."
  REPLY_VALUE="$v"
}

if [ -s "$CONFIG/settings" ] && [ "${1:-}" != "--new-settings" ]; then
  echo "Using the settings already saved on this machine."
else
  if [ -s "$CONFIG/settings" ]; then
    echo "Note: older backups still need the encryption password they were made with."
  fi
  echo
  echo "Three of the four answers are hidden: nothing appears as you paste. That's normal."
  echo
  while :; do
    read -rp "1. Session pooler connection string: " conn
    if [[ "$conn" =~ @([a-z0-9.-]+\.pooler\.supabase\.com):[0-9]+/ ]] && [[ "$conn" == *"postgres.$PROJECT"* ]]; then
      host="${BASH_REMATCH[1]}"; break
    fi
    echo "   That isn't the Session pooler string for this project. It contains 'pooler.supabase.com'."
  done
  ask_hidden "2. Database password (hidden): "; db_password="$REPLY_VALUE"
  while :; do
    ask_hidden "3. Supabase secret key (hidden): "; key="$REPLY_VALUE"
    case "$key" in sb_secret_*|eyJ*) break ;; esac
    echo "   That doesn't look like a secret key. It starts with sb_secret_"
  done
  while :; do
    ask_hidden "4. Backup encryption password (hidden): "; enc="$REPLY_VALUE"
    [ "${#enc}" -ge 16 ] || { echo "   Use at least 16 characters."; continue; }
    ask_hidden "   The same encryption password again (hidden): "
    [ "$enc" = "$REPLY_VALUE" ] && break
    echo "   Those two didn't match. Try again."
  done
  (umask 077; printf '%s\n' "DB_HOST=$host" "DB_PORT=5432" "DB_USER=postgres.$PROJECT" "DB_NAME=postgres" \
    "DB_PASSWORD=$db_password" "API_URL=https://$PROJECT.supabase.co" "SECRET_KEY=$key" \
    "ENCRYPTION_PASSWORD=$enc" > "$CONFIG/settings")
fi

echo
# The very first backup is kept for good.
first=(--keep)
compgen -G "$BACKUPS/dk-*.tar.gpg" >/dev/null && first=()
echo "Making a backup now. This can take a few minutes..."
/usr/local/bin/dk-backup run "${first[@]}" || stop "the backup didn't finish properly. If the nightly one was already on, it stays on.
Copy the message above into the project thread. It contains no passwords.
To enter the settings again, run the same command with --new-settings on the end."

cat > /etc/systemd/system/dk-backup.service <<'T'
[Unit]
Description=DK Timesheet and DK Jobs backup
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/bin/dk-backup run
TimeoutStartSec=2h
Nice=10
T
cat > /etc/systemd/system/dk-backup.timer <<'T'
[Unit]
Description=Nightly DK Timesheet and DK Jobs backup

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true

[Install]
WantedBy=timers.target
T
systemctl daemon-reload
systemctl enable --now dk-backup.timer >/dev/null 2>&1 || stop "the backup is fine, but the nightly timer wouldn't start."
echo
echo "NIGHTLY BACKUP IS ON (02:30 every night). Backups are in $BACKUPS"
