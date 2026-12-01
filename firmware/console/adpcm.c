#include <string.h>
#include "adpcm.h"

static const int16_t STEP[89] = {
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
    130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060,
    1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484,
    7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
};
static const int8_t INDEX[16] = { -1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8 };

static uint32_t le32(const uint8_t *p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }
static uint16_t le16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }

int adpcm_wav_parse(const uint8_t *h, int n, adpcm_wav_t *w)
{
    int have_fmt = 0;
    memset(w, 0, sizeof *w);
    if (n < 12 || memcmp(h, "RIFF", 4) != 0 || memcmp(h + 8, "WAVE", 4) != 0) return 0;
    for (int at = 12; at + 8 <= n;) {
        uint32_t len = le32(h + at + 4);
        const uint8_t *d = h + at + 8;
        if (memcmp(h + at, "fmt ", 4) == 0 && at + 8 + 20 <= n && len >= 20) {
            /* format 0x11 is IMA ADPCM; one channel; the block's sample count follows the usual fields */
            if (le16(d) != 0x11 || le16(d + 2) != 1) return 0;
            w->rate = le32(d + 4);
            w->block_bytes = le16(d + 12);
            w->block_samples = le16(d + 18);
            have_fmt = 1;
        } else if (memcmp(h + at, "fact", 4) == 0 && at + 12 <= n) {
            w->samples = le32(d);
        } else if (memcmp(h + at, "data", 4) == 0) {
            w->data_offset = (uint32_t)at + 8;
            w->data_bytes = len;
            break;
        }
        at += 8 + (int)len + (int)(len & 1);
    }
    if (!have_fmt || !w->data_offset || w->block_bytes < 8) return 0;
    if (!w->block_samples) w->block_samples = (uint16_t)(1 + (w->block_bytes - 4) * 2);
    return 1;
}

int adpcm_block(const uint8_t *b, int bytes, int16_t *out)
{
    if (bytes < 4) return 0;
    int32_t pred = (int16_t)le16(b);
    int index = b[2];
    int n = 0;
    if (index > 88) index = 88;
    out[n++] = (int16_t)pred;
    for (int i = 4; i < bytes; i++) {
        for (int half = 0; half < 2; half++) {
            int nib = half ? b[i] >> 4 : b[i] & 15;        /* the low four bits first */
            int step = STEP[index];
            /* The difference in one multiply, the way the encoder that made
               the file reckons it, not the reference's three shifts, which
               round differently. */
            int32_t diff = ((2 * (nib & 7) + 1) * step) >> 3;
            pred += (nib & 8) ? -diff : diff;
            if (pred > 32767) pred = 32767;
            if (pred < -32768) pred = -32768;
            index += INDEX[nib];
            if (index < 0) index = 0;
            if (index > 88) index = 88;
            out[n++] = (int16_t)pred;
        }
    }
    return n;
}
