#!/usr/bin/env python3
"""A Bluetooth LE keyboard made of a Linux machine, for testing the console's
keyboard host (firmware/main/hal_kbd.c) with no keyboard on the desk.

It registers a HID over GATT service with BlueZ (a boot layout report map, one
input report), advertises as a keyboard in pairing mode, accepts the console's
pairing, waits for it to subscribe, then plays a script of key presses.

    python3 tools/fake-ble-keyboard.py "right:200 wait:300 enter:200 wait:4000 esc:200"

Each step is key:milliseconds held, or wait:milliseconds. Keys: up down left
right w a s d z x c j k l enter space backspace tab esc m f12. Several keys held
together are joined with +, as in "right+z:500".

Needs BlueZ, python3-dbus and python3-gi, the adapter unblocked and powered
(rfkill unblock bluetooth; bluetoothctl power on), and no other use for the
adapter while it runs. It leaves the adapter as it found it apart from the
console in its paired list; the script removes that on exit.
"""
import sys
import dbus
import dbus.exceptions
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

BLUEZ = "org.bluez"
OM = "org.freedesktop.DBus.ObjectManager"
PROPS = "org.freedesktop.DBus.Properties"
BASE = "/org/hocuspocket/fakekbd"

USAGE = {
    "a": 0x04, "c": 0x06, "d": 0x07, "j": 0x0D, "k": 0x0E, "l": 0x0F, "m": 0x10, "s": 0x16, "w": 0x1A,
    "x": 0x1B, "z": 0x1D, "enter": 0x28, "esc": 0x29, "backspace": 0x2A, "tab": 0x2B, "space": 0x2C,
    "right": 0x4F, "left": 0x50, "down": 0x51, "up": 0x52, "f12": 0x45, "v": 0x19, ";": 0x33,
}

REPORT_MAP = bytes([
    0x05, 0x01, 0x09, 0x06, 0xA1, 0x01, 0x05, 0x07, 0x19, 0xE0, 0x29, 0xE7, 0x15, 0x00, 0x25, 0x01,
    0x75, 0x01, 0x95, 0x08, 0x81, 0x02, 0x95, 0x01, 0x75, 0x08, 0x81, 0x01, 0x95, 0x06, 0x75, 0x08,
    0x15, 0x00, 0x25, 0x65, 0x05, 0x07, 0x19, 0x00, 0x29, 0x65, 0x81, 0x00, 0xC0,
])


def ay(data):
    return dbus.Array([dbus.Byte(b) for b in data], signature="y")


class Obj(dbus.service.Object):
    """One GATT object: a service, a characteristic or a descriptor."""

    def __init__(self, bus, path, iface, props):
        self.path, self.iface, self.props = path, iface, props
        super().__init__(bus, path)

    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, iface):
        return self.props

    @dbus.service.signal(PROPS, signature="sa{sv}as")
    def PropertiesChanged(self, iface, changed, invalidated):
        pass


class Attr(Obj):
    def __init__(self, bus, path, iface, props, value=b"", on_notify=None):
        super().__init__(bus, path, iface, props)
        self.value, self.on_notify, self.notifying = bytes(value), on_notify, False

    @dbus.service.method("org.bluez.GattCharacteristic1", in_signature="a{sv}", out_signature="ay")
    def ReadValue(self, options):
        off = int(options.get("offset", 0))
        return ay(self.value[off:])

    @dbus.service.method("org.bluez.GattCharacteristic1", in_signature="aya{sv}")
    def WriteValue(self, value, options):
        self.value = bytes(value)

    @dbus.service.method("org.bluez.GattCharacteristic1")
    def StartNotify(self):
        self.notifying = True
        if self.on_notify:
            self.on_notify()

    @dbus.service.method("org.bluez.GattCharacteristic1")
    def StopNotify(self):
        self.notifying = False

    def notify(self, value):
        self.value = bytes(value)
        self.PropertiesChanged("org.bluez.GattCharacteristic1", {"Value": ay(self.value)}, [])


