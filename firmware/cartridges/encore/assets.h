/* GENERATED FILE. DO NOT EDIT. Written by tools/jsc from games/encore/assets.js. */
#ifndef EN_ASSETS_H
#define EN_ASSETS_H
#include <stdint.h>
#include "console.h"

struct en_spr {
    int16_t w;
    int16_t h;
    int16_t ax;
    int16_t ay;
    const uint8_t *data;
    int32_t data_len;
};
struct en_C {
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
struct en_root {
    struct en_C C;
    const uint8_t *pal;
    int32_t pal_len;
    struct en_spr orb;
    struct en_spr star;
};
struct en_K_BASE_t {
    const int32_t *items;
    int32_t items_len;
};
struct en_K_LIGHT_t {
    const int32_t *items;
    int32_t items_len;
};
struct en_K_DARK_t {
    const int32_t *items;
    int32_t items_len;
};
struct en_K_PITCH_t {
    const int32_t *items;
    int32_t items_len;
};
struct en_K_MANUAL_t {
    const char * const *items;
    int32_t items_len;
};
struct en_K_WALL_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct en_K_WAND_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct en_K_LOST_t {
    const int32_t * const *items;
    int32_t items_len;
};
struct en_K_CLEAR_t {
    const int32_t * const *items;
    int32_t items_len;
};
extern const struct en_root ENCORE_ASSETS;
extern const struct en_K_BASE_t en_K_BASE;
extern const struct en_K_LIGHT_t en_K_LIGHT;
extern const struct en_K_DARK_t en_K_DARK;
extern const struct en_K_PITCH_t en_K_PITCH;
extern const struct en_K_MANUAL_t en_K_MANUAL;
extern const struct en_K_WALL_t en_K_WALL;
extern const struct en_K_WAND_t en_K_WAND;
extern const struct en_K_LOST_t en_K_LOST;
extern const struct en_K_CLEAR_t en_K_CLEAR;

#endif
