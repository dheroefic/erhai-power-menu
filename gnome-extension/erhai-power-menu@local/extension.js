import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

const DBUS_PATH = '/org/erhai/PowerMenu';
const DBUS_IFACE = `
<node>
  <interface name="org.erhai.PowerMenu">
    <method name="Show"/>
    <method name="Close"/>
    <method name="Toggle"/>
    <method name="IsOpen">
      <arg type="b" direction="out"/>
    </method>
  </interface>
</node>`;

const LOGIN1_BUS = 'org.freedesktop.login1';
const LOGIN1_PATH = '/org/freedesktop/login1';
const LOGIN1_IFACE = 'org.freedesktop.login1.Manager';

// The session mode changes BEFORE ScreenShield.locked in GNOME 50's
// lock animation. Treat either as restricted, including the password dialog.
function isLockState() {
    return Boolean(Main.sessionMode?.isLocked || Main.sessionMode?.isGreeter ||
        Main.screenShield?.locked);
}

function isSystemDark(ifaceSettings) {
    try {
        const scheme = ifaceSettings.get_string('color-scheme');
        if (scheme === 'prefer-dark')
            return true;
        if (scheme === 'prefer-light')
            return false;
        const theme = ifaceSettings.get_string('gtk-theme') || '';
        return theme.toLowerCase().endsWith('-dark');
    } catch (_e) {
        return true;
    }
}

function callLogin1(method) {
    Gio.DBus.system.call(
        LOGIN1_BUS,
        LOGIN1_PATH,
        LOGIN1_IFACE,
        method,
        new GLib.Variant('(b)', [true]),
        null,
        Gio.DBusCallFlags.NONE,
        -1,
        null,
        (conn, res) => {
            try {
                conn.call_finish(res);
            } catch (e) {
                logError(e, `erhai-power-menu: login1.${method} failed`);
            }
        }
    );
}

