// Exercise the actual extension lifecycle with fake GNOME objects, no live shell.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');
const source = readFileSync(resolve(__dirname, '../gnome-extension/erhai-power-menu@local/extension.js'), 'utf8');
const locking = source.slice(source.indexOf('function isLockState()'), source.indexOf('function isSystemDark('));
const lifecycle = source.slice(source.indexOf('export default class ErhaiPowerMenuExtension')).replace('export default class', 'class');
function emitter(extra = {}) {
    let id = 0; const subs = new Map();
    return {...extra, connect(name, fn) {subs.set(++id, {name, fn}); return id;},
        disconnect(id) {subs.delete(id);}, emit(name) {for (const x of subs.values()) if (x.name === name) x.fn();}};
}
function bus() {
    let id = 0; const subs = new Map();
    return {signal_subscribe(_bus, _iface, signal, _path, _arg, _flags, cb) {subs.set(++id, {signal, cb}); return id;},
        signal_unsubscribe(id) {subs.delete(id);}, emit(signal, value) {for (const x of subs.values()) if (x.signal === signal) x.cb(null, null, null, null, null, {deep_unpack: () => [value]});}};
}
function fixture() {
    const Main = {sessionMode: emitter({isLocked: false, isGreeter: false}), screenShield: emitter({locked: false})};
    const Gio = {DBus: {system: bus(), session: bus()}, DBusSignalFlags: {NONE: 0}, Settings: class {connect() {return 1;} disconnect() {}}, DBusExportedObject: {wrapJSObject: () => ({export() {}, unexport() {}})}};
    const timers = new Map(); let seq = 0, fail = 0, made = 0;
    const GLib = {PRIORITY_DEFAULT: 0, SOURCE_REMOVE: false, timeout_add(_p, _t, cb) {timers.set(++seq, cb); return seq;}, source_remove(id) {timers.delete(id);}};
    class PowerMenuDialog {constructor(closed) {this.closed = closed; made++;} open() {if (fail > 0) {fail--; return false;} return true;} destroy() {} close() {this.closed();} setDark() {}}
    const ctx = {Main, Gio, GLib, PowerMenuDialog, Extension: class {}, isSystemDark: () => true, logError() {}, LOGIN1_BUS: 'login', LOGIN1_IFACE: 'manager', LOGIN1_PATH: '/login', DBUS_IFACE: 'menu', DBUS_PATH: '/menu'};
    vm.runInNewContext(`${locking}\n${lifecycle}\nglobalThis.Menu = ErhaiPowerMenuExtension`, ctx);
    const ext = new ctx.Menu(); ext.enable();
    return {Main, Gio, ext, timers, setFail: n => {fail = n;}, made: () => made,
        lock() {Main.sessionMode.isLocked = true; Main.sessionMode.emit('updated'); Main.screenShield.locked = true; Main.screenShield.emit('locked-changed');},
        unlock() {Main.sessionMode.isLocked = false; Main.sessionMode.emit('updated'); Main.screenShield.locked = false; Main.screenShield.emit('locked-changed');},
        tick() {const [id,cb] = timers.entries().next().value; timers.delete(id); cb();}};
}
{
    const f = fixture(); f.ext.Show(); assert.equal(f.ext.IsOpen(), true); f.Gio.DBus.session.emit('ActiveChanged', true); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.lock(); f.ext.Show(); f.Gio.DBus.session.emit('ActiveChanged', true); assert.equal(f.ext.IsOpen(), true); f.unlock(); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.ext.Show(); f.lock(); assert.equal(f.ext.IsOpen(), false); f.ext.Show(); f.Gio.DBus.system.emit('PrepareForSleep', true); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.lock(); f.setFail(2); f.ext.Show(); assert.equal(f.ext.IsOpen(), true); f.tick(); f.tick(); assert.equal(f.ext.IsOpen(), true); assert.equal(f.made(), 3); f.ext.Close(); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.lock(); f.setFail(99); f.ext.Show(); f.ext.Toggle(); assert.equal(f.timers.size, 0); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.lock(); f.setFail(99); f.ext.Show(); while(f.timers.size) f.tick(); assert.equal(f.made(), 5); assert.equal(f.ext.IsOpen(), false);
}
{
    const f = fixture(); f.lock(); f.setFail(2); f.ext.Show(); f.ext.disable(); assert.equal(f.timers.size, 0); assert.equal(f.ext.IsOpen(), false);
}
console.log('PASS: 7 menu lifecycle scenarios');
