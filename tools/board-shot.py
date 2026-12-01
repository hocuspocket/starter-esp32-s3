#!/usr/bin/env python3
"""The console's frame as a PNG. F12 on the Bluetooth keyboard makes the
firmware print the frame it last drew over the serial port (the palette, then
the 76,800 palette indices); this turns that into a picture.

    python3 tools/board-shot.py /dev/ttyACM0 shot.png     wait for the next one on the port
    python3 tools/board-shot.py serial.log shot.png       the last one in a saved log
    python3 tools/board-shot.py serial.log shot.png 2     the second in the log

Reading the port needs pyserial (the ESP-IDF environment has it).
"""
import base64, re, struct, sys, zlib


def png(path, w, h, rgb):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    raw = b"".join(b"\0" + rgb[y * w * 3:(y + 1) * w * 3] for y in range(h))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def shots(lines):
    cur = None
    for line in lines:
        line = re.sub(r"^\d\d:\d\d:\d\d ", "", line.strip())
        if line.startswith("SHOT BEGIN"):
            _, _, w, h = line.split()
            cur = {"w": int(w), "h": int(h), "pal": None, "b64": []}
        elif cur is not None and line.startswith("P "):
            hexes = line[2:]
            cur["pal"] = [int(hexes[i:i + 4], 16) for i in range(0, 1024, 4)]
        elif cur is not None and line == "SHOT END":
            yield cur
            cur = None
        elif cur is not None and re.fullmatch(r"[A-Za-z0-9+/]+", line):
            cur["b64"].append(line)


def save(shot, path):
    idx = base64.b64decode("".join(shot["b64"]))
    n = shot["w"] * shot["h"]
    if len(idx) != n or shot["pal"] is None:
        sys.exit("board-shot: the frame is incomplete (%d of %d bytes)" % (len(idx), n))
    rgb = bytearray()
    for i in idx:
        v = shot["pal"][i]
        rgb += bytes(((v >> 8) & 0xF8, (v >> 3) & 0xFC, (v << 3) & 0xF8))
    png(path, shot["w"], shot["h"], bytes(rgb))
    print("board-shot: wrote", path)


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src, out = sys.argv[1], sys.argv[2]
    if src.startswith("/dev/"):
        import serial
        port = serial.Serial(src, 115200, timeout=1)
        print("board-shot: waiting for F12 on the keyboard")

        def lines():
            while True:
                raw = port.readline()
                if raw:
                    yield raw.decode(errors="replace")
        save(next(shots(lines())), out)
    else:
        found = list(shots(open(src, errors="replace")))
        if not found:
            sys.exit("board-shot: no frame in " + src)
        which = int(sys.argv[3]) - 1 if len(sys.argv) > 3 else len(found) - 1
        save(found[which], out)


if __name__ == "__main__":
    main()
