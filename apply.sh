#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$DIR/common.sh"

PATCHED="$DIR/erhai-power-watch.py"
EXT_SRC="$DIR/gnome-extension/$EXT_UUID"

require_root "$@"
resolve_target_user

if [[ -f "$DIR/backup/SHA256SUMS" ]]; then
    (cd "$DIR/backup" && sha256sum -c SHA256SUMS)
fi

python3 -m py_compile "$PATCHED"

TS="$(date +%Y%m%d-%H%M%S)"
SYSBACKUP="/var/backups/erhai-power-menu-$TS"
echo "Backing up current system and user state to $SYSBACKUP"
backup_current_state "$SYSBACKUP"
install -m 0755 -o root -g root "$PATCHED" "$WATCHER_TARGET"

install -d -o "$TARGET_USER" -g "$TARGET_GID" "$(dirname "$USER_EXT_DIR")"
rm -rf "$USER_EXT_DIR"
install -d -o "$TARGET_USER" -g "$TARGET_GID" "$USER_EXT_DIR"
cp -a "$EXT_SRC/." "$USER_EXT_DIR/"
chown -R "$TARGET_USER:$TARGET_GID" "$USER_EXT_DIR"

if [[ -S "$TARGET_RUNTIME/bus" ]]; then
    run_as_user gnome-extensions enable "$EXT_UUID" || true
fi

systemctl restart erhai-power-toggle.service
sleep 1
systemctl --no-pager status erhai-power-toggle.service | head -n 15

echo ""
echo "Installed watcher and GNOME extension for $TARGET_USER."
echo "Backup saved at: $SYSBACKUP"
echo "Remove everything with: sudo $DIR/uninstall.sh"
echo "On Wayland, log out and back in so GNOME Shell loads the extension."
