#!/usr/bin/env python3
"""Prove tape code absent from a release and present in a development build.

With ESP-IDF active:
  python3 -B tools/hil/check-release.py RELEASE_BUILD DEVELOPMENT_BUILD
"""
import os
from pathlib import Path
import re
import subprocess
import sys


def inspect(path):
    path = Path(path)
    symbols = subprocess.run([os.environ.get("NM", "xtensa-esp-elf-nm"), str(path / "hocuspocket.elf")],
                             text=True, capture_output=True, check=True).stdout
    names = set(re.findall(r"\b((?:tape_|hal_input_tape_)\w+)\s*$", symbols, re.M))
    image = (path / "hocuspocket.bin").read_bytes()
    return names, b"TAPE " in image, b"TAPE READY 1" in image


try:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    release, development = map(inspect, sys.argv[1:])
    if release[0] or release[1]:
        raise ValueError("release contains tape symbols or protocol strings")
    if not {"tape_byte", "tape_active", "hal_input_tape_byte"}.issubset(development[0]) or not development[2]:
        raise ValueError("development build lacks the tape symbols or handshake")
    print("release ELF/bin ok: no tape symbols or TAPE strings")
    print("development ELF/bin ok: tape_byte, tape_active, hal_input_tape_byte and TAPE READY 1 present")
except (OSError, ValueError, subprocess.CalledProcessError) as exc:
    print("release check FAILED: " + str(exc), file=sys.stderr)
    sys.exit(1)