function makeLabel({text, styleClass}) {
    const label = new St.Label({
        text,
        style_class: styleClass,
        x_align: Clutter.ActorAlign.CENTER,
        x_expand: true,
    });
    // St.Label defaults to END ellipsize; letter-spacing can make the
    // allocated natural width a few pixels too small and clip "Power Menu".
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

function callSessionLogout() {
    // Mode 1 = no gnome-session prompt; the power menu is already the prompt.
    Gio.DBus.session.call(
        'org.gnome.SessionManager',
        '/org/gnome/SessionManager',
        'org.gnome.SessionManager',
        'Logout',
        new GLib.Variant('(u)', [1]),
        null,
        Gio.DBusCallFlags.NONE,
        -1,
        null,
        (conn, res) => {
            try {
                conn.call_finish(res);
            } catch (e) {
                logError(e, 'erhai-power-menu: SessionManager.Logout failed');
            }
        }
    );
}

const PowerMenuDialog = GObject.registerClass(
class PowerMenuDialog extends ModalDialog.ModalDialog {
    _init(onClosed, isDark = true) {
        super._init({
            styleClass: 'erhai-power-dialog',
            destroyOnClose: true,
            shouldFadeIn: false,
        });

        this.setDark(isDark);

        this._onClosed = onClosed;
        this._acted = false;
        this._confirming = false;

        this.connect('closed', () => {
            if (this._onClosed)
                this._onClosed();
        });

        this.buttonLayout.hide();
        this._showMenu();
    }

    _clearContent() {
        this.contentLayout.destroy_all_children();
    }

    _showMenu() {
        this._acted = false;
        this._confirming = false;
        this._clearContent();

        this.contentLayout.add_child(makeLabel({
            text: 'Power Menu',
            styleClass: 'erhai-power-title',
        }));

        const isLocked = isLockState();

        const grid = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'erhai-power-grid',
        });

        const row1 = this._makeRow();
        row1.add_child(this._makeTile({
            label: 'Lock',
            iconName: 'system-lock-screen-symbolic',
            styleClass: 'erhai-power-tile-lock',
            reactive: !isLocked,
            action: () => {
                if (Main.screenShield && !isLockState())
                    Main.screenShield.lock(true);
            },
        }));
        row1.add_child(this._makeTile({
            label: 'Suspend',
            iconName: 'weather-clear-night-symbolic',
            styleClass: 'erhai-power-tile-suspend',
            reactive: true,
            // logind Suspend starts systemd-suspend.service. On erhai that
            // path selects mem_sleep=deep through the system suspend harness.
            action: () => callLogin1('Suspend'),
        }));

        const row2 = this._makeRow();
        row2.add_child(this._makeTile({
            label: 'Logout',
            iconName: 'system-log-out-symbolic',
            styleClass: 'erhai-power-tile-logout',
            reactive: !isLocked,
            action: () => {
                if (!isLockState())
                    callSessionLogout();
            },
        }));
        row2.add_child(this._makeTile({
            label: 'Restart',
            iconName: 'system-reboot-symbolic',
            styleClass: 'erhai-power-tile-restart',
            reactive: true,
            confirm: {
                title: 'Restart this device?',
                body: 'Unsaved work may be lost.',
                confirmLabel: 'Restart',
            },
            action: () => callLogin1('Reboot'),
        }));

        const row3 = this._makeRow();
        row3.add_child(this._makeTile({
            label: 'Power Off',
            iconName: 'system-shutdown-symbolic',
            styleClass: 'erhai-power-tile-poweroff',
            reactive: true,
            confirm: {
                title: 'Power off this device?',
                body: 'Unsaved work may be lost.',
                confirmLabel: 'Power Off',
                destructive: true,
            },
            action: () => callLogin1('PowerOff'),
        }));

        grid.add_child(row1);
        grid.add_child(row2);
        grid.add_child(row3);
        this.contentLayout.add_child(grid);

        const cancelBtn = new St.Button({
            label: 'Cancel',
            style_class: 'erhai-power-cancel',
            can_focus: true,
            x_expand: true,
        });
        cancelBtn.connect('clicked', () => this.close());
        this.contentLayout.add_child(cancelBtn);
        this.setInitialKeyFocus(cancelBtn);
    }

    _showConfirm({title, body, confirmLabel, destructive, action}) {
        this._acted = false;
        this._confirming = true;
        this._clearContent();

        this.contentLayout.add_child(makeLabel({
            text: title,
            styleClass: 'erhai-power-confirm-title',
        }));
        this.contentLayout.add_child(makeLabel({
            text: body,
            styleClass: 'erhai-power-confirm-body',
        }));

        const row = this._makeRow();
        const backBtn = new St.Button({
            label: 'Back',
            style_class: 'erhai-power-cancel',
            can_focus: true,
            x_expand: true,
        });
        backBtn.connect('clicked', () => this._showMenu());
        const confirmBtn = new St.Button({
            label: confirmLabel,
            style_class: destructive
                ? 'erhai-power-confirm erhai-power-confirm-destructive'
                : 'erhai-power-confirm',
            can_focus: true,
            x_expand: true,
        });
        confirmBtn.connect('clicked', () => {
            if (this._acted)
                return;
            this._acted = true;
            this.close();
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
                action();
                return GLib.SOURCE_REMOVE;
            });
        });
        row.add_child(backBtn);
        row.add_child(confirmBtn);
        this.contentLayout.add_child(row);
        this.setInitialKeyFocus(confirmBtn);
    }

    _makeRow() {
        return new St.BoxLayout({
            layout_manager: new Clutter.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                homogeneous: true,
                spacing: 12,
            }),
            style_class: 'erhai-power-row',
        });
    }

    // GNOME Shell 50 routes modal events through Main.keyboard.maybeHandleEvent.
    // The gjsosk extension replaces that hook and throws
    // "Argument descendant may not be null" when get_event_actor() is null,
    // which aborted modal event delivery after the dialog opened.
    //
    // Backdrop dismiss lives here rather than on global.stage captured-event:
    // the modal grab delivers press/tap events to this dialog, while a stage
    // listener can miss the matching release and leave the menu open.
    vfunc_captured_event(event) {
        try {
            if (Main.keyboard?.maybeHandleEvent?.(event))
                return Clutter.EVENT_STOP;
        } catch (e) {
            logError(e, 'erhai-power-menu: keyboard event hook failed');
        }

        if (this.state !== ModalDialog.State.OPENED &&
            this.state !== ModalDialog.State.OPENING)
            return Clutter.EVENT_PROPAGATE;

        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS &&
            event.get_key_symbol() === Clutter.KEY_Escape) {
            if (this._confirming)
                this._showMenu();
            else
                this.close();
            return Clutter.EVENT_STOP;
        }
        if ((type === Clutter.EventType.BUTTON_PRESS ||
             type === Clutter.EventType.TOUCH_BEGIN) &&
            !this._isInsideCard(event)) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _cardActor() {
        const layout = this.dialogLayout;
        if (layout?._dialog)
            return layout._dialog;
        const n = layout?.get_n_children?.() ?? 0;
        for (let i = 0; i < n; i++) {
            const child = layout.get_child_at_index(i);
            if (child.has_style_class_name('erhai-power-dialog') ||
                child.has_style_class_name('modal-dialog'))
                return child;
        }
        return n > 0 ? layout.get_child_at_index(0) : null;
    }

    setDark(isDark) {
        const card = this._cardActor() || this.dialogLayout;
        if (isDark) {
            card.remove_style_class_name('erhai-light');
            card.add_style_class_name('erhai-dark');
        } else {
            card.remove_style_class_name('erhai-dark');
            card.add_style_class_name('erhai-light');
        }
    }

    _isInsideCard(event) {
        const card = this._cardActor();
        if (!card)
            return true;

        const source = event.get_source?.() ?? null;
        if (source) {
            try {
                if (source === card || card.contains(source))
                    return true;
            } catch (_e) {
                // contains() throws if the source actor is already gone.
            }
        }

        const [ex, ey] = event.get_coords();
        const [cx, cy] = card.get_transformed_position();
        const [cw, ch] = card.get_transformed_size();
        return ex >= cx && ex <= cx + cw && ey >= cy && ey <= cy + ch;
    }

    _makeTile({label, iconName, styleClass, reactive, action, confirm = null}) {
        const inner = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'erhai-power-tile-inner',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        inner.add_child(new St.Icon({
            icon_name: iconName,
            style_class: 'erhai-power-icon',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        inner.add_child(new St.Label({
            text: label,
            style_class: 'erhai-power-label',
            x_align: Clutter.ActorAlign.CENTER,
        }));

        const btn = new St.Button({
            style_class: `erhai-power-tile ${styleClass}`,
            child: inner,
            can_focus: reactive,
            reactive,
            x_expand: true,
            y_expand: true,
        });
        if (!reactive)
            btn.add_style_pseudo_class('insensitive');

        btn.connect('clicked', () => {
            if (this._acted)
                return;
            if (confirm) {
                this._showConfirm({...confirm, action});
                return;
            }
            this._acted = true;
            this.close();
            // Let the dialog close transition begin before locking/suspending.
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
                action();
                return GLib.SOURCE_REMOVE;
            });
        });

        return btn;
    }
});

