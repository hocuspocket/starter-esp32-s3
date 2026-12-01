#!/usr/bin/env bash
# Bench check for a console on its native USB cable. Made with GPT-6 in Codex.
# Reference pictures: hil/reference.js uses the same sim-common.js boot, font
# and palette as shot.js. It draws the title after init, before any update,
# at 320x240, then truncates RGB to RGB565 exactly as board-shot.py decodes it.
# The web wheel menu differs from the device menu: its reference is the shared
# C shell in firmware/host/tape_main.c, at post-boot tick 141, with hardware
# notes, sleep hints and battery overlays disabled. Both sides use @menu to
# freeze that frame. This checks the device shell, not the browser wheel.
# hil/images.py reads each serial shot through board-shot.py, compares all
# 230400 RGB bytes with no tolerance, and writes both PNGs and a magenta diff.
# Tape mode compares the indexed-frame roll AND state roll with golden.json;
# it also compares the last drawn frame's RGB. No golden is rewritten.
# Builds and evidence live in mktemp directories. --dry-run creates nothing.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
board=es3n28p
port=
game=scarf-trick
tape=0
flash=1
dry=0
named=0
usage() {
    cat <<'HELP'
Usage: tools/hil.sh [id --tape] [--port DEVICE] [--board es3n28p|devkitc]
                    [--no-flash] [--dry-run] [--help]
No arguments: flash a development build, compare menu and Scarf Trick title.
id --tape: feed the game's tape and compare its final rolls with the golden.
--no-flash needs a board already running a HOCUS_TAPE development build.
--dry-run prints the steps and exact commands using a temporary path placeholder.
Exit: 0 pass, 1 comparison failed, 2 no board, missing tool or setup failed.
HELP
}
fail() { echo "hil: $*" >&2; exit 2; }
while (($#)); do
    case "$1" in
        --help) usage; exit 0 ;;
        --port|--board)
            (($# >= 2)) || fail "$1 needs a value."
            [[ $2 != --* && -n $2 ]] || fail "$1 needs a value."
            if [[ $1 == --port ]]; then port=$2; else board=$2; fi
            shift 2 ;;
        --tape) tape=1; shift ;;
        --no-flash) flash=0; shift ;;
        --dry-run) dry=1; shift ;;
        --*) fail "Unknown option $1. Run tools/hil.sh --help." ;;
        *) ((named == 0)) || fail "Give one game id."; game=$1; named=1; shift ;;
    esac
done
[[ $board == es3n28p || $board == devkitc ]] || fail "Choose --board es3n28p or --board devkitc."
[[ $game =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || fail "Give a game id such as scarf-trick."
[[ -f $root/games/$game/cart.json ]] || fail "No game called $game in this starter."
((named == 0 || tape == 1)) || fail "Use a game id with --tape."
run() {
    printf '+'; printf ' %q' "$@"; printf '\n'
    if ((dry == 0)); then "$@" || return $?; fi
}
if ((dry)); then
    work=/tmp/hocus-hil.DRY-RUN
    if [[ -z $port ]]; then
        run python3 -B "$root/tools/hil/serial.py" --discover
        port=/dev/BOARD
    fi
    echo 'hil: create the temporary build and picture directory with mktemp -d'
else
    command -v python3 >/dev/null || fail "Install Python 3 to read the USB serial port."
    if [[ -z $port ]]; then port=$(python3 -B "$root/tools/hil/serial.py" --discover) || exit 2; fi
    [[ -c $port ]] || fail "No serial device at $port. Plug in the console or choose --port."
    command -v node >/dev/null || fail "Install Node.js and the starter dependencies."
    command -v cc >/dev/null || fail "Install a C compiler (cc) for the menu reference."
    if ((flash)); then
        idf=${IDF_PATH:-$HOME/esp/esp-idf}
        [[ -f $idf/export.sh ]] || fail "Install ESP-IDF or set IDF_PATH to its directory."
    fi
    work=$(mktemp -d "${TMPDIR:-/tmp}/hocus-hil.XXXXXX")
fi
cd -- "$root"
echo "hil: build files and pictures: $work"
# Check generated C without changing it. A stale cartridge must be rebuilt first.
run node tools/jsc/cli.js --check-all --strict || fail "Compile the changed game with npm run jsc, then retry."
mode=still
((tape == 0)) || mode=tape
run node tools/hil/reference.js "$work" "$game" "$mode" || fail "Install the required tools and fix the reference build above."
if ((flash)); then
    idf=${IDF_PATH:-$HOME/esp/esp-idf}
    run python3 -B tools/hil/prepare.py "$work" "$board" || fail "Could not prepare the development build."
    defaults="sdkconfig.defaults;sdkconfig.defaults.$board;sdkconfig.hil.defaults"
    run bash -c 'source "$1/export.sh" >/dev/null && exec idf.py -C "$2/firmware" -B "$2/build" -D "SDKCONFIG=$2/sdkconfig" -D "SDKCONFIG_DEFAULTS=$3" -p "$4" build flash' \
        hil-idf "$idf" "$work" "$defaults" "$port" || fail "Build or flash failed. Check the log, tools and USB cable."
fi
echo 'hil: wait for the boot handshake, freeze and capture screens, compare, then end tape mode'
serial_args=(--port "$port" --directory "$work" --id "$game")
((tape == 0)) || serial_args+=(--tape)
run python3 -B tools/hil/serial.py "${serial_args[@]}"