class Desc(Obj):
    def __init__(self, bus, path, props, value):
        super().__init__(bus, path, "org.bluez.GattDescriptor1", props)
        self.value = bytes(value)

    @dbus.service.method("org.bluez.GattDescriptor1", in_signature="a{sv}", out_signature="ay")
    def ReadValue(self, options):
        return ay(self.value)


class App(dbus.service.Object):
    def __init__(self, bus, objs):
        self.objs = objs
        super().__init__(bus, BASE)

    @dbus.service.method(OM, out_signature="a{oa{sa{sv}}}")
    def GetManagedObjects(self):
        return {dbus.ObjectPath(o.path): {o.iface: o.props} for o in self.objs}


class Advert(dbus.service.Object):
    PATH = BASE + "/adv"

    def __init__(self, bus):
        super().__init__(bus, self.PATH)

    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, iface):
        return {
            "Type": "peripheral",
            "ServiceUUIDs": dbus.Array(["1812"], signature="s"),
            "Appearance": dbus.UInt16(0x03C1),
            "LocalName": "Hocus Test Keyboard",
            "Discoverable": dbus.Boolean(True),
        }

    @dbus.service.method("org.bluez.LEAdvertisement1")
    def Release(self):
        pass


class Agent(dbus.service.Object):
    """Says yes to everything: the pairing is Just Works."""
    PATH = BASE + "/agent"

    def __init__(self, bus):
        super().__init__(bus, self.PATH)

    @dbus.service.method("org.bluez.Agent1")
    def Release(self):
        pass

    @dbus.service.method("org.bluez.Agent1", in_signature="os")
    def AuthorizeService(self, device, uuid):
        pass

    @dbus.service.method("org.bluez.Agent1", in_signature="o")
    def RequestAuthorization(self, device):
        print("pairing: authorised", device, flush=True)

    @dbus.service.method("org.bluez.Agent1", in_signature="ou")
    def RequestConfirmation(self, device, passkey):
        print("pairing: confirmed", device, flush=True)

    @dbus.service.method("org.bluez.Agent1", in_signature="o", out_signature="u")
    def RequestPasskey(self, device):
        return dbus.UInt32(0)

    @dbus.service.method("org.bluez.Agent1", in_signature="ouq")
    def DisplayPasskey(self, device, passkey, entered):
        print("pairing: passkey %06d" % passkey, flush=True)

    @dbus.service.method("org.bluez.Agent1")
    def Cancel(self):
        print("pairing: cancelled", flush=True)


def parse(script):
    steps = []
    for tok in script.split():
        what, _, ms = tok.partition(":")
        ms = int(ms or 100)
        if what == "wait":
            steps.append(([], ms))
        else:
            steps.append(([USAGE[k] for k in what.split("+")], ms))
    return steps


