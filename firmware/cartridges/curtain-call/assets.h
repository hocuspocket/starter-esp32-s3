/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from games/curtain-call/assets.js. */
#ifndef CC_ASSETS_H
#define CC_ASSETS_H
#include <stdint.h>
#include "console.h"

struct cc_spr {
    int16_t w;
    int16_t h;
    int16_t ax;
    int16_t ay;
    const uint8_t *data;
    int32_t data_len;
};
struct cc_C {
    int32_t INK;
    int32_t CURT;
    int32_t FOLD;
    int32_t GOLD;
    int32_t GOLD2;
    int32_t WHITE;
    int32_t DIM;
    int32_t RED;
    int32_t SHADOW;
    int32_t SPOT;
    int32_t ROW0;
    int32_t ROW1;
    int32_t ROW2;
    int32_t ROW3;
    int32_t ROW4;
    int32_t ROW5;
};
struct cc_root {
    struct cc_C C;
    const uint8_t *pal;
    int32_t pal_len;
    struct cc_spr orb;
    struct cc_spr star;
};
struct cc_K_BASE_t {
    const int32_t *items;
    int32_t items_len;
};
struct cc_K_LIGHT_t {
    const int32_t *items;
    int32_t items_len;
};
struct cc_K_DARK_t {
    const int32_t *items;
    int32_t items_len;
};
struct cc_K_PITCH_t {
    const int32_t *items;
    int32_t items_len;
};
struct cc_K_MANUAL_t {
    const char * const *items;
    int32_t items_len;
};
struct cc_K_WALL_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct cc_K_WAND_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct cc_K_LOST_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct cc_K_CLEAR_t {
    const int32_t * const *items;
    int32_t items_len;
};
extern const struct cc_root CURTAIN_CALL_ASSETS;
extern const struct cc_K_BASE_t cc_K_BASE;
extern const struct cc_K_LIGHT_t cc_K_LIGHT;
extern const struct cc_K_DARK_t cc_K_DARK;
extern const struct cc_K_PITCH_t cc_K_PITCH;
extern const struct cc_K_MANUAL_t cc_K_MANUAL;
extern const struct cc_K_WALL_t cc_K_WALL;
extern const struct cc_K_WAND_t cc_K_WAND;
extern const struct cc_K_LOST_t cc_K_LOST;
extern const struct cc_K_CLEAR_t cc_K_CLEAR;

#endif
