/* The part of a HID report map a keyboard host needs, and nothing else: where
   the keyboard page's bits and key codes sit in each input report. Pure C,
   no Bluetooth in it, so it can be checked on a laptop against report maps
   from real keyboards. */
#ifndef HOCUS_HID_MAP_H
#define HOCUS_HID_MAP_H
#include <stdint.h>

#define HID_MAX_FIELDS 12

typedef struct {
    uint8_t report_id;      /* 0 when the map declares none */
    uint8_t bitmap;         /* 1: one bit per key from usage_min. 0: an array of key codes */
    uint16_t bit_off;       /* from the start of the report, the report ID byte not counted */
    uint8_t bit_size;       /* of one element */
    uint16_t count;
    uint16_t usage_min;
    int32_t logical_min;
} hid_field_t;

typedef struct {
    hid_field_t field[HID_MAX_FIELDS];
    int n;
} hid_map_t;

/* Fills m from a report map. Returns the number of keyboard fields found;
   0 means the device has no keys. */
int hid_map_parse(hid_map_t *m, const uint8_t *desc, int len);

/* Calls key(usage, arg) for every key the report holds down. usage is from
   the keyboard page: 0x04 is A, 0x28 Enter, 0xE0 left Control. */
void hid_map_keys(const hid_map_t *m, int report_id, const uint8_t *data, int len,
                  void (*key)(int usage, void *arg), void *arg);

#endif
