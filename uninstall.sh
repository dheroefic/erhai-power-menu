#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$DIR/common.sh"

require_root "$@"
resolve_target_user

FACTORY="$DIR/backup"
if [[ -f "$FACTORY/erhai-power-watch.py.orig" ]]; then
    SRC="$FACTORY"
    if [[ -f "$FACTORY/SHA256SUMS" ]]; then
        (cd "$FACTORY" && sha256sum -c SHA256SUMS)
    fi
else
    SRC="$(oldest_backup_dir)"
fi

if [[ -z "${SRC:-}" || ! -f "$SRC/erhai-power-watch.py.orig" ]]; then
    echo "Could not find the original watcher backup to restore." >&2
    exit 1
fi

echo "Removing erhai-power-menu and restoring the original watcher from: $SRC"
restore_system_from "$SRC"
remove_user_extension

sleep 1
systemctl --no-pager status erhai-power-toggle.service | head -n 15

echo ""
echo "Removed $EXT_UUID for $TARGET_USER and restored the original power-button watcher."
echo "Timestamped apply backups remain in /var/backups/erhai-power-menu-*."
echo "On Wayland, log out and back in so GNOME Shell drops the extension."
