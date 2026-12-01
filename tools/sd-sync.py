#!/usr/bin/env python3
"""Puts files on the console's SD card over the USB cable.

The card stays in the console. The firmware takes a file down the serial port
in pieces and answers each one (firmware/main/hal_sd.c), so nothing has to be
taken out or plugged in:

    node tools/build-music.js                 make the music (firmware/sdcard)
    python3 tools/sd-sync.py                  copy what the card lacks or has different
    python3 tools/sd-sync.py --ls hocuspocket   what is on the card
    python3 tools/sd-sync.py --rm hocuspocket/my-game/theme.wav
    python3 tools/sd-sync.py --df

A file whose size and CRC already match is left alone, so a second run is
quick. No pyserial needed. The port is not reset.
"""
import argparse
import os
import select
import sys
import termios
import time
import zlib

PIECE = 4096


class Board:
    def __init__(self, port):
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        attr = termios.tcgetattr(self.fd)
        attr[0] = 0
        attr[1] = 0
        attr[2] = (attr[2] | termios.CLOCAL | termios.CREAD) & ~termios.HUPCL
        attr[3] = 0
        termios.tcsetattr(self.fd, termios.TCSANOW, attr)
        self.buf = b""

    def write(self, data):
        view = memoryview(data)
        while view:
            select.select([], [self.fd], [], 5)
            try:
                view = view[os.write(self.fd, view):]
            except BlockingIOError:
                pass

    def answer(self, timeout=10.0):
        """The next line the firmware starts with "SD: ", without the prefix."""
        end = time.time() + timeout
        while True:
            while b"\n" in self.buf:
                line, self.buf = self.buf.split(b"\n", 1)
                line = line.strip()
                at = line.find(b"SD: ")
                if at >= 0:
                    return line[at + 4:].decode(errors="replace")
            left = end - time.time()
            if left <= 0:
                sys.exit("sd-sync: the console did not answer (is this firmware on it, and the card in?)")
            if select.select([self.fd], [], [], left)[0]:
                try:
                    self.buf += os.read(self.fd, 65536)
                except BlockingIOError:
                    pass

    def command(self, text, timeout=10.0):
        self.buf = b""
        self.write(b"!" + text.encode() + b"\n")
        return self.answer(timeout)

    def crc(self, path):
        a = self.command("crc " + path, 60).split()
        return (int(a[1], 16), int(a[2])) if a and a[0] == "crc" else None

    def put(self, local, path):
        data = open(local, "rb").read()
        a = self.command("put %d %s" % (len(data), path))
        if a != "go":
            sys.exit("sd-sync: " + a)
        start = time.time()
        for at in range(0, len(data), PIECE):
            self.write(data[at:at + PIECE])
            a = self.answer()
            if not a.startswith("ack"):
                sys.exit("sd-sync: " + a)
            done = min(at + PIECE, len(data))
            sys.stdout.write("\r  %s  %3d%%  %d KB/s " % (path, done * 100 // max(1, len(data)), done / 1024 / max(0.001, time.time() - start)))
            sys.stdout.flush()
        a = self.answer().split()
        ok = len(a) == 3 and a[0] == "done" and int(a[1], 16) == (zlib.crc32(data) & 0xFFFFFFFF) and int(a[2]) == len(data)
        print("ok" if ok else "FAILED: " + " ".join(a))
        return ok


def main():
    ap = argparse.ArgumentParser(description="Put files on the console's SD card over USB.")
    ap.add_argument("dir", nargs="?", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "firmware", "sdcard"))
    ap.add_argument("--port", default="/dev/ttyACM0")
    ap.add_argument("--ls", metavar="PATH", nargs="?", const="")
    ap.add_argument("--rm", metavar="PATH")
    ap.add_argument("--df", action="store_true")
    a = ap.parse_args()
    b = Board(a.port)
    if a.df:
        print(b.command("df"))
        return
    if a.rm:
        print(b.command("rm " + a.rm))
        return
    if a.ls is not None:
        b.buf = b""
        b.write(b"!ls " + a.ls.encode() + b"\n")
        while True:
            line = b.answer()
            if line == "end" or line.startswith("error"):
                if line != "end":
                    print(line)
                break
            _, size, name = line.split(" ", 2)
            print("%10s  %s" % ("dir" if size == "-1" else size, name))
        return
    root = os.path.normpath(a.dir)
    if not os.path.isdir(root):
        sys.exit("sd-sync: no " + root + " (run node tools/build-music.js first)")
    sent = same = failed = 0
    for folder, _, files in sorted(os.walk(root)):
        for name in sorted(files):
            local = os.path.join(folder, name)
            path = os.path.relpath(local, root).replace(os.sep, "/")
            data = open(local, "rb").read()
            if b.crc(path) == (zlib.crc32(data) & 0xFFFFFFFF, len(data)):
                same += 1
                continue
            if b.put(local, path):
                sent += 1
            else:
                failed += 1
    print("sd-sync: %d sent, %d already there%s; card: %s" % (sent, same, ", %d FAILED" % failed if failed else "", b.command("df")))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
