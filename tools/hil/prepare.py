#!/usr/bin/env python3
"""Copy firmware to a fresh build area, keeping the release configuration intact."""
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
destination = Path(sys.argv[1]) / "firmware"
board = sys.argv[2]
if board not in ("es3n28p", "devkitc"):
    sys.exit("hil: board must be es3n28p or devkitc")
shutil.copytree(root / "firmware", destination,
                ignore=shutil.ignore_patterns("build*", "sdkconfig", "sdkconfig.old", "sdkconfig.es3n28p*", "sdkconfig.devkitc*", "host"))
# The firmware's version is package.json's, which firmware/CMakeLists.txt reads from beside the folder.
shutil.copyfile(root / "package.json", destination.parent / "package.json")
(destination / "sdkconfig.hil.defaults").write_text("CONFIG_HOCUS_TAPE=y\nCONFIG_HOCUS_TEST_CART=n\n")
print("hil: fresh development source in " + str(destination))