export default class ErhaiPowerMenuExtension extends Extension {
    enable() {
        this._dialog = null;
        this._dialogLocked = false;
        this._retryId = 0;
        this._sessionModeId = Main.sessionMode.connect('updated', () => this._syncLockState());
        this._shieldId = Main.screenShield?.connect('locked-changed', () => this._syncLockState()) ?? 0;
        this._sleepSubId = Gio.DBus.system.signal_subscribe(
            LOGIN1_BUS, LOGIN1_IFACE, 'PrepareForSleep', LOGIN1_PATH, null,
            Gio.DBusSignalFlags.NONE,
            (_conn, _sender, _path, _iface, _signal, params) => {
                if (params.deep_unpack()[0])
                    this.Close();
            });
        this._ifaceSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.interface',
        });
        this._themeChangedIds = [
            this._ifaceSettings.connect('changed::color-scheme', () => this._syncTheme()),
            this._ifaceSettings.connect('changed::gtk-theme', () => this._syncTheme()),
        ];

        this._dbus = Gio.DBusExportedObject.wrapJSObject(DBUS_IFACE, this);
        this._dbus.export(Gio.DBus.session, DBUS_PATH);

        this._ssSubId = Gio.DBus.session.signal_subscribe(
            'org.gnome.ScreenSaver',
            'org.gnome.ScreenSaver',
            'ActiveChanged',
            '/org/gnome/ScreenSaver',
            null,
            Gio.DBusSignalFlags.NONE,
            (_conn, _sender, _path, _iface, _signal, params) => {
                try {
                    const [active] = params.deep_unpack();
                    // An explicit power-menu request on the lock screen must
                    // survive the delayed ActiveChanged(true) from the lock
                    // animation. The real suspend signal closes it instead.
                    if (active && !isLockState())
                        this.Close();
                    else if (active)
                        this._syncLockState();
                } catch (_e) {
                    // ignore malformed signal
                }
            }
        );
    }

    disable() {
        if (this._sessionModeId)
            Main.sessionMode.disconnect(this._sessionModeId);
        this._sessionModeId = 0;
        if (this._shieldId)
            Main.screenShield?.disconnect(this._shieldId);
        this._shieldId = 0;
        if (this._sleepSubId)
            Gio.DBus.system.signal_unsubscribe(this._sleepSubId);
        this._sleepSubId = 0;
        if (this._ifaceSettings && this._themeChangedIds) {
            for (const id of this._themeChangedIds)
                this._ifaceSettings.disconnect(id);
        }
        this._themeChangedIds = null;
        this._ifaceSettings = null;
        if (this._ssSubId) {
            Gio.DBus.session.signal_unsubscribe(this._ssSubId);
            this._ssSubId = 0;
        }
        this.Close();
        if (this._dbus) {
            this._dbus.unexport();
            this._dbus = null;
        }
    }

    _syncTheme() {
        if (this._dialog && this._ifaceSettings)
            this._dialog.setDark(isSystemDark(this._ifaceSettings));
    }

    _syncLockState() {
        // Do not retain an unlocked menu (especially Logout) across lock, or
        // a lock-screen modal across successful authentication.
        if (this._dialog && this._dialogLocked !== isLockState())
            this.Close();
    }

    Show() {
        if (this._dialog || this._retryId)
            return;
        this._openDialog(0);
    }

    _openDialog(attempt) {
        const dark = this._ifaceSettings ? isSystemDark(this._ifaceSettings) : true;
        const dlg = new PowerMenuDialog(() => {
            if (this._dialog === dlg)
                this._dialog = null;
        }, dark);
        this._dialog = dlg;
        this._dialogLocked = isLockState();
        if (!dlg.open()) {
            this._dialog = null;
            dlg.destroy();
            // ScreenShield can be changing its modal grab on wake/lock.
            // Retry a bounded number of times, without dropping its grab.
            if (isLockState() && attempt < 4) {
                this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                    this._retryId = 0;
                    this._openDialog(attempt + 1);
                    return GLib.SOURCE_REMOVE;
                });
            } else {
                logError(new Error('pushModal failed'), 'erhai-power-menu: could not open dialog');
            }
        }
    }

    Close() {
        if (this._retryId) {
            GLib.source_remove(this._retryId);
            this._retryId = 0;
        }
        if (this._dialog) {
            const dlg = this._dialog;
            this._dialog = null;
            dlg.close();
        }
    }

    Toggle() {
        if (this._dialog || this._retryId)
            this.Close();
        else
            this.Show();
    }

    IsOpen() {
        return this._dialog !== null || this._retryId !== 0;
    }
}
