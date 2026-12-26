# erhai-power-menu

Android-style system power menu modal for the **OnePlus Pad 3 (`erhai`)** running Ubuntu / GNOME Shell, triggered by a **2 s hold** on the hardware power button.

## Features

- **System modal (`erhai-power-menu@local` GNOME Shell extension)**
  - Touch-friendly 2×2 card layout: **Lock**, **Suspend** (`mem_sleep=deep` via `systemd-logind`), **Restart**, and **Power Off** + **Cancel**.
  - **No 60 s auto-shutdown countdown** (unlike GNOME's built-in `EndSessionDialog`).
  - **Automatic light/dark theme** following `org.gnome.desktop.interface` `color-scheme` (with `gtk-theme` `-dark` fallback), updating live when the system theme changes.
  - **Easy dismissal**: tap/click outside the card, press `Escape`, tap **Cancel**, or toggle again with a 2 s hold.
  - **Works on the lock screen** (`session-modes: ["user", "unlock-dialog"]`, disables **Lock** when already locked).
  - **Auto-closes** when the screen blanks (`org.gnome.ScreenSaver.ActiveChanged`).
  - Exposed on the session bus at `org.gnome.Shell` → `/org/erhai/PowerMenu` (`org.erhai.PowerMenu`: `Show()`, `Close()`, `Toggle()`).

- **Power button watcher (`erhai-power-watch.py`)**
  - Based on `oneplus-erhai-desktop`'s `/usr/local/sbin/erhai-power-watch.py` (keeps `PanelInputGuard`, `BlankIntegrity`, `PipelineWatch`, backlog draining, and the 8 s clean-reboot escape hatch intact).
  - **Short press** (on release): toggles the panel as before (`erhai-panel-power.sh`), so holding doesn't blank/wake the screen before the modal opens.
  - **2 s hold** (configurable): wakes the panel if blanked (`Show`), otherwise `Toggle`s the power menu modal.
  - **8 s hold**: triggers `systemctl reboot --ignore-inhibitors` as the blind emergency escape hatch.

## Compatibility

- **Hardware**: OnePlus Pad 3 (`erhai`, SM8750) with `oneplus-erhai-desktop`
- **Desktop**: GNOME Shell **48 / 49 / 50 / 51** (tested on Ubuntu 26.04.1 LTS, GNOME Shell 50.1, Wayland)

## Repository layout

```text
gnome-extension/erhai-power-menu@local/
  metadata.json
  extension.js
  stylesheet.css
erhai-power-watch.py   # Patched power-button daemon (2 s menu hold, 8 s reboot escape)
apply.sh               # Backs up existing configs, installs watcher, restarts service
restore.sh             # Restores backup and restarts erhai-power-toggle.service
```

## Installation

### 1. Install the GNOME Shell extension

```bash
cp -r gnome-extension/erhai-power-menu@local ~/.local/share/gnome-shell/extensions/
gnome-extensions enable erhai-power-menu@local
```

> On Wayland, log out and log back in (or reboot) so GNOME Shell discovers the new extension.

### 2. Install the patched power-button watcher

```bash
sudo ./apply.sh
```

`apply.sh` validates Python syntax, saves a timestamped root-owned backup of `/usr/local/sbin/erhai-power-watch.py`, `/etc/systemd/system/erhai-power-toggle.service`, and `/etc/systemd/logind.conf.d/10-erhai-powerkey.conf` to `/var/backups/erhai-power-menu-<timestamp>/`, installs the watcher, and restarts `erhai-power-toggle.service`.

## Configuration

Optional settings in `/etc/erhai/display.conf` (restart `erhai-power-toggle.service` after editing):

| Key | Default | Description |
| --- | --- | --- |
| `POWER_HOLD_MENU_S` | `2` | Hold duration (seconds) to open the power menu. Set to `0` to disable and revert to instant toggle on press. |
| `POWER_HOLD_REBOOT_S` | `8` | Hold duration (seconds) for the clean-reboot escape hatch (`0` disables). |

You can also override via CLI flags (`--menu-hold-seconds`, `--hold-seconds`, `--menu-cmd`) in a systemd drop-in for `erhai-power-toggle.service`.

## Testing

Trigger the modal manually over D-Bus without holding the power button:

```bash
gdbus call --session \
  --dest org.gnome.Shell \
  --object-path /org/erhai/PowerMenu \
  --method org.erhai.PowerMenu.Toggle
```

Check watcher logs:

```bash
journalctl -u erhai-power-toggle.service -n 30 --no-pager
```

## Rollback / Uninstall

```bash
sudo ./restore.sh                              # or pass a specific /var/backups/erhai-power-menu-<ts> dir
gnome-extensions disable erhai-power-menu@local
rm -rf ~/.local/share/gnome-shell/extensions/erhai-power-menu@local
```

## License

This project is licensed under the [MIT License](LICENSE).
