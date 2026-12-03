#!/usr/bin/env python3
"""Exercise the bench client through a pseudo-terminal, without a board.

Usage: python3 -B tools/hil/serial-test.py
The shim only translates the existing serial-pad shot bit to @shot. All tape
commands and all pictures come from the shared C parser. This does not test
FreeRTOS, the USB driver, the display or flashing.
"""
import os
from pathlib import Path
import pty
import select
import subprocess
import sys
import tempfile
import threading
import tty

sys.dont_write_bytecode = True
from images import compare

ROOT = Path(__file__).resolve().parents[2]


def run(args, **kwargs):
    result = subprocess.run(args, cwd=ROOT, text=True, capture_output=True, **kwargs)
    if result.returncode:
        raise AssertionError(result.stdout + result.stderr)
    return result.stdout


def session(directory, tape=False, corrupt=False, corrupt_hash=False):
    master, slave = pty.openpty()
    tty.setraw(slave)
    host = subprocess.Popen([str(directory / "tape-host")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    stop = threading.Event()

    def bridge():
        pending = b""
        outgoing = b""
        while not stop.is_set():
            ready, _, _ = select.select([master, host.stdout], [], [], 0.1)
            if master in ready:
                pending += os.read(master, 4096)
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    if line == b"~4000":
                        line = b"@shot"
                    elif line.startswith(b"~"):
                        continue
                    host.stdin.write(line + b"\n")
                    host.stdin.flush()
            if host.stdout in ready:
                data = os.read(host.stdout.fileno(), 4096)
                if not data:
                    return
                outgoing += data
                while b"\n" in outgoing:
                    row, outgoing = outgoing.split(b"\n", 1)
                    if corrupt and row.startswith(b"P "):
                        palette = row[2:]
                        row = b"P " + b"".join(f"{int(palette[i:i+4], 16) ^ 32:04x}".encode()
                                               for i in range(0, len(palette), 4))
                    if corrupt_hash and row.startswith(b"TAPE HASH "):
                        fields = row.split()
                        fields[4] = str((int(fields[4]) + 1) % (1 << 32)).encode()
                        row = b" ".join(fields)
                    os.write(master, row + b"\n")

    thread = threading.Thread(target=bridge)
    thread.start()
    try:
        command = ["python3", "-B", "tools/hil/serial.py", "--port", os.ttyname(slave),
                   "--directory", str(directory), "--id", "scarf-trick"]
        if tape:
            command.append("--tape")
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=90)
        assert result.returncode == (1 if corrupt or corrupt_hash else 0), result.stdout + result.stderr
        return result.stdout
    finally:
        stop.set()
        thread.join(timeout=2)
        host.terminate()
        host.wait(timeout=2)
        os.close(master)
        os.close(slave)


with tempfile.TemporaryDirectory(prefix="hocus-serial-test-") as tmp:
    directory = Path(tmp)
    run(["node", "tools/hil/reference.js", tmp, "scarf-trick", "still"])
    print(session(directory).strip().splitlines()[-1] + ": menu and title through a pseudo-terminal")
    print(session(directory, corrupt=True).strip().splitlines()[-1])
    assert (directory / "menu-difference.png").is_file()
    run(["node", "tools/hil/reference.js", tmp, "scarf-trick", "tape"])
    output = session(directory, tape=True)
    assert "pixels 3489564001, golden 3489564001" in output
    print(output.strip().splitlines()[-1] + ": tape, hash, final picture and end through a pseudo-terminal")
    mismatch = session(directory, tape=True, corrupt_hash=True)
    assert "rolls FAILED" in mismatch and "last equal" in mismatch
    print("serial hash mismatch ok: exit 1 even when the last picture matches")
    # Incomplete captures are setup failures, never a passing picture.
    (directory / "title-board.log").write_text("SHOT BEGIN 320 240\nSHOT END\n")
    try:
        compare(directory, "title")
        raise AssertionError("accepted an incomplete shot")
    except ValueError:
        print("serial checks ok: mismatch evidence and incomplete-shot rejection")
