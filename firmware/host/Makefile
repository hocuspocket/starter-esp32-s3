# Host build of the console core and the test cartridge. No ESP-IDF needed.
#   make            builds ./console-host
#   make frame      runs 300 ticks of the shell and the test cartridge and writes
#                   menu.ppm and frame.ppm (and .png if ImageMagick's convert is on the path)
#   make adpcm-test builds the check of console/adpcm.c that tools/build-music.js runs on each track
#   make snd-test   renders notes through console/snd.c's mixer and measures them
#   make hid-test   checks main/hid_map.c against report maps of real kinds of keyboard
#   make clean
CC ?= gcc
CFLAGS ?= -O2 -std=c99 -Wall -Wextra -Wno-unused-parameter -I../console
SRC = host_main.c ../console/console.c ../console/shell.c ../console/snd.c ../console/testcart.c

console-host: $(SRC) ../console/console.h ../console/cart.h ../console/shell.h ../console/snd.h ../console/testcart.h ../console/tables.h
	$(CC) $(CFLAGS) -o $@ $(SRC)

frame: console-host
	./console-host 300 .
	-convert menu.ppm menu.png 2>/dev/null && convert frame.ppm frame.png 2>/dev/null && echo "wrote menu.png and frame.png"

# The keyboard host's report map reader, checked against three kinds of keyboard.
hid-test: hid_map_test.c ../main/hid_map.c ../main/hid_map.h
	$(CC) $(CFLAGS) -o hid-map-test hid_map_test.c ../main/hid_map.c
	./hid-map-test

# The chip synth, rendered and measured: pitch, level, envelopes, the schedule.
snd-test: snd_test.c ../console/snd.c ../console/snd.h
	$(CC) $(CFLAGS) -o snd-test snd_test.c ../console/snd.c
	./snd-test

# The music's decoder, built for tools/build-music.js to hold to ffmpeg's.
adpcm-test: adpcm_test.c ../console/adpcm.c ../console/adpcm.h
	$(CC) $(CFLAGS) -o adpcm-test adpcm_test.c ../console/adpcm.c

clean:
	rm -f console-host hid-map-test snd-test adpcm-test frame.ppm frame.png menu.ppm menu.png

.PHONY: frame hid-test snd-test clean
