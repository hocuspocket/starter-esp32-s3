#include <string.h>
#include "hid_map.h"

#define PAGE_KEYBOARD 0x07
#define MAX_IDS 8

/* A report map is a list of items: a prefix byte (size in bits 0 and 1,
   type in 2 and 3, tag in 4 to 7) and 0, 1, 2 or 4 bytes of data. Globals
   hold until changed, locals until the next main item. Only the input items
   count towards a report's layout. */
int hid_map_parse(hid_map_t *m, const uint8_t *d, int len)
{
    uint16_t page = 0, local_page = 0, usage_min = 0, first_usage = 0;
    int32_t logical_min = 0;
    uint32_t size = 0, count = 0;
    uint8_t report_id = 0, have_min = 0, have_usage = 0;
    struct { uint8_t id; uint16_t bits; } off[MAX_IDS];
    int noff = 0;
    memset(m, 0, sizeof *m);

    for (int i = 0; i < len;) {
        uint8_t pre = d[i++];
        if (pre == 0xFE) {                      /* a long item: skip it */
            if (i + 1 >= len) break;
            i += 2 + d[i];
            continue;
        }
        int n = pre & 3;
        if (n == 3) n = 4;
        if (i + n > len) break;
        uint32_t v = 0;
        for (int k = 0; k < n; k++) v |= (uint32_t)d[i + k] << (8 * k);
        int32_t sv = n == 1 ? (int8_t)v : (n == 2 ? (int16_t)v : (int32_t)v);
        i += n;
        int type = (pre >> 2) & 3, tag = pre >> 4;

        if (type == 1) {                        /* global */
            if (tag == 0) page = (uint16_t)v;
            else if (tag == 1) logical_min = sv;
            else if (tag == 7) size = v;
            else if (tag == 8) report_id = (uint8_t)v;
            else if (tag == 9) count = v;
        } else if (type == 2) {                 /* local */
            if (n == 4 && (tag == 0 || tag == 1)) local_page = (uint16_t)(v >> 16);   /* an extended usage names its own page */
            if (tag == 0 && !have_usage) { first_usage = (uint16_t)v; have_usage = 1; }
            else if (tag == 1) { usage_min = (uint16_t)v; have_min = 1; }
        } else if (type == 0) {                 /* main */
            if (tag == 8) {                     /* input */
                int o = -1;
                for (int k = 0; k < noff; k++) if (off[k].id == report_id) o = k;
                if (o < 0 && noff < MAX_IDS) { o = noff++; off[o].id = report_id; off[o].bits = 0; }
                if (o >= 0) {
                    int constant = v & 1, variable = (v >> 1) & 1;
                    if (!constant && (local_page ? local_page : page) == PAGE_KEYBOARD && size && count && size <= 16 && m->n < HID_MAX_FIELDS) {
                        hid_field_t *f = &m->field[m->n++];
                        f->report_id = report_id;
                        f->bitmap = (uint8_t)(variable && size == 1);
                        f->bit_off = off[o].bits;
                        f->bit_size = (uint8_t)size;
                        f->count = (uint16_t)count;
                        f->usage_min = have_min ? usage_min : (have_usage ? first_usage : 0);
                        f->logical_min = logical_min;
                    }
                    off[o].bits = (uint16_t)(off[o].bits + size * count);
                }
            }
            usage_min = 0; first_usage = 0; have_min = 0; have_usage = 0; local_page = 0;
        }
    }
    return m->n;
}

static uint32_t bits_at(const uint8_t *data, int len, int bit_off, int size)
{
    uint32_t v = 0;
    for (int b = 0; b < size; b++) {
        int at = bit_off + b;
        if ((at >> 3) >= len) break;
        if (data[at >> 3] & (1 << (at & 7))) v |= 1u << b;
    }
    return v;
}

void hid_map_keys(const hid_map_t *m, int report_id, const uint8_t *data, int len,
                  void (*key)(int usage, void *arg), void *arg)
{
    for (int i = 0; i < m->n; i++) {
        const hid_field_t *f = &m->field[i];
        if (f->report_id != report_id) continue;
        for (int k = 0; k < f->count; k++) {
            uint32_t v = bits_at(data, len, f->bit_off + k * f->bit_size, f->bit_size);
            if (f->bitmap) {
                if (v) key(f->usage_min + k, arg);
            } else {
                /* An array slot holds a key's index, 0 for none; 1 to 3 on a
                   keyboard are its error codes. */
                int usage = (int)f->usage_min + (int)v - (int)f->logical_min;
                if (v && usage > 3) key(usage, arg);
            }
        }
    }
}
