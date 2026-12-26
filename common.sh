#!/usr/bin/env bash
# Shared helpers for apply.sh / uninstall.sh

EXT_UUID="erhai-power-menu@local"
WATCHER_TARGET="/usr/local/sbin/erhai-power-watch.py"
SERVICE_PATH="/etc/systemd/system/erhai-power-toggle.service"
LOGIND_PATH="/etc/systemd/logind.conf.d/10-erhai-powerkey.conf"
BACKUP_GLOB="/var/backups/erhai-power-menu-*"

require_root() {
    if [[ "$(id -u)" -ne 0 ]]; then
        echo "Run with sudo: sudo $0 $*" >&2
        exit 1
    fi
}

resolve_target_user() {
    TARGET_USER="${SUDO_USER:-}"
    if [[ -z "$TARGET_USER" || "$TARGET_USER" == "root" ]]; then
        echo "Run through sudo from the desktop user account so the GNOME extension can be backed up and restored." >&2
        exit 1
    fi
    TARGET_UID="$(id -u "$TARGET_USER")"
    TARGET_GID="$(id -g "$TARGET_USER")"
    TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
    TARGET_RUNTIME="/run/user/$TARGET_UID"
    USER_EXT_DIR="$TARGET_HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
}

run_as_user() {
    runuser -u "$TARGET_USER" -- env \
        HOME="$TARGET_HOME" \
        USER="$TARGET_USER" \
        LOGNAME="$TARGET_USER" \
        XDG_RUNTIME_DIR="$TARGET_RUNTIME" \
        DBUS_SESSION_BUS_ADDRESS="unix:path=$TARGET_RUNTIME/bus" \
        "$@"
}

oldest_backup_dir() {
    ls -1dt $BACKUP_GLOB 2>/dev/null | tail -n 1 || true
}

backup_current_state() {
    local dest="$1"
    mkdir -p "$dest"

    [[ -f "$WATCHER_TARGET" ]] && cp -p "$WATCHER_TARGET" "$dest/erhai-power-watch.py.orig"
    [[ -f "$SERVICE_PATH" ]] && cp -p "$SERVICE_PATH" "$dest/erhai-power-toggle.service.orig"
    [[ -f "$LOGIND_PATH" ]] && cp -p "$LOGIND_PATH" "$dest/10-erhai-powerkey.conf.orig"

    local ext_present=0 ext_enabled=0
    if [[ -d "$USER_EXT_DIR" ]]; then
        ext_present=1
        mkdir -p "$dest/user-extension"
        cp -a "$USER_EXT_DIR/." "$dest/user-extension/"
    fi

    if [[ -S "$TARGET_RUNTIME/bus" ]]; then
        run_as_user gsettings get org.gnome.shell enabled-extensions > "$dest/enabled-extensions.txt" || true
        if run_as_user gnome-extensions list --enabled 2>/dev/null | grep -qx "$EXT_UUID"; then
            ext_enabled=1
        fi
    fi

    cat > "$dest/MANIFEST" <<EOF
TARGET_USER=$TARGET_USER
TARGET_UID=$TARGET_UID
TARGET_GID=$TARGET_GID
TARGET_HOME=$TARGET_HOME
EXTENSION_PRESENT=$ext_present
EXTENSION_ENABLED=$ext_enabled
CREATED=$(date -Iseconds)
EOF

    (cd "$dest" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum) > "$dest/SHA256SUMS"
}

restore_system_from() {
    local src="$1"
    if [[ -f "$src/erhai-power-watch.py.orig" ]]; then
        install -m 0755 -o root -g root "$src/erhai-power-watch.py.orig" "$WATCHER_TARGET"
    else
        echo "Backup is missing erhai-power-watch.py.orig: $src" >&2
        return 1
    fi
    if [[ -f "$src/erhai-power-toggle.service.orig" ]]; then
        install -m 0644 -o root -g root "$src/erhai-power-toggle.service.orig" "$SERVICE_PATH"
    fi
    if [[ -f "$src/10-erhai-powerkey.conf.orig" ]]; then
        mkdir -p "$(dirname "$LOGIND_PATH")"
        install -m 0644 -o root -g root "$src/10-erhai-powerkey.conf.orig" "$LOGIND_PATH"
    fi
    systemctl daemon-reload
    systemctl restart erhai-power-toggle.service
    systemctl reload systemd-logind 2>/dev/null || true
}

remove_user_extension() {
    rm -rf "$USER_EXT_DIR"
    if [[ -S "$TARGET_RUNTIME/bus" ]]; then
        run_as_user gnome-extensions disable "$EXT_UUID" >/dev/null 2>&1 || true
        # Drop the UUID from enabled-extensions even if gnome-extensions is unavailable.
        local current
        current="$(run_as_user gsettings get org.gnome.shell enabled-extensions 2>/dev/null || true)"
        if [[ -n "$current" ]]; then
            local cleaned
            cleaned="$(python3 - "$EXT_UUID" "$current" <<'PY'
import ast, sys
uuid, raw = sys.argv[1], sys.argv[2]
try:
    items = ast.literal_eval(raw)
except Exception:
    print(raw)
    raise SystemExit(0)
print(repr([x for x in items if x != uuid]))
PY
)"
            run_as_user gsettings set org.gnome.shell enabled-extensions "$cleaned" || true
        fi
    fi
}
