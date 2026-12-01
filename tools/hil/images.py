"""Exact native RGB565 comparison, with board-shot.py as the log decoder."""
import base64
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("board_shot", ROOT / "tools/board-shot.py")
board_shot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(board_shot)


def decode(log, out):
    with open(log, errors="replace") as stream:
        frames = list(board_shot.shots(stream))
    if len(frames) != 1:
        raise ValueError(f"{log}: expected one complete shot, found {len(frames)}")
    frame = frames[0]
    idx = base64.b64decode("".join(frame["b64"]), validate=True)
    if (frame["w"], frame["h"]) != (320, 240) or len(idx) != 320 * 240 or frame["pal"] is None:
        raise ValueError(f"{log}: incomplete 320 by 240 picture")
    board_shot.save(frame, str(out))
    rgb = bytearray()
    for i in idx:
        v = frame["pal"][i]
        rgb.extend(((v >> 8) & 248, (v >> 3) & 252, (v << 3) & 248))
    return bytes(rgb)


def compare(directory, screen):
    directory = Path(directory)
    got = decode(directory / f"{screen}-board.log", directory / f"{screen}-board.png")
    if screen == "menu":
        want = decode(directory / "menu-reference.log", directory / "menu-reference.png")
    else:
        want = (directory / f"{screen}-reference.rgb").read_bytes()
    if len(want) != len(got):
        raise ValueError("reference picture has the wrong size")
    diff = bytearray(len(got))
    pixels = 0
    for p in range(0, len(got), 3):
        if got[p:p + 3] != want[p:p + 3]:
            diff[p:p + 3] = b"\xff\x00\xff"
            pixels += 1
    board_shot.png(str(directory / f"{screen}-difference.png"), 320, 240, diff)
    print(f"hil: {screen} {'FAILED' if pixels else 'equal'}, {pixels} pixels differ; pictures in {directory}")
    return pixels == 0
