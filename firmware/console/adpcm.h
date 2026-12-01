/* The music's format: IMA ADPCM in a WAV file, mono, 22.05 kHz, four bits a
   sample. This is the decoder and the header reader, pure C99 with no file
   in it, so the same code is checked on a laptop against ffmpeg's own
   decoding of the same file (make -C firmware/host adpcm-test). The files
   are made by tools/build-music.js. */
#ifndef HOCUS_ADPCM_H
#define HOCUS_ADPCM_H
#include <stdint.h>

typedef struct {
    uint32_t rate;               /* samples a second */
    uint32_t data_offset;        /* where the blocks start in the file */
    uint32_t data_bytes;         /* how many bytes of blocks */
    uint32_t samples;            /* in the whole track, from the fact chunk (0 if there was none) */
    uint16_t block_bytes;        /* one block */
    uint16_t block_samples;      /* samples a block decodes to */
} adpcm_wav_t;

/* Reads the head of a WAV file (the first few hundred bytes are enough).
   Returns 1 and fills w for mono IMA ADPCM, 0 for anything else. */
int adpcm_wav_parse(const uint8_t *head, int n, adpcm_wav_t *w);

/* Decodes one block of bytes into out and returns the number of samples,
   1 + (bytes - 4) * 2. A short last block decodes to what it holds. */
int adpcm_block(const uint8_t *block, int bytes, int16_t *out);

#endif
