#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="/usr/local/sbin/erhai-power-watch.py"

if [[ "$(id -u)" -ne 0 ]]; then
    echo "Run with sudo: sudo $0 [backup-dir]" >&2
    exit 1
fi

if [[ $# -ge 1 ]]; then
    BACKUP="$1/erhai-power-watch.py.orig"
elif [[ -f "$DIR/backup/erhai-power-watch.py.orig" ]]; then
    BACKUP="$DIR/backup/erhai-power-watch.py.orig"
    if [[ -f "$DIR/backup/SHA256SUMS" ]]; then
        (cd "$DIR/backup" && sha256sum -c SHA256SUMS)
    fi
else
    LATEST="$(ls -1dt /var/backups/erhai-power-menu-* 2>/dev/null | head -n 1 || true)"
    BACKUP="${LATEST:+$LATEST/erhai-power-watch.py.orig}"
fi

if [[ -z "${BACKUP:-}" || ! -f "$BACKUP" ]]; then
    echo "Could not find erhai-power-watch.py.orig backup. Pass the backup directory as an argument." >&2
    exit 1
fi

echo "Restoring from: $BACKUP"
install -m 0755 -o root -g root "$BACKUP" "$TARGET"
systemctl restart erhai-power-toggle.service
sleep 1
systemctl --no-pager status erhai-power-toggle.service | head -n 15

echo ""
echo "Restored $TARGET and restarted erhai-power-toggle.service."
