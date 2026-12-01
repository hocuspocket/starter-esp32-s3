#!/usr/bin/env python3
"""The computer's keyboard as the console's pad, over the USB cable.

For a console that is plugged into the computer anyway: every key held is sent
to the firmware as the pad's held buttons. The right hand has the arrows and
the left hand the buttons:

    python3 tools/serial-pad.py                      play from this terminal
    python3 tools/serial-pad.py --log board.log      and keep what the board prints
    python3 tools/serial-pad.py --script "right:150 wait:400 enter:200"

    arrow keys          the D-pad          Enter or Space     Start
    A or Z              A                  Backspace or Tab   Select
    S or X              B                  Esc                home
    D or C              C                  M                  mute
    F or V              D
    F12                 the frame over serial (see tools/board-shot.py)
    Ctrl-C              leave

Holding a direction with one hand and pressing buttons with the other needs
the keyboard's real state, which a terminal does not pass on: it only says a
key went down, and repeats only the last key pressed. So the tool looks for
the state in three places, in this order:

  1. the kitty keyboard protocol, where the terminal has it (kitty, foot,
     WezTerm, Ghostty, Alacritty), which reports every press and release;
  2. the X server (an X11 session, as GNOME Terminal on X11 is): the keys
     that are down are read from it directly, many times a second, while
     this terminal's window has the focus;
  3. failing both (Wayland with a plain terminal, or over SSH), a key counts
     as held for --hold seconds after each press or repeat (0.14 by default).
     Taps work; two keys at once do not.

No pyserial needed. The port is not reset when it is opened or closed.
"""
import argparse
import ctypes
import ctypes.util
import os
import select
import sys
import termios
import time
import tty

# The bits of the line the firmware reads (main/hal_input.c): the ten buttons
# as in con.held, D last at bit 9, then home, mute and the frame clear of them.
BTN = {"up": 0, "down": 1, "left": 2, "right": 3, "a": 4, "b": 5, "c": 6, "start": 7, "select": 8,
       "d": 9, "home": 12, "mute": 13, "shot": 14}
# The arrows are the only D-pad, so the left hand is free for the buttons:
# the home row A S D F, or Z X C V under it.
KEYS = {
    "up": "up", "down": "down", "left": "left", "right": "right",
    "a": "a", "z": "a", "s": "b", "x": "b", "d": "c", "c": "c", "f": "d", "v": "d",
    "enter": "start", "space": "start", "backspace": "select", "tab": "select",
    "esc": "home", "m": "mute", "f12": "shot",
}
KEYSYM = {
    "up": 0xFF52, "down": 0xFF54, "left": 0xFF51, "right": 0xFF53,
    "enter": 0xFF0D, "space": 0x20, "backspace": 0xFF08, "tab": 0xFF09, "esc": 0xFF1B, "f12": 0xFFC9,
}
CODEPOINT = {13: "enter", 32: "space", 127: "backspace", 8: "backspace", 9: "tab", 27: "esc"}
ARROW = {"A": "up", "B": "down", "C": "right", "D": "left"}


def open_port(path):
    fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    attr = termios.tcgetattr(fd)
    attr[0] = 0                                     # iflag: raw
    attr[1] = 0                                     # oflag: raw
    attr[2] = (attr[2] | termios.CLOCAL | termios.CREAD) & ~termios.HUPCL
    attr[3] = 0                                     # lflag: raw
    termios.tcsetattr(fd, termios.TCSANOW, attr)
    return fd


def send(fd, mask):
    try:
        os.write(fd, b"~%04x\n" % (mask & 0x7FFF))   # four hex digits: the firmware ignores the old three
    except BlockingIOError:
        pass


def drain(fd, log):
    try:
        data = os.read(fd, 4096)
    except BlockingIOError:
        return
    if data and log:
        log.write(data)
        log.flush()


def run_script(fd, script, log):
    for tok in script.split():
        what, _, ms = tok.partition(":")
        ms = int(ms or 100)
        mask = 0
        if what != "wait":
            for k in what.split("+"):
                mask |= 1 << BTN[KEYS[k]]
        end = time.time() + ms / 1000.0
        while time.time() < end:
            if mask:
                send(fd, mask)                      # again every 100 ms: the firmware drops a mask it stops hearing
            t = min(0.1, max(0.0, end - time.time()))
            r, _, _ = select.select([fd], [], [], t)
            if r:
                drain(fd, log)
        if mask:
            send(fd, 0)


class Keys:
    """Turns the terminal's bytes into key down and key up events."""

    def __init__(self, kitty, hold):
        self.kitty, self.hold = kitty, hold
        self.buf = b""
        self.down = {}                              # key name -> time it lapses (None: until released)

    def feed(self, data):
        self.buf += data
        while self.buf:
            if self.buf[0] != 0x1B:
                ch = self.buf[0]
                self.buf = self.buf[1:]
                if ch == 3:
                    raise KeyboardInterrupt
                name = CODEPOINT.get(ch) or (chr(ch).lower() if 32 < ch < 127 else None)
                if ch in (10, 13):
                    name = "enter"
                self.press(name)
                continue
            if len(self.buf) == 1:
                return                              # a lone Esc or the start of a sequence: wait and see
            if self.buf[1:2] in (b"[", b"O"):
                end = 2
                while end < len(self.buf) and not (0x40 <= self.buf[end] <= 0x7E):
                    end += 1
                if end >= len(self.buf):
                    return
                body, final = self.buf[2:end].decode(errors="replace"), chr(self.buf[end])
                self.buf = self.buf[end + 1:]
                self.sequence(body, final)
            else:
                self.buf = self.buf[1:]
                self.press("esc")

    def flush_escape(self):
        if self.buf == b"\x1b":
            self.buf = b""
            self.press("esc")

    def sequence(self, body, final):
        parts = body.split(";")
        event = 1
        if len(parts) > 1 and ":" in parts[1]:
            event = int(parts[1].split(":")[1] or 1)
        name = None
        if final in ARROW:
            name = ARROW[final]
        elif final == "~" and parts[0].split(":")[0] == "24":
            name = "f12"
        elif final == "u":
            try:
                cp = int(parts[0].split(":")[0])
            except ValueError:
                return
            if cp == 99 and len(parts) > 1 and parts[1].split(":")[0] == "5" and event != 3:
                raise KeyboardInterrupt               # Ctrl-C under the kitty protocol
            name = CODEPOINT.get(cp) or (chr(cp).lower() if 32 < cp < 127 else None)
        if event == 3:
            self.down.pop(name, None)
        else:
            self.press(name, held=self.kitty)

    def press(self, name, held=False):
        if name in KEYS:
            self.down[name] = None if held else time.time() + self.hold

    def mask(self):
        now, m = time.time(), 0
        for name, until in list(self.down.items()):
            if until is not None and until < now:
                del self.down[name]
                continue
            m |= 1 << BTN[KEYS[name]]
        return m


