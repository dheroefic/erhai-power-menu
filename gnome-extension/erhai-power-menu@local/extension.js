import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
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
  </interface>
</node>`;

const LOGIN1_BUS = 'org.freedesktop.login1';
const LOGIN1_PATH = '/org/freedesktop/login1';
const LOGIN1_IFACE = 'org.freedesktop.login1.Manager';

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
        this._outsidePress = false;

        // Track clicks/taps on the backdrop outside the visible card (_dialog),
        // not the full-screen dialogLayout wrapper.
        this._stageCaptureId = global.stage.connect('captured-event', (_actor, event) => {
            if (this.state !== ModalDialog.State.OPENED &&
                this.state !== ModalDialog.State.OPENING)
                return Clutter.EVENT_PROPAGATE;

            const type = event.type();
            if (type === Clutter.EventType.KEY_PRESS &&
                event.get_key_symbol() === Clutter.KEY_Escape) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS ||
                type === Clutter.EventType.TOUCH_BEGIN) {
                this._outsidePress = !this._isInsideCard(event);
                return this._outsidePress
                    ? Clutter.EVENT_STOP
                    : Clutter.EVENT_PROPAGATE;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE ||
                type === Clutter.EventType.TOUCH_END) {
                const dismiss = this._outsidePress && !this._isInsideCard(event);
                this._outsidePress = false;
                if (dismiss) {
                    this.close();
                    return Clutter.EVENT_STOP;
                }
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this.connect('closed', () => {
            this._disconnectStage();
            if (this._onClosed)
                this._onClosed();
        });
        this.connect('destroy', () => this._disconnectStage());

        const title = new St.Label({
            text: 'Power',
            style_class: 'erhai-power-title',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this.contentLayout.add_child(title);

        const isLocked = Boolean(Main.screenShield?.locked);

        const grid = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'erhai-power-grid',
        });

        const row1 = new St.BoxLayout({
            layout_manager: new Clutter.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                homogeneous: true,
                spacing: 12,
            }),
            style_class: 'erhai-power-row',
        });
        row1.add_child(this._makeTile({
            label: 'Lock',
            iconName: 'system-lock-screen-symbolic',
            styleClass: 'erhai-power-tile-lock',
            reactive: !isLocked,
            action: () => {
                if (Main.screenShield && !Main.screenShield.locked)
                    Main.screenShield.lock(true);
            },
        }));
        row1.add_child(this._makeTile({
            label: 'Suspend',
            iconName: 'weather-clear-night-symbolic',
            styleClass: 'erhai-power-tile-suspend',
            reactive: true,
            action: () => callLogin1('Suspend'),
        }));

        const row2 = new St.BoxLayout({
            layout_manager: new Clutter.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                homogeneous: true,
                spacing: 12,
            }),
            style_class: 'erhai-power-row',
        });
        row2.add_child(this._makeTile({
            label: 'Restart',
            iconName: 'system-reboot-symbolic',
            styleClass: 'erhai-power-tile-restart',
            reactive: true,
            action: () => callLogin1('Reboot'),
        }));
        row2.add_child(this._makeTile({
            label: 'Power Off',
            iconName: 'system-shutdown-symbolic',
            styleClass: 'erhai-power-tile-poweroff',
            reactive: true,
            action: () => callLogin1('PowerOff'),
        }));

        grid.add_child(row1);
        grid.add_child(row2);
        this.contentLayout.add_child(grid);

        const cancelBtn = new St.Button({
            label: 'Cancel',
            style_class: 'erhai-power-cancel',
            can_focus: true,
            x_expand: true,
        });
        cancelBtn.connect('clicked', () => this.close());
        this.contentLayout.add_child(cancelBtn);

        // Hide empty bottom button bar inherited from ModalDialog.
        this.buttonLayout.hide();
        this.setInitialKeyFocus(cancelBtn);
    }

    // GNOME Shell 50 routes modal events through Main.keyboard.maybeHandleEvent.
    // The gjsosk extension replaces that hook and throws
    // "Argument descendant may not be null" when get_event_actor() is null,
    // which aborted modal event delivery after the dialog opened.
    vfunc_captured_event(event) {
        try {
            if (Main.keyboard?.maybeHandleEvent?.(event))
                return Clutter.EVENT_STOP;
        } catch (e) {
            logError(e, 'erhai-power-menu: keyboard event hook failed');
        }
        return Clutter.EVENT_PROPAGATE;
    }

    setDark(isDark) {
        const card = this.dialogLayout._dialog || this.dialogLayout;
        if (isDark) {
            card.remove_style_class_name('erhai-light');
            card.add_style_class_name('erhai-dark');
        } else {
            card.remove_style_class_name('erhai-dark');
            card.add_style_class_name('erhai-light');
        }
    }

    _isInsideCard(event) {
        const card = this.dialogLayout._dialog || this.dialogLayout;
        const [ex, ey] = event.get_coords();
        const [cx, cy] = card.get_transformed_position();
        const [cw, ch] = card.get_transformed_size();
        return ex >= cx && ex <= cx + cw && ey >= cy && ey <= cy + ch;
    }

    _disconnectStage() {
        if (this._stageCaptureId) {
            global.stage.disconnect(this._stageCaptureId);
            this._stageCaptureId = 0;
        }
        this._outsidePress = false;
    }

    _makeTile({label, iconName, styleClass, reactive, action}) {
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
                    if (active)
                        this.Close();
                } catch (_e) {
                    // ignore malformed signal
                }
            }
        );
    }

    disable() {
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

    Show() {
        if (this._dialog)
            return;
        const dark = this._ifaceSettings ? isSystemDark(this._ifaceSettings) : true;
        const dlg = new PowerMenuDialog(() => {
            if (this._dialog === dlg)
                this._dialog = null;
        }, dark);
        this._dialog = dlg;
        if (!dlg.open()) {
            logError(new Error('pushModal failed'), 'erhai-power-menu: could not open dialog');
            this._dialog = null;
            dlg.destroy();
        }
    }

    Close() {
        if (this._dialog) {
            const dlg = this._dialog;
            this._dialog = null;
            dlg.close();
        }
    }

    Toggle() {
        if (this._dialog)
            this.Close();
        else
            this.Show();
    }
}