def main():
    script = sys.argv[1] if len(sys.argv) > 1 else "right:200 wait:500 left:200"
    steps = parse(script)
    dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
    bus = dbus.SystemBus()
    loop = GLib.MainLoop()
    adapter = "/org/bluez/hci0"
    aprops = dbus.Interface(bus.get_object(BLUEZ, adapter), PROPS)
    if not aprops.Get("org.bluez.Adapter1", "Powered"):
        aprops.Set("org.bluez.Adapter1", "Powered", dbus.Boolean(True))
    aprops.Set("org.bluez.Adapter1", "Pairable", dbus.Boolean(True))

    svc = BASE + "/hid"
    state = {"started": False}

    def play():
        if state["started"]:
            return
        state["started"] = True
        print("subscribed: the console is listening, playing %d steps" % len(steps), flush=True)
        at = 800

        def send(keys, label):
            def go():
                report.notify(bytes([0, 0] + keys + [0] * (6 - len(keys))))
                print(label, flush=True)
                return False
            return go

        for keys, ms in steps:
            if keys:
                GLib.timeout_add(at, send(keys, "down " + " ".join("%02x" % k for k in keys)))
                GLib.timeout_add(at + ms, send([], "up"))
            at += ms + 60
        GLib.timeout_add(at + 1500, loop.quit)

    flags_enc = dbus.Array(["read", "encrypt-read"], signature="s")
    objs = [
        Obj(bus, svc, "org.bluez.GattService1", {"UUID": "1812", "Primary": dbus.Boolean(True)}),
        Attr(bus, svc + "/info", "org.bluez.GattCharacteristic1",
             {"UUID": "2a4a", "Service": dbus.ObjectPath(svc), "Flags": dbus.Array(["read"], signature="s")},
             bytes([0x11, 0x01, 0x00, 0x02])),
        Attr(bus, svc + "/map", "org.bluez.GattCharacteristic1",
             {"UUID": "2a4b", "Service": dbus.ObjectPath(svc), "Flags": flags_enc}, REPORT_MAP),
        Attr(bus, svc + "/ctl", "org.bluez.GattCharacteristic1",
             {"UUID": "2a4c", "Service": dbus.ObjectPath(svc), "Flags": dbus.Array(["write-without-response"], signature="s")}),
        Attr(bus, svc + "/mode", "org.bluez.GattCharacteristic1",
             {"UUID": "2a4e", "Service": dbus.ObjectPath(svc), "Flags": dbus.Array(["read", "write-without-response"], signature="s")},
             bytes([1])),
    ]
    report = Attr(bus, svc + "/report", "org.bluez.GattCharacteristic1",
                  {"UUID": "2a4d", "Service": dbus.ObjectPath(svc),
                   "Flags": dbus.Array(["read", "notify", "encrypt-read"], signature="s")},
                  bytes(8), on_notify=play)
    ref = Desc(bus, svc + "/report/ref",
               {"UUID": "2908", "Characteristic": dbus.ObjectPath(svc + "/report"), "Flags": dbus.Array(["read"], signature="s")},
               bytes([0, 1]))
    objs += [report, ref]
    app = App(bus, objs)
    adv = Advert(bus)
    agent = Agent(bus)

    def fail(what):
        def cb(e):
            print(what, "failed:", e, flush=True)
            loop.quit()
        return cb

    am = dbus.Interface(bus.get_object(BLUEZ, "/org/bluez"), "org.bluez.AgentManager1")
    am.RegisterAgent(Agent.PATH, "NoInputNoOutput")
    am.RequestDefaultAgent(Agent.PATH)
    gm = dbus.Interface(bus.get_object(BLUEZ, adapter), "org.bluez.GattManager1")
    gm.RegisterApplication(BASE, {}, reply_handler=lambda: print("GATT: HID service registered", flush=True),
                           error_handler=fail("GATT registration"))
    lm = dbus.Interface(bus.get_object(BLUEZ, adapter), "org.bluez.LEAdvertisingManager1")
    lm.RegisterAdvertisement(Advert.PATH, {}, reply_handler=lambda: print("advertising as a keyboard in pairing mode", flush=True),
                             error_handler=fail("advertising"))
    def give_up():
        if not state["started"]:
            print("gave up: the console never subscribed", flush=True)
            loop.quit()
        return False

    GLib.timeout_add(int(sys.argv[2]) * 1000 if len(sys.argv) > 2 else 60000, give_up)
    try:
        loop.run()
    finally:
        try:
            lm.UnregisterAdvertisement(Advert.PATH)
            gm.UnregisterApplication(BASE)
            am.UnregisterAgent(Agent.PATH)
        except dbus.exceptions.DBusException:
            pass
        # Forget the console, so the next run pairs from scratch.
        man = dbus.Interface(bus.get_object(BLUEZ, "/"), OM)
        ad = dbus.Interface(bus.get_object(BLUEZ, adapter), "org.bluez.Adapter1")
        for path, ifaces in man.GetManagedObjects().items():
            dev = ifaces.get("org.bluez.Device1")
            if dev and str(dev.get("Address", "")).upper().startswith(("84:C7:BB", "7C:DF:A1")):
                try:
                    ad.RemoveDevice(path)
                    print("forgot", dev.get("Address"), flush=True)
                except dbus.exceptions.DBusException:
                    pass


if __name__ == "__main__":
    main()
