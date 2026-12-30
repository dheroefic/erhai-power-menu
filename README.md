# erhai-power-menu

Android-style system power menu modal for the **OnePlus Pad 3 (`erhai`)** running Ubuntu / GNOME Shell, triggered by a **2 s hold** on the hardware power button.

> **Disclaimer:** Back up your device yourself before running `apply.sh` or `uninstall.sh`. These scripts try to snapshot the current watcher, service, and extension, but that backup can fail or be incomplete. Any data loss, broken boot, or device damage is **not the developer's responsibility**.

## Features

- **System modal (`erhai-power-menu@local` GNOME Shell extension)**
  - Touch-friendly card layout: **Lock**, **Suspend** (`mem_sleep=deep` via `systemd-logind`), **Logout**, **Restart**, and **Power Off** + **Cancel**.
  - **Restart** and **Power Off** ask for a second confirmation and warn that unsaved work may be lost.
  - **No 60 s auto-shutdown countdown** (unlike GNOME's built-in `EndSessionDialog`).
  - **Automatic light/dark theme** following `org.gnome.desktop.interface` `color-scheme` (with `gtk-theme` `-dark` fallback), updating live when the system theme changes.
  - **Easy dismissal**: tap/click outside the card, press `Escape`, tap **Cancel**, press the power button again, or toggle again with a 2 s hold.
  - **Works in the GNOME user session, overview and lock/unlock screen** (`session-modes: ["user", "unlock-dialog"]`). Keeps the modal open across delayed lock-screen activation, disables **Lock** and **Logout** while locked, and closes before real suspend. The separate GDM login session is not covered.
  - **Auto-closes** when the screen blanks (`org.gnome.ScreenSaver.ActiveChanged`).
  - Exposed on the session bus at `org.gnome.Shell` → `/org/erhai/PowerMenu` (`org.erhai.PowerMenu`: `Show()`, `Close()`, `Toggle()`, `IsOpen()`).

- **Power button watcher (`erhai-power-watch.py`)**
  - Based on `oneplus-erhai-desktop`'s `/usr/local/sbin/erhai-power-watch.py` (keeps `PanelInputGuard`, `BlankIntegrity`, `PipelineWatch`, backlog draining, and the 8 s clean-reboot escape hatch intact).
  - **Short press** (on release): dismisses the power menu if it is open; otherwise toggles the panel as before (`erhai-panel-power.sh`), so holding doesn't blank/wake the screen before the modal opens.
  - **2 s hold** (configurable): wakes the panel if blanked by either the power watcher or GNOME idle/lock (`Show`), otherwise `Toggle`s the power menu modal.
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
apply.sh               # Backs up current system + user state, then installs
uninstall.sh           # Restores the original watcher and removes the extension
```

## Installation

```bash
sudo ./apply.sh
```

`apply.sh` must be run with `sudo` from the desktop user account. Keep your own full device backup first; do not rely only on the script snapshot.

It:

1. Snapshots the **current** watcher, systemd unit, logind drop-in, GNOME extension files, and `enabled-extensions` into `/var/backups/erhai-power-menu-<timestamp>/`.
2. Installs the patched watcher and the `erhai-power-menu@local` extension for that user.
3. Restarts `erhai-power-toggle.service`.

> On Wayland, log out and log back in (or reboot) so GNOME Shell discovers the new extension.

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

## Uninstall

```bash
sudo ./uninstall.sh
```

`uninstall.sh` restores the original power-button watcher and removes the GNOME extension. On Wayland, log out and back in afterwards so GNOME Shell drops the extension.

## License

This project is licensed under the [MIT License](LICENSE).
