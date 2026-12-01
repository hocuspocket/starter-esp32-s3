#!/bin/sh
# One build directory and one sdkconfig per board, so switching boards is not
# a full rebuild and never a stale pin.
#   ./build.sh es3n28p build
#   ./build.sh es3n28p -p /dev/ttyACM0 flash
#   ./build.sh devkitc build
# Needs the ESP-IDF environment: source ~/esp/esp-idf/export.sh
set -e
board="$1"
if [ -z "$board" ] || [ ! -f "sdkconfig.defaults.$board" ]; then
    echo "usage: ./build.sh <board> <idf.py arguments>" >&2
    echo "boards:" $(ls sdkconfig.defaults.* | sed 's/sdkconfig.defaults.//') >&2
    exit 2
fi
shift
exec idf.py -B "build-$board" -D SDKCONFIG="sdkconfig.$board" \
    -D SDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.$board" "$@"
