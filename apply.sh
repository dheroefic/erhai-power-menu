#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCHED="$DIR/erhai-power-watch.py"
TARGET="/usr/local/sbin/erhai-power-watch.py"

if [[ "$(id -u)" -ne 0 ]]; then
    echo "Run with sudo: sudo $0" >&2
    exit 1
fi

if [[ -f "$DIR/backup/SHA256SUMS" ]]; then
    (cd "$DIR/backup" && sha256sum -c SHA256SUMS)
fi

TS="$(date +%Y%m%d-%H%M%S)"
SYSBACKUP="/var/backups/erhai-power-menu-$TS"
mkdir -p "$SYSBACKUP"
cp -p "$TARGET" "$SYSBACKUP/erhai-power-watch.py.orig"
[[ -f /etc/systemd/system/erhai-power-toggle.service ]] && \
    cp -p /etc/systemd/system/erhai-power-toggle.service "$SYSBACKUP/erhai-power-toggle.service.orig"
[[ -f /etc/systemd/logind.conf.d/10-erhai-powerkey.conf ]] && \
    cp -p /etc/systemd/logind.conf.d/10-erhai-powerkey.conf "$SYSBACKUP/10-erhai-powerkey.conf.orig"

python3 -m py_compile "$PATCHED"

install -m 0755 -o root -g root "$PATCHED" "$TARGET"
systemctl restart erhai-power-toggle.service
sleep 1
systemctl --no-pager status erhai-power-toggle.service | head -n 15

echo ""
echo "Installed! Root backup saved at: $SYSBACKUP"
echo "Rollback anytime with: sudo $DIR/restore.sh $SYSBACKUP"
