/* Decodes an IMA ADPCM WAV with console/adpcm.c and compares every sample
   with a reference decoding of the same file as raw signed 16-bit (ffmpeg's:
   ffmpeg -i x.wav -f s16le x.pcm). tools/build-music.js runs this on every
   track it makes.

     ./adpcm-test track.wav track.pcm */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "adpcm.h"

int main(int argc, char **argv)
{
    if (argc < 3) { fprintf(stderr, "usage: adpcm-test file.wav reference.pcm\n"); return 2; }
    FILE *f = fopen(argv[1], "rb"), *r = fopen(argv[2], "rb");
    if (!f || !r) { perror("open"); return 2; }
    static uint8_t head[512], block[4096];
    static int16_t out[8192], ref[8192];
    int n = (int)fread(head, 1, sizeof head, f);
    adpcm_wav_t w;
    if (!adpcm_wav_parse(head, n, &w)) { fprintf(stderr, "%s: not a mono IMA ADPCM WAV\n", argv[1]); return 1; }
    if (w.block_bytes > sizeof block) { fprintf(stderr, "block of %u bytes is too big\n", w.block_bytes); return 1; }
    fseek(f, (long)w.data_offset, SEEK_SET);
    uint32_t left = w.data_bytes, total = 0, bad = 0;
    long first = -1;
    while (left) {
        int want = left < w.block_bytes ? (int)left : w.block_bytes;
        if ((int)fread(block, 1, (size_t)want, f) != want) break;
        left -= (uint32_t)want;
        int got = adpcm_block(block, want, out);
        if (w.samples && total + (uint32_t)got > w.samples) got = (int)(w.samples - total);
        int have = (int)fread(ref, 2, (size_t)got, r);
        for (int i = 0; i < got; i++)
            if (i >= have || out[i] != ref[i]) { if (first < 0) first = (long)total + i; bad++; }
        total += (uint32_t)got;
    }
    /* The reference may run on past the track's true length: it decodes the
       padding of the last block, which the fact chunk tells this side to drop. */
    printf("adpcm-test %s: %u Hz, blocks of %u bytes and %u samples, %u samples decoded, %u differ\n",
           argv[1], (unsigned)w.rate, w.block_bytes, w.block_samples, (unsigned)total, (unsigned)bad);
    if (bad) printf("  first difference at sample %ld\n", first);
    return bad ? 1 : 0;
}