class XKeys:
    """The keys that are down, asked of the X server. None if there is no X
    server to ask (Wayland, SSH without forwarding, no libX11)."""

    def __init__(self):
        self.ok = False
        if not os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
            return
        name = ctypes.util.find_library("X11")
        if not name:
            return
        try:
            x = ctypes.CDLL(name)
            x.XOpenDisplay.restype = ctypes.c_void_p
            x.XOpenDisplay.argtypes = [ctypes.c_char_p]
            x.XKeysymToKeycode.restype = ctypes.c_ubyte
            x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
            x.XQueryKeymap.argtypes = [ctypes.c_void_p, ctypes.c_char * 32]
            x.XGetInputFocus.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_int)]
            self.dpy = x.XOpenDisplay(None)
        except OSError:
            return
        if not self.dpy:
            return
        self.x = x
        self.codes = []                             # (keycode, button bit)
        for name, button in KEYS.items():
            sym = KEYSYM.get(name) or ord(name)
            code = x.XKeysymToKeycode(self.dpy, sym)
            if code:
                self.codes.append((code, 1 << BTN[button]))
        kp = x.XKeysymToKeycode(self.dpy, 0xFF8D)   # the keypad's Enter
        if kp:
            self.codes.append((kp, 1 << BTN["start"]))
        self.home = self.focus()                    # the window this was started in
        self.ok = bool(self.codes)

    def focus(self):
        win, revert = ctypes.c_ulong(0), ctypes.c_int(0)
        self.x.XGetInputFocus(self.dpy, ctypes.byref(win), ctypes.byref(revert))
        return win.value

    def mask(self):
        """The held buttons, or 0 while another window has the keyboard."""
        if self.focus() != self.home:
            return 0
        keys = (ctypes.c_char * 32)()
        self.x.XQueryKeymap(self.dpy, keys)
        raw = keys.raw
        m = 0
        for code, bit in self.codes:
            if raw[code >> 3] & (1 << (code & 7)):
                m |= bit
        return m


def live(fd, log, hold):
    tin = sys.stdin.fileno()
    saved = termios.tcgetattr(tin)
    tty.setraw(tin)
    kitty = False
    try:
        os.write(1, b"\x1b[?u")                      # does this terminal speak the kitty keyboard protocol?
        r, _, _ = select.select([tin], [], [], 0.25)
        if r and b"u" in os.read(tin, 64):
            kitty = True
            os.write(1, b"\x1b[>11u")                # disambiguate, report press, repeat and release, all keys
        xkeys = None if kitty else XKeys()
        if xkeys is not None and not xkeys.ok:
            xkeys = None
        how = ("this terminal reports key releases, so a hold is a hold" if kitty
               else "reading the keys from the X server while this window has the focus, so a hold is a hold" if xkeys
               else "no key releases from this terminal, a key is held %.2f s a press and two at once will not work" % hold)
        os.write(1, ("serial pad: " + how + ". Arrows move, A S D F or Z X C V are the buttons. Ctrl-C leaves.\r\n").encode())
        keys = Keys(kitty, hold)
        last, last_at = 0, 0.0
        while True:
            r, _, _ = select.select([tin, fd], [], [], 0.008 if xkeys else 0.02)
            if fd in r:
                drain(fd, log)
            if tin in r:
                keys.feed(os.read(tin, 256))        # under X this is only read for Ctrl-C
            else:
                keys.flush_escape()
            m = xkeys.mask() if xkeys else keys.mask()
            now = time.time()
            if m != last or (m and now - last_at > 0.1):
                send(fd, m)
                last, last_at = m, now
    except KeyboardInterrupt:
        pass
    finally:
        send(fd, 0)
        if kitty:
            os.write(1, b"\x1b[<u")
        termios.tcsetattr(tin, termios.TCSADRAIN, saved)
        print("serial pad: left")


def main():
    ap = argparse.ArgumentParser(description="The computer's keyboard as the console's pad, over USB.")
    ap.add_argument("--port", default="/dev/ttyACM0")
    ap.add_argument("--log", help="append what the board prints to this file")
    ap.add_argument("--hold", type=float, default=0.14, help="seconds a key counts as held where the terminal reports no release")
    ap.add_argument("--script", help='play this instead of the keyboard, e.g. "right:150 wait:400 enter:200"')
    a = ap.parse_args()
    fd = open_port(a.port)
    log = open(a.log, "ab") if a.log else None
    if a.script:
        run_script(fd, a.script, log)
    else:
        live(fd, log, a.hold)
    os.close(fd)


if __name__ == "__main__":
    main()
