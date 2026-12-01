#!/usr/bin/env python3
"""One serial session, with one acknowledged tick outstanding at a time."""
import argparse
import glob
import importlib.util
import json
import os
from pathlib import Path
import select
import sys
import time

# Do not create __pycache__ in the checkout.
sys.dont_write_bytecode = True
from images import compare

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("serial_pad", ROOT / "tools/serial-pad.py")
serial_pad = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serial_pad)


def discover():
    ports = sorted(set(p for pattern in ("/dev/ttyACM*", "/dev/cu.usbmodem*") for p in glob.glob(pattern)))
    if not ports:
        raise OSError("no board found. Plug the console into its native USB data port, or pass --port.")
    if len(ports) != 1:
        raise OSError("more than one serial port found. Choose the console with --port.")
    return ports[0]


class Serial:
    def __init__(self, port):
        self.fd = serial_pad.open_port(port)
        self.buffer = b""

    def send(self, line):
        data = (line + "\n").encode("ascii")
        end = time.monotonic() + 5
        while data:
            if time.monotonic() >= end:
                raise OSError("serial write timed out; check the USB cable")
            if select.select([], [self.fd], [], 0.1)[1]:
                try:
                    data = data[os.write(self.fd, data):]
                except BlockingIOError:
                    pass

    def line(self, end):
        while b"\n" not in self.buffer:
            if time.monotonic() >= end:
                raise TimeoutError("board did not answer; flash a development build and close other serial tools")
            if select.select([self.fd], [], [], min(0.1, max(0, end - time.monotonic())))[0]:
                data = os.read(self.fd, 4096)
                if not data:
                    raise OSError("board disconnected; check the USB cable")
                self.buffer += data
                if len(self.buffer) > 65536:
                    raise OSError("board sent an overlong serial line")
        line, self.buffer = self.buffer.split(b"\n", 1)
        return line.decode("ascii", errors="replace").rstrip("\r")

    def wait(self, prefix, timeout=10):
        end = time.monotonic() + timeout
        while True:
            line = self.line(end)
            if line.startswith("TAPE ERR"):
                raise OSError("board refused the command: " + line)
            if line.startswith(prefix):
                return line

    def command(self, command, reply):
        self.send(command)
        line = self.wait(reply)
        if line != reply:
            raise OSError("unexpected board reply: " + line)

    def ready(self):
        # Retry only the read-only hello while a newly flashed board boots.
        end = time.monotonic() + 30
        while time.monotonic() < end:
            self.send("@hello")
            try:
                if self.wait("TAPE READY", 1) != "TAPE READY 1":
                    raise OSError("board uses another tape protocol version")
                print("hil: board is ready, tape protocol 1")
                return
            except TimeoutError:
                pass
        raise TimeoutError("no development firmware answered. Flash with tools/hil.sh, then check the USB cable.")

    def picture(self, path):
        # The existing serial pad's shot bit, with release first for a fresh edge.
        self.send("~0000")
        self.send("~4000")
        end = time.monotonic() + 30
        lines = [self.wait("SHOT BEGIN", 30)]
        while lines[-1] != "SHOT END":
            lines.append(self.line(end))
        self.send("~0000")
        Path(path).write_text("\n".join(lines) + "\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--discover", action="store_true")
    ap.add_argument("--port")
    ap.add_argument("--directory")
    ap.add_argument("--id", default="scarf-trick")
    ap.add_argument("--tape", action="store_true")
    args = ap.parse_args()
    if args.discover:
        print(discover())
        return 0
    directory = Path(args.directory)
    if not args.id or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in args.id):
        raise ValueError("invalid game id")
    t = json.loads((ROOT / "games" / args.id / "tape.json").read_text())
    golden = json.loads((ROOT / "games" / args.id / "golden.json").read_text())
    port = Serial(args.port)
    active = False
    try:
        port.ready()
        ok = True
        if not args.tape:
            active = True
            port.command("@menu", "TAPE MENU 141")
            port.picture(directory / "menu-board.log")
            ok = compare(directory, "menu")
        query = (t.get("query") or "-") if args.tape else "-"
        if any(c.isspace() for c in query) or len(query) >= 128:
            raise ValueError("the tape query must fit one serial token")
        active = True
        port.command(f"@begin {args.id} {t['sample']} {int(bool(t['drawEvery']))} {query}", f"TAPE BEGIN {args.id} 0")
        if args.tape:
            for i in range(t["ticks"]):
                v = t["tape"][i] if i < len(t["tape"]) else 0
                port.command(f"@tick {i} {v:08x}", f"TAPE ACK {i + 1}")
                if (i + 1) % 600 == 0:
                    print(f"hil: {i + 1}/{t['ticks']} ticks acknowledged", flush=True)
            port.send(f"@hash {t['ticks']}")
            reply = port.wait("TAPE HASH ")
            fields = reply.split()
            if len(fields) != 6 or int(fields[2]) != t["ticks"]:
                raise OSError("unexpected hash reply: " + reply)
            roll, state = int(fields[4]), int(fields[5])
            ok = roll == golden["pixRoll"] and state == golden["stateRoll"]
            print(f"hil: {args.id} rolls {'equal' if ok else 'FAILED'} at {t['ticks']} ticks: pixels {roll}, golden {golden['pixRoll']}; state {state}, golden {golden['stateRoll']}")
            (directory / "hash.txt").write_text(reply + "\n" + json.dumps(golden) + "\n")
            screen = "last"
        else:
            screen = "title"
        port.picture(directory / f"{screen}-board.log")
        equal = compare(directory, screen)
        ok = equal and ok
        port.command("@end", "TAPE END")
        active = False
        print("hil: PASS" if ok else f"hil: FAILED; evidence in {directory}")
        return 0 if ok else 1
    finally:
        if active:
            try:
                port.command("@end", "TAPE END")
            except (OSError, TimeoutError):
                print("hil: could not leave tape mode; reset the board to resume play", file=sys.stderr)
        os.close(port.fd)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, TimeoutError) as exc:
        print("hil: " + str(exc), file=sys.stderr)
        sys.exit(2)
